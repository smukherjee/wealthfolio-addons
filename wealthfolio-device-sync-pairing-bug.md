# Device pairing fails with "Nothing was replaced" when a custom category ID starts with `cat_`

**Version:** 3.14.1, sync schema 8. Sender: macOS. Receivers: Android and iOS.

## Summary

The pairing snapshot leaves out categories under `spending_categories`, `income_sources` and `savings_categories` whose ID starts with `cat_`, on the assumption that all of them are seeded by migrations. It still includes the transaction tags that point to them. On a device that doesn't already have those categories, restore fails with a foreign key violation and nothing is replaced.

The sender reports success throughout, and its pre-upload integrity check passes.

## What the user saw

1. Connect set up on the Mac; Android and iOS paired and synced.
2. Categories edited on a separate development copy of the database.
3. Phones unpaired, the edited database copied over the Mac app's database, Mac unpaired and set up again.
4. Pairing Android and iOS failed with "Nothing was replaced."

The custom `cat_` IDs in this case came from direct database edits, not from the category screens.

## Root cause

`crates/storage-sqlite/src/sync/app_sync/repository.rs`, `SyncRowFilter::SyncableTaxonomyCategories` (about line 203):

```rust
// Spending/income seed category IDs use the `cat_` prefix; user-created rows use UUIDs.
"... OR (taxonomy_id IN ('spending_categories', 'income_sources', 'savings_categories') AND id NOT LIKE 'cat_%')"
```

- `activity_taxonomy_assignments` is exported with `RowsWithExistingActivity`, which doesn't check that the category is exported too.
- The "user-created rows use UUIDs" assumption isn't enforced. `create_category` in `crates/storage-sqlite/src/taxonomies/repository.rs` keeps an ID supplied by the caller.
- `validate_snapshot_upload_integrity` checks foreign keys in the **source database**, not in the filtered image, so it can't see the problem.
- `_` is a wildcard in `LIKE`, so `'cat_%'` matches more than the literal prefix `cat_`.

## How it was diagnosed

All checks were read-only or ran on copies.

| Step | What was checked | Result |
|---|---|---|
| 1 | Sync report from the phone | `bootstrapRequired: true`, `cursor: 0`, `lastCycleStatus: ok`. No restore error code or message. |
| 2 | Sender's app log | Snapshot upload succeeded and "Pairing completed successfully". No restore error. |
| 3 | Sender database: `PRAGMA integrity_check`, `PRAGMA foreign_key_check`, migrations, `sync_device_config`, `sync_outbox` | All healthy; device `trusted`; nothing unsent. |
| 4 | Exported the snapshot image from a copy, using `export_snapshot_sqlite_image` | Export and upload check succeeded. |
| 5 | Restored that image into a newly migrated database, using `restore_snapshot_tables_from_file` | **Failed:** `Snapshot restore copy failed for table=activity_taxonomy_assignments: FOREIGN KEY constraint failed` |
| 6 | Restored the same image into a database that already had the categories | Succeeded. |
| 7 | Compared assignments in the image with categories in the image plus a newly migrated database | 28 category IDs missing, all starting `cat_`. |
| 8 | Renamed those IDs to UUIDs on a copy and repeated step 5 | Succeeded. |
| 9 | Applied the rename to the real database and paired a phone again | Sync works. |

Step 5 found the cause. A database that already has the categories hides the bug (step 6).

Also seen, and not investigated as causes: HTTP 409 `BACKUP_SETUP_REQUIRED` warnings during pairing, and a few very short `reconcile_error` cycles in the phone report.

## Reproduce it without any user data

Save as `crates/storage-sqlite/tests/sync_custom_category_repro.rs`:

```rust
//! Put in crates/storage-sqlite/tests/ and run:
//! cargo test -p wealthfolio-storage-sqlite --test sync_custom_category_repro
//! Uses synthetic data only. Both cases should pass; today the `cat_` case fails.
use diesel::RunQueryDsl;
use wealthfolio_core::sync::APP_SYNC_TABLES;
use wealthfolio_core::taxonomies::{NewCategory, TaxonomyRepositoryTrait};
use wealthfolio_storage_sqlite::db::{write_actor::spawn_writer, DbAccess};
use wealthfolio_storage_sqlite::sync::app_sync::AppSyncRepository;
use wealthfolio_storage_sqlite::taxonomies::TaxonomyRepository;

async fn pair_to_clean_device(category_id: &str) -> Result<(), String> {
    let dir = tempfile::tempdir().unwrap();
    let open = |name: &str| {
        let db = DbAccess::plaintext(dir.path().join(name).to_str().unwrap());
        db.run_migrations().unwrap();
        let pool = db.create_pool().unwrap();
        let writer = spawn_writer(pool.as_ref().clone()).unwrap();
        (pool, writer)
    };

    // Source device: one custom category and one transaction tagged with it.
    let (pool, writer) = open("source.db");
    TaxonomyRepository::new(pool.clone(), writer.clone())
        .create_category(NewCategory {
            id: Some(category_id.to_string()), // the app accepts a caller's ID
            taxonomy_id: "spending_categories".into(),
            parent_id: None,
            name: "My category".into(),
            key: "my_category".into(),
            color: "#808080".into(),
            description: None,
            sort_order: 0,
            icon: None,
        })
        .await
        .expect("create category");
    let mut conn = pool.get().unwrap();
    for sql in [
        "INSERT INTO accounts (id, name, currency) VALUES ('a1', 'Test', 'USD')".to_string(),
        "INSERT INTO activities (id, account_id, activity_type, activity_date, currency, created_at, updated_at) \
         VALUES ('t1', 'a1', 'WITHDRAWAL', '2026-01-01T00:00:00Z', 'USD', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')".to_string(),
        format!("INSERT INTO activity_taxonomy_assignments (id, activity_id, taxonomy_id, category_id) \
         VALUES ('x1', 't1', 'spending_categories', '{category_id}')"),
    ] {
        diesel::sql_query(sql).execute(&mut conn).unwrap();
    }
    drop(conn);

    let tables: Vec<String> = APP_SYNC_TABLES.iter().map(|t| t.to_string()).collect();
    let source = AppSyncRepository::new(pool, writer);
    source
        .validate_snapshot_upload_integrity(tables.clone())
        .await
        .expect("source passes the pre-upload check");
    let image = dir.path().join("image.db");
    std::fs::write(&image, source.export_snapshot_sqlite_image(tables.clone()).await.unwrap()).unwrap();

    // Receiving device: clean database.
    let (pool, writer) = open("target.db");
    AppSyncRepository::new(pool, writer)
        .restore_snapshot_tables_from_file(image.to_str().unwrap().into(), tables, 0, "device".into(), Some(1))
        .await
        .map_err(|e| e.to_string())
}

#[tokio::test]
async fn uuid_category_id_restores() {
    assert_eq!(pair_to_clean_device("7b1c3f0e-2f4a-4f57-9d0a-3c6a1b2d4e5f").await, Ok(()));
}

#[tokio::test]
async fn cat_prefixed_category_id_restores() {
    assert_eq!(pair_to_clean_device("cat_my_category").await, Ok(()));
}
```

```bash
cargo test -p wealthfolio-storage-sqlite --test sync_custom_category_repro
```

Result on a 3.14.1 tree (with local changes that don't touch this filter):

```
test uuid_category_id_restores ... ok
test cat_prefixed_category_id_restores ... FAILED
  Snapshot restore copy failed for table=activity_taxonomy_assignments: ... FOREIGN KEY constraint failed
```

## Debugging with end-to-end encryption

Encryption protects the snapshot between devices: the sender encrypts it before upload and the receiver decrypts it, so the server and the developers can't read it. That doesn't stop this kind of debugging, because the fault is in what goes into the snapshot before it is encrypted, and in what happens after it is decrypted.

- **Developers need no user data.** The test above reproduces the bug with one made-up account, transaction and category.
- **The user can diagnose locally.** The steps above ran on the user's own computer against copies of their own database. No key, snapshot or financial record needs to leave it. If local database encryption is on, only the user can open the file.
- **Counts are enough to confirm it.** Ask an affected user to run this on their database and on a new install, and send only the numbers. A higher count on their database means custom `cat_` categories.

```sql
SELECT taxonomy_id, COUNT(*) FROM taxonomy_categories
WHERE id LIKE 'cat\_%' ESCAPE '\'
  AND taxonomy_id IN ('spending_categories','income_sources','savings_categories')
GROUP BY taxonomy_id;
```

- **Redact logs before sharing.** They include account, device and session identifiers, including inside snapshot storage keys.

## Suggested fixes

1. Decide what is seeded by an explicit marker or the list of seeded IDs, not the ID prefix.
2. Before upload, restore the exported image into an empty migrated database (or run `foreign_key_check` on the image together with the seed rows) and show the error on the sending device.
3. Reject or replace caller-supplied category IDs that use the reserved prefix.
4. Migrate existing custom `cat_` IDs, or include them in the snapshot, so affected users recover.
5. Put the restore phase, error code and failing table in the sync report. Table names and codes contain no financial data.
6. Show the reason on the phone, not only "Nothing was replaced".
7. Add the test above as a regression test.

From reading the filter, but not tested: changes to seeded categories (name, colour, parent) also appear to be left out of the pairing snapshot.

## Workaround for affected users

1. Quit the app and back up the database.
2. Give each custom `cat_` category a new UUID, updating every reference: `taxonomy_categories.id` and `parent_id`, and each `category_id` column (here `activity_taxonomy_assignments`, `spending_categorization_rules` and `spending_activity_splits`).
3. Run `PRAGMA foreign_key_check`.
4. Unpair the other devices and pair them again.

Anything outside the database that stores these IDs, such as an add-on, needs the new ones.

# Development guidelines: Wealthfolio addons

These rules apply to every addon in this workspace, and to `narration-payees-addon` in
particular. They are taken from the Wealthfolio addon documentation
(https://wealthfolio.app/docs/addons/: Overview, Getting Started, v3.7
Compatibility and Assets, Localization, API Reference) and from the installed
SDK types. Where the docs and the installed SDK disagree, the SDK types win;
check them in `node_modules/@wealthfolio/addon-sdk/dist/src/*.d.ts`.

Items marked **MUST** are rules from the docs. Items marked **SHOULD** are
workspace conventions.

---

## 1. Project setup

- **MUST** create new addons with the official generator:
  `npx @wealthfolio/addon-dev-tools create <addon-name>`. Do not hand-write the
  scaffold.
- **MUST** keep `@wealthfolio/addon-sdk` and `@wealthfolio/ui` at the same
  version as the host you test against. This addon uses `^3.14.1`, matching
  Wealthfolio `3.14.0-india`.
- **MUST** use `@wealthfolio/addon-dev-tools` 3.7 or newer. Older dev servers
  return 404 or 405 on `/runtime-package`; upgrade and restart.
- **MUST** pin the build targets in `vite.config.ts`:
  `['chrome107', 'edge107', 'firefox104', 'safari16']`, and mark the host
  packages as `external` (`react`, `react-dom`, `@wealthfolio/addon-sdk`,
  `@wealthfolio/ui`, `@tanstack/react-query`, and the others in the scaffold's
  list). Host packages are provided by the sandbox; bundling them gives a
  second React.
- **SHOULD** keep `tsconfig.json` strict (`strict`, `noUnusedLocals`,
  `noUnusedParameters`).
- **Known install warning:** with pnpm 10+, `esbuild`'s build script is blocked
  unless allowed. Keep `pnpm-workspace.yaml` with
  `onlyBuiltDependencies: [esbuild]` (the QIF addon does this). The build still
  works without it, but the warning is noise you should clear.

Layout:

```
manifest.json            id, routes, sidebar, permissions
src/addon.tsx            enable(ctx) entry point only
src/lib/                 pure logic, no SDK or React imports, unit-tested
src/pages/               route components
src/components/          shared UI pieces
src/hooks/ src/types/    as needed
dist/                    generated; never edit
README.md  CHANGELOG.md  DEVELOPMENT_GUIDELINES.md
```

## 2. Manifest

- **MUST** set `id` to the addon's directory name, and keep route ids and
  sidebar ids equal to it, unless there is a reason not to.
- **MUST** keep every route under the addon namespace: `/addons/<id>`, or
  `/addon/<id>`. For an id ending in `-addon`, the stripped slug is also
  allowed.
- **MUST** make the runtime `ctx.router.add({ id })` match a declared
  `contributes.routes[].id`. A mismatch shows a blank "route is not available"
  page.
- **MUST** set `sdkVersion` and `minWealthfolioVersion` to the oldest host
  release that has every API and library the addon uses. Known floors from the
  docs:

  | Feature | Minimum |
  |---|---|
  | Packaged assets (`ctx.assets`) | 3.7.0 |
  | Localization, `ctx.api.exchangeRates.getRatesForDates` | 3.8.0 |
  | Spending reports, `searchCashActivities` | 3.9.0 |
  | Allocation targets, Lucide 1.x icons | 3.13.0 |
  | Activity `payee`, `description` fields (installed SDK) | 3.14.0 |

- **MUST** declare only the permissions the code calls, each with a `purpose`
  the user can read. Baseline capabilities are implicit and must not be listed:
  `ui`, `assets` (packaged), `query`, `toast`, `logger`, `storage`, `navigation`.
  Declaring a function you do not call is wrong, and it makes the approval
  screen alarming for no reason.
- **MUST** declare `network` `allowedHosts` (HTTPS only) for any `ctx.api.network`
  use, and `secrets` `use` for any brokered auth. Do not put `Authorization` in
  request headers.
- **SHOULD** list sidebar icons only from the curated `AddonIconName` set in the
  docs (for example `receipt`, `wallet`, `list-checks`). An unknown name renders
  the fallback caret.
- Permission risk levels from the docs: `activities`, `portfolio`, `accounts`,
  `budgets`, `network`, `secrets`, `snapshots`, `allocation-targets` are High;
  `market-data`, `quotes`, `events`, `currency` are Low. Prefer the lowest-risk
  set that does the job.

## 3. Addon code

- **MUST** keep `enable(ctx)` synchronous. Store listener unlisten functions when
  their promises resolve, and release them in `ctx.onDisable`.
- **MUST NOT** call `createRoot`. The host owns one React root per addon.
  Capture `ctx` in a module variable and hand it to a route wrapper that renders
  `QueryClientProvider` with `ctx.api.query.getClient() as QueryClient`.
- **MUST** use `component` for routes. Route components receive `{ location }`.
  `useLocation()` and `useParams()` are unavailable (there is no react-router
  provider).
- **MUST** clear module state in `ctx.onDisable` (for example the captured
  `ctx`).
- **MUST NOT** use `localStorage`, `sessionStorage`, `window.open`, top-level
  navigation, web workers, or browser `fetch` for integrations. Use
  `ctx.api.storage` (keys `<=128` chars, `[A-Za-z0-9_.:-]`, values about 250 KB),
  `ctx.api.network.request` (HTTPS, approved hosts, 1 MB request and 2 MB text
  response limits), and `ctx.api.files` for file dialogs.
- **MUST** wrap `enable` (or the handler) in `try/catch` where it can fail, log
  with `ctx.api.logger.error`, and show a user message with
  `ctx.api.toast.error`. Host calls reject their promises; handle them at the
  user-action boundary.
- **MUST** reference packaged files with `ctx.assets.getUrl(path)` (or
  `getBlob`). JS strings such as `<img src="assets/x.png">` are not rewritten.
  Blob URLs are revoked on reload or disable; do not persist them.
- **SHOULD** use `ctx.api.logger` rather than `console` (the logger output is
  prefixed with the addon name).
- **SHOULD** keep `ctx.api.logger` messages free of financial data, account
  numbers, narrations and amounts. Logs can be shared in bug reports.

## 4. Data and money

- **MUST** read the field semantics from the SDK types, not from memory:
  `ActivityDetails.description` is the statement text; `comment` is the user's
  own note. Mixing them up is the most likely bug in this kind of addon.
- **MUST** treat monetary values as strings (`amount`, `fee`, `tax`, `fxRate`).
  Do arithmetic with decimal handling, not plain `+` on floats.
- **MUST** dates are RFC 3339 UTC strings; take the calendar date with
  `.slice(0, 10)` only after checking the value is the date you expect.
- **MUST** ask before any write. Write-capable calls (`activities.update`,
  `saveMany`, `import`, `assignCategory`, `setEvent`, `saveRule`) change the
  user's data, and need an explicit confirmation step in the UI plus their own
  `permissions` entry. A parser addon should stay read-only.
- **SHOULD** use `ctx.api.activities.search` with a keyword for large histories;
  `getAll()` loads everything. Acceptable for a personal database of a few
  thousand rows; page it if you go beyond that.
- **SHOULD** expire query caches on the events you care about
  (`events.portfolio.onUpdateComplete`) rather than polling.

## 5. Parsing logic (`src/lib/`)

- **MUST** keep parsers pure: input string in, value out. No SDK, React or
  storage imports. This lets them run under `node --test`.
- **MUST** have a unit test for each rule: positive cases, the rejection cases
  (phones, VPAs, masked numbers, banks, payment services), and the empty or
  non-matching input. The UPI parser has seven tests; keep them passing.
- **MUST NOT** commit real statements, real account numbers, real UTRs or real
  names as fixtures. Use invented values in tests (for example `123456789012`
  and `BOTTLE LAB`, which are already in this repo's tests and are not private).
- **SHOULD** document every heuristic next to its code, and say what it refuses
  to guess. For UPI, the rule is: a readable counterparty or nothing, never a
  guess from a masked or numeric token.

## 6. UI

- **MUST** import components from `@wealthfolio/ui` (for example `Button`,
  `Card`, `CardContent`) and financial display helpers from
  `@wealthfolio/ui/financial`. Do not re-implement them.
- **MUST NOT** import brand icons (`Github`, `Twitter`, `Youtube`) from the
  host; they were removed in 3.13. Bundle your own if needed.
- **SHOULD** colour gains and losses with `var(--gain)` and `var(--loss)` (and
  their `-subtle` variants), not `--success` or `--destructive`. Use `rem`, not
  `px`, for sizes so text scaling works.
- **SHOULD** use `useNumberFormatting`, `useAmountFormatting` and
  `useDateFormatting` from `@wealthfolio/ui` (3.8+) instead of hard-coded locale
  strings. Ship a complete English string set for any addon UI text.
- **SHOULD** say what a page does not do in its own text (for example "Nothing
  is written to your data").

## 7. Build, test and release

Before a change is considered done:

1. `pnpm type-check` passes with no errors.
2. `pnpm test` passes (where the addon has a test script).
3. `pnpm build` produces `dist/addon.js`, and the bundle contains no copy of
   `react` or `@wealthfolio/*` (check that host packages stay external).
4. Run `pnpm dev:server` with Wealthfolio in addon dev mode
   (`VITE_ENABLE_ADDON_DEV_MODE=true pnpm tauri dev` in the Wealthfolio repo).
   Open the route; test each button; check the console for errors; disable and
   re-enable the addon and confirm no duplicate listeners appear.
5. `pnpm bundle` for a release. Packaging excludes `*.map` files.
   Inspect the ZIP and confirm it has `manifest.json`, `dist/addon.js`, and
   `assets/` if present, with no source maps.
6. Bump `version` in `manifest.json` and `package.json`, and add a CHANGELOG
   entry. Any new permission is a re-approval for users on update, so say so in
   the changelog.

Automated tests are not part of the documented addon workflow. The docs describe
manual testing only, so this workspace adds `node --test` for pure logic.

Compatibility checks before release, from the v3.7 page:

- Smoke-test on each webview the host ships on where you can: WebView2 (Windows),
  WKWebView (macOS, iOS), WebKitGTK (Linux), Android System WebView.

## 8. Naming and versioning

- Addon directory, manifest `id`, route id and sidebar id: the same kebab-case
  slug, ending in `-addon` for workspace addons.
- **MUST** raise the version with every change, as `0.0.<n>` with `n` one higher.
- `manifest.json` `version` and `package.json` `version` change together.
- Keep `README.md` current with what the addon reads, what it writes, and what
  it refuses to guess.

## 9. Documentation discrepancies to check (as of this writing)

These were found while reading the docs. Re-check them against the installed
SDK and host before relying on them:

1. The docs' manifest examples use `sdkVersion` 3.8.0 or 3.13.0; the generator
   now creates 3.14.1.
2. The Overview's Vite `external` list omits `@tanstack/react-query`; the
   Getting Started list includes it.
3. The Overview's `lint` is `tsc --noEmit`; Getting Started's is ESLint.
4. Getting Started says `pnpm bundle` writes `dist/hello-world-addon.zip`, but
   its script writes `addon.zip`. The generator's `package` script writes
   `dist/<name>-<version>.zip`. Check the real output name after a build.
5. The docs read in this review do not mention the activity `payee` and
   `description` fields. They are in the installed SDK types.
6. The toast API has no detailed section in the docs.

## 10. Known limits of this addon

- It reads `description` and `comment` of activities. Narrations stored only in
  other fields are not found.
- IMPS, NEFT and RTGS layouts come from one user's statements; other banks may
  write them differently.
- It has no connection to the Wealthfolio spending payee tables, because it
  writes nothing. The addon SDK sets `payee` only on new or imported
  activities, not existing ones; writing back is done by the app itself.

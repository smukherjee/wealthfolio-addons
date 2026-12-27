export interface Filters {
  search: string;
  /** Both ends are inclusive `yyyy-mm-dd`, and either may be open. */
  from?: string;
  to?: string;
  accounts: Set<string>;
  modes: Set<string>;
  payees: Set<string>;
  min?: number;
  max?: number;
  noPayee: boolean;
}

export const NO_FILTERS: Filters = {
  search: "",
  accounts: new Set(),
  modes: new Set(),
  payees: new Set(),
  noPayee: false,
};

interface Filterable {
  mode: string;
  date: string;
  account: string;
  amount?: number;
  payee?: string;
  reference?: string;
  narration: string;
}

export function filterRows<T extends Filterable>(rows: T[], filters: Filters): T[] {
  const { from, to, accounts, modes, payees, min, max, noPayee } = filters;
  const search = filters.search.trim().toLowerCase();
  const byAmount = min !== undefined || max !== undefined;
  return rows.filter((row) => {
    if (from && row.date < from) return false;
    if (to && row.date > to) return false;
    if (accounts.size > 0 && !accounts.has(row.account)) return false;
    if (modes.size > 0 && !modes.has(row.mode)) return false;
    if (payees.size > 0 && !(row.payee && payees.has(row.payee))) return false;
    if (noPayee && row.payee) return false;
    if (byAmount) {
      if (row.amount === undefined) return false;
      const amount = Math.abs(row.amount);
      if (min !== undefined && amount < min) return false;
      if (max !== undefined && amount > max) return false;
    }
    if (!search) return true;
    return [row.payee, row.narration, row.reference, row.account].some((text) =>
      text?.toLowerCase().includes(search),
    );
  });
}

export function isFiltered(filters: Filters): boolean {
  return filterKey(filters) !== filterKey(NO_FILTERS);
}

/** Changes whenever any filter does, so the grid can go back to its first page. */
export function filterKey(filters: Filters): string {
  return JSON.stringify(filters, (_, value) => (value instanceof Set ? [...value].sort() : value));
}

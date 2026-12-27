export interface Sort {
  id: string;
  desc: boolean;
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

/** Orders every row, so a sort covers all pages. Blank values go last either way. */
export function sortRows<T extends object>(rows: T[], sorting: Sort[]): T[] {
  if (sorting.length === 0) return rows;
  return [...rows].sort((a, b) => {
    for (const { id, desc } of sorting) {
      const left = (a as Record<string, unknown>)[id];
      const right = (b as Record<string, unknown>)[id];
      const leftBlank = left === undefined || left === "";
      const rightBlank = right === undefined || right === "";
      if (leftBlank || rightBlank) {
        if (leftBlank !== rightBlank) return leftBlank ? 1 : -1;
        continue;
      }
      const order =
        typeof left === "number" && typeof right === "number"
          ? left - right
          : collator.compare(String(left), String(right));
      if (order !== 0) return desc ? -order : order;
    }
    return 0;
  });
}

/** One page of the rows, with the page index kept inside the range that exists. */
export function pageOf<T>(rows: T[], pageIndex: number, pageSize: number) {
  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
  const index = Math.min(Math.max(pageIndex, 0), pageCount - 1);
  return { rows: rows.slice(index * pageSize, (index + 1) * pageSize), pageIndex: index, pageCount };
}

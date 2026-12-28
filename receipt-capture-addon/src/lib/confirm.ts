// A recogniser can read a different digit when the same image is a little larger
// or smaller. So an amount is trusted only when two readings agree on it.

export interface Confirmed<T> {
  /** The first reading, from which everything but the amounts is taken. */
  first: T;
  /** For each key, the amount two readings agree on, else the first one found. */
  amounts: Map<string, { value: number; sure: boolean }>;
}

export async function confirmAmounts<T>(
  widths: readonly number[],
  read: (width: number) => Promise<T>,
  amountsOf: (reading: T) => Map<string, number | undefined>,
): Promise<Confirmed<T>> {
  const first = await read(widths[0]);
  const seen = new Map<string, number[]>();
  const note = (reading: T) => {
    for (const [key, value] of amountsOf(reading)) {
      const values = seen.get(key) ?? [];
      seen.set(key, value === undefined ? values : [...values, value]);
    }
  };
  note(first);
  const agreed = (values: number[]) => values.find((value, i) => values.indexOf(value) !== i);
  for (const width of widths.slice(1)) {
    // The second reading always happens; the third only to settle a doubt.
    if (width !== widths[1] && [...seen.values()].every((values) => agreed(values) !== undefined)) break;
    note(await read(width));
  }
  const amounts = new Map(
    [...seen].flatMap(([key, values]) => {
      if (!values.length) return [];
      const value = agreed(values);
      return [[key, { value: value ?? values[0], sure: value !== undefined }] as const];
    }),
  );
  return { first, amounts };
}

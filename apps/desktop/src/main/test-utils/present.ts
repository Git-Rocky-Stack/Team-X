/** Returns the value, or fails the test and names what was missing. */
export function present<T>(value: T, what = 'a value'): NonNullable<T> {
  if (value === null || value === undefined) {
    throw new Error(`expected ${what} but got ${value}`);
  }
  return value;
}

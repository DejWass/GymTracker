/** Parses user input with a Czech decimal comma. Returns null for anything that is not a plain number in range. */
export function parseDecimal(text: string, max = 9999): number | null {
  const normalized = text.trim().replace(',', '.');
  if (!/^\d{1,4}(\.\d{0,2})?$/.test(normalized)) return null;
  const value = Number(normalized);
  return value <= max ? value : null;
}

export function parseInteger(text: string, max: number): number | null {
  const trimmed = text.trim();
  if (!/^\d{1,3}$/.test(trimmed)) return null;
  const value = Number(trimmed);
  return value <= max ? value : null;
}

export const formatNumber = (value: number | null): string => (value === null ? '' : String(value).replace('.', ','));

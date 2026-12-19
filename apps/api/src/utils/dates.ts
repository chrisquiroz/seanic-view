/**
 * Returns the server's local calendar date formatted as `YYYY-MM-DD`,
 * shifted by `daysOffset` (e.g., `-6` for the inclusive 7-day rolling window).
 */
export function getServerLocalDate(daysOffset = 0): string {
  const date = new Date();
  if (daysOffset !== 0) {
    date.setDate(date.getDate() + daysOffset);
  }
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

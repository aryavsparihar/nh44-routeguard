// Dates in India time, shared by the server (shipment checks) and the board.

const DAY_MS = 86_400_000;
const IST_OFFSET_MS = 330 * 60_000;

// Today's date in India, as YYYY-MM-DD.
export function istToday(now = new Date()): string {
  return new Date(now.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

// Whole days from the harvest date to today (India time).
export function daysSincePicking(harvestDate: string, now = new Date()): number {
  return Math.round((Date.parse(istToday(now)) - Date.parse(harvestDate)) / DAY_MS);
}

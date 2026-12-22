export function estimatePercent(hours: number, capacity: number): number | null {
  if (!Number.isFinite(hours) || !Number.isFinite(capacity) || hours < 0 || capacity <= 0 || hours > capacity) return null
  return Math.round(hours / capacity * 1000) / 10
}

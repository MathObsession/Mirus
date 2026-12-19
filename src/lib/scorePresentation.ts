export function scoreForDisplay(score: number) {
  if (!Number.isFinite(score)) return 50;
  return Math.round(Math.max(0, Math.min(100, score)) * 10) / 10;
}

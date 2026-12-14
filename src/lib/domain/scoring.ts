export const SCORE_VERSION = "beta-v1";
const PRIOR = 5;

/** Smoothed hit rate: (wins + 2.5) / (trades + 5). One trade moves a new source by about 0.08. */
export function sourceScore(wins: number, total: number): number {
  return (wins + PRIOR / 2) / (total + PRIOR);
}

/** A neutral source (0.5) leaves confidence unchanged; a misleading one scales it down. */
export function weightedConfidence(confidence: number, score: number): number {
  return Math.max(0, Math.min(1, confidence * (0.5 + score)));
}

/** A source is dropped only after a meaningful sample. */
export function shouldFollow(score: number, observations: number): boolean {
  return observations < 8 || score >= 0.3;
}

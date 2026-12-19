// Highscores in localStorage. One entry per game + variant key.
// lowerIsBetter: for games scored by distance (km).

const PREFIX = 'globetrotter.best.';

export function getBest(key) {
  const raw = localStorage.getItem(PREFIX + key);
  if (raw === null) return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

/** Saves the score if it beats the stored one. Returns true for a new best. */
export function saveBest(key, score, { lowerIsBetter = false } = {}) {
  const best = getBest(key);
  const better = best === null || (lowerIsBetter ? score < best : score > best);
  if (better) localStorage.setItem(PREFIX + key, String(score));
  return better;
}

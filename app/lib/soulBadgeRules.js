/** SoulBadge rules. Change them here only. Safe to use in the browser. */
export const BADGES_PER_REWARD = 5;

/**
 * Where a customer stands on the way to the next free product.
 * @param {number} totalBadges
 * @param {number} redeemed - free products already ordered
 */
export function getBadgeProgress(totalBadges, redeemed = 0) {
  const reached = Math.floor(totalBadges / BADGES_PER_REWARD);
  // A cancelled order can leave more rewards redeemed than badges; the next one then takes longer
  const nextAt = (Math.max(reached, redeemed) + 1) * BADGES_PER_REWARD;
  const remaining = nextAt - totalBadges;
  return { remaining, current: Math.max(0, BADGES_PER_REWARD - remaining) };
}

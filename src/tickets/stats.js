'use strict';

/**
 * Ticket statistics of a server. Pure function.
 * @param {Record<string, object>} tickets
 * @param {number} [now]
 */
function computeStats(tickets, now = Date.now()) {
  const list = Object.values(tickets || {});
  const week = now - 7 * 24 * 3600 * 1000;
  const done = list.filter((tk) => tk.status !== 'open' && tk.closedAt && tk.createdAt);
  const rated = list.filter((tk) => Number.isInteger(tk.rating));
  const claims = new Map();
  for (const tk of list) if (tk.claimedBy) claims.set(tk.claimedBy, (claims.get(tk.claimedBy) || 0) + 1);
  const categories = new Map();
  for (const tk of list) {
    const key = tk.categoryName || null;
    if (key) categories.set(key, (categories.get(key) || 0) + 1);
  }
  return {
    total: list.length,
    open: list.filter((tk) => tk.status === 'open').length,
    closed: list.filter((tk) => tk.status !== 'open').length,
    lastWeek: list.filter((tk) => tk.createdAt >= week).length,
    avgResolutionMs: done.length ? Math.round(done.reduce((s, tk) => s + (tk.closedAt - tk.createdAt), 0) / done.length) : null,
    ratingCount: rated.length,
    ratingAvg: rated.length ? Math.round((rated.reduce((s, tk) => s + tk.rating, 0) / rated.length) * 10) / 10 : null,
    topStaff: [...claims.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([id, count]) => ({ id, count })),
    topCategories: [...categories.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([name, count]) => ({ name, count }))
  };
}

/** "2 d 4 h", "3 h 12 min", "8 min". */
function formatDuration(ms) {
  if (ms === null || ms === undefined) return '-';
  const min = Math.max(0, Math.round(ms / 60000));
  const d = Math.floor(min / 1440);
  const h = Math.floor((min % 1440) / 60);
  const m = min % 60;
  if (d) return `${d} d ${h} h`;
  if (h) return `${h} h ${m} min`;
  return `${m} min`;
}

module.exports = { computeStats, formatDuration };

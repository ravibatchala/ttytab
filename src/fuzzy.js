// Subsequence fuzzy matching with bonuses for consecutive characters and
// word starts. Pure functions only.

function isWordStart(text, i) {
  if (i === 0) return true;
  const prev = text[i - 1];
  const cur = text[i];
  if (!/[A-Za-z0-9]/.test(prev)) return true;
  if (/[a-z]/.test(prev) && /[A-Z]/.test(cur)) return true;
  return false;
}

export function fuzzyMatch(query, text) {
  const q = String(query ?? '').toLowerCase();
  const t = String(text ?? '');
  if (!q || !t) return null;

  const lower = t.toLowerCase();
  const positions = [];
  let score = 0;
  let qi = 0;
  let last = -1;

  for (let i = 0; i < lower.length && qi < q.length; i++) {
    if (lower[i] !== q[qi]) continue;
    score += 1;
    if (i === last + 1) score += 8;
    else if (isWordStart(t, i)) score += 8;
    if (last >= 0 && i - last > 1) score -= Math.min(i - last - 1, 6);
    positions.push(i);
    last = i;
    qi++;
  }

  if (qi < q.length) return null;

  // Prefer matches that start near the beginning of the text.
  score -= Math.min(positions[0], 12);

  return { score, positions };
}

// Match against title and URL. Highlight positions always refer to title.
export function matchItem(query, item) {
  const title = item.title || '';
  const url = item.url || '';
  const inTitle = fuzzyMatch(query, title);
  const inUrl = fuzzyMatch(query, url);
  const titleScore = inTitle ? inTitle.score + 6 : -Infinity;
  const urlScore = inUrl ? inUrl.score : -Infinity;
  if (titleScore === -Infinity && urlScore === -Infinity) return null;
  if (titleScore >= urlScore) return { score: titleScore, positions: inTitle.positions };
  return { score: urlScore, positions: [] };
}

// Rank items by match score, highest first. Ties keep input order.
export function rank(query, items, getItem = (x) => x) {
  const out = [];
  items.forEach((item, index) => {
    const m = matchItem(query, getItem(item));
    if (m) out.push({ item, index, score: m.score, positions: m.positions });
  });
  out.sort((a, b) => b.score - a.score || a.index - b.index);
  return out;
}

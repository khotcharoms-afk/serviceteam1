// เทียบโครงการที่จะ import กับโครงการที่มีอยู่แล้ว
// - "ซ้ำ": รหัสโครงการตรงกัน หรือชื่อตรงกันเมื่อไม่สนคำว่า "โครงการ", ช่องว่าง, เครื่องหมาย : _ - @ , . ( )
// - "อาจซ้ำ": ชื่อคล้ายกันมาก (ให้คนตัดสินใจเอง)
export const normProjectName = (s) => String(s || "").replace(/ /g, " ")
  .replace(/^\s*โครงการ\s*:?\s*/, "").replace(/[\s:_\-@,.()]+/g, "").toLowerCase();

function bigrams(s) {
  const m = new Map();
  for (let i = 0; i < s.length - 1; i++) { const g = s.slice(i, i + 2); m.set(g, (m.get(g) || 0) + 1); }
  return m;
}
function dice(a, b) {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const A = bigrams(a), B = bigrams(b);
  let inter = 0, total = 0;
  A.forEach((n, g) => { inter += Math.min(n, B.get(g) || 0); total += n; });
  B.forEach((n) => { total += n; });
  return total ? (2 * inter) / total : 0;
}

export const NEAR_THRESHOLD = 0.85;

export function matchProject(row, projects) {
  const code = String(row.code || "").trim().toLowerCase();
  const n = normProjectName(row.name);
  let best = null, bestScore = 0;
  for (const p of projects) {
    if (code && String(p.code || "").trim().toLowerCase() === code) return { type: "dup", project: p, by: "code" };
    const pn = normProjectName(p.name);
    if (pn && pn === n) return { type: "dup", project: p, by: "name" };
    const sc = dice(n, pn);
    if (sc > bestScore) { bestScore = sc; best = p; }
  }
  return bestScore >= NEAR_THRESHOLD ? { type: "near", project: best, score: bestScore } : null;
}

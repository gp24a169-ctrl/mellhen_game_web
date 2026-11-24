// シリアライズ可能な乱数（mulberry32）。状態は {s} だけなのでセーブにそのまま入る。

export function makeRng(seed) {
  return { s: seed >>> 0 };
}

export function rand(r) {
  r.s = (r.s + 0x6d2b79f5) >>> 0;
  let t = r.s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export const int = (r, n) => Math.floor(rand(r) * n);
export const range = (r, a, b) => a + int(r, b - a + 1);
export const chance = (r, p) => rand(r) < p;
export const pick = (r, arr) => arr[int(r, arr.length)];

export function shuffle(r, arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = int(r, i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function weighted(r, table) {
  // table: {key: weight}
  const entries = Object.entries(table).filter(([, w]) => w > 0);
  const total = entries.reduce((s, [, w]) => s + w, 0);
  let x = rand(r) * total;
  for (const [k, w] of entries) {
    x -= w;
    if (x < 0) return k;
  }
  return entries[entries.length - 1][0];
}

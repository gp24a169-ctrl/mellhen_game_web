// 状態を変更する小さな効果関数群。すべて (state, out, ...) を受け取り、
// out.fx に演出命令を、state.log に夢日記の行を積む。
import { ITEMS, MATERIALS, MAX_ITEMS, MIDNIGHT, WOLF_KINDS } from "./data.js";
import { rand, int, pick, shuffle, chance } from "./rng.js";
import { bfs, forwardDistance, nodesWithin } from "./board.js";

export function newOut() {
  return { fx: [], asks: [] };
}

export function say(s, o, text, tone = "info") {
  s.log.push({ t: s.time, text, tone });
  if (s.log.length > 120) s.log.shift();
  o.fx.push({ t: "log", text, tone });
}

export function float(o, node, text, color = "#fff") {
  o.fx.push({ t: "float", node, text, color });
}

export function sfx(o, name) {
  o.fx.push({ t: "sfx", name });
}

export function addCandy(s, o, n) {
  if (!n) return;
  s.candy = Math.max(0, s.candy + n);
  float(o, s.girl.node, `${n > 0 ? "+" : ""}${n} キャンディ`, n > 0 ? "#ffd166" : "#ff8fab");
  if (n > 0) sfx(o, "candy");
}

export function addSheep(s, o, n, why = "") {
  if (!n) return;
  s.sheep = Math.max(0, s.sheep + n);
  if (n > 0) {
    s.stats.sheepGained += n;
    s.stats.sheepMax = Math.max(s.stats.sheepMax, s.sheep);
    sfx(o, "baa");
  }
  float(o, s.girl.node, `${n > 0 ? "+" : ""}${n} 羊`, n > 0 ? "#fff6e0" : "#ff8fab");
  if (why) say(s, o, why, n > 0 ? "good" : "bad");
}

export function loseSheep(s, o, n, why = "") {
  const k = Math.min(n, s.sheep);
  if (k <= 0) return 0;
  addSheep(s, o, -k, why);
  return k;
}

export function addDepth(s, o, n) {
  if (!n) return;
  const before = s.depth;
  s.depth = Math.max(0, Math.min(100, s.depth + n));
  o.fx.push({ t: "depth", from: before, to: s.depth });
  if (n > 0 && before < 70 && s.depth >= 70) say(s, o, "まぶたが、とても重い……夢が深すぎる。", "bad");
}

export function addMat(s, o, key, n = 1) {
  s.mats[key] = Math.max(0, (s.mats[key] || 0) + n);
  if (n > 0) {
    float(o, s.girl.node, `+${n} ${MATERIALS[key].name}`, "#f4d6a0");
    o.fx.push({ t: "gain", icon: MATERIALS[key].icon });
    sfx(o, "pickup");
  }
}

function nextHour(t) {
  return (Math.floor(t / 60) + 1) * 60;
}

export function addItem(s, o, id) {
  const def = ITEMS[id];
  if (s.items.length >= MAX_ITEMS) {
    say(s, o, `袋がいっぱいで${def.name}を持てなかった。代わりにキャンディを1つ。`);
    addCandy(s, o, 1);
    return false;
  }
  const item = { id };
  if (def.magic) item.expires = s.time < MIDNIGHT ? MIDNIGHT : nextHour(s.time);
  s.items.push(item);
  o.fx.push({ t: "gain", icon: def.icon });
  sfx(o, "pickup");
  return true;
}

export function hasItem(s, id) {
  return s.items.some((it) => it.id === id);
}

export function takeItem(s, id) {
  const i = s.items.findIndex((it) => it.id === id);
  if (i >= 0) s.items.splice(i, 1);
  return i >= 0;
}

export function wolfName(w) {
  return WOLF_KINDS[w.kind].name;
}

/** 狼を巣に帰らせる */
export function wolfToDen(s, o, w, sleep = 2) {
  const den = s.board.den;
  const spots = [den, ...nodesWithin(s.board, den, 1, 1)].filter((id) => id !== s.girl.node);
  const to = spots.find((id) => !s.wolves.some((x) => x !== w && x.node === id)) ?? den;
  o.fx.push({ t: "poof", node: w.node });
  w.node = to;
  w.sleep = Math.max(w.sleep, sleep);
  o.fx.push({ t: "teleport", who: `wolf:${w.id}`, node: to });
}

export function chaseWolf(s, o, w, how = "犬") {
  s.stats.chased += 1;
  sfx(o, "bark");
  say(s, o, `${how}が${wolfName(w)}を巣まで追い返した。`, "good");
  wolfToDen(s, o, w, 2);
}

export function spawnLamb(s, o) {
  const occupied = new Set([s.girl.node, s.board.door, s.board.den, ...s.wolves.map((w) => w.node), ...s.lambs.map((l) => l.node)]);
  let cands = nodesWithin(s.board, s.girl.node, 3, 6).filter((id) => !occupied.has(id));
  if (!cands.length) cands = s.board.nodes.map((n) => n.id).filter((id) => !occupied.has(id));
  if (!cands.length) return null;
  const node = pick(s.rng, cands);
  const lamb = { id: s.nextId++, node };
  s.lambs.push(lamb);
  o.fx.push({ t: "spawn", who: `lamb:${lamb.id}`, node, from: s.girl.node });
  return lamb;
}

/** 星のかけらを、少し先のマスに置き直す */
export function relocateStar(s, o) {
  const b = s.board;
  const bad = new Set(["door", "den", "start", "shop", "witch"]);
  const ok = b.nodes.filter((n) => !bad.has(n.type) && n.id !== s.girl.node);
  let cands = ok.filter((n) => {
    const d = forwardDistance(b, s.girl.node, n.id);
    return d >= 4 && d <= 10;
  });
  if (!cands.length) cands = ok;
  s.star = pick(s.rng, cands).id;
  if (o) o.fx.push({ t: "star", node: s.star });
}

export function addTime(s, o, min) {
  s.time = Math.max(s.timeStart, s.time + min);
  o.fx.push({ t: "clock" });
}

export function nearestHostile(s, from) {
  const { dist } = bfs(s.board, from);
  let best = null;
  for (const w of s.wolves) {
    if (w.friend) continue;
    if (!best || dist[w.node] < dist[best.node]) best = w;
  }
  return best ? { wolf: best, dist: dist[best.node] } : null;
}

export { rand, int, pick, shuffle, chance };

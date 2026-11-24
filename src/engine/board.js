// すごろく盤面の手続き生成と経路探索。座標は 1600x900 の論理キャンバス。
import { rand, int, pick, shuffle, weighted } from "./rng.js";
import { SPACES } from "./data.js";

export const BOARD_W = 1600;
export const BOARD_H = 900;
const CX = 800;
const CY = 500;
const RX = 600;
const RY = 250;

function ellipsePoint(theta, wob) {
  const k = 1 + wob.a * Math.sin(3 * theta + wob.p1) + wob.b * Math.sin(5 * theta + wob.p2);
  return { x: CX + Math.cos(theta) * RX * k, y: CY + Math.sin(theta) * RY * k };
}

/** 楕円ループを弧長で等間隔サンプリング */
function sampleLoop(n, wob) {
  const dense = [];
  const M = 720;
  for (let i = 0; i <= M; i++) dense.push(ellipsePoint(Math.PI + (i / M) * Math.PI * 2, wob)); // 左端から時計回り
  const cum = [0];
  for (let i = 1; i < dense.length; i++) cum.push(cum[i - 1] + Math.hypot(dense[i].x - dense[i - 1].x, dense[i].y - dense[i - 1].y));
  const total = cum[cum.length - 1];
  const pts = [];
  let j = 0;
  for (let i = 0; i < n; i++) {
    const target = (i / n) * total;
    while (cum[j + 1] < target) j++;
    const t = (target - cum[j]) / (cum[j + 1] - cum[j] || 1);
    pts.push({ x: dense[j].x + (dense[j + 1].x - dense[j].x) * t, y: dense[j].y + (dense[j + 1].y - dense[j].y) * t });
  }
  return pts;
}

function angleOf(p) {
  return Math.atan2((p.y - CY) / RY, (p.x - CX) / RX);
}

function nearestIndex(nodes, theta) {
  let best = 0;
  let bd = Infinity;
  nodes.forEach((p, i) => {
    let d = Math.abs(angleOf(p) - theta);
    d = Math.min(d, Math.PI * 2 - d);
    if (d < bd) {
      bd = d;
      best = i;
    }
  });
  return best;
}

/**
 * 盤面生成
 * @param {object} rng
 * @param {object} floor FLOORS の要素
 * @returns {{nodes: Array, start: number, door: number, den: number}}
 */
export function generateBoard(rng, floor) {
  const n = floor.loop;
  const wob = { a: 0.05 + rand(rng) * 0.04, b: 0.02 + rand(rng) * 0.03, p1: rand(rng) * 6.28, p2: rand(rng) * 6.28 };
  const flip = rand(rng) < 0.5; // 上下反転でバリエーション
  const loopPts = sampleLoop(n, wob).map((p) => (flip ? { x: p.x, y: CY * 2 - p.y } : p));
  // flip すると進行方向が反時計回りになるが、ゲーム上は問題ない
  const nodes = loopPts.map((p, i) => ({ id: i, x: p.x, y: p.y, type: "clover", next: [(i + 1) % n], loop: true }));

  const ang = (t) => (flip ? -t : t);
  const start = nearestIndex(nodes, Math.PI);
  const door = nearestIndex(nodes, ang(Math.PI / 2 + (rand(rng) - 0.5) * 0.4));
  const den = nearestIndex(nodes, ang((rand(rng) - 0.5) * 0.3));

  // 近道（ショートカット）を2本
  const chords = [
    { from: ang(-1.0 - rand(rng) * 0.2), to: ang(1.0 + rand(rng) * 0.15) },
    { from: ang(Math.PI - 1.0 + rand(rng) * 0.15), to: ang(Math.PI + 1.0 + rand(rng) * 0.2) },
  ];
  for (const c of chords) {
    const a = nearestIndex(nodes.slice(0, n), c.from);
    const b = nearestIndex(nodes.slice(0, n), c.to);
    if (a === b || a === door || b === door) continue;
    const pa = nodes[a];
    const pb = nodes[b];
    const len = Math.hypot(pb.x - pa.x, pb.y - pa.y);
    const k = Math.max(2, Math.round(len / 95) - 1);
    // 中心側にふくらむ二次ベジェ
    const mx = (pa.x + pb.x) / 2;
    const my = (pa.y + pb.y) / 2;
    const ctrl = { x: mx + (CX - mx) * 0.45, y: my + (CY - my) * 0.2 };
    let prev = a;
    for (let i = 1; i <= k; i++) {
      const t = i / (k + 1);
      const x = (1 - t) * (1 - t) * pa.x + 2 * (1 - t) * t * ctrl.x + t * t * pb.x;
      const y = (1 - t) * (1 - t) * pa.y + 2 * (1 - t) * t * ctrl.y + t * t * pb.y;
      const id = nodes.length;
      nodes.push({ id, x, y, type: "clover", next: [], loop: false });
      nodes[prev].next.push(id);
      prev = id;
    }
    nodes[prev].next.push(b);
  }

  nodes[start].type = "start";
  nodes[door].type = "door";
  nodes[den].type = "den";

  // 特殊マス配置
  const reserved = new Set([start, door, den]);
  const forkOrJoin = new Set();
  nodes.forEach((nd) => {
    if (nd.next.length > 1) forkOrJoin.add(nd.id);
    nd.next.forEach((t) => {
      if (nodes.filter((m) => m.next.includes(t)).length > 1) forkOrJoin.add(t);
    });
  });
  const free = () => shuffle(rng, nodes.map((nd) => nd.id).filter((id) => !reserved.has(id) && !forkOrJoin.has(id)));
  const farFrom = (ids, from, min) => ids.filter((id) => forwardDistance({ nodes }, from, id) >= min);
  const place = (type, candidates) => {
    const id = candidates.find((c) => !reserved.has(c));
    if (id === undefined) return null;
    nodes[id].type = type;
    reserved.add(id);
    return id;
  };

  if (floor.witch) {
    // 扉の3〜6マス手前
    const before = nodes.map((nd) => nd.id).filter((id) => {
      const d = forwardDistance({ nodes }, id, door);
      return d >= 3 && d <= 6 && !reserved.has(id) && !forkOrJoin.has(id);
    });
    place("witch", shuffle(rng, before));
  }
  place("shop", farFrom(free(), start, 5));
  place("pen", farFrom(free(), start, 3));
  if (floor.loop >= 26) place("pen", farFrom(free(), start, 8));
  const builds = 2 + (floor.extraBuild || 0);
  for (let i = 0; i < builds; i++) place("build", farFrom(free(), start, 2));

  const weights = Object.fromEntries(Object.entries(SPACES).filter(([, v]) => v.weight).map(([k, v]) => [k, v.weight]));
  for (const nd of nodes) {
    if (reserved.has(nd.id)) continue;
    const dStart = forwardDistance({ nodes }, start, nd.id);
    let t = dStart <= 2 ? (rand(rng) < 0.5 ? "clover" : "event") : weighted(rng, weights);
    nd.type = t;
  }
  // 悪夢マスの連続を避ける
  for (const nd of nodes) {
    if (nd.type !== "red") continue;
    for (const t of nd.next) if (nodes[t].type === "red") nodes[t].type = "clover";
  }
  return { nodes, start, door, den, flip };
}

/** 無向隣接リスト（狼・犬の移動用） */
export function adjacency(board) {
  if (board._adj) return board._adj;
  const adj = board.nodes.map(() => new Set());
  board.nodes.forEach((nd) => nd.next.forEach((t) => {
    adj[nd.id].add(t);
    adj[t].add(nd.id);
  }));
  const out = adj.map((s) => [...s]);
  Object.defineProperty(board, "_adj", { value: out, enumerable: false });
  return out;
}

/** 無向 BFS。blocked のノードは通過不可（終点が blocked でも到達不可） */
export function bfs(board, from, blocked = new Set()) {
  const adj = adjacency(board);
  const dist = new Array(board.nodes.length).fill(Infinity);
  const prev = new Array(board.nodes.length).fill(-1);
  dist[from] = 0;
  const q = [from];
  while (q.length) {
    const u = q.shift();
    for (const v of adj[u]) {
      if (dist[v] !== Infinity || blocked.has(v)) continue;
      dist[v] = dist[u] + 1;
      prev[v] = u;
      q.push(v);
    }
  }
  return { dist, prev };
}

export function pathTo(board, from, to, blocked = new Set()) {
  const { dist, prev } = bfs(board, from, blocked);
  if (dist[to] === Infinity) return null;
  const path = [];
  for (let v = to; v !== from; v = prev[v]) path.unshift(v);
  return path;
}

export function undirectedDistance(board, a, b) {
  return bfs(board, a).dist[b];
}

/** 進行方向に沿った最短歩数 */
export function forwardDistance(board, from, to) {
  if (from === to) return 0;
  const dist = new Map([[from, 0]]);
  const q = [from];
  while (q.length) {
    const u = q.shift();
    for (const v of board.nodes[u].next) {
      if (dist.has(v)) continue;
      dist.set(v, dist.get(u) + 1);
      if (v === to) return dist.get(v);
      q.push(v);
    }
  }
  return Infinity;
}

export function nodesWithin(board, from, min, max) {
  const { dist } = bfs(board, from);
  return board.nodes.filter((nd) => dist[nd.id] >= min && dist[nd.id] <= max).map((nd) => nd.id);
}

export { pick, int };

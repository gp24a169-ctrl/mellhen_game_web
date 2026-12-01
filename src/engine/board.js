// すごろく盤面の手続き生成と経路探索。座標は 1600x900 の論理キャンバス。
import { rand, int, pick, shuffle, weighted } from "./rng.js";
import { SPACES, ROUTES, LANE_ROUTES } from "./data.js";

export const BOARD_W = 1600;
export const BOARD_H = 900;
const CX = 800;
const CY = 478;
const RX = 565;
const RY = 228;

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
    const TAU = Math.PI * 2;
    let d = (((angleOf(p) - theta) % TAU) + TAU) % TAU;
    d = Math.min(d, TAU - d);
    if (d < bd) {
      bd = d;
      best = i;
    }
  });
  return best;
}

const MIN_GAP = 58; // マス同士の最小間隔

/**
 * 盤面生成
 * ループ（いつもの道）に、内側の近道（chord）と外まわりの小道（lane）を足していく。
 * 分岐の端点は重ならないようにし、扉を飛ばす分岐は作らない。
 * @param {object} rng
 * @param {object} floor FLOORS の要素
 * @returns {{nodes: Array, start: number, door: number, den: number, flip: boolean}}
 */
export function generateBoard(rng, floor) {
  const n = floor.loop;
  const wob = { a: 0.05 + rand(rng) * 0.04, b: 0.02 + rand(rng) * 0.03, p1: rand(rng) * 6.28, p2: rand(rng) * 6.28 };
  const flip = rand(rng) < 0.5; // 上下反転でバリエーション（進行方向も逆になる）
  const loopPts = sampleLoop(n, wob).map((p) => (flip ? { x: p.x, y: CY * 2 - p.y } : p));
  const nodes = loopPts.map((p, i) => ({ id: i, x: p.x, y: p.y, type: "clover", next: [(i + 1) % n], loop: true, route: "loop" }));

  const ang = (t) => (flip ? -t : t);
  const loopNodes = nodes.slice(0, n);
  const idx = (theta) => nearestIndex(loopNodes, theta);
  const start = idx(Math.PI);
  const door = idx(ang(Math.PI / 2 + (rand(rng) - 0.5) * 0.4));
  const den = idx(ang((rand(rng) - 0.5) * 0.3));

  const ahead = (a, b) => (b - a + n) % n; // ループ上で a から b まで何歩
  const forkAt = new Set([door]); // 分岐の出発点に使ったループマス（合流はいくつ重なってもよい）

  /** 置こうとしている点がほかのマスと近すぎないか */
  const roomy = (pts) => pts.every((p, i) =>
    nodes.every((m) => Math.hypot(m.x - p.x, m.y - p.y) >= MIN_GAP) &&
    pts.every((q, j) => j === i || Math.hypot(q.x - p.x, q.y - p.y) >= MIN_GAP));

  /** ループ上の小数インデックス位置 */
  const loopAt = (f) => {
    const i0 = Math.floor(f);
    const t = f - i0;
    const p = nodes[((i0 % n) + n) % n];
    const q = nodes[(((i0 + 1) % n) + n) % n];
    return { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t };
  };

  /** a→b の分岐を作る。shape(a, b, steps) が中間点の配列を返す（null なら作らない） */
  const branch = (a0, b0, route, shape) => {
    for (const [da, db] of [[0, 0], [1, 0], [0, -1], [1, -1], [-1, 0], [0, 1]]) {
      let a = (a0 + da + n) % n;
      let b = (b0 + db + n) % n;
      if (ahead(a, b) > n / 2) [a, b] = [b, a]; // 進行方向にそろえる
      const steps = ahead(a, b);
      if (steps < 3 || forkAt.has(a) || b === door) continue;
      if (ahead(a, door) > 0 && ahead(a, door) <= steps) continue; // 扉を飛ばさない
      const pts = shape(a, b, steps);
      if (!pts || pts.length === 0 || !roomy(pts)) continue;
      let prev = a;
      for (const p of pts) {
        const id = nodes.length;
        nodes.push({ id, x: p.x, y: p.y, type: "clover", next: [], loop: false, route });
        nodes[prev].next.push(id);
        prev = id;
      }
      nodes[prev].next.push(b);
      forkAt.add(a);
      return true;
    }
    return false;
  };

  // 内側の近道：中心側にふくらむ二次ベジェ。ループより短い
  const chordShape = (a, b, steps) => {
    const pa = nodes[a];
    const pb = nodes[b];
    const len = Math.hypot(pb.x - pa.x, pb.y - pa.y);
    const k = Math.min(steps - 2, Math.max(2, Math.round(len / 95) - 1));
    const mx = (pa.x + pb.x) / 2;
    const my = (pa.y + pb.y) / 2;
    const ctrl = { x: mx + (CX - mx) * 0.45, y: my + (CY - my) * 0.2 };
    const pts = [];
    for (let i = 1; i <= k; i++) {
      const t = i / (k + 1);
      pts.push({
        x: (1 - t) * (1 - t) * pa.x + 2 * (1 - t) * t * ctrl.x + t * t * pb.x,
        y: (1 - t) * (1 - t) * pa.y + 2 * (1 - t) * t * ctrl.y + t * t * pb.y,
      });
    }
    return pts;
  };

  // 外まわりの小道：ループに沿って外側へふくらむ。ループと同じか少し長い
  const laneShape = (off, extra) => (a, b, steps) => {
    const k = steps - 1 + extra;
    const pts = [];
    for (let i = 1; i <= k; i++) {
      const t = i / (k + 1);
      const p = loopAt(a + t * steps);
      let nx = (p.x - CX) / (RX * RX);
      let ny = (p.y - CY) / (RY * RY);
      const l = Math.hypot(nx, ny) || 1;
      nx /= l;
      ny /= l;
      const d = off * Math.sqrt(Math.sin(Math.PI * t));
      const q = { x: p.x + nx * d, y: p.y + ny * d };
      if (q.x < 70 || q.x > BOARD_W - 70 || q.y < 125 || q.y > BOARD_H - 150) return null;
      pts.push(q);
    }
    return pts;
  };

  branch(idx(-1.0 - rand(rng) * 0.15), idx(1.0 + rand(rng) * 0.12), "chord", chordShape);
  branch(idx(Math.PI - 1.05 + rand(rng) * 0.12), idx(Math.PI + 1.05 + rand(rng) * 0.15), "chord", chordShape);

  // 外まわりの小道（画面上の位置で決める。上に扉がある盤面では上の小道は作られない）
  const lanes = [
    { from: Math.PI - 0.55, to: Math.PI + 0.5, off: 125 }, // 左
    { from: -0.6, to: 0.55, off: 125 }, // 右（狼の巣のあたり）
    { from: Math.PI * 1.5 - 0.45, to: Math.PI * 1.5 + 0.42, off: 78 }, // 上
  ];
  const themes = shuffle(rng, LANE_ROUTES);
  let ti = 0;
  for (const ln of shuffle(rng, lanes)) {
    const route = themes[ti % themes.length];
    const shape = laneShape(ln.off, ROUTES[route].extra || 0);
    if (branch(idx(ln.from + (rand(rng) - 0.5) * 0.1), idx(ln.to + (rand(rng) - 0.5) * 0.1), route, shape)) ti++;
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
  const onMain = (id) => nodes[id].route === "loop" || nodes[id].route === "chord";
  const free = () => shuffle(rng, nodes.map((nd) => nd.id).filter((id) => onMain(id) && !reserved.has(id) && !forkOrJoin.has(id)));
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
      return d >= 3 && d <= 6 && onMain(id) && !reserved.has(id) && !forkOrJoin.has(id);
    });
    place("witch", shuffle(rng, before));
  }
  place("shop", farFrom(free(), start, 5));
  place("pen", farFrom(free(), start, 3));
  if (floor.loop >= 26) place("pen", farFrom(free(), start, 8));
  const builds = 2 + (floor.extraBuild || 0);
  for (let i = 0; i < builds; i++) place("build", farFrom(free(), start, 2));

  // おくりもの：その小道のまんなか
  for (const key of new Set(nodes.map((nd) => nd.route))) {
    if (!ROUTES[key]?.gift) continue;
    const lane = nodes.filter((nd) => nd.route === key);
    const g = lane[Math.floor(lane.length / 2)];
    if (g) {
      g.type = "gift";
      reserved.add(g.id);
    }
  }

  const weights = Object.fromEntries(Object.entries(SPACES).filter(([, v]) => v.weight).map(([k, v]) => [k, v.weight]));
  for (const nd of nodes) {
    if (reserved.has(nd.id)) continue;
    const dStart = forwardDistance({ nodes }, start, nd.id);
    const theme = ROUTES[nd.route]?.weights;
    const t = theme ? weighted(rng, theme) : dStart <= 2 ? (rand(rng) < 0.5 ? "clover" : "event") : weighted(rng, weights);
    nd.type = t;
  }
  // 悪夢マスの連続を避ける
  for (const nd of nodes) {
    if (nd.type !== "red" || nd.route === "night") continue;
    for (const t of nd.next) if (nodes[t].type === "red" && nodes[t].route !== "night") nodes[t].type = "clover";
  }
  return { nodes, start, door, den, flip };
}

const routeKey = (nd) => nd.route || (nd.loop ? "loop" : "chord");

/**
 * 分かれ道で next の先がどんな道か。
 * 小道・近道ならループに戻るまで、いつもの道なら次の4マスを見る。
 */
export function routeInfo(board, to) {
  const key = routeKey(board.nodes[to]);
  const types = [];
  let id = to;
  for (let guard = 0; guard < 20; guard++) {
    const nd = board.nodes[id];
    if (key !== "loop" && routeKey(nd) !== key) break;
    types.push(nd.type);
    if (key === "loop" && types.length >= 4) break;
    if (nd.next.length !== 1) break;
    id = nd.next[0];
  }
  const r = ROUTES[key] || {};
  return { key, name: r.name || "道", hint: r.hint || "", len: types.length, types };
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

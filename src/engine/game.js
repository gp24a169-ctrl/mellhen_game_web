// ターン進行のルールエンジン（DOM 非依存・状態は JSON シリアライズ可能）
//
// 1ターンの流れ（UI 側 controller が順に呼ぶ）:
//   useItem*  →  roll  →  [fork 選択]  stepGirl × 出目  →  land  →  resolveFace  →  worldTick
// 各関数は {fx, asks} を返す。asks は UI に選ばせる「問い」（出来事・遭遇・店など）。
import {
  BEDROOM, FLOORS, DAYDREAM_FLOOR, WOLF_KINDS, ITEMS, SHOP_STOCK, MATERIALS, SHELTERS, CANDY_HOUSE_COST,
  MIDNIGHT, WAKE_TIME, MIN_PER_TURN, FLOOR_TARGET_TURNS, SPACES, GIFT_ITEMS,
} from "./data.js";
import { makeRng, rand, int, pick, chance, weighted, shuffle } from "./rng.js";
import { generateBoard, pathTo, bfs, nodesWithin, undirectedDistance, forwardDistance } from "./board.js";
import {
  newOut, say, float, sfx, addCandy, addSheep, loseSheep, addDepth, addMat, addItem, hasItem, takeItem,
  wolfToDen, chaseWolf, spawnLamb, relocateStar, addTime, nearestHostile, wolfName,
} from "./effects.js";
import { EVENTS, NIGHTMARES, MOON, eventById, befriendStep } from "./events.js";

export const DICE_FACES = ["sheep", "dog", "wolf", "wolf", "moon", "star"];
export const FACE_INFO = {
  sheep: { name: "羊", desc: "羊たちが動く（はぐれる／子守唄）" },
  dog: { name: "犬", desc: "牧羊犬が近くの狼を追い払いにいく" },
  wolf: { name: "狼", desc: "狼たちが勢いよく走る" },
  moon: { name: "月", desc: "月の出来事が起こる" },
  star: { name: "星", desc: "好きな目を選べる" },
};

/** 寝室での選択から難易度パラメータを作る */
export function computeMods(setup) {
  const m = { sheep: 0, baseSheep: 4, affinity: 0, dogSpeed: 0, candy: 0, wolves: 0, nightmare: false, depth: 0, chaos: false, hints: false, item: null, start: 22 * 60 + 30 };
  for (const [key, group] of Object.entries(BEDROOM)) {
    const opt = group.options.find((o) => o.id === setup[key]) || group.options[0];
    for (const [k, v] of Object.entries(opt.fx)) {
      if (typeof v === "number" && k !== "baseSheep" && k !== "start") m[k] = (m[k] || 0) + v;
      else m[k] = v;
    }
  }
  return m;
}

export function forecast(setup) {
  const m = computeMods(setup);
  let score = 0;
  score += (m.baseSheep + m.sheep - 6) * 0.6;
  score += m.affinity * 1.2 + m.dogSpeed + m.candy * 0.25;
  score -= m.wolves * 1.6 + (m.nightmare ? 5 : 0) + m.depth * 0.08;
  score -= (m.start - (22 * 60 + 30)) / 30;
  if (m.nightmare) return { id: "nightmare", name: "悪夢", text: "うつぶせの夜は、夢が赤く染まる。狼は速く、影から生まれる。" };
  if (score >= 1.5) return { id: "soft", name: "ふわふわ", text: "やさしい夢になりそう。羊がたくさん、狼はのんびり。" };
  if (score >= -1.5) return { id: "moon", name: "月明かり", text: "ふつうの夢。羊を守るには、少し工夫がいる。" };
  return { id: "storm", name: "あらもよう", text: "ざわざわした夢。羊が少なく、狼が多い。" };
}

export function createRun({ setup, seed = (Date.now() ^ (Math.random() * 1e9)) >>> 0, mode = "normal" }) {
  const mods = computeMods(setup);
  const daydream = mode === "daydream";
  const start = daydream ? 14 * 60 : mods.start;
  const s = {
    version: 1, seed, rng: makeRng(seed), mode, setup, mods,
    timeStart: start, time: start, wake: daydream ? 15 * 60 + 30 : WAKE_TIME,
    floorIdx: 0, floorTurn: 0, turn: 0,
    board: null, girl: { node: 0 }, dog: { node: 0 }, wolves: [], lambs: [], shelters: [],
    star: null, shards: 0, shardsNeed: 2,
    sheep: mods.baseSheep + mods.sheep, candy: 3 + mods.candy, mats: { straw: 0, wood: 0, brick: 0, sugar: 0 },
    items: [], depth: Math.max(0, mods.depth), mirror: 0, blessing: 0, candyHouse: false,
    goatJoined: false, penUsed: [], seenEvents: [], overtimeNoted: false,
    turnMods: {}, flags: {}, log: [], ending: null, nextId: 1,
    stats: { sacrificed: 0, befriended: 0, chased: 0, lambsLost: 0, lambsSaved: 0, sheepGained: 0, sheepMax: 0, shards: 0, events: 0, floors: 0 },
  };
  s.stats.sheepMax = s.sheep;
  if (mods.item) s.items.push({ id: mods.item });
  startFloor(s, 0);
  return s;
}

export function currentFloor(s) {
  return s.mode === "daydream" ? DAYDREAM_FLOOR : FLOORS[s.floorIdx];
}

export function startFloor(s, idx) {
  s.floorIdx = idx;
  const floor = currentFloor(s);
  const board = generateBoard(s.rng, floor);
  s.board = board;
  s.floorKey = floor.key;
  s.tint = floor.tint;
  s.girl.node = board.start;
  s.dog.node = board.start;
  s.lambs = [];
  s.shelters = [];
  s.penUsed = [];
  s.shards = 0;
  s.shardsNeed = floor.shards;
  s.floorTurn = 0;
  s.goatJoined = false;
  s.overtimeNoted = false;
  s.turnMods = {};
  s.wolves = [];
  const kinds = [];
  for (const [kind, n] of floor.wolves) for (let i = 0; i < n; i++) kinds.push(kind);
  if (!floor.daydream) {
    for (let i = 0; i < s.mods.wolves; i++) kinds.push("wolf");
    if (s.mods.nightmare) kinds.push("nightmare");
    if (s.mods.nightmare && idx >= 2) kinds.push("nightmare");
  }
  const spots = [board.den, ...nodesWithin(board, board.den, 1, 3)].filter((id) => id !== board.start && id !== board.door);
  kinds.forEach((kind, i) => {
    s.wolves.push({ id: s.nextId++, kind, node: spots[i % spots.length], aff: s.mods.affinity, friend: false, sleep: i === 0 ? 0 : 1 });
  });
  if (floor.white) {
    const near = nodesWithin(board, board.start, 4, 8);
    s.wolves.push({ id: s.nextId++, kind: "white", node: pick(s.rng, near), aff: 9, friend: true, sleep: 0 });
  }
  relocateStar(s, null);
  s.board.nodes.forEach((n) => { if (n.type === "witch" && s.candyHouse) n.built = true; });
}

// ------------------------------------------------------------------ アイテム

/** 出目を振る前に使えるアイテム */
export function canUseItem(s, id) {
  if (!hasItem(s, id)) return false;
  if (id === "pillow") return false; // 自動発動
  if (id === "bell") return s.lambs.length > 0;
  if (id === "whistle") return s.wolves.some((w) => !w.friend);
  if (id === "pumpkin") return s.star !== null;
  if (id === "milk" || id === "thermos") return s.depth > 0;
  if (["slipper", "crumbs", "moondrop", "lantern"].includes(id)) return !s.turnMods[id];
  return true;
}

export function useItem(s, id) {
  const o = newOut();
  if (!canUseItem(s, id)) return o;
  takeItem(s, id);
  const name = ITEMS[id].name;
  sfx(o, "use");
  switch (id) {
    case "whistle": {
      const h = nearestHostile(s, s.girl.node);
      if (h) {
        o.fx.push({ t: "move", who: "dog", path: pathTo(s.board, s.dog.node, h.wolf.node) || [h.wolf.node] });
        s.dog.node = h.wolf.node;
        chaseWolf(s, o, h.wolf, "犬笛を聞いた牧羊犬");
      }
      break;
    }
    case "slipper": s.turnMods.plus = (s.turnMods.plus || 0) + 3; s.turnMods.slipper = true; say(s, o, "ガラスの靴をはいた。足どりが軽い（出目 +3）。"); break;
    case "crumbs": s.turnMods.choose = true; s.turnMods.crumbs = true; say(s, o, "パンくずの道しるべ。好きな数だけ進める。"); break;
    case "moondrop": s.turnMods.twoDice = true; s.turnMods.moondrop = true; addDepth(s, o, 10); say(s, o, "ムーンドロップをなめた。ダイスが二つに見える。"); break;
    case "lantern": s.turnMods.lantern = true; s.turnMods.lanternUsed = true; say(s, o, "ランタンを灯した。狼たちは光をきらって近づけない。", "good"); break;
    case "milk": addDepth(s, o, -25); say(s, o, "ホットミルクを飲んだ。夢が少し浅くなった。", "good"); break;
    case "thermos": addDepth(s, o, -40); say(s, o, "魔法瓶のミルクはまだ温かい。夢がずっと浅くなった。", "good"); break;
    case "bell": {
      const n = s.lambs.length;
      s.lambs.forEach((l) => o.fx.push({ t: "move", who: `lamb:${l.id}`, path: pathTo(s.board, l.node, s.girl.node) || [s.girl.node], remove: true }));
      s.lambs = [];
      s.stats.lambsSaved += n;
      addSheep(s, o, n, `ひつじの鈴を鳴らすと、迷子の子羊が${n}匹帰ってきた。`);
      break;
    }
    case "pumpkin": {
      const path = shortestForward(s, s.girl.node, s.star);
      if (path) {
        o.fx.push({ t: "move", who: "girl", path, fast: true });
        s.girl.node = s.star;
        say(s, o, "かぼちゃの馬車が夜道を駆けぬけた！", "good");
        collectHere(s, o);
      }
      break;
    }
    default: break;
  }
  o.fx.push({ t: "hud" });
  return o;
}

function shortestForward(s, from, to) {
  const prev = new Map([[from, -1]]);
  const q = [from];
  while (q.length) {
    const u = q.shift();
    if (u === to) break;
    for (const v of s.board.nodes[u].next) if (!prev.has(v)) { prev.set(v, u); q.push(v); }
  }
  if (!prev.has(to)) return null;
  const path = [];
  for (let v = to; v !== from; v = prev.get(v)) path.unshift(v);
  return path;
}

// ------------------------------------------------------------------ ダイス・移動

export function roll(s, chosen = null) {
  const tm = s.turnMods;
  const dice = [];
  if (tm.choose && chosen) dice.push(chosen);
  else dice.push(1 + int(s.rng, 6));
  if (tm.twoDice) dice.push(1 + int(s.rng, 6));
  const num = dice.reduce((a, b) => a + b, 0) + (tm.plus || 0);
  let faces = DICE_FACES;
  if (s.mode === "daydream") faces = ["sheep", "dog", "moon", "moon", "sheep", "star"];
  const face = pick(s.rng, faces);
  s.lastRoll = { dice, num, face };
  return s.lastRoll;
}

export function nextOptions(s) {
  return s.board.nodes[s.girl.node].next;
}

/**
 * 通りがかったマスで寄り道できるか（店・建築地・お菓子の家の土台）。
 * 寄れるなら、そこで移動を止めて land してよい。
 * @returns {null | {kind: string, name: string, text: string}}
 */
export function stopOffer(s) {
  const nd = s.board.nodes[s.girl.node];
  if (nd.type === "shop" && shopItems(s).some((x) => x.ok))
    return { kind: "shop", name: SPACES.shop.name, text: "ヤギの行商人が手をふっている。\nここで止まって買い物をする？" };
  if (nd.type === "build" && buildOptions(s).some((x) => x.ok))
    return { kind: "build", name: SPACES.build.name, text: "素材がそろっている。\nここで止まって小屋を建てる？" };
  if (nd.type === "witch" && candyHouseStatus(s).ok)
    return { kind: "witch", name: SPACES.witch.name, text: "お菓子の家の材料がそろっている。\nここで止まって建てる？" };
  return null;
}

/** 1マス進む。通過時の拾得（星・子羊）を処理し、扉の前なら door を問う */
export function stepGirl(s, to) {
  const o = newOut();
  o.fx.push({ t: "move", who: "girl", path: [to] });
  s.girl.node = to;
  collectHere(s, o);
  const nd = s.board.nodes[to];
  if (nd.type === "door" && s.shards >= s.shardsNeed) o.asks.push({ kind: "door" });
  return o;
}

function collectHere(s, o) {
  const here = s.girl.node;
  if (s.star === here) {
    s.shards += 1;
    s.stats.shards += 1;
    sfx(o, "star");
    o.fx.push({ t: "burst", node: here, color: "#ffe08a" });
    say(s, o, `星のかけらを拾った！（${s.shards}/${s.shardsNeed}）`, "good");
    if (s.shards >= s.shardsNeed) {
      say(s, o, "星のかけらがそろった。夢の扉が開く。", "good");
      s.star = null;
      o.fx.push({ t: "star", node: null });
    } else {
      relocateStar(s, o);
    }
  }
  const lambs = s.lambs.filter((l) => l.node === here);
  if (lambs.length) {
    s.lambs = s.lambs.filter((l) => l.node !== here);
    lambs.forEach((l) => o.fx.push({ t: "despawn", who: `lamb:${l.id}` }));
    s.stats.lambsSaved += lambs.length;
    addSheep(s, o, lambs.length, `迷子の子羊を${lambs.length}匹つれもどした。`);
  }
}

/** 止まったマスの効果 */
export function land(s) {
  const o = newOut();
  const here = s.girl.node;
  const nd = s.board.nodes[here];
  // 狼がいるマスに止まった
  for (const w of s.wolves) {
    if (w.node === here && !w.friend && w.sleep <= 0) o.asks.push({ kind: "encounter", wolfId: w.id });
  }
  const floor = currentFloor(s);
  switch (nd.type) {
    case "clover": {
      const n = 2 + (chance(s.rng, 0.3) ? 1 : 0);
      addCandy(s, o, n);
      say(s, o, `クローバーの上でキャンディを${n}つ見つけた。`);
      break;
    }
    case "start": addCandy(s, o, 1); break;
    case "red": {
      const pool = NIGHTMARES.filter((e) => !e.cond || e.cond(s));
      const w = Object.fromEntries(pool.map((e) => [e.id, e.weight * (s.mods.nightmare && e.id !== "fall" ? 1.5 : 1)]));
      const pickId = weighted(s.rng, w);
      const ev = pool.find((e) => e.id === pickId);
      ev.run(s, o);
      addDepth(s, o, s.mods.nightmare ? 6 : 4);
      sfx(o, "nightmare");
      o.fx.push({ t: "shake" });
      say(s, o, `悪夢：${ev.title}`, "bad");
      o.asks.push({ kind: "notice", tone: "bad", title: ev.title, text: ev.text });
      break;
    }
    case "event": {
      const id = drawEvent(s);
      if (id) o.asks.push({ kind: "event", id });
      break;
    }
    case "mat": {
      const key = weighted(s.rng, floor.mats);
      const n = chance(s.rng, 0.3) ? 2 : 1;
      addMat(s, o, key, n);
      say(s, o, `${MATERIALS[key].name}を${n}つ拾った。`);
      break;
    }
    case "clock": {
      if (chance(s.rng, 0.5) && s.time - 10 >= s.timeStart) {
        addTime(s, o, -10);
        say(s, o, "時計うさぎが針を巻きもどした。（−10分）", "good");
      } else {
        addTime(s, o, 10);
        addCandy(s, o, 3);
        say(s, o, "時計の針がとんだ。（+10分）ポケットにキャンディ。");
      }
      sfx(o, "clock");
      break;
    }
    case "pen": {
      if (!s.penUsed.includes(here)) {
        s.penUsed.push(here);
        addSheep(s, o, 1, "囲いの中で待っていた羊が、群れに加わった。");
        o.fx.push({ t: "retype", node: here });
      } else say(s, o, "囲いはからっぽ。");
      break;
    }
    case "gift": {
      const id = pick(s.rng, GIFT_ITEMS);
      if (addItem(s, o, id)) say(s, o, `悪夢のすきまに、おくりものが眠っていた。${ITEMS[id].name}を手に入れた！`, "good");
      nd.type = "clover"; // 一度きり
      o.fx.push({ t: "retype", node: here });
      break;
    }
    case "shop": o.asks.push({ kind: "shop" }); break;
    case "build": o.asks.push({ kind: "build" }); break;
    case "witch": o.asks.push({ kind: "witch" }); break;
    case "den": addDepth(s, o, 5); say(s, o, "狼の巣のにおいがする……。", "bad"); break;
    case "door":
      if (s.shards < s.shardsNeed) say(s, o, `扉はかたく閉じている。（星のかけら ${s.shards}/${s.shardsNeed}）`);
      break;
    default: break;
  }
  o.fx.push({ t: "hud" });
  return o;
}

export function drawEvent(s) {
  const fid = s.mode === "daydream" ? 0 : currentFloor(s).id;
  let pool = EVENTS.filter((e) => e.floors.includes(fid) && (!e.cond || e.cond(s)));
  const fresh = pool.filter((e) => !s.seenEvents.includes(e.id));
  if (fresh.length) pool = fresh;
  if (!pool.length) return null;
  const id = weighted(s.rng, Object.fromEntries(pool.map((e) => [e.id, e.weight])));
  s.seenEvents.push(id);
  s.stats.events += 1;
  return id;
}

export function eventChoices(s, id) {
  const ev = eventById(id);
  return ev.choices.map((c, i) => ({ i, label: c.label, enabled: !c.req || c.req(s), reqText: c.reqText, hint: s.mods.hints ? c.hint : null }));
}

export function chooseEvent(s, id, i) {
  const o = newOut();
  const ev = eventById(id);
  const c = ev.choices[i];
  if (!c || (c.req && !c.req(s))) return { ...o, text: "" };
  const text = c.run(s, o);
  say(s, o, `${ev.title}：${c.label}`);
  o.fx.push({ t: "hud" });
  return { ...o, text };
}

// ------------------------------------------------------------------ 夢のダイス

export function resolveFace(s, face) {
  const o = newOut();
  switch (face) {
    case "sheep": {
      if (!s.goatJoined && s.sheep >= 5 && chance(s.rng, 0.55)) {
        s.sheep -= 1;
        const l = spawnLamb(s, o);
        if (!l) s.sheep += 1;
        else {
          sfx(o, "baa");
          say(s, o, "羊が一匹、ふらふらと群れからはぐれた！ 拾いにいこう。", "bad");
        }
      } else {
        addDepth(s, o, -6);
        say(s, o, "羊たちが小さく歌った。（夢の深さ −6）", "good");
      }
      break;
    }
    case "dog": dogChase(s, o, 5 + s.mods.dogSpeed * 2); break;
    case "wolf":
      s.turnMods.wolfDash = true;
      sfx(o, "howl");
      say(s, o, "狼たちが勢いづいた！", "bad");
      break;
    case "moon": {
      const ev = pick(s.rng, MOON);
      ev.run(s, o);
      sfx(o, "chime");
      say(s, o, `月：${ev.text}`);
      o.fx.push({ t: "banner", text: ev.title });
      break;
    }
    default: break;
  }
  o.fx.push({ t: "hud" });
  return o;
}

function dogChase(s, o, range) {
  const h = nearestHostile(s, s.dog.node);
  if (!h) {
    say(s, o, "牧羊犬は群れのまわりを一周した。");
    return;
  }
  const path = pathTo(s.board, s.dog.node, h.wolf.node);
  if (path && path.length <= range) {
    o.fx.push({ t: "move", who: "dog", path, fast: true });
    s.dog.node = h.wolf.node;
    chaseWolf(s, o, h.wolf, "牧羊犬");
  } else if (path) {
    const p = path.slice(0, range);
    o.fx.push({ t: "move", who: "dog", path: p, fast: true });
    s.dog.node = p[p.length - 1];
    sfx(o, "bark");
    say(s, o, "牧羊犬が狼を追って駆けだした。（とどかなかった）");
  }
}

// ------------------------------------------------------------------ 世界の進行

export function worldTick(s) {
  const o = newOut();
  const b = s.board;
  // 犬：少女のそばへ
  const dogSpeed = 2 + s.mods.dogSpeed;
  if (undirectedDistance(b, s.dog.node, s.girl.node) > 1) {
    const p = pathTo(b, s.dog.node, s.girl.node);
    if (p) {
      const steps = p.slice(0, Math.max(1, Math.min(dogSpeed, p.length - 1)));
      o.fx.push({ t: "move", who: "dog", path: steps });
      s.dog.node = steps[steps.length - 1];
    }
  }
  // 狼
  const bellHour = Math.floor((s.time + MIN_PER_TURN) / 60) > Math.floor(s.time / 60);
  for (const w of s.wolves) {
    if (w.friend) {
      friendlyWander(s, o, w);
      continue;
    }
    if (w.sleep > 0) {
      w.sleep -= 1;
      continue;
    }
    if (s.turnMods.fog) continue;
    const kind = WOLF_KINDS[w.kind];
    let steps = kind.speed + (s.turnMods.wolfDash ? 2 : 0) + (bellHour ? 1 : 0) + (s.mods.nightmare && w.kind === "wolf" ? 1 : 0);
    moveWolf(s, o, w, steps);
  }
  // 時間
  const before = s.time;
  s.time += MIN_PER_TURN;
  s.turn += 1;
  s.floorTurn += 1;
  o.fx.push({ t: "clock" });
  if (Math.floor(s.time / 60) > Math.floor(before / 60)) {
    sfx(o, "bell");
    const crossedMidnight = before < MIDNIGHT && s.time >= MIDNIGHT;
    o.fx.push({ t: "banner", text: crossedMidnight ? "真夜中の鐘" : `${Math.floor((s.time / 60) % 24)}時の鐘` });
    const expired = s.items.filter((it) => it.expires !== undefined && it.expires <= s.time);
    if (expired.length) {
      s.items = s.items.filter((it) => !expired.includes(it));
      say(s, o, `${crossedMidnight ? "12時の鐘。" : "鐘が鳴った。"}${expired.map((it) => ITEMS[it.id].name).join("と")}の魔法がとけて消えた。`, "bad");
      o.fx.push({ t: "glass" });
    } else if (crossedMidnight) say(s, o, "12時の鐘が鳴った。魔法の時間はおしまい。");
  }
  // 夢の深さ：長居すると沈んでいく
  if (s.floorTurn > FLOOR_TARGET_TURNS) {
    if (!s.overtimeNoted) {
      s.overtimeNoted = true;
      say(s, o, "この夢に長くいすぎた。少しずつ、夢が深くなっていく……", "bad");
    }
    addDepth(s, o, 3);
  }
  s.turnMods = {};
  checkEnd(s, o);
  o.fx.push({ t: "hud" });
  return o;
}

function friendlyWander(s, o, w) {
  // 友だちの狼は少女と少し距離をおいてついてくる
  const d = undirectedDistance(s.board, w.node, s.girl.node);
  if (d > 3) {
    const p = pathTo(s.board, w.node, s.girl.node);
    if (p) {
      const st = p.slice(0, Math.min(2, p.length - 2));
      if (st.length) {
        o.fx.push({ t: "move", who: `wolf:${w.id}`, path: st });
        w.node = st[st.length - 1];
      }
    }
  }
}

function moveWolf(s, o, w, steps) {
  const b = s.board;
  const blocked = new Set([s.dog.node]);
  if (s.turnMods.lantern) {
    blocked.add(s.girl.node);
    nodesWithin(b, s.girl.node, 1, 1).forEach((id) => blocked.add(id));
  }
  const targets = [];
  if (!blocked.has(s.girl.node)) targets.push({ node: s.girl.node, girl: true });
  s.lambs.forEach((l) => { if (!blocked.has(l.node)) targets.push({ node: l.node, lamb: l }); });
  const { dist } = bfs(b, w.node, new Set([...blocked].filter((x) => x !== w.node)));
  targets.sort((a, c) => dist[a.node] - dist[c.node] || (c.girl ? 1 : 0) - (a.girl ? 1 : 0));
  const tgt = targets.find((t) => dist[t.node] !== Infinity);
  if (!tgt) return;
  const path = pathTo(b, w.node, tgt.node, new Set([...blocked].filter((x) => x !== w.node && x !== tgt.node)));
  if (!path) return;
  const walked = [];
  for (const nid of path.slice(0, steps)) {
    walked.push(nid);
    w.node = nid;
    // 大きな狼は小屋を吹きとばす
    if (WOLF_KINDS[w.kind].blows) {
      const sh = s.shelters.find((x) => x.node === nid && !SHELTERS[x.kind].windproof);
      if (sh) {
        s.shelters = s.shelters.filter((x) => x !== sh);
        o.fx.push({ t: "move", who: `wolf:${w.id}`, path: walked.splice(0) });
        o.fx.push({ t: "blow", node: nid });
        sfx(o, "wind");
        say(s, o, `おおきなオオカミが${SHELTERS[sh.kind].name}を吹きとばした！`, "bad");
      }
    }
    const lamb = s.lambs.find((l) => l.node === nid);
    if (lamb) {
      s.lambs = s.lambs.filter((l) => l !== lamb);
      if (walked.length) o.fx.push({ t: "move", who: `wolf:${w.id}`, path: walked.splice(0) });
      o.fx.push({ t: "despawn", who: `lamb:${lamb.id}`, eaten: true });
      s.stats.lambsLost += 1;
      w.sleep = 1;
      sfx(o, "howl");
      say(s, o, `迷子の子羊が${wolfName(w)}につかまってしまった……`, "bad");
      return;
    }
    if (nid === s.girl.node) {
      if (walked.length) o.fx.push({ t: "move", who: `wolf:${w.id}`, path: walked.splice(0) });
      o.asks.push({ kind: "encounter", wolfId: w.id });
      return;
    }
  }
  if (walked.length) o.fx.push({ t: "move", who: `wolf:${w.id}`, path: walked });
}

// ------------------------------------------------------------------ 狼との遭遇

export function encounterOptions(s, wolfId) {
  const w = s.wolves.find((x) => x.id === wolfId);
  const k = WOLF_KINDS[w.kind];
  const opts = [];
  const dogD = undirectedDistance(s.board, s.dog.node, s.girl.node);
  const shelter = nearbyShelter(s);
  const white = s.wolves.find((x) => x.kind === "white" && x.friend && undirectedDistance(s.board, x.node, s.girl.node) <= 2);
  opts.push({ id: "offer", label: `キャンディをあげる（${k.appetite}）`, desc: `仲よし度 ${w.aff}/${k.befriend}。たまると友だちになる。`, enabled: s.candy >= k.appetite });
  if (s.blessing > 0 || white) opts.push({ id: "white", label: "白いオオカミにたのむ", desc: white ? "白いオオカミがそばにいる。" : `加護 ${s.blessing}回分`, enabled: true });
  opts.push({ id: "dog", label: "牧羊犬を呼ぶ", desc: dogD <= 2 ? "犬が近くにいる。巣まで追い返す。" : `犬が遠すぎる（${dogD}マス）`, enabled: dogD <= 2 });
  if (shelter) {
    const def = SHELTERS[shelter.kind];
    const blown = k.blows && !def.windproof;
    opts.push({ id: "shelter", label: `${def.name}に逃げこむ`, desc: blown ? "わらや木の小屋は吹きとばされる！" : `のこり耐久 ${shelter.hp}`, enabled: !blown });
  } else {
    opts.push({ id: "shelter", label: "小屋に逃げこむ", desc: "となりのマスに小屋がない", enabled: false });
  }
  if (hasItem(s, "pillow")) opts.push({ id: "pillow", label: "ふかふか枕で受けとめる", desc: "枕を1つ使う", enabled: true });
  const cost = Math.min(k.sheepCost, s.sheep);
  opts.push({ id: "sacrifice", label: `羊をさしだす（−${k.sheepCost}）`, desc: s.sheep ? "狼は満足して帰っていく。" : "さしだせる羊がいない", enabled: cost > 0 && k.sheepCost > 0 });
  opts.push({ id: "flee", label: "走って逃げる（運まかせ）", desc: dogD <= 2 ? "ダイス4以上で成功" : "ダイス5以上で成功。失敗すると……", enabled: true });
  return { wolf: w, kind: k, opts };
}

function nearbyShelter(s) {
  return s.shelters
    .filter((x) => x.hp > 0 && undirectedDistance(s.board, x.node, s.girl.node) <= 1)
    .sort((a, c) => c.hp - a.hp)[0];
}

export function resolveEncounter(s, wolfId, optId) {
  const o = newOut();
  const w = s.wolves.find((x) => x.id === wolfId);
  if (!w) return { ...o, text: "" };
  const k = WOLF_KINDS[w.kind];
  let text = "";
  switch (optId) {
    case "offer": {
      addCandy(s, o, -k.appetite);
      const made = befriendStep(s, o, w, 1);
      if (made) {
        text = `${k.name}はキャンディをかみしめて、しっぽをふった。友だちになった！`;
        say(s, o, `${k.name}と友だちになった。`, "good");
      } else {
        text = `${k.name}はキャンディをくわえて巣に帰っていった。（仲よし度 ${w.aff}/${k.befriend}）`;
        wolfToDen(s, o, w, 1);
      }
      break;
    }
    case "white": {
      const white = s.wolves.find((x) => x.kind === "white" && x.friend && undirectedDistance(s.board, x.node, s.girl.node) <= 2);
      if (!white) s.blessing -= 1;
      text = "白いオオカミがひと声ほえると、狼はしっぽを巻いて帰っていった。";
      sfx(o, "chime");
      wolfToDen(s, o, w, 2);
      break;
    }
    case "dog":
      o.fx.push({ t: "move", who: "dog", path: [w.node], fast: true });
      s.dog.node = w.node;
      chaseWolf(s, o, w, "牧羊犬");
      text = "牧羊犬がほえたてて、狼を巣まで追い返した！";
      break;
    case "shelter": {
      const sh = nearbyShelter(s);
      sh.hp -= 1;
      text = `${SHELTERS[sh.kind].name}に飛びこんで、扉をおさえた。${sh.hp > 0 ? `（のこり耐久 ${sh.hp}）` : "小屋はぼろぼろになってしまった。"}`;
      if (sh.hp <= 0) {
        s.shelters = s.shelters.filter((x) => x !== sh);
        o.fx.push({ t: "blow", node: sh.node });
      }
      w.sleep = 2;
      wolfToDen(s, o, w, 1);
      sfx(o, "door");
      break;
    }
    case "pillow":
      takeItem(s, "pillow");
      text = "ぼふっ。枕にかみついた狼は、羽まみれになって逃げていった。";
      wolfToDen(s, o, w, 1);
      break;
    case "sacrifice": {
      const n = loseSheep(s, o, k.sheepCost, `${k.name}に羊を${Math.min(k.sheepCost, s.sheep)}匹さしだした。`);
      s.stats.sacrificed += n;
      text = `羊の鳴き声が遠ざかっていく。${k.name}は満足して帰っていった。`;
      wolfToDen(s, o, w, 2);
      sfx(o, "howl");
      break;
    }
    case "flee": {
      const dogD = undirectedDistance(s.board, s.dog.node, s.girl.node);
      const r = 1 + int(s.rng, 6);
      const need = dogD <= 2 ? 4 : 5;
      o.fx.push({ t: "flee", roll: r, need });
      if (r >= need) {
        const away = nodesWithin(s.board, w.node, 2, 3).filter((id) => !s.wolves.some((x) => x.node === id && !x.friend));
        if (away.length) {
          const to = pick(s.rng, away);
          o.fx.push({ t: "move", who: "girl", path: pathTo(s.board, s.girl.node, to) || [to], fast: true });
          s.girl.node = to;
          collectHere(s, o);
        }
        w.sleep = 1;
        text = `ダイスは${r}。全力で走って、なんとか逃げきった！`;
      } else if (s.sheep > 0) {
        const n = loseSheep(s, o, k.sheepCost, "逃げきれなかった。羊がつかまってしまった……");
        s.stats.sacrificed += n;
        wolfToDen(s, o, w, 2);
        text = `ダイスは${r}。足がもつれて……羊が${n}匹つかまってしまった。`;
      } else {
        text = `ダイスは${r}。もう、守ってくれる羊はいない。`;
        endGame(s, o, "redmoon");
      }
      break;
    }
    default: break;
  }
  o.fx.push({ t: "hud" });
  return { ...o, text };
}

// ------------------------------------------------------------------ 店・建築

export function shopItems(s) {
  const floorId = currentFloor(s).id;
  const stock = SHOP_STOCK.filter((id) => !(ITEMS[id].magic && floorId > 2) || id === "thermos");
  const items = stock.map((id) => ({ type: "item", id, name: ITEMS[id].name, icon: ITEMS[id].icon, price: ITEMS[id].price, desc: ITEMS[id].desc, ok: s.candy >= ITEMS[id].price && s.items.length < 5 }));
  const mats = Object.entries(MATERIALS).map(([id, m]) => ({ type: "mat", id, name: m.name, icon: m.icon, price: m.price, desc: "家の素材", ok: s.candy >= m.price }));
  const sheepPrice = 6;
  return [...items, ...mats, { type: "sheep", id: "sheep", name: "羊", icon: null, sprite: "sheep", price: sheepPrice, desc: "ヤギの群れから一匹ゆずってもらう", ok: s.candy >= sheepPrice }];
}

export function buy(s, type, id) {
  const o = newOut();
  const it = shopItems(s).find((x) => x.type === type && x.id === id);
  if (!it || !it.ok) return o;
  addCandy(s, o, -it.price);
  if (type === "item") addItem(s, o, id);
  else if (type === "mat") addMat(s, o, id, 1);
  else addSheep(s, o, 1, "ヤギの行商から羊をゆずってもらった。");
  sfx(o, "buy");
  o.fx.push({ t: "hud" });
  return o;
}

export function buildOptions(s) {
  const here = s.girl.node;
  const existing = s.shelters.find((x) => x.node === here);
  return Object.entries(SHELTERS).map(([id, d]) => ({
    id, name: d.name, hp: d.hp, windproof: !!d.windproof, cost: d.cost,
    ok: Object.entries(d.cost).every(([m, n]) => s.mats[m] >= n) && (!existing || SHELTERS[existing.kind].hp < d.hp),
  }));
}

export function build(s, kind) {
  const o = newOut();
  const opt = buildOptions(s).find((x) => x.id === kind);
  if (!opt || !opt.ok) return o;
  for (const [m, n] of Object.entries(opt.cost)) s.mats[m] -= n;
  s.shelters = s.shelters.filter((x) => x.node !== s.girl.node);
  s.shelters.push({ node: s.girl.node, kind, hp: opt.hp });
  o.fx.push({ t: "build", node: s.girl.node, kind });
  sfx(o, "build");
  say(s, o, `${opt.name}を建てた。となりのマスにいれば逃げこめる。`, "good");
  o.fx.push({ t: "hud" });
  return o;
}

export function candyHouseStatus(s) {
  return { cost: CANDY_HOUSE_COST, built: s.candyHouse, ok: !s.candyHouse && Object.entries(CANDY_HOUSE_COST).every(([m, n]) => s.mats[m] >= n) };
}

export function buildCandyHouse(s) {
  const o = newOut();
  const st = candyHouseStatus(s);
  if (!st.ok) return o;
  for (const [m, n] of Object.entries(CANDY_HOUSE_COST)) s.mats[m] -= n;
  s.candyHouse = true;
  s.board.nodes[s.girl.node].built = true;
  s.shelters.push({ node: s.girl.node, kind: "brick", hp: 99, candy: true });
  o.fx.push({ t: "build", node: s.girl.node, kind: "candy" });
  sfx(o, "fanfare");
  say(s, o, "お菓子の家が完成した！ 魔女は目を丸くしている。", "good");
  o.fx.push({ t: "hud" });
  return o;
}

// ------------------------------------------------------------------ 扉・エンディング

export function enterDoor(s) {
  const o = newOut();
  s.stats.floors += 1;
  const floor = currentFloor(s);
  sfx(o, "door");
  if (floor.final) {
    endGame(s, o, finalEnding(s));
    return o;
  }
  // 階層移動：はぐれた子羊は置いていかれる
  if (s.lambs.length) {
    s.stats.lambsLost += s.lambs.length;
    say(s, o, `迷子の子羊${s.lambs.length}匹を、この夢に置いてきてしまった。`, "bad");
  }
  o.fx.push({ t: "floorClear", from: s.floorIdx });
  startFloor(s, s.floorIdx + 1);
  say(s, o, `${currentFloor(s).name}にたどり着いた。`, "good");
  return o;
}

export function finalEnding(s) {
  if (s.mode === "daydream") return "daydream";
  if (s.mirror >= 3) return "swapped";
  if (s.mods.chaos && s.depth >= 50) return "chaos";
  if (s.sheep <= 0) return "lost";
  const friends = s.wolves.filter((w) => w.friend && w.kind !== "white").length;
  if (s.stats.befriended >= 4 && s.stats.sacrificed === 0) return "tea";
  if (s.candyHouse) return "candy";
  void friends;
  return "dawn";
}

function endGame(s, o, id) {
  if (s.ending) return;
  s.ending = id;
  o.fx.push({ t: "ending", id });
}

export function checkEnd(s, o) {
  if (s.ending) return s.ending;
  if (s.depth >= 100) endGame(s, o, "captured");
  else if (s.time >= s.wake) endGame(s, o, s.mode === "daydream" ? "daydream" : "morning");
  return s.ending;
}

// ------------------------------------------------------------------ セーブ

export function serialize(s) {
  return JSON.stringify(s);
}
export function deserialize(json) {
  return JSON.parse(json);
}

export { forwardDistance, undirectedDistance, nodesWithin };

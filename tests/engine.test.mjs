// node --test tests/
import test from "node:test";
import assert from "node:assert/strict";
import * as G from "../src/engine/game.js";
import { FLOORS } from "../src/engine/data.js";
import { generateBoard, forwardDistance, bfs } from "../src/engine/board.js";
import { makeRng } from "../src/engine/rng.js";
import { EVENTS } from "../src/engine/events.js";

const SETUPS = [
  { hug: "sheep", pose: "back", before: "milk", count: "7" },
  { hug: "wolf", pose: "side", before: "book", count: "4" },
  { hug: "dog", pose: "prone", before: "phone", count: "10" },
];

test("boards are connected, door reachable forward, nodes well spaced", () => {
  for (let seed = 1; seed < 200; seed++) {
    for (const f of FLOORS) {
      const b = generateBoard(makeRng(seed * 31 + f.id), f);
      const { dist } = bfs(b, b.start);
      assert.ok(dist.every((d) => d !== Infinity), "undirected connected");
      assert.ok(forwardDistance(b, b.start, b.door) < Infinity, "door reachable");
      // ループなので扉からも始点に戻れる（行き止まりがない）
      b.nodes.forEach((n) => assert.ok(n.next.length >= 1, "no dead end"));
      for (let i = 0; i < b.nodes.length; i++)
        for (let j = i + 1; j < b.nodes.length; j++) {
          const d = Math.hypot(b.nodes[i].x - b.nodes[j].x, b.nodes[i].y - b.nodes[j].y);
          assert.ok(d > 50, `nodes too close (${d.toFixed(1)}) seed ${seed} floor ${f.id}`);
        }
      assert.equal(b.nodes.filter((n) => n.type === "shop").length, 1);
      if (f.witch) assert.equal(b.nodes.filter((n) => n.type === "witch").length, 1);
    }
  }
});

test("every event choice runs without throwing", () => {
  for (const ev of EVENTS) {
    ev.choices.forEach((c, i) => {
      const s = G.createRun({ setup: SETUPS[2], seed: 7 });
      s.candy = 20; s.sheep = 8; s.mats = { straw: 5, wood: 5, brick: 5, sugar: 5 };
      const r = G.chooseEvent(s, ev.id, i);
      assert.equal(typeof r.text, "string", `${ev.id}#${i}`);
    });
  }
});

test("state survives JSON round trip", () => {
  const s = G.createRun({ setup: SETUPS[0], seed: 42 });
  const t = G.deserialize(G.serialize(s));
  G.roll(t);
  assert.ok(G.nextOptions(t).length >= 1);
});

/** ランダム寄りのボット。UI と同じ順で関数を呼ぶ */
function playBot(seed, setup, policy = "greedy", mode = "normal") {
  const s = G.createRun({ setup, seed, mode });
  let guard = 0;
  const handle = (asks) => {
    for (const a of asks) {
      if (s.ending) return;
      if (a.kind === "event") {
        const cs = G.eventChoices(s, a.id).filter((c) => c.enabled);
        G.chooseEvent(s, a.id, cs[(seed + guard) % cs.length].i);
      } else if (a.kind === "encounter") {
        const w = s.wolves.find((x) => x.id === a.wolfId);
        if (!w || w.friend || w.node !== s.girl.node) continue;
        const { opts } = G.encounterOptions(s, a.wolfId);
        const pref = policy === "kind" ? ["offer", "white", "dog", "shelter", "pillow", "flee", "sacrifice"] : ["white", "dog", "shelter", "pillow", "offer", "sacrifice", "flee"];
        const o = pref.map((id) => opts.find((x) => x.id === id && x.enabled)).find(Boolean);
        G.resolveEncounter(s, a.wolfId, o.id);
      } else if (a.kind === "shop") {
        const it = G.shopItems(s).filter((x) => x.ok);
        if (it.length) G.buy(s, it[0].type, it[0].id);
      } else if (a.kind === "build") {
        const b = G.buildOptions(s).filter((x) => x.ok).pop();
        if (b) G.build(s, b.id);
      } else if (a.kind === "witch") {
        if (G.candyHouseStatus(s).ok) G.buildCandyHouse(s);
      }
    }
  };
  while (!s.ending && guard++ < 400) {
    for (const it of [...s.items]) if (G.canUseItem(s, it.id) && it.id !== "pumpkin") G.useItem(s, it.id);
    const r = G.roll(s, 4);
    let entered = false;
    for (let i = 0; i < r.num && !s.ending; i++) {
      const opts = G.nextOptions(s);
      const o = G.stepGirl(s, opts[(seed + i) % opts.length]);
      if (o.asks.some((a) => a.kind === "door")) {
        G.enterDoor(s);
        entered = true;
        break;
      }
    }
    if (s.ending) break;
    if (!entered) handle(G.land(s).asks);
    if (s.ending) break;
    const face = r.face === "star" ? "dog" : r.face;
    handle(G.resolveFace(s, face).asks);
    if (s.ending) break;
    handle(G.worldTick(s).asks);
    JSON.stringify(s); // シリアライズ可能であること
  }
  assert.ok(s.ending, `game must end (seed ${seed})`);
  return s;
}

test("bot plays full games to an ending", () => {
  const tally = {};
  let floors = 0;
  const N = 300;
  for (let seed = 1; seed <= N; seed++) {
    const setup = SETUPS[seed % SETUPS.length];
    const s = playBot(seed, setup, seed % 2 ? "kind" : "greedy");
    tally[s.ending] = (tally[s.ending] || 0) + 1;
    floors += s.stats.floors;
  }
  console.log("endings:", tally, "avg floors cleared:", (floors / N).toFixed(2));
  assert.ok(Object.keys(tally).length >= 4);
});

test("daydream mode ends in daydream", () => {
  for (let seed = 1; seed < 30; seed++) {
    const s = playBot(seed, SETUPS[0], "kind", "daydream");
    assert.equal(s.ending, "daydream");
  }
});

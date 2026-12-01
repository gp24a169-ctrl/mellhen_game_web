// 盤面・コマ・演出の Canvas 描画
import { IMG, FACES_RIGHT } from "./assets.js";
import { SPACES, WOLF_KINDS, SHELTERS, ROUTES } from "../engine/data.js";
import { routeInfo } from "../engine/board.js";

/** 辺の道の種類（ループどうしならいつもの道、片方が分岐ならその分岐） */
const edgeRoute = (a, d) => {
  const key = (n) => n.route || (n.loop ? "loop" : "chord");
  const ka = key(a);
  return ROUTES[ka !== "loop" ? ka : key(d)] || ROUTES.loop;
};

const W = 1600;
const H = 900;
const SIZE = { mel: 150, dog: 86, wolf: 104, wolf_nightmare: 110, wolf_big: 132, wolf_white: 112, lamb: 66, sheep: 58, mirror_mel: 140, goat: 96, witch: 128 };

const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
const lerp = (a, b, t) => a + (b - a) * t;

export function createRenderer(canvas) {
  const ctx = canvas.getContext("2d");
  let k = 1; // 論理px→実px
  let state = null;
  let staticLayer = null;
  let staticDirty = true;
  const ents = new Map();
  const flock = [];
  const parts = [];
  let shakeT = 0;
  let flash = 0; // 画面の白み（0..1）。急な点滅にならないようゆっくり上下させる
  let flashTarget = 0;
  let nextThunder = 18; // 次の遠雷までの秒数
  const reduceMotion = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  let forkCands = null;
  let forkResolve = null;
  let hoverNode = null;
  let time = 0;
  let boardRef = null;
  let last = performance.now();
  const api = { onHover: null, onClickNode: null };

  // ---------------------------------------------------------------- サイズ
  function resize(scale) {
    k = Math.min(2.5, scale * (window.devicePixelRatio || 1));
    canvas.width = Math.round(W * k);
    canvas.height = Math.round(H * k);
    staticDirty = true;
  }

  function nodePos(id) {
    const n = state.board.nodes[id];
    return { x: n.x, y: n.y };
  }

  // ---------------------------------------------------------------- 静的レイヤ（背景・道・マス）
  function buildStatic() {
    staticLayer = staticLayer || document.createElement("canvas");
    staticLayer.width = canvas.width;
    staticLayer.height = canvas.height;
    const c = staticLayer.getContext("2d");
    c.setTransform(k, 0, 0, k, 0, 0);
    const floorKey = state.floorKey;
    const bg = IMG.bg[floorKey];
    if (bg) {
      const s = Math.max(W / bg.width, H / bg.height);
      if (state.mods?.nightmare) c.filter = "saturate(0.55) brightness(0.62) hue-rotate(-18deg) contrast(1.1)";
      if (state.mode === "daydream") c.filter = "brightness(1.08) saturate(1.1) sepia(0.15)";
      c.drawImage(bg, (W - bg.width * s) / 2, (H - bg.height * s) / 2, bg.width * s, bg.height * s);
      c.filter = "none";
    } else {
      const g = c.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, "#c9b8ef");
      g.addColorStop(1, "#f7d6e6");
      c.fillStyle = g;
      c.fillRect(0, 0, W, H);
    }
    c.fillStyle = state.tint || "rgba(0,0,0,0)";
    c.fillRect(0, 0, W, H);
    if (state.mods?.nightmare) {
      c.fillStyle = "rgba(60,0,35,0.3)";
      c.fillRect(0, 0, W, H);
    }
    const b = state.board;
    // 道
    const edges = [];
    b.nodes.forEach((n) => n.next.forEach((t) => edges.push([n, b.nodes[t]])));
    c.lineCap = "round";
    for (const [a, d] of edges) {
      c.strokeStyle = "rgba(70,30,80,0.22)";
      c.lineWidth = 30;
      line(c, a.x, a.y + 5, d.x, d.y + 5);
    }
    for (const [a, d] of edges) {
      c.strokeStyle = edgeRoute(a, d).fill;
      c.lineWidth = 24;
      line(c, a.x, a.y, d.x, d.y);
    }
    c.setLineDash([3, 12]);
    for (const [a, d] of edges) {
      c.strokeStyle = edgeRoute(a, d).color;
      c.lineWidth = 5;
      line(c, a.x, a.y, d.x, d.y);
    }
    c.setLineDash([]);
    // 進行方向の矢印
    for (const [a, d] of edges) {
      const mx = (a.x + d.x) / 2;
      const my = (a.y + d.y) / 2;
      const ang = Math.atan2(d.y - a.y, d.x - a.x);
      c.save();
      c.translate(mx, my);
      c.rotate(ang);
      c.fillStyle = "rgba(217,112,154,0.85)";
      c.beginPath();
      c.moveTo(7, 0);
      c.lineTo(-5, -6);
      c.lineTo(-2, 0);
      c.lineTo(-5, 6);
      c.closePath();
      c.fill();
      c.restore();
    }
    // マス
    for (const n of b.nodes) drawNode(c, n);
    staticDirty = false;
  }

  function line(c, x1, y1, x2, y2) {
    c.beginPath();
    c.moveTo(x1, y1);
    c.lineTo(x2, y2);
    c.stroke();
  }

  function drawNode(c, n) {
    const sp = SPACES[n.type] || SPACES.clover;
    const big = n.type === "door";
    const r = big ? 36 : 28;
    c.save();
    c.shadowColor = "rgba(60,20,70,0.35)";
    c.shadowBlur = 8;
    c.shadowOffsetY = 4;
    c.fillStyle = "#fff";
    c.beginPath();
    c.arc(n.x, n.y, r + 4, 0, Math.PI * 2);
    c.fill();
    c.restore();
    const g = c.createRadialGradient(n.x - r * 0.3, n.y - r * 0.4, 2, n.x, n.y, r);
    g.addColorStop(0, "#fff");
    g.addColorStop(1, sp.color);
    c.fillStyle = g;
    c.beginPath();
    c.arc(n.x, n.y, r, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = sp.ring;
    c.lineWidth = 3;
    c.stroke();
    nodeIcon(c, n, r);
  }

  function icon(c, name, x, y, s) {
    const im = IMG.icons[name];
    if (im) {
      const sc = s / Math.max(im.width, im.height);
      c.drawImage(im, x - (im.width * sc) / 2, y - (im.height * sc) / 2, im.width * sc, im.height * sc);
      return true;
    }
    return false;
  }

  function nodeIcon(c, n, r) {
    const { x, y } = n;
    switch (n.type) {
      case "clover": {
        c.fillStyle = "#5fb38a";
        for (let i = 0; i < 3; i++) {
          const a = -Math.PI / 2 + (i * Math.PI * 2) / 3;
          c.beginPath();
          c.arc(x + Math.cos(a) * 7, y - 2 + Math.sin(a) * 7, 7, 0, Math.PI * 2);
          c.fill();
        }
        c.strokeStyle = "#4b9271";
        c.lineWidth = 2.5;
        line(c, x, y + 2, x + 4, y + 13);
        break;
      }
      case "red": {
        c.fillStyle = "#8a3a64";
        c.beginPath();
        c.arc(x, y, 13, 0, Math.PI * 2);
        c.fill();
        c.fillStyle = SPACES.red.color;
        c.beginPath();
        c.arc(x + 6, y - 4, 11, 0, Math.PI * 2);
        c.fill();
        c.fillStyle = "#e0405f";
        c.beginPath();
        c.arc(x - 5, y + 3, 2.5, 0, Math.PI * 2);
        c.fill();
        break;
      }
      case "event":
        c.fillStyle = "#8a6fd6";
        c.font = "900 30px 'Hiragino Maru Gothic ProN', 'Yu Gothic UI', sans-serif";
        c.textAlign = "center";
        c.textBaseline = "middle";
        c.fillText("?", x, y + 1);
        break;
      case "mat":
        if (!icon(c, "wood", x, y, 40)) dot(c, x, y, "#d39c4e");
        break;
      case "clock":
        c.strokeStyle = "#5b7fbf";
        c.lineWidth = 2.5;
        c.fillStyle = "#fff";
        c.beginPath();
        c.arc(x, y, 15, 0, Math.PI * 2);
        c.fill();
        c.stroke();
        line(c, x, y, x, y - 10);
        line(c, x, y, x + 7, y + 3);
        break;
      case "pen":
        if (!icon(c, "bell", x, y, 38)) dot(c, x, y, "#c9a56a");
        break;
      case "shop":
        icon(c, "candy", x, y, 42);
        break;
      case "build":
        if (!icon(c, "brick", x, y, 40)) dot(c, x, y, "#9c7b55");
        break;
      case "witch":
        icon(c, "sugar", x, y, 40);
        break;
      case "den":
        c.fillStyle = "#5d4a78";
        c.beginPath();
        c.ellipse(x, y + 5, 8, 7, 0, 0, Math.PI * 2);
        c.fill();
        for (const [dx, dy] of [[-10, -6], [-4, -12], [4, -12], [10, -6]]) {
          c.beginPath();
          c.ellipse(x + dx, y + dy, 3.6, 4.4, 0, 0, Math.PI * 2);
          c.fill();
        }
        break;
      case "gift": {
        // リボンつきの箱
        c.fillStyle = "#f7a8c4";
        c.fillRect(x - 12, y - 6, 24, 18);
        c.fillStyle = "#f28bb0";
        c.fillRect(x - 14, y - 11, 28, 7);
        c.fillStyle = "#fff6c8";
        c.fillRect(x - 3, y - 11, 6, 23);
        c.strokeStyle = "#e0a43a";
        c.lineWidth = 3;
        c.beginPath();
        c.ellipse(x - 6, y - 15, 6, 4, -0.5, 0, Math.PI * 2);
        c.ellipse(x + 6, y - 15, 6, 4, 0.5, 0, Math.PI * 2);
        c.stroke();
        break;
      }
      case "start":
        c.fillStyle = "#e9b949";
        c.beginPath();
        c.arc(x, y, 13, 0, Math.PI * 2);
        c.fill();
        c.fillStyle = SPACES.start.color;
        c.beginPath();
        c.arc(x + 6, y - 4, 11, 0, Math.PI * 2);
        c.fill();
        break;
      default:
        break;
    }
  }

  function dot(c, x, y, col) {
    c.fillStyle = col;
    c.beginPath();
    c.arc(x, y, 9, 0, Math.PI * 2);
    c.fill();
  }

  // ---------------------------------------------------------------- エンティティ
  function spriteFor(key) {
    if (key === "girl") return "mel";
    if (key === "dog") return "dog";
    if (key === "mirror") return "mirror_mel";
    if (key.startsWith("lamb:")) return "lamb";
    if (key.startsWith("wolf:")) {
      const w = state.wolves.find((x) => `wolf:${x.id}` === key);
      return w ? WOLF_KINDS[w.kind].sprite : "wolf";
    }
    return "sheep";
  }

  function desired() {
    const list = [{ key: "girl", node: state.girl.node }, { key: "dog", node: state.dog.node }];
    state.wolves.forEach((w) => list.push({ key: `wolf:${w.id}`, node: w.node, wolf: w }));
    state.lambs.forEach((l) => list.push({ key: `lamb:${l.id}`, node: l.node }));
    return list;
  }

  const SLOT = { girl: [0, 0], dog: [-58, 18], wolf: [60, 6], lamb: [-30, -30] };
  function slotOffset(key, node, list) {
    const same = list.filter((e) => e.node === node);
    if (same.length <= 1) return key.startsWith("wolf") && node === state.board.den ? [0, 0] : [0, 0];
    const kind = key.split(":")[0];
    const base = SLOT[kind] || [0, 0];
    const idx = same.filter((e) => e.key.startsWith(kind)).findIndex((e) => e.key === key);
    return [base[0] + (kind === "wolf" ? idx * 30 : 0), base[1] - (kind === "wolf" ? idx * 14 : 0)];
  }

  function syncEntities() {
    const list = desired();
    const keys = new Set(list.map((e) => e.key));
    for (const e of list) {
      let ent = ents.get(e.key);
      const p = nodePos(e.node);
      const [ox, oy] = slotOffset(e.key, e.node, list);
      if (!ent) {
        ent = { key: e.key, x: p.x + ox, y: p.y + oy, facing: 1, scale: 0, alpha: 1, held: false, phase: Math.random() * 6, tween: null };
        ents.set(e.key, ent);
      }
      ent.sprite = spriteFor(e.key);
      ent.wolf = e.wolf;
      ent.node = e.node;
      ent.dying = false;
      if (!ent.held && !ent.tween) {
        const tx = p.x + ox;
        const ty = p.y + oy;
        if (Math.abs(tx - ent.x) > 0.5) ent.facing = tx > ent.x ? 1 : -1;
        ent.x = lerp(ent.x, tx, 0.18);
        ent.y = lerp(ent.y, ty, 0.18);
      }
    }
    for (const [key, ent] of ents) {
      if (key === "mirror") continue;
      if (!keys.has(key)) ent.dying = true;
    }
    // 鏡のわたし
    if (state.mirror >= 2) {
      const g = ents.get("girl");
      let m = ents.get("mirror");
      if (!m) {
        m = { key: "mirror", sprite: "mirror_mel", x: g.x - 120, y: g.y, facing: 1, scale: 0, alpha: 0.5, phase: 1 };
        ents.set("mirror", m);
      }
      m.x = lerp(m.x, g.x - 95 * g.facing, 0.03);
      m.y = lerp(m.y, g.y - 20, 0.03);
      m.facing = g.facing;
      m.alpha = 0.32 + Math.sin(time * 3) * 0.1 + (Math.random() < 0.02 ? 0.3 : 0);
    } else ents.delete("mirror");
  }

  function updateEntities(dt) {
    for (const [key, ent] of ents) {
      if (ent.dying) {
        ent.scale -= dt * 4;
        if (ent.scale <= 0) ents.delete(key);
        continue;
      }
      ent.scale = Math.min(1, ent.scale + dt * 4);
      if (ent.tween) {
        const tw = ent.tween;
        tw.t += dt * 1000;
        const u = Math.min(1, tw.t / tw.dur);
        const e = ease(u);
        ent.x = lerp(tw.fx, tw.tx, e);
        ent.y = lerp(tw.fy, tw.ty, e) - Math.sin(u * Math.PI) * tw.arc;
        if (u >= 1) {
          ent.tween = null;
          tw.done();
        }
      }
    }
  }

  function tweenTo(ent, tx, ty, dur, arc) {
    return new Promise((done) => {
      if (Math.abs(tx - ent.x) > 1) ent.facing = tx > ent.x ? 1 : -1;
      ent.tween = { fx: ent.x, fy: ent.y, tx, ty, dur, arc, t: 0, done };
    });
  }

  function ensureEnt(key) {
    let ent = ents.get(key);
    if (!ent) {
      syncEntities();
      ent = ents.get(key);
    }
    return ent;
  }

  // ---------------------------------------------------------------- 羊の群れ
  function updateFlock() {
    const g = ents.get("girl");
    if (!g) return;
    const want = Math.min(state.sheep, 12);
    while (flock.length < want) flock.push({ x: g.x + (Math.random() - 0.5) * 40, y: g.y + 10, s: 0, phase: Math.random() * 6, facing: 1, leaving: false });
    let alive = flock.filter((f) => !f.leaving).length;
    for (let i = flock.length - 1; i >= 0 && alive > want; i--) {
      if (!flock[i].leaving) {
        flock[i].leaving = true;
        flock[i].vx = (Math.random() < 0.5 ? -1 : 1) * 3;
        alive--;
        burst(flock[i].x, flock[i].y - 20, "#ffc1d6", 8);
      }
    }
    let i = 0;
    for (const f of flock) {
      if (f.leaving) {
        f.x += f.vx;
        f.y -= 0.6;
        f.s -= 0.03;
        continue;
      }
      const row = Math.floor(i / 4);
      const col = i % 4;
      const behind = -g.facing;
      const tx = g.x + behind * (46 + row * 36) + (col - 1.5) * 30 + Math.sin(i * 2.3) * 6;
      const ty = g.y + 16 + (col % 2) * 12 - row * 6;
      if (Math.abs(tx - f.x) > 2) f.facing = tx > f.x ? 1 : -1;
      const lagged = 0.06 + 0.07 / (1 + i * 0.25);
      f.x = lerp(f.x, tx, lagged);
      f.y = lerp(f.y, ty, lagged);
      f.s = Math.min(1, f.s + 0.06);
      i++;
    }
    for (let j = flock.length - 1; j >= 0; j--) if (flock[j].leaving && flock[j].s <= 0) flock.splice(j, 1);
  }

  // ---------------------------------------------------------------- パーティクル
  function burst(x, y, color, n = 14) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 1 + Math.random() * 3.5;
      parts.push({ kind: "spark", x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 1, life: 0, max: 0.7 + Math.random() * 0.5, color, size: 3 + Math.random() * 4 });
    }
  }

  function ambient(dt) {
    const fk = state.floorKey;
    const nm = state.mods?.nightmare;
    const rate = fk === "floor5" ? 0 : 6;
    if (Math.random() < rate * dt) {
      parts.push({ kind: "mote", x: Math.random() * W, y: H * (0.2 + Math.random() * 0.8), vx: (Math.random() - 0.5) * 0.3, vy: -0.2 - Math.random() * 0.3, life: 0, max: 4 + Math.random() * 4, color: nm ? "#ff6b8b" : fk === "floor4" ? "#ffd1ea" : fk === "floor2" ? "#dfe9ff" : "#fff3b0", size: 2 + Math.random() * 2.5 });
    }
    if (fk === "floor5") {
      for (let i = 0; i < 5; i++) parts.push({ kind: "rain", x: Math.random() * (W + 300), y: -20, vx: -5, vy: 22 + Math.random() * 8, life: 0, max: 1.2, color: "rgba(200,210,255,0.35)" });
      // 遠雷：20〜40秒に一度、ほんのり明るくなるだけ（点滅させない）
      nextThunder -= dt;
      if (nextThunder <= 0) {
        nextThunder = 20 + Math.random() * 20;
        if (!reduceMotion) flashTarget = 1;
      }
    }
  }

  function updateParts(dt) {
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      p.life += dt;
      if (p.life >= p.max) {
        parts.splice(i, 1);
        continue;
      }
      p.x += p.vx;
      p.y += p.vy;
      if (p.kind === "spark") {
        p.vy += 0.08;
        p.vx *= 0.97;
      }
      if (p.kind === "float") p.vy *= 0.96;
      if (p.kind === "heart") p.vy *= 0.98;
      if (p.kind === "smoke") {
        p.size += 0.6;
        p.vx *= 0.95;
        p.vy *= 0.95;
      }
    }
  }

  function drawParts(c, layer) {
    for (const p of parts) {
      if ((p.kind === "float" || p.kind === "heart") !== (layer === "top")) continue;
      const a = 1 - p.life / p.max;
      c.globalAlpha = Math.max(0, p.kind === "mote" ? Math.sin((p.life / p.max) * Math.PI) * 0.9 : a);
      if (p.kind === "rain") {
        c.strokeStyle = p.color;
        c.lineWidth = 1.5;
        line(c, p.x, p.y, p.x - 4, p.y + 18);
      } else if (p.kind === "float") {
        c.font = "800 24px 'Hiragino Maru Gothic ProN','Yu Gothic UI',sans-serif";
        c.textAlign = "center";
        c.lineWidth = 5;
        c.strokeStyle = "rgba(80,40,90,0.75)";
        c.strokeText(p.text, p.x, p.y);
        c.fillStyle = p.color;
        c.fillText(p.text, p.x, p.y);
      } else if (p.kind === "heart") {
        heart(c, p.x, p.y, p.size, p.color);
      } else if (p.kind === "smoke") {
        c.fillStyle = p.color;
        c.beginPath();
        c.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        c.fill();
      } else {
        c.fillStyle = p.color;
        c.shadowColor = p.color;
        c.shadowBlur = 8;
        star4(c, p.x, p.y, p.size);
        c.shadowBlur = 0;
      }
    }
    c.globalAlpha = 1;
  }

  function star4(c, x, y, s) {
    c.beginPath();
    c.moveTo(x, y - s);
    c.quadraticCurveTo(x, y, x + s, y);
    c.quadraticCurveTo(x, y, x, y + s);
    c.quadraticCurveTo(x, y, x - s, y);
    c.quadraticCurveTo(x, y, x, y - s);
    c.fill();
  }

  function heart(c, x, y, s, col) {
    c.fillStyle = col;
    c.beginPath();
    c.moveTo(x, y + s * 0.9);
    c.bezierCurveTo(x - s * 1.4, y - s * 0.2, x - s * 0.6, y - s * 1.3, x, y - s * 0.4);
    c.bezierCurveTo(x + s * 0.6, y - s * 1.3, x + s * 1.4, y - s * 0.2, x, y + s * 0.9);
    c.fill();
  }

  // ---------------------------------------------------------------- 描画
  function drawSprite(c, name, x, y, h, facing, alpha = 1, scale = 1, bob = 0) {
    const im = IMG.sprites[name];
    c.save();
    c.globalAlpha = alpha;
    // 影
    c.fillStyle = "rgba(50,20,60,0.25)";
    c.beginPath();
    c.ellipse(x, y, h * 0.28 * scale, h * 0.07 * scale, 0, 0, Math.PI * 2);
    c.fill();
    if (im) {
      const hh = h * scale;
      const ww = (im.width / im.height) * hh;
      const flip = (FACES_RIGHT[name] ? 1 : -1) * facing < 0;
      c.translate(x, y - bob);
      if (flip) c.scale(-1, 1);
      // 影 → シール風の白いふちどり の順に2回描く
      c.shadowColor = "rgba(70,30,90,0.4)";
      c.shadowBlur = 12;
      c.shadowOffsetY = 4;
      c.drawImage(im, -ww / 2, -hh, ww, hh);
      c.shadowColor = "rgba(255,255,255,0.95)";
      c.shadowBlur = 5;
      c.shadowOffsetY = 0;
      c.drawImage(im, -ww / 2, -hh, ww, hh);
    } else {
      c.fillStyle = name.startsWith("wolf") ? "#8a7f99" : name === "mel" ? "#f7a8c4" : "#fff";
      c.beginPath();
      c.arc(x, y - h * 0.4 * scale - bob, h * 0.3 * scale, 0, Math.PI * 2);
      c.fill();
    }
    c.restore();
  }

  function drawStar(c) {
    if (state.star == null) return;
    const p = nodePos(state.star);
    const y = p.y - 46 + Math.sin(time * 2.4) * 6;
    const g = c.createRadialGradient(p.x, y, 2, p.x, y, 46);
    g.addColorStop(0, "rgba(255,240,170,0.9)");
    g.addColorStop(1, "rgba(255,240,170,0)");
    c.fillStyle = g;
    c.beginPath();
    c.arc(p.x, y, 46, 0, Math.PI * 2);
    c.fill();
    c.save();
    c.translate(p.x, y);
    c.rotate(Math.sin(time * 1.3) * 0.15);
    if (!icon(c, "star", 0, 0, 52)) {
      c.fillStyle = "#ffd76a";
      star4(c, 0, 0, 20);
    }
    c.restore();
    if (Math.random() < 0.15) parts.push({ kind: "spark", x: p.x + (Math.random() - 0.5) * 40, y: y + (Math.random() - 0.5) * 30, vx: 0, vy: -0.4, life: 0, max: 0.8, color: "#fff2a8", size: 3 });
  }

  function drawDoor(c) {
    const b = state.board;
    const d = b.nodes[b.door];
    const open = state.shards >= state.shardsNeed;
    const x = d.x;
    const y = d.y - 30;
    if (open) {
      const g = c.createRadialGradient(x, y, 5, x, y, 110 + Math.sin(time * 2) * 10);
      g.addColorStop(0, "rgba(255,240,250,0.95)");
      g.addColorStop(0.4, "rgba(255,190,225,0.45)");
      g.addColorStop(1, "rgba(255,190,225,0)");
      c.fillStyle = g;
      c.beginPath();
      c.arc(x, y, 120, 0, Math.PI * 2);
      c.fill();
    }
    // 扉の形
    c.save();
    c.shadowColor = "rgba(60,20,70,0.4)";
    c.shadowBlur = 10;
    const gw = 52;
    const gh = 78;
    const grad = c.createLinearGradient(x, y - gh / 2, x, y + gh / 2);
    grad.addColorStop(0, open ? "#fff7d6" : "#c9b4e8");
    grad.addColorStop(1, open ? "#ffc4e0" : "#8f73c2");
    c.fillStyle = grad;
    c.beginPath();
    c.moveTo(x - gw / 2, y + gh / 2);
    c.lineTo(x - gw / 2, y - gh / 2 + gw / 2);
    c.arc(x, y - gh / 2 + gw / 2, gw / 2, Math.PI, 0);
    c.lineTo(x + gw / 2, y + gh / 2);
    c.closePath();
    c.fill();
    c.restore();
    c.strokeStyle = "#fff";
    c.lineWidth = 4;
    c.stroke();
    c.fillStyle = open ? "#e9a3c7" : "#5e4691";
    c.beginPath();
    c.arc(x + 12, y + 10, 4, 0, Math.PI * 2);
    c.fill();
    // かけら表示
    c.font = "800 18px 'Hiragino Maru Gothic ProN','Yu Gothic UI',sans-serif";
    c.textAlign = "center";
    c.lineWidth = 5;
    c.strokeStyle = "rgba(70,30,90,0.8)";
    const label = open ? "ひらいた" : `★ ${state.shards}/${state.shardsNeed}`;
    c.strokeText(label, x, y - gh / 2 - 10);
    c.fillStyle = open ? "#fff2a8" : "#fff";
    c.fillText(label, x, y - gh / 2 - 10);
    if (open && Math.random() < 0.3) parts.push({ kind: "spark", x: x + (Math.random() - 0.5) * 60, y: y + (Math.random() - 0.5) * 80, vx: 0, vy: -0.6, life: 0, max: 1, color: "#ffe0f0", size: 3 });
  }

  function drawShelters(c) {
    for (const sh of state.shelters) {
      const p = nodePos(sh.node);
      const x = p.x;
      const y = p.y - 6;
      if (sh.candy) {
        candyHouse(c, x, y - 4, 1.25);
        continue;
      }
      const roof = { straw: "#e8c66a", wood: "#a5774c", brick: "#c2594f" }[sh.kind];
      const wall = { straw: "#f3dc94", wood: "#c99a6c", brick: "#e08d7f" }[sh.kind];
      c.save();
      c.shadowColor = "rgba(60,20,70,0.35)";
      c.shadowBlur = 6;
      c.fillStyle = wall;
      c.fillRect(x - 20, y - 24, 40, 26);
      c.fillStyle = roof;
      c.beginPath();
      c.moveTo(x - 28, y - 22);
      c.lineTo(x, y - 46);
      c.lineTo(x + 28, y - 22);
      c.closePath();
      c.fill();
      c.restore();
      c.fillStyle = "#6b4a3a";
      c.fillRect(x - 6, y - 14, 12, 16);
      for (let i = 0; i < SHELTERS[sh.kind].hp; i++) heart(c, x - (SHELTERS[sh.kind].hp - 1) * 7 + i * 14, y - 56, 5, i < sh.hp ? "#ff7fa8" : "rgba(255,255,255,0.6)");
    }
    const b = state.board;
    const wn = b.nodes.find((n) => n.type === "witch");
    if (wn) {
      if (wn.built) candyHouse(c, wn.x, wn.y - 10, 1.25);
      else drawSprite(c, "witch", wn.x + 44, wn.y + 6, SIZE.witch, -1, 1, 1, Math.sin(time * 1.5) * 2);
    }
    const shop = b.nodes.find((n) => n.type === "shop");
    if (shop) drawSprite(c, "goat", shop.x + 40, shop.y + 4, SIZE.goat, -1, 1, 1, Math.sin(time * 1.8 + 1) * 2);
  }

  function candyHouse(c, x, y, s) {
    c.save();
    c.translate(x, y);
    c.scale(s, s);
    c.shadowColor = "rgba(60,20,70,0.35)";
    c.shadowBlur = 6;
    c.fillStyle = "#c98a5a";
    c.fillRect(-24, -30, 48, 32);
    c.fillStyle = "#ff9ec4";
    c.beginPath();
    c.moveTo(-32, -28);
    c.lineTo(0, -58);
    c.lineTo(32, -28);
    c.closePath();
    c.fill();
    c.shadowBlur = 0;
    c.strokeStyle = "#fff";
    c.lineWidth = 3;
    c.beginPath();
    for (let i = 0; i <= 8; i++) c.lineTo(-30 + i * 7.5, -28 + (i % 2 ? 5 : 0));
    c.stroke();
    c.fillStyle = "#7a4a33";
    c.fillRect(-7, -16, 14, 18);
    ["#9fe0c4", "#ffd76a", "#b9a3f0"].forEach((col, i) => {
      c.fillStyle = col;
      c.beginPath();
      c.arc(-16 + i * 16, -40 + (i === 1 ? -6 : 0), 4, 0, Math.PI * 2);
      c.fill();
    });
    c.restore();
  }

  function drawEntities(c) {
    const items = [];
    for (const ent of ents.values()) items.push({ y: ent.y, draw: () => drawEnt(c, ent) });
    flock.forEach((f, i) => items.push({ y: f.y, draw: () => drawSprite(c, "sheep", f.x, f.y, SIZE.sheep, f.facing, Math.max(0, f.s), Math.max(0.01, f.s), Math.abs(Math.sin(time * 5 + f.phase)) * 2.5) }));
    items.sort((a, b) => a.y - b.y).forEach((it) => it.draw());
    // 群れの数
    const g = ents.get("girl");
    if (g && state.sheep > 12) {
      bubble(c, g.x - 60 * g.facing, g.y - 40, `×${state.sheep}`);
    }
  }

  function bubble(c, x, y, text) {
    c.font = "800 18px 'Hiragino Maru Gothic ProN','Yu Gothic UI',sans-serif";
    const w = c.measureText(text).width + 16;
    c.fillStyle = "rgba(255,255,255,0.92)";
    roundRect(c, x - w / 2, y - 14, w, 26, 13);
    c.fill();
    c.fillStyle = "#5b4362";
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(text, x, y);
    c.textBaseline = "alphabetic";
  }

  function roundRect(c, x, y, w, h, r) {
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r);
    c.closePath();
  }

  function drawEnt(c, ent) {
    const h = SIZE[ent.sprite] || 80;
    const bob = Math.abs(Math.sin(time * (ent.key === "girl" ? 2.2 : 3) + ent.phase)) * (ent.key.startsWith("lamb") ? 5 : 2.5);
    const w = ent.wolf;
    let alpha = ent.alpha ?? 1;
    if (w && w.sleep > 0 && !w.friend) alpha = 0.75;
    if (ent.key === "girl") {
      const g = c.createRadialGradient(ent.x, ent.y, 4, ent.x, ent.y, 46);
      g.addColorStop(0, "rgba(255,190,225,0.7)");
      g.addColorStop(1, "rgba(255,190,225,0)");
      c.fillStyle = g;
      c.beginPath();
      c.ellipse(ent.x, ent.y, 52, 20, 0, 0, Math.PI * 2);
      c.fill();
    }
    if (w && w.kind === "nightmare") {
      c.fillStyle = "rgba(120,20,70,0.25)";
      c.beginPath();
      c.ellipse(ent.x, ent.y - 30, 56, 40, 0, 0, Math.PI * 2);
      c.fill();
    }
    drawSprite(c, ent.sprite, ent.x, ent.y, h, ent.facing, alpha, Math.max(0.01, ent.scale), bob);
    if (w) {
      const kd = WOLF_KINDS[w.kind];
      if (w.friend) heart(c, ent.x, ent.y - h - 8 + Math.sin(time * 3) * 3, 8, "#ff8fb8");
      else {
        if (w.sleep > 0) {
          c.font = "800 20px sans-serif";
          c.fillStyle = "#fff";
          c.textAlign = "center";
          c.fillText("z", ent.x + 18, ent.y - h + 4 - ((time * 12) % 12));
          c.fillText("Z", ent.x + 30, ent.y - h - 12 - ((time * 12) % 12));
        }
        for (let i = 0; i < kd.befriend; i++) heart(c, ent.x - (kd.befriend - 1) * 8 + i * 16, ent.y - h - 4, 5.5, i < w.aff ? "#ff8fb8" : "rgba(255,255,255,0.75)");
      }
    }
    if (ent.key.startsWith("lamb")) {
      c.font = "900 22px sans-serif";
      c.fillStyle = "#ff6f9b";
      c.textAlign = "center";
      c.fillText("!", ent.x + 16, ent.y - h - 2 + Math.sin(time * 6) * 3);
    }
  }

  function drawFork(c) {
    if (!forkCands) return;
    const placed = [];
    forkCands.forEach((id, i) => {
      const p = nodePos(id);
      const pulse = 1 + Math.sin(time * 6) * 0.12;
      const info = routeInfo(state.board, id);
      const col = ROUTES[info.key]?.color || "#ff8fb8";
      c.strokeStyle = hoverNode === id ? "#ffffff" : col.replace(/[\d.]+\)$/, "1)");
      c.lineWidth = 6;
      c.beginPath();
      c.arc(p.x, p.y, 40 * pulse, 0, Math.PI * 2);
      c.stroke();
      const label = info.key === "loop" ? `${i + 1} ${info.name}` : `${i + 1} ${info.name}・${info.len}マス`;
      // ラベルはメルから見てマスの向こう側に出す（分かれた道どうしで離れる）
      const from = nodePos(state.girl.node);
      let dx = p.x - from.x;
      let dy = p.y - from.y;
      const l = Math.hypot(dx, dy) || 1;
      dx /= l;
      dy /= l;
      let x = p.x + dx * 78;
      let y = p.y + dy * 60 - 8;
      if (placed.some((q) => Math.abs(q.x - x) < 170 && Math.abs(q.y - y) < 30)) y += dy >= 0 ? 34 : -34;
      x = Math.max(110, Math.min(W - 110, x));
      y = Math.max(24, Math.min(H - 24, y));
      placed.push({ x, y });
      bubble(c, x, y, label);
    });
  }

  function drawOverlay(c) {
    // ビネット
    const v = c.createRadialGradient(W / 2, H / 2, H * 0.45, W / 2, H / 2, H * 1.0);
    v.addColorStop(0, "rgba(0,0,0,0)");
    v.addColorStop(1, state.mods?.nightmare ? `rgba(60,0,25,${0.8 + Math.sin(time * 1.2) * 0.08})` : "rgba(40,15,60,0.45)");
    c.fillStyle = v;
    c.fillRect(0, 0, W, H);
    // 深さ：画面がぼんやり紫に
    if (state.depth > 40) {
      c.fillStyle = `rgba(120,80,200,${((state.depth - 40) / 60) * 0.22 * (0.8 + Math.sin(time * 1.5) * 0.2)})`;
      c.fillRect(0, 0, W, H);
    }
    if (state.mods?.nightmare) drawEyes(c);
    if (flash > 0) {
      c.fillStyle = `rgba(230,235,255,${flash * 0.16})`;
      c.fillRect(0, 0, W, H);
    }
  }

  const eyes = [];
  function drawEyes(c) {
    if (eyes.length < 5 && Math.random() < 0.01) {
      const side = Math.random() < 0.5;
      eyes.push({ x: side ? 30 + Math.random() * 160 : W - 30 - Math.random() * 160, y: 150 + Math.random() * 700, t: 0, life: 2.5 + Math.random() * 3 });
    }
    for (let i = eyes.length - 1; i >= 0; i--) {
      const e = eyes[i];
      e.t += 1 / 60;
      if (e.t > e.life) {
        eyes.splice(i, 1);
        continue;
      }
      const blink = Math.sin((e.t / e.life) * Math.PI) * (Math.sin(e.t * 9) > -0.9 ? 1 : 0.1);
      c.fillStyle = `rgba(255,40,70,${0.85 * blink})`;
      c.shadowColor = "rgba(255,0,60,0.9)";
      c.shadowBlur = 12;
      for (const dx of [-9, 9]) {
        c.beginPath();
        c.ellipse(e.x + dx, e.y, 5, 2.6, 0, 0, Math.PI * 2);
        c.fill();
      }
      c.shadowBlur = 0;
    }
  }

  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    time += dt;
    // 0.4秒かけて明るくなり、1.5秒かけて戻る
    if (flashTarget > 0) {
      flash = Math.min(flashTarget, flash + dt * 2.5);
      if (flash >= flashTarget) flashTarget = 0;
    } else flash = Math.max(0, flash - dt * 0.7);
    if (state && state.board) {
      if (state.board !== boardRef) {
        boardRef = state.board;
        staticDirty = true;
        ents.clear();
        flock.length = 0;
        parts.length = 0;
      }
      if (staticDirty) buildStatic();
      syncEntities();
      updateEntities(dt);
      updateFlock();
      ambient(dt);
      updateParts(dt);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      let sx = 0;
      let sy = 0;
      if (shakeT > 0) {
        shakeT -= dt;
        sx = (Math.random() - 0.5) * 14 * k;
        sy = (Math.random() - 0.5) * 10 * k;
      }
      ctx.drawImage(staticLayer, sx, sy);
      ctx.setTransform(k, 0, 0, k, sx, sy);
      if (hoverNode != null && !forkCands) {
        const p = nodePos(hoverNode);
        ctx.strokeStyle = "rgba(255,255,255,0.9)";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 36, 0, Math.PI * 2);
        ctx.stroke();
      }
      drawDoor(ctx);
      drawShelters(ctx);
      drawParts(ctx, "under");
      drawStar(ctx);
      drawEntities(ctx);
      drawFork(ctx);
      drawParts(ctx, "top");
      drawOverlay(ctx);
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  // ---------------------------------------------------------------- 入力
  function toLogical(ev) {
    const r = canvas.getBoundingClientRect();
    return { x: ((ev.clientX - r.left) / r.width) * W, y: ((ev.clientY - r.top) / r.height) * H };
  }
  function nodeAt(p) {
    if (!state?.board) return null;
    let best = null;
    let bd = 40;
    for (const n of state.board.nodes) {
      const d = Math.hypot(n.x - p.x, n.y - p.y);
      if (d < bd) {
        bd = d;
        best = n.id;
      }
    }
    return best;
  }
  function entAt(p) {
    let best = null;
    for (const ent of ents.values()) {
      const h = SIZE[ent.sprite] || 80;
      if (Math.abs(p.x - ent.x) < h * 0.35 && p.y < ent.y + 6 && p.y > ent.y - h) if (!best || ent.y > best.y) best = ent;
    }
    return best;
  }
  canvas.addEventListener("mousemove", (ev) => {
    const p = toLogical(ev);
    hoverNode = nodeAt(p);
    const ent = entAt(p);
    canvas.style.cursor = forkCands && forkCands.includes(hoverNode) ? "pointer" : "default";
    api.onHover?.({ node: hoverNode, ent: ent ? { key: ent.key, wolf: ent.wolf } : null }, ev);
  });
  canvas.addEventListener("mouseleave", () => {
    hoverNode = null;
    api.onHover?.(null);
  });
  canvas.addEventListener("click", (ev) => {
    const id = nodeAt(toLogical(ev));
    if (forkCands && forkCands.includes(id)) chooseFork(id);
  });
  function chooseFork(id) {
    const r = forkResolve;
    forkCands = null;
    forkResolve = null;
    r?.(id);
  }

  // ---------------------------------------------------------------- 公開 API
  Object.assign(api, {
    resize,
    setState(s) {
      state = s;
      boardRef = null;
    },
    refreshBoard() {
      staticDirty = true;
    },
    hold(key) {
      const e = ensureEnt(key);
      if (e) e.held = true;
    },
    releaseAll() {
      for (const e of ents.values()) e.held = false;
    },
    async move(key, path, fast = false, onStep = null) {
      const ent = ensureEnt(key);
      if (!ent) return;
      ent.held = true;
      for (const id of path) {
        const p = nodePos(id);
        const off = key.startsWith("wolf") && id === state.girl.node && key !== "girl" ? 40 : 0;
        onStep?.(id);
        await tweenTo(ent, p.x + off, p.y, fast ? 120 : key === "girl" ? 260 : 200, fast ? 10 : 22);
      }
      ent.held = false;
    },
    teleport(key, node) {
      const ent = ensureEnt(key);
      if (!ent) return;
      const p = nodePos(node);
      smoke(ent.x, ent.y - 30);
      ent.x = p.x;
      ent.y = p.y;
      ent.scale = 0;
      ent.held = false;
    },
    spawnAt(key, node, from) {
      const p = nodePos(node);
      const f = from != null ? nodePos(from) : p;
      const ent = { key, sprite: spriteFor(key), x: f.x, y: f.y, facing: 1, scale: 0.2, alpha: 1, held: true, phase: Math.random() * 6 };
      ents.set(key, ent);
      return tweenTo(ent, p.x, p.y, 520, 80).then(() => { ent.held = false; });
    },
    despawn(key, eaten) {
      const ent = ents.get(key);
      if (!ent) return;
      if (eaten) smoke(ent.x, ent.y - 20, "rgba(120,60,90,0.5)");
      else burst(ent.x, ent.y - 30, "#fff2b0");
      ents.delete(key);
    },
    float(node, text, color) {
      const p = node != null ? nodePos(node) : { x: W / 2, y: H / 2 };
      const n = parts.filter((x) => x.kind === "float" && x.life < 0.4).length;
      parts.push({ kind: "float", x: p.x, y: p.y - 110 - n * 28, vx: 0, vy: -1.4, life: 0, max: 1.6, text, color });
    },
    burstAt(node, color) {
      const p = nodePos(node);
      burst(p.x, p.y - 40, color, 26);
    },
    heartAt(key) {
      const ent = ents.get(key);
      if (!ent) return;
      for (let i = 0; i < 8; i++) parts.push({ kind: "heart", x: ent.x + (Math.random() - 0.5) * 60, y: ent.y - 60, vx: (Math.random() - 0.5) * 1.5, vy: -1.5 - Math.random() * 1.5, life: 0, max: 1.4, size: 7 + Math.random() * 5, color: "#ff8fb8" });
    },
    blow(node) {
      const p = nodePos(node);
      for (let i = 0; i < 16; i++) parts.push({ kind: "spark", x: p.x, y: p.y - 30, vx: 2 + Math.random() * 6, vy: -Math.random() * 4, life: 0, max: 1, color: "#e8c66a", size: 4 });
      smoke(p.x, p.y - 20);
    },
    shake(t = 0.35) {
      shakeT = t;
    },
    flash() {
      if (!reduceMotion) flashTarget = 1;
    },
    pickNode(cands) {
      forkCands = cands;
      return new Promise((r) => { forkResolve = r; });
    },
    pickByIndex(i) {
      if (forkCands && forkCands[i] != null) chooseFork(forkCands[i]);
    },
    entPos(key) {
      const e = ents.get(key);
      return e ? { x: e.x, y: e.y } : null;
    },
  });

  function smoke(x, y, color = "rgba(255,255,255,0.7)") {
    for (let i = 0; i < 10; i++) parts.push({ kind: "smoke", x: x + (Math.random() - 0.5) * 30, y: y + (Math.random() - 0.5) * 30, vx: (Math.random() - 0.5) * 2, vy: -Math.random() * 1.5, life: 0, max: 0.7, size: 8 + Math.random() * 8, color });
  }

  return api;
}

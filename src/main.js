// ゆめひつじ — 画面遷移・HUD・ダイアログ・ターン進行
import * as G from "./engine/game.js";
import { BEDROOM, ENDINGS, ITEMS, MATERIALS, SPACES, ROUTES, WOLF_KINDS, SHELTERS, TODAY_LINES, CANDY_HOUSE_COST, fmtTime } from "./engine/data.js";
import { eventById } from "./engine/events.js";
import { IMG, loadAll, url } from "./ui/assets.js";
import { createRenderer } from "./ui/renderer.js";
import { ensureAudio, playMusic, stopMusic, sfx, toggleMute, isMuted } from "./ui/audio.js";

const $ = (q) => document.querySelector(q);
const stage = $("#stage");
const screen = $("#screen");
const modalLayer = $("#modal");
const hud = $("#hud");
const R = createRenderer($("#board"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const KEY_SAVE = "yumehitsuji_run_v1";
const KEY_END = "yumehitsuji_endings_v1";
const KEY_STATS = "yumehitsuji_stats_v1";
const KEY_TIPS = "yumehitsuji_tips_v1";
const KEY_SETUP = "yumehitsuji_setup_v1";

let S = null;
let idle = false;
let rollWaiter = null;
let busy = false;

// ------------------------------------------------------------------ レイアウト
function fit() {
  const s = Math.min(innerWidth / 1600, innerHeight / 900);
  stage.style.left = `${(innerWidth - 1600 * s) / 2}px`;
  stage.style.top = `${(innerHeight - 900 * s) / 2}px`;
  stage.style.transform = `scale(${s})`;
  stage.style.setProperty("--u", "1px");
  R.resize(s);
}
addEventListener("resize", fit);
fit();

// ------------------------------------------------------------------ 保存
const load = (k, d) => {
  try {
    return JSON.parse(localStorage.getItem(k)) ?? d;
  } catch {
    return d;
  }
};
const store = (k, v) => localStorage.setItem(k, JSON.stringify(v));
function saveRun() {
  if (S && !S.ending) localStorage.setItem(KEY_SAVE, G.serialize(S));
}
function clearRun() {
  localStorage.removeItem(KEY_SAVE);
}

// ------------------------------------------------------------------ 小物
function el(html) {
  const t = document.createElement("template");
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
function spriteImg(name, cls = "") {
  const u = url("sprites", name);
  return u ? `<img class="${cls}" src="${u}" alt="" />` : "";
}
function iconImg(name, cls = "") {
  const u = url("icons", name);
  return u ? `<img class="${cls}" src="${u}" alt="" />` : "";
}

function banner(text) {
  const b = $("#banner");
  b.textContent = text;
  b.classList.remove("show");
  void b.offsetWidth;
  b.classList.add("show");
}
let toastT = 0;
function toast(text, ms = 2200) {
  const t = $("#toast");
  t.textContent = text;
  t.classList.add("show");
  clearTimeout(toastT);
  toastT = setTimeout(() => t.classList.remove("show"), ms);
}
async function fadeOut() {
  $("#fade").classList.add("on");
  await sleep(700);
}
function fadeIn() {
  $("#fade").classList.remove("on");
}

// ------------------------------------------------------------------ モーダル
function openModal(node) {
  modalLayer.innerHTML = "";
  modalLayer.appendChild(node);
  modalLayer.classList.remove("hidden");
  sfx("page");
}
function closeModal() {
  modalLayer.classList.add("hidden");
  modalLayer.innerHTML = "";
}

/** 選択肢カード。choices: [{label, small, enabled, req, hint, primary}] → 選んだ index */
function choiceCard({ kicker = "", title = "", text = "", portrait = "", tone = "", choices = [], layout = "col" }) {
  return new Promise((resolve) => {
    const card = el(`<div class="card ${tone}">
      ${kicker ? `<div class="kicker">${esc(kicker)}</div>` : ""}
      <h2>${esc(title)}</h2>
      <div class="body">${portrait ? `<div class="portrait">${portrait}</div>` : ""}<p class="text">${esc(text)}</p></div>
      <div class="choices ${layout}"></div>
    </div>`);
    const box = card.querySelector(".choices");
    choices.forEach((c, i) => {
      const b = el(`<button class="choice ${c.primary ? "primary" : ""}">
        <span>${esc(c.label)}${c.hint ? `<span class="hint">${esc(c.hint)}</span>` : ""}</span>
        ${c.small ? `<small>${esc(c.small)}</small>` : ""}${c.enabled === false && c.req ? `<span class="req">${esc(c.req)}</span>` : ""}
      </button>`);
      if (c.enabled === false) b.disabled = true;
      b.onclick = () => {
        sfx("select");
        resolve({ i, card });
      };
      box.appendChild(b);
    });
    openModal(card);
  });
}

async function showResult(card, text, label = "つづける") {
  const box = card.querySelector(".choices");
  box.innerHTML = "";
  if (text) card.querySelector(".body").insertAdjacentElement("afterend", el(`<div class="result">${esc(text)}</div>`));
  const b = el(`<button class="choice primary">${esc(label)}</button>`);
  box.appendChild(b);
  await new Promise((r) => {
    b.onclick = r;
    b.focus();
  });
  closeModal();
}

// ------------------------------------------------------------------ チュートリアル
async function tip(id, title, text) {
  const seen = load(KEY_TIPS, []);
  if (seen.includes(id)) return;
  seen.push(id);
  store(KEY_TIPS, seen);
  const { card } = await choiceCard({ kicker: "はじめての夜", title, text, portrait: spriteImg("sheep"), choices: [{ label: "わかった", primary: true }] });
  void card;
  closeModal();
}

// ------------------------------------------------------------------ HUD
const prevHud = {};
function setNum(id, v) {
  const e = $(id);
  if (prevHud[id] !== undefined && prevHud[id] !== v) {
    const res = e.closest(".res");
    res?.classList.remove("bump");
    void res?.offsetWidth;
    res?.classList.add("bump");
  }
  prevHud[id] = v;
  e.textContent = v;
}

function drawClock(t) {
  const c = $("#clockFace").getContext("2d");
  c.clearRect(0, 0, 120, 120);
  const night = t >= 1440 + 4 * 60 ? "#ffd6e6" : "#e7e0ff";
  c.fillStyle = "#fff";
  c.beginPath();
  c.arc(60, 60, 56, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = night;
  c.beginPath();
  c.arc(60, 60, 50, 0, Math.PI * 2);
  c.fill();
  c.strokeStyle = "#f2a7c6";
  c.lineWidth = 4;
  c.beginPath();
  c.arc(60, 60, 56, 0, Math.PI * 2);
  c.stroke();
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    c.fillStyle = i % 3 ? "#c6b3e6" : "#a98ad8";
    c.beginPath();
    c.arc(60 + Math.sin(a) * 42, 60 - Math.cos(a) * 42, i % 3 ? 2.5 : 4, 0, Math.PI * 2);
    c.fill();
  }
  const m = t % 60;
  const h = (t / 60) % 12;
  const hand = (ang, len, w, col) => {
    c.strokeStyle = col;
    c.lineWidth = w;
    c.lineCap = "round";
    c.beginPath();
    c.moveTo(60, 60);
    c.lineTo(60 + Math.sin(ang) * len, 60 - Math.cos(ang) * len);
    c.stroke();
  };
  hand((h / 12) * Math.PI * 2, 26, 6, "#7d63c9");
  hand((m / 60) * Math.PI * 2, 38, 4, "#d9709a");
  c.fillStyle = "#ffd76a";
  c.beginPath();
  c.arc(60, 60, 5, 0, Math.PI * 2);
  c.fill();
}

function updateHud() {
  if (!S) return;
  const f = G.currentFloor(S);
  $("#floorNo").textContent = S.mode === "daydream" ? "DAYDREAM" : `${S.floorIdx + 1}F · ${f.sub}`;
  $("#floorName").textContent = f.name;
  $("#timeText").textContent = fmtTime(S.time);
  $("#nightFill").style.width = `${Math.min(100, ((S.time - S.timeStart) / (S.wake - S.timeStart)) * 100)}%`;
  drawClock(S.time);
  setNum("#sheepN", S.sheep);
  setNum("#candyN", S.candy);
  setNum("#shardN", `${S.shards}/${S.shardsNeed}`);
  $("#depthFill").style.width = `${S.depth}%`;
  $("#depthFill").closest(".res").classList.toggle("danger", S.depth >= 70);
  $("#mats").innerHTML = Object.entries(MATERIALS)
    .map(([k, m]) => `<div class="mat ${S.mats[k] ? "has" : ""}" title="${m.name}">${iconImg(m.icon)}${S.mats[k]}</div>`)
    .join("");
  const items = $("#items");
  items.innerHTML = "";
  for (let i = 0; i < 5; i++) {
    const it = S.items[i];
    if (!it) {
      items.appendChild(el(`<div class="slot empty"></div>`));
      continue;
    }
    const def = ITEMS[it.id];
    const usable = idle && G.canUseItem(S, it.id);
    const exp = it.expires ? `（${fmtTime(it.expires)}の鐘で消える）` : "";
    const b = el(`<button class="slot ${usable ? "usable" : ""} ${def.magic ? "magic" : ""}">${iconImg(def.icon)}</button>`);
    b.dataset.tip = `<b>${def.name}</b><br>${def.desc}${exp}${usable ? "<br>クリックで使う" : it.id === "pillow" ? "<br>（襲われたときに使える）" : ""}`;
    b.onmouseenter = (e) => showTip(b.dataset.tip, e);
    b.onmouseleave = hideTip;
    if (usable)
      b.onclick = async () => {
        if (!idle || busy) return;
        hideTip();
        busy = true;
        const o = G.useItem(S, it.id);
        await play(o.fx);
        busy = false;
        updateHud();
        saveRun();
      };
    items.appendChild(b);
  }
  renderLog();
}

function renderLog() {
  const ol = $("#log");
  ol.innerHTML = S.log
    .slice(-30)
    .reverse()
    .map((l) => `<li class="${l.tone}"><span class="t">${fmtTime(l.t)}</span>${esc(l.text)}</li>`)
    .join("");
}

$("#diaryToggle").onclick = () => {
  const open = $("#diary").classList.toggle("open");
  $("#diaryToggle").textContent = open ? "とじる" : "ひらく";
};

// ツールチップ
const tipEl = $("#tooltip");
function showTip(html, ev) {
  tipEl.innerHTML = html;
  tipEl.classList.remove("hidden");
  moveTip(ev);
}
function moveTip(ev) {
  const r = stage.getBoundingClientRect();
  const s = r.width / 1600;
  let x = (ev.clientX - r.left) / s + 18;
  let y = (ev.clientY - r.top) / s + 18;
  if (x > 1260) x -= 360;
  if (y > 780) y -= 120;
  tipEl.style.left = `${x}px`;
  tipEl.style.top = `${y}px`;
}
function hideTip() {
  tipEl.classList.add("hidden");
}
R.onHover = (info, ev) => {
  if (!info || !S || hud.classList.contains("hidden")) return hideTip();
  if (!info || modalLayer.classList.contains("hidden") === false) return hideTip();
  const lines = [];
  if (info.ent) {
    const k = info.ent.key;
    if (k === "girl") lines.push("<b>メル</b><br>夢の羊飼い。羊たちを連れて夜明けをめざす。");
    else if (k === "dog") lines.push("<b>牧羊犬</b><br>そばにいると狼が通れない。遭遇時、2マス以内なら呼べる。");
    else if (k.startsWith("lamb")) lines.push("<b>迷子の子羊</b><br>通りかかれば群れに戻る。狼に先をこされると……");
    else if (info.ent.wolf) {
      const w = info.ent.wolf;
      const kd = WOLF_KINDS[w.kind];
      lines.push(`<b>${kd.name}</b>${w.friend ? "（友だち）" : ""}<br>${w.friend ? "もう襲ってこない。" : `仲よし度 ${w.aff}/${kd.befriend}・好物キャンディ${kd.appetite}個・羊${kd.sheepCost}匹ぶんの食欲${kd.blows ? "<br>わらと木の小屋を吹きとばす" : ""}${w.sleep > 0 ? "<br>いまは眠っている" : ""}`}`);
    }
  } else if (info.node != null) {
    const n = S.board.nodes[info.node];
    const sp = SPACES[n.type];
    lines.push(`<b>${sp.name}</b>${sp.desc ? `<br>${sp.desc}` : ""}`);
    const rt = n.route && n.route !== "loop" ? ROUTES[n.route] : null;
    if (rt) lines.push(`<span class="tip-route">〔${rt.name}〕${rt.hint}</span>`);
    if (n.type === "door") lines.push(`星のかけら ${S.shards}/${S.shardsNeed}`);
    if (S.star === n.id) lines.push("★ 星のかけらがある（通るだけで拾える）");
    if (n.type === "pen" && S.penUsed.includes(n.id)) lines.push("（もうからっぽ）");
    const sh = S.shelters.find((x) => x.node === n.id);
    if (sh) lines.push(`${sh.candy ? "お菓子の家" : SHELTERS[sh.kind].name}・耐久 ${sh.candy ? "∞" : sh.hp}`);
  }
  if (!lines.length) return hideTip();
  showTip(lines.join("<br>"), ev);
};

// ------------------------------------------------------------------ 演出の再生
async function play(fx) {
  const pending = [];
  const flush = async () => {
    await Promise.all(pending.splice(0));
  };
  // 先に動かすエンティティを固定して、状態の先取りでワープして見えないようにする
  fx.forEach((f) => {
    if (f.t === "move" && f.who) R.hold(f.who);
  });
  for (const f of fx) {
    switch (f.t) {
      case "move":
        if (f.who === "girl") {
          await flush();
          await R.move("girl", f.path, f.fast, () => sfx("hop"));
        } else {
          const p = R.move(f.who, f.path, f.fast);
          if (f.who === "dog") await p;
          else pending.push(p);
        }
        break;
      case "log":
        break;
      case "float":
        R.float(f.node, f.text, f.color);
        break;
      case "sfx":
        sfx(f.name);
        break;
      case "hud":
      case "clock":
      case "depth":
        updateHud();
        break;
      case "banner":
        banner(f.text);
        await sleep(500);
        break;
      case "teleport":
        await flush();
        R.teleport(f.who, f.node);
        await sleep(150);
        break;
      case "spawn":
        R.spawnAt(f.who, f.node, f.from);
        await sleep(250);
        break;
      case "despawn":
        await flush();
        R.despawn(f.who, f.eaten);
        break;
      case "heart":
        await flush();
        R.heartAt(f.who);
        break;
      case "burst":
        R.burstAt(f.node, f.color);
        break;
      case "star":
        if (f.node != null) R.burstAt(f.node, "#fff2a8");
        break;
      case "retype":
        R.refreshBoard();
        break;
      case "build":
        R.refreshBoard();
        R.burstAt(f.node, "#ffd1e6");
        await sleep(300);
        break;
      case "blow":
        await flush();
        R.blow(f.node);
        R.shake(0.4);
        R.refreshBoard();
        break;
      case "shake":
        R.shake();
        break;
      case "glass":
        R.flash();
        break;
      case "gain":
        break;
      case "flee":
        toast(`逃走ダイス：${f.roll}（${f.need}以上で成功）`);
        break;
      default:
        break;
    }
  }
  await flush();
  R.releaseAll();
  updateHud();
}

// ------------------------------------------------------------------ ダイス
const FACE_ART = {
  sheep: () => spriteImg("sheep"),
  dog: () => spriteImg("dog"),
  wolf: () => spriteImg("wolf"),
  moon: () => iconImg("moondrop"),
  star: () => iconImg("star"),
};
function setDie(id, html, rolling = false) {
  const d = $(id);
  d.innerHTML = html;
  d.classList.toggle("rolling", rolling);
  if (!rolling) {
    d.classList.remove("landed");
    void d.offsetWidth;
    d.classList.add("landed");
  }
}

async function rollAnimation() {
  sfx("dice");
  const faces = Object.keys(FACE_ART);
  const t0 = performance.now();
  while (performance.now() - t0 < 750) {
    setDie("#dieNum", `<span>${1 + Math.floor(Math.random() * 6)}</span>`, true);
    setDie("#dieDream", FACE_ART[faces[Math.floor(Math.random() * faces.length)]](), true);
    await sleep(70);
  }
}

function setIdle(v) {
  idle = v;
  const b = $("#rollBtn");
  b.disabled = !v;
  b.classList.toggle("ready", v);
  updateHud();
}

$("#rollBtn").onclick = () => {
  ensureAudio();
  if (idle && !busy && rollWaiter) {
    const r = rollWaiter;
    rollWaiter = null;
    r();
  }
};
addEventListener("keydown", (e) => {
  if (e.code === "Space" || e.code === "Enter") {
    if (!modalLayer.classList.contains("hidden")) {
      const p = modalLayer.querySelector(".choice.primary");
      if (p && e.code === "Enter") p.click();
      return;
    }
    if (idle) {
      e.preventDefault();
      $("#rollBtn").click();
    }
  }
  if (e.key === "1" || e.key === "2" || e.key === "3") R.pickByIndex(Number(e.key) - 1);
});

// ------------------------------------------------------------------ ターン
async function turnLoop() {
  while (S && !S.ending) {
    await playerTurn();
  }
  if (S?.ending) await showEnding(S.ending);
}

async function playerTurn() {
  saveRun();
  R.setState(S);
  setNum("#shardN", `${S.shards}/${S.shardsNeed}`);
  $("#stepsLeft").textContent = "";
  setIdle(true);
  await tip("roll", "ダイスをふって、夜を進もう", "左のダイスはすすむ数、右の「夢のダイス」はこのターンに起きることを決めます。\n\n★ 星のかけらを集めて夢の扉へ。\n🐑 羊はあなたの命。狼に襲われたら差し出すことになるかも。\n⏰ 6:00の目覚ましまでに、5つの夢を抜けよう。");
  await new Promise((r) => {
    rollWaiter = r;
  });
  setIdle(false);

  let chosen = null;
  if (S.turnMods.choose) chosen = await askNumber();
  await rollAnimation();
  const r = G.roll(S, chosen);
  setDie("#dieNum", `<span>${r.num}</span>`);
  setDie("#dieDream", FACE_ART[r.face]());
  sfx("land");
  await sleep(350);
  let face = r.face;
  if (face === "star") face = await askFace();

  // 移動
  for (let i = 0; i < r.num; i++) {
    $("#stepsLeft").textContent = `あと ${r.num - i}`;
    const opts = G.nextOptions(S);
    let to = opts[0];
    if (opts.length > 1) {
      await tip("fork", "分かれ道", "光っているマスをクリック（または 1 / 2 キー）して、進む方向を選びます。\n紫は近道、緑は花の小道、橙はがらくた道、赤は悪夢の小道（おくりもの付き）、藍はふしぎの小道。\nマスにマウスを乗せると道の説明が出ます。");
      toast("分かれ道：進む方向をクリック");
      to = await R.pickNode(opts);
    }
    const o = G.stepGirl(S, to);
    await play(o.fx);
    if (o.asks.some((a) => a.kind === "door")) {
      if (await askDoor()) {
        const od = G.enterDoor(S);
        await play(od.fx);
        if (S.ending) return;
        await floorTransition();
        return;
      }
    }
    // 通りがかりの店・建築地に寄り道するか
    if (i < r.num - 1) {
      const offer = G.stopOffer(S);
      if (offer && (await askStop(offer, r.num - 1 - i))) break;
    }
  }
  $("#stepsLeft").textContent = "";
  let o = G.land(S);
  sfx("land");
  await play(o.fx);
  await handleAsks(o.asks);
  if (S.ending) return;

  // 夢のダイス
  const fi = G.FACE_INFO[face];
  banner(`${fi.name}の目`);
  await sleep(450);
  o = G.resolveFace(S, face);
  await play(o.fx);
  await handleAsks(o.asks);
  if (S.ending) return;

  o = G.worldTick(S);
  await play(o.fx);
  await handleAsks(o.asks);
}

async function handleAsks(asks) {
  for (const a of asks) {
    if (S.ending) return;
    switch (a.kind) {
      case "event": await eventModal(a.id); break;
      case "notice": await noticeModal(a); break;
      case "encounter": {
        const w = S.wolves.find((x) => x.id === a.wolfId);
        if (!w || w.friend || w.node !== S.girl.node) break;
        await encounterModal(w.id);
        break;
      }
      case "shop": await shopModal(); break;
      case "build": await buildModal(); break;
      case "witch": await witchModal(); break;
      default: break;
    }
  }
}

// ------------------------------------------------------------------ 各ダイアログ
async function eventModal(id) {
  const ev = eventById(id);
  const cs = G.eventChoices(S, id);
  const { i, card } = await choiceCard({
    kicker: "ふしぎな出来事",
    title: ev.title,
    text: ev.text,
    portrait: ev.sprite ? spriteImg(ev.sprite) : iconImg("star"),
    choices: cs.map((c) => ({ label: c.label, enabled: c.enabled, req: c.reqText ? `${c.reqText}が必要` : "", hint: c.hint })),
  });
  const r = G.chooseEvent(S, id, cs[i].i);
  play(r.fx);
  await showResult(card, r.text);
  await handleAsks(r.asks);
}

async function noticeModal(a) {
  const { card } = await choiceCard({ kicker: "悪夢", title: a.title, text: a.text, tone: "bad", portrait: spriteImg(S.mods.nightmare ? "wolf_nightmare" : "baku"), choices: [{ label: "……", primary: true }] });
  void card;
  closeModal();
}

async function encounterModal(wolfId) {
  sfx("encounter");
  R.shake(0.25);
  await tip("wolf", "狼につかまった！", "キャンディをあげると仲よし度が上がり、たまると友だちになります（もう襲ってきません）。\n牧羊犬が近くにいれば追い返せます。小屋のとなりなら逃げこめます。\nどうにもならなければ……羊を差し出すことに。");
  const { wolf, kind, opts } = G.encounterOptions(S, wolfId);
  const { i, card } = await choiceCard({
    kicker: "遭遇",
    title: `${kind.name}があらわれた！`,
    tone: wolf.kind === "nightmare" ? "bad" : "",
    text: wolf.kind === "big" ? "「ふーっと吹けば、なんだって飛んでいくさ」\n大きな影が、群れをじろりと見た。" : wolf.kind === "nightmare" ? "赤い目が、暗がりの中でまたたいた。\n影のような息が、首すじにかかる。" : "「ねえ、その羊、ひとつ分けてくれない？」\n狼はしっぽをゆらしながら、にやりと笑った。",
    portrait: spriteImg(kind.sprite),
    choices: opts.map((o) => ({ label: o.label, small: o.desc, enabled: o.enabled })),
  });
  const r = G.resolveEncounter(S, wolfId, opts[i].id);
  play(r.fx);
  await showResult(card, r.text);
}

async function shopModal() {
  await new Promise((resolve) => {
    const card = el(`<div class="card" style="width:900px">
      <div class="kicker">ヤギの行商</div>
      <h2>メエ爺の夜店</h2>
      <div class="body"><div class="portrait">${spriteImg("goat")}</div><p class="text">「いらっしゃい。夢の中でも、お代はキャンディだよ」\n<span class="wallet"></span></p></div>
      <div class="shop-grid"></div>
      <div class="choices"><button class="choice primary leave">お店を出る</button></div>
    </div>`);
    const render = () => {
      card.querySelector(".wallet").textContent = `キャンディ ${S.candy}こ ・ 袋 ${S.items.length}/5`;
      const grid = card.querySelector(".shop-grid");
      grid.innerHTML = "";
      for (const it of G.shopItems(S)) {
        const b = el(`<button class="ware">${it.icon ? iconImg(it.icon) : spriteImg(it.sprite)}<div><div class="nm">${esc(it.name)} <span class="pr">🍬${it.price}</span></div><div class="ds">${esc(it.desc)}</div></div></button>`);
        b.disabled = !it.ok;
        b.onclick = async () => {
          const o = G.buy(S, it.type, it.id);
          await play(o.fx);
          render();
        };
        grid.appendChild(b);
      }
    };
    render();
    card.querySelector(".leave").onclick = () => {
      closeModal();
      resolve();
    };
    openModal(card);
  });
}

async function buildModal() {
  const opts = G.buildOptions(S);
  const mats = Object.entries(MATERIALS).map(([k, m]) => `${m.name}${S.mats[k]}`).join("・");
  const { i, card } = await choiceCard({
    kicker: "建築地",
    title: "小屋を建てる？",
    text: `建てた小屋のとなりにいれば、狼から逃げこめます。\nおおきなオオカミは、わらと木の小屋を吹きとばします。\n\n手持ち：${mats}`,
    portrait: iconImg("brick"),
    choices: [
      ...opts.map((o) => ({ label: o.name, small: `${Object.entries(o.cost).map(([m, n]) => `${MATERIALS[m].name}${n}`).join("+")}・耐久${o.hp}${o.windproof ? "・風に強い" : ""}`, enabled: o.ok, req: "素材がたりない" })),
      { label: "建てない" },
    ],
  });
  if (i < opts.length) {
    const o = G.build(S, opts[i].id);
    play(o.fx);
    await showResult(card, `${opts[i].name}ができた！`);
  } else closeModal();
}

async function witchModal() {
  const st = G.candyHouseStatus(S);
  if (st.built) {
    const { card } = await choiceCard({ kicker: "お菓子の家", title: "あまい匂いのわが家", text: "完成したお菓子の家。ここにいれば、どんな狼も入ってこられない。", portrait: spriteImg("witch"), choices: [{ label: "ひと休み", primary: true }] });
    void card;
    closeModal();
    return;
  }
  const cost = Object.entries(CANDY_HOUSE_COST).map(([m, n]) => `${MATERIALS[m].name}${n}（${S.mats[m]}）`).join("・");
  const { i, card } = await choiceCard({
    kicker: "お菓子の家の土台",
    title: "魔女の空き地",
    text: `「ここにお菓子の家を建てたら、あなたのものにしてあげる。……できるならね」\n\n必要：${cost}`,
    portrait: spriteImg("witch"),
    choices: [{ label: "お菓子の家を建てる", enabled: st.ok, req: "素材がたりない" }, { label: "また来る" }],
  });
  if (i === 0) {
    const o = G.buildCandyHouse(S);
    play(o.fx);
    banner("お菓子の家 完成！");
    await showResult(card, "ビスケットの壁、アイシングの屋根、キャンディの窓。\n魔女は「あら」と目を丸くして、どこかへ消えた。");
  } else closeModal();
}

async function askStop(offer, left) {
  const { i } = await choiceCard({
    kicker: "寄り道",
    title: offer.name,
    text: `${offer.text}\n（残りの ${left} マスは進まない）`,
    portrait: iconImg(offer.kind === "shop" ? "candy" : offer.kind === "witch" ? "sugar" : "brick"),
    choices: [{ label: "ここで止まる", primary: true }, { label: "通りすぎる" }],
  });
  closeModal();
  return i === 0;
}

async function askDoor() {
  const final = G.currentFloor(S).final;
  const { i } = await choiceCard({
    kicker: "夢の扉",
    title: final ? (S.mode === "daydream" ? "ひなたの扉" : "夜明けの扉") : "夢の扉がひらいた",
    text: final
      ? "この扉をくぐれば、夢から覚める。\nいっしょにいる羊たちは、ここでお見送り。"
      : `扉の向こうは、次の夢。\n${S.lambs.length ? `迷子の子羊${S.lambs.length}匹は、置いていくことになる。` : "群れはみんなそろっている。"}`,
    portrait: iconImg("star"),
    choices: [{ label: "扉をくぐる", primary: true }, { label: "まだ進む" }],
  });
  closeModal();
  return i === 0;
}

async function askFace() {
  return new Promise((resolve) => {
    const card = el(`<div class="card"><div class="kicker">夢のダイス ★</div><h2>好きな目をえらぶ</h2><div class="faces"></div></div>`);
    const box = card.querySelector(".faces");
    for (const f of ["sheep", "dog", "wolf", "moon"]) {
      const b = el(`<button class="choice">${FACE_ART[f]()}<span>${G.FACE_INFO[f].name}</span><small>${G.FACE_INFO[f].desc}</small></button>`);
      b.onclick = () => {
        closeModal();
        resolve(f);
      };
      box.appendChild(b);
    }
    openModal(card);
  });
}

async function askNumber() {
  return new Promise((resolve) => {
    const card = el(`<div class="card"><div class="kicker">パンくずの道しるべ</div><h2>いくつ進む？</h2><div class="nums"></div></div>`);
    const box = card.querySelector(".nums");
    for (let n = 1; n <= 6; n++) {
      const b = el(`<button class="choice">${n}</button>`);
      b.onclick = () => {
        closeModal();
        resolve(n);
      };
      box.appendChild(b);
    }
    openModal(card);
  });
}

// ------------------------------------------------------------------ 画面：タイトル
let fxStop = null;
function screenFx(canvas, kind = "twinkle") {
  const c = canvas.getContext("2d");
  canvas.width = 1600;
  canvas.height = 900;
  const ps = Array.from({ length: 70 }, () => ({ x: Math.random() * 1600, y: Math.random() * 900, s: 1 + Math.random() * 3, p: Math.random() * 6, v: 0.2 + Math.random() * 0.5 }));
  let on = true;
  const loop = (t) => {
    if (!on) return;
    c.clearRect(0, 0, 1600, 900);
    for (const p of ps) {
      p.y -= kind === "rise" ? p.v : -p.v * 0.3;
      if (p.y < -10) p.y = 910;
      if (p.y > 910) p.y = -10;
      const a = 0.4 + Math.sin(t / 600 + p.p) * 0.4;
      c.globalAlpha = Math.max(0, a);
      c.fillStyle = "#fff6d6";
      c.beginPath();
      c.moveTo(p.x, p.y - p.s * 2);
      c.quadraticCurveTo(p.x, p.y, p.x + p.s * 2, p.y);
      c.quadraticCurveTo(p.x, p.y, p.x, p.y + p.s * 2);
      c.quadraticCurveTo(p.x, p.y, p.x - p.s * 2, p.y);
      c.quadraticCurveTo(p.x, p.y, p.x, p.y - p.s * 2);
      c.fill();
    }
    c.globalAlpha = 1;
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  return () => {
    on = false;
  };
}

function setScreen(html) {
  fxStop?.();
  fxStop = null;
  screen.innerHTML = html;
  screen.classList.remove("on");
  void screen.offsetWidth;
  screen.classList.add("on");
  const fx = screen.querySelector("canvas.fx");
  if (fx) fxStop = screenFx(fx, fx.dataset.kind);
}
function hideScreen() {
  fxStop?.();
  fxStop = null;
  screen.classList.remove("on");
  screen.innerHTML = "";
}

function showTitle() {
  hud.classList.add("hidden");
  closeModal();
  S = null;
  const hasSave = !!localStorage.getItem(KEY_SAVE);
  setScreen(`
    <div class="bg kenburns" style="background-image:url(${url("bg", "title")})"></div>
    <canvas class="fx" data-kind="twinkle"></canvas>
    <div class="title-logo"><h1>ゆめひつじ</h1><div class="sub">MELHEN DREAM SHEPHERD</div></div>
    <div class="title-menu">
      <button class="btn primary" id="tNew">眠りにつく</button>
      <button class="btn" id="tCont" ${hasSave ? "" : "disabled"}>夢のつづき</button>
      <button class="btn" id="tGal">夢日記</button>
      <button class="btn" id="tHelp">あそびかた</button>
    </div>
    <div class="credit">クリックで音が鳴ります ♪</div>`);
  $("#tNew").onclick = () => {
    ensureAudio();
    sfx("select");
    showBedroom();
  };
  $("#tCont").onclick = () => {
    ensureAudio();
    resumeRun();
  };
  $("#tGal").onclick = () => {
    ensureAudio();
    showGallery(showTitle);
  };
  $("#tHelp").onclick = () => {
    ensureAudio();
    helpModal();
  };
  screen.addEventListener("pointerdown", () => {
    ensureAudio();
    playMusic("title");
  }, { once: true });
  playMusic("title");
}

// ------------------------------------------------------------------ 画面：寝室（導入）
function showBedroom() {
  playMusic("bedroom");
  const setup = load(KEY_SETUP, { hug: "sheep", pose: "back", before: "milk", count: "7" });
  let day = false;
  let clockClicks = 0;
  const firstNight = !load(KEY_STATS, {}).nights;
  setScreen(`
    <div class="bg" style="background-image:url(${url("bg", "bedroom")})"></div>
    <div class="bed-clock" id="bedClock" title="">22:30</div>
    <div class="panel bed-panel">
      <h2>おやすみの支度</h2>
      <p class="lead">寝る前のちょっとしたことで、今夜見る夢が変わります。${firstNight ? "<br>はじめての夜は、ひつじの抱き枕とホットミルクがおすすめ。" : ""}</p>
      <div id="groups"></div>
      <div class="forecast" id="forecast"></div>
      <div class="bed-actions">
        <button class="btn" id="bBack">もどる</button>
        <button class="btn primary" id="bSleep">おやすみなさい</button>
      </div>
    </div>`);
  const render = () => {
    $("#groups").innerHTML = Object.entries(BEDROOM)
      .map(([key, g]) => `<div class="bed-group"><div class="lbl">${g.label}</div><div class="opts">${g.options
        .map((o) => `<button class="opt ${setup[key] === o.id ? "on" : ""}" data-k="${key}" data-v="${o.id}"><div class="n">${o.name}</div><div class="d">${o.desc}</div></button>`)
        .join("")}</div></div>`)
      .join("");
    screen.querySelectorAll(".opt").forEach((b) => {
      b.onclick = () => {
        setup[b.dataset.k] = b.dataset.v;
        sfx("select");
        render();
      };
    });
    const f = G.forecast(setup);
    const fc = $("#forecast");
    fc.className = `forecast ${day ? "" : f.id}`;
    fc.innerHTML = day
      ? `<div class="fname">夢予報：ひなた</div><div class="ftext">まだお昼。お昼寝の夢は、短くてまぶしい。狼はいない。</div>`
      : `<div class="fname">夢予報：${f.name}</div><div class="ftext">${f.text}</div>`;
  };
  render();
  $("#bedClock").onclick = () => {
    clockClicks++;
    sfx("clock");
    if (clockClicks % 3 === 0) {
      day = !day;
      $("#bedClock").textContent = day ? "14:00 お昼寝" : "22:30";
      $("#bedClock").classList.toggle("day", day);
      sfx("chime");
      render();
    }
  };
  $("#bBack").onclick = showTitle;
  $("#bSleep").onclick = async () => {
    store(KEY_SETUP, setup);
    const stats = load(KEY_STATS, {});
    stats.nights = (stats.nights || 0) + 1;
    store(KEY_STATS, stats);
    S = G.createRun({ setup: { ...setup }, mode: day ? "daydream" : "normal" });
    clearRun();
    await fallAsleep(day ? 3 : Number(setup.count));
    await startPlaying();
  };
}

async function fallAsleep(count) {
  stopMusic();
  await fadeOut();
  setScreen(`<div class="sleep-wrap"><canvas class="sheepjump"></canvas><div class="sleep-count" id="sc"></div><div class="today">${TODAY_LINES[Math.floor(Math.random() * TODAY_LINES.length)]}</div></div>`);
  fadeIn();
  const cv = screen.querySelector(".sheepjump");
  cv.width = 1600;
  cv.height = 900;
  cv.style.cssText = "position:absolute;inset:0;width:100%;height:100%";
  const c = cv.getContext("2d");
  const sh = IMG.sprites.sheep;
  const per = 620;
  const total = count * per + 700;
  const t0 = performance.now();
  await new Promise((done) => {
    const loop = (now) => {
      const t = now - t0;
      c.clearRect(0, 0, 1600, 900);
      // 柵
      c.fillStyle = "#c9a06a";
      c.fillRect(740, 560, 16, 120);
      c.fillRect(844, 560, 16, 120);
      c.fillRect(720, 590, 160, 14);
      c.fillRect(720, 630, 160, 14);
      c.fillStyle = "rgba(160,220,170,0.35)";
      c.fillRect(0, 680, 1600, 4);
      const n = Math.min(count, Math.floor(t / per) + 1);
      const u = (t % per) / per;
      if (t < count * per) {
        const x = 420 + u * 760;
        const y = 680 - Math.sin(u * Math.PI) * 220;
        if (sh) {
          const h = 130;
          const w = (sh.width / sh.height) * h;
          c.drawImage(sh, x - w / 2, y - h, w, h);
        }
        if (u < 0.08) sfx("hop");
      }
      $("#sc") && ($("#sc").textContent = `ひつじが ${n} 匹……`);
      if (t < total) requestAnimationFrame(loop);
      else done();
    };
    requestAnimationFrame(loop);
  });
  $("#sc").textContent = "……すう。";
  await sleep(900);
  await fadeOut();
}

async function startPlaying() {
  hideScreen();
  R.setState(S);
  hud.classList.remove("hidden");
  updateHud();
  setDie("#dieNum", "<span>?</span>");
  setDie("#dieDream", "<span>?</span>");
  fadeIn();
  await floorCard();
  turnLoop();
}

async function floorTransition() {
  stopMusic();
  await fadeOut();
  R.setState(S);
  updateHud();
  fadeIn();
  await floorCard(true);
}

function floorMusic() {
  const f = G.currentFloor(S);
  playMusic(`floor${f.music}`, { nightmare: !!S.mods.nightmare });
}

async function floorCard(withToday = false) {
  const f = G.currentFloor(S);
  floorMusic();
  setScreen(`<div class="floor-card"><div>
    <div class="fno">${S.mode === "daydream" ? "DAYDREAM" : `FLOOR ${S.floorIdx + 1} / 5`}</div>
    <div class="fname">${f.name}</div>
    <div class="fsub">${f.sub}</div>
    <div class="fintro">${f.intro}<br>星のかけらを <b>${S.shardsNeed}</b> つ集めて、夢の扉へ。${withToday ? `<br><small style="opacity:.7">${TODAY_LINES[Math.floor(Math.random() * TODAY_LINES.length)]}</small>` : ""}</div>
    <div class="ftime">${fmtTime(S.time)}</div>
  </div></div>`);
  sfx("chime");
  await Promise.race([sleep(3600), new Promise((r) => screen.addEventListener("click", r, { once: true }))]);
  hideScreen();
}

function resumeRun() {
  try {
    S = G.deserialize(localStorage.getItem(KEY_SAVE));
  } catch {
    clearRun();
    return showTitle();
  }
  hideScreen();
  R.setState(S);
  hud.classList.remove("hidden");
  updateHud();
  floorMusic();
  toast(`${G.currentFloor(S).name}、${fmtTime(S.time)}から再開`);
  turnLoop();
}

// ------------------------------------------------------------------ エンディング
async function showEnding(id) {
  clearRun();
  await sleep(600);
  const def = ENDINGS[id];
  const ends = load(KEY_END, {});
  const isNew = !ends[id];
  ends[id] = { count: (ends[id]?.count || 0) + 1, first: ends[id]?.first || new Date().toISOString().slice(0, 10) };
  store(KEY_END, ends);
  stopMusic();
  await fadeOut();
  hud.classList.add("hidden");
  closeModal();
  const bad = ["redmoon", "lost", "captured", "swapped"].includes(id);
  playMusic(bad ? "bad" : "good");
  const st = S.stats;
  setScreen(`
    <div class="bg kenburns" style="background-image:url(${url("cg", def.cg)})"></div>
    <div class="panel end-text">
      <div class="eno">ENDING ${def.order} / ${Object.keys(ENDINGS).length}${isNew ? `<span class="new-badge">NEW</span>` : ""}</div>
      <h2>${def.title}</h2>
      <p id="endP"></p>
      <div class="end-stats">
        <span>🕰 ${fmtTime(S.time)}</span><span>🐑 羊 ${S.sheep}匹</span><span>💗 友だちの狼 ${st.befriended}</span>
        <span>🐕 追い返した ${st.chased}</span><span>🌙 差し出した ${st.sacrificed}</span><span>★ かけら ${st.shards}</span>
      </div>
      <div class="end-actions">
        <button class="btn primary" id="eAgain">もう一度眠る</button>
        <button class="btn" id="eGal">夢日記</button>
        <button class="btn" id="eTitle">タイトルへ</button>
      </div>
    </div>`);
  fadeIn();
  sfx(bad ? "nightmare" : "fanfare");
  const p = $("#endP");
  let skip = false;
  screen.addEventListener("click", () => { skip = true; }, { once: true });
  for (let i = 0; i <= def.text.length; i++) {
    if (skip) {
      p.textContent = def.text;
      break;
    }
    p.textContent = def.text.slice(0, i);
    await sleep(def.text[i - 1] === "\n" ? 260 : 45);
  }
  $("#eAgain").onclick = showBedroom;
  $("#eGal").onclick = () => showGallery(showTitle);
  $("#eTitle").onclick = showTitle;
}

// ------------------------------------------------------------------ 夢日記（エンディング回収）
function showGallery(back) {
  const ends = load(KEY_END, {});
  const stats = load(KEY_STATS, {});
  const list = Object.entries(ENDINGS).sort((a, b) => a[1].order - b[1].order);
  const got = list.filter(([id]) => ends[id]).length;
  setScreen(`
    <div class="bg" style="background-image:url(${url("bg", "bedroom")});filter:blur(6px) brightness(.8)"></div>
    <div class="panel gallery">
      <h2>夢日記</h2>
      <div class="gstats">見た夢 ${got} / ${list.length} ・ 眠った夜 ${stats.nights || 0}</div>
      <div class="gal-grid">${list
        .map(([id, e]) => ends[id]
          ? `<div class="gal" data-id="${id}"><img src="${url("cg", e.cg)}" alt=""><div class="cap">${e.order}. ${e.title}</div></div>`
          : `<div class="gal locked"><div class="q">？</div><div class="cap">${e.secret ? "ひみつの夢" : e.hint}</div></div>`)
        .join("")}</div>
      <button class="btn gal-close" id="gBack">とじる</button>
    </div>`);
  screen.querySelectorAll(".gal[data-id]").forEach((g) => {
    g.onclick = () => viewEnding(g.dataset.id, () => showGallery(back));
  });
  $("#gBack").onclick = back;
}

function viewEnding(id, back) {
  const e = ENDINGS[id];
  setScreen(`<div class="bg kenburns" style="background-image:url(${url("cg", e.cg)})"></div>
    <div class="panel end-text"><div class="eno">ENDING ${e.order}</div><h2>${e.title}</h2><p>${esc(e.text)}</p>
    <div class="end-actions"><button class="btn" id="vBack">もどる</button></div></div>`);
  $("#vBack").onclick = back;
}

function helpModal() {
  const card = el(`<div class="card" style="width:900px"><div class="kicker">あそびかた</div><h2>夢の羊飼いの心得</h2>
    <ul class="help-list">
      <li><b>目的</b>：各夢で<b>星のかけら</b>を集め、<b>夢の扉</b>をくぐる。5つめの扉が夜明けの扉。6:00の目覚ましまでに。</li>
      <li><b>ダイス</b>：数のダイスで進み、<b>夢のダイス</b>（羊・犬・狼・月・★）がそのターンの出来事を決める。</li>
      <li><b>羊</b>はあなたの命。狼に捕まったとき、ほかに手がなければ差し出すことに。羊がいないと……。</li>
      <li><b>狼</b>にはキャンディをあげると仲よし度が上がる。たまると友だちに。<b>牧羊犬</b>のいるマスは狼が通れない。</li>
      <li><b>素材</b>で小屋を建てると、となりにいるとき逃げこめる。大きな狼にはれんが。</li>
      <li>同じ夢に長くいると<b>夢の深さ</b>が増す。100になると、もう目覚められない。</li>
      <li>エンディングは10種類。夢日記で集めよう。寝室の選択や、夢の中のふるまいで変わる。</li>
    </ul>
    <div class="choices"><button class="choice primary">とじる</button></div></div>`);
  card.querySelector(".choice").onclick = closeModal;
  openModal(card);
}

function menuModal() {
  const card = el(`<div class="card"><div class="kicker">メニュー</div><h2>ひと休み</h2>
    <div class="choices">
      <button class="choice" id="mHelp">あそびかた</button>
      <button class="choice" id="mTitle">タイトルへ（夢は保存されます）</button>
      <button class="choice primary" id="mClose">つづける</button>
    </div></div>`);
  card.querySelector("#mHelp").onclick = helpModal;
  card.querySelector("#mTitle").onclick = () => {
    saveRun();
    location.reload();
  };
  card.querySelector("#mClose").onclick = closeModal;
  openModal(card);
}

$("#soundBtn").onclick = () => {
  ensureAudio();
  const m = toggleMute();
  $("#soundBtn").classList.toggle("off", m);
};
$("#soundBtn").classList.toggle("off", isMuted());
$("#helpBtn").onclick = helpModal;
$("#menuBtn").onclick = () => {
  if (idle) menuModal();
  else toast("ダイスをふる前に開けます");
};

// ------------------------------------------------------------------ 起動
document.querySelectorAll("img[data-sprite]").forEach((im) => { im.src = url("sprites", im.dataset.sprite); });
document.querySelectorAll("img[data-icon]").forEach((im) => { im.src = url("icons", im.dataset.icon); });
setScreen(`<div class="sleep-wrap"><div class="sleep-count" id="ld">夢を編んでいます…</div></div>`);
await loadAll((p) => {
  const e = $("#ld");
  if (e) e.textContent = `夢を編んでいます… ${Math.round(p * 100)}%`;
});
showTitle();

// デバッグ用（コンソールから状態を見る）
window.__yume = { get state() { return S; }, G };

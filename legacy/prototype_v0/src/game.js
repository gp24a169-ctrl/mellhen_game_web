const canvas = document.querySelector("#game");
const ctx = canvas.getContext("2d");
const overlay = document.querySelector("#overlay");
const logEl = document.querySelector("#log");
const inventoryEl = document.querySelector("#inventory");
const clockEl = document.querySelector("#clock");
const floorEl = document.querySelector("#floor");
const scoreEl = document.querySelector("#score");
const galleryEl = document.querySelector("#gallery");

const TILE = 40;
const MAP_W = 24;
const MAP_H = 16;
const VIEW_H = 16;
const TERRAIN = {
  grass: 0,
  flower: 1,
  water: 2,
  wall: 3,
  path: 4,
  candy: 5,
  house: 6,
  door: 7,
  shelter: 8,
};

const DREAMS = {
  soft: { label: "ふわふわ", sheep: 7, dogs: 2, wolves: 2, maxTurns: 72, fear: 0 },
  moon: { label: "月明かり", sheep: 5, dogs: 1, wolves: 3, maxTurns: 60, fear: 1 },
  nightmare: { label: "悪夢", sheep: 4, dogs: 1, wolves: 5, maxTurns: 52, fear: 2 },
};

const ENDINGS = {
  dawn: "夜明けの扉",
  pacifist: "羊と狼の和解",
  palace: "お菓子の家",
  lost: "迷子の夢",
  devoured: "赤い月の夢",
};

const colors = {
  grass: "#94c98f",
  flower: "#e8aec5",
  water: "#75a8c9",
  wall: "#7f7790",
  path: "#d7bc82",
  candy: "#f7d87a",
  house: "#cf7a8e",
  door: "#7e6baa",
  shelter: "#b8a36f",
};

const img = {};
[
  ["grass", "../images/mapchip2/MapChip/kusa1.png"],
  ["flower", "../images/mapchip2/MapChip/hana.png"],
  ["water", "../images/mapchip2/MapChip/mizu1.png"],
  ["path", "../images/mapchip2/MapChip/tuti1.png"],
  ["wall", "../images/mapchip2/MapChip/kabe-ue_mori1.png"],
].forEach(([key, src]) => {
  img[key] = new Image();
  img[key].src = src;
});

let state = null;
let pressed = false;

function rnd(seed) {
  let value = seed % 2147483647;
  return () => {
    value = (value * 48271) % 2147483647;
    return value / 2147483647;
  };
}

function loadGallery() {
  const saved = JSON.parse(localStorage.getItem("melhen_endings") || "[]");
  if (!saved.length) {
    galleryEl.textContent = "未回収エンド: まだ夢日記は白紙です。";
    return;
  }
  galleryEl.innerHTML = saved
    .map((id) => `<span class="ending-badge">${ENDINGS[id] || id}</span>`)
    .join("");
}

function rememberEnding(id) {
  const saved = new Set(JSON.parse(localStorage.getItem("melhen_endings") || "[]"));
  saved.add(id);
  localStorage.setItem("melhen_endings", JSON.stringify([...saved]));
}

function startGame(dreamId) {
  const dream = DREAMS[dreamId];
  const seed = Date.now() % 1000000;
  state = {
    dreamId,
    dream,
    rng: rnd(seed),
    floor: 1,
    turn: 0,
    score: 0,
    map: [],
    actors: [],
    player: { kind: "player", x: 2, y: 2, hp: 3, charm: 0 },
    bag: { candy: 1 + dream.fear, wood: 0, brick: 0 },
    sheepSaved: 0,
    wolvesFed: 0,
    sheepLost: 0,
    gameOver: false,
    message: "",
    log: [],
  };
  overlay.classList.remove("is-visible");
  generateFloor();
  addLog(`${dream.label}の夢に落ちた。羊を連れて夜明けの扉を探そう。`);
  draw();
}

function generateFloor() {
  const rng = state.rng;
  const map = Array.from({ length: MAP_H }, (_, y) =>
    Array.from({ length: MAP_W }, (_, x) => {
      if (x === 0 || y === 0 || x === MAP_W - 1 || y === MAP_H - 1) return TERRAIN.wall;
      const n = rng();
      if (n < 0.07 + state.floor * 0.004) return TERRAIN.water;
      if (n < 0.13) return TERRAIN.flower;
      if (n < 0.2) return TERRAIN.path;
      return TERRAIN.grass;
    }),
  );

  carveRoom(map, 1, 1, 5, 5);
  const door = place(map, TERRAIN.door, 17, 4);
  const house = place(map, TERRAIN.house, 17, 5);
  placeMany(map, TERRAIN.candy, 5 + state.floor, 4);
  state.map = map;
  state.door = door;
  state.house = house;
  state.player.x = 2;
  state.player.y = 2;
  state.actors = [state.player];

  for (let i = 0; i < state.dream.sheep - state.sheepSaved - state.sheepLost; i++) {
    state.actors.push({ kind: "sheep", x: 2 + (i % 3), y: 4 + Math.floor(i / 3), calm: 2 });
  }
  for (let i = 0; i < state.dream.dogs; i++) {
    state.actors.push({ kind: "dog", x: 3 + i, y: 2, bark: 3 });
  }
  for (let i = 0; i < state.dream.wolves + state.floor - 1; i++) {
    state.actors.push({ kind: "wolf", x: 18 + Math.floor(rng() * 4), y: 9 + Math.floor(rng() * 4), hungry: 2 + state.dream.fear });
  }
}

function carveRoom(map, x, y, w, h) {
  for (let yy = y; yy < y + h; yy++) {
    for (let xx = x; xx < x + w; xx++) map[yy][xx] = TERRAIN.grass;
  }
}

function placeMany(map, tile, count, margin) {
  for (let i = 0; i < count; i++) place(map, tile, margin, 2);
}

function place(map, tile, minX, minY) {
  for (let i = 0; i < 400; i++) {
    const x = minX + Math.floor(state.rng() * (MAP_W - minX - 1));
    const y = minY + Math.floor(state.rng() * (MAP_H - minY - 1));
    if (walkable(x, y, map) && map[y][x] !== TERRAIN.door && map[y][x] !== TERRAIN.house) {
      map[y][x] = tile;
      return { x, y };
    }
  }
  return { x: minX, y: minY };
}

function walkable(x, y, map = state.map) {
  const tile = map[y]?.[x];
  return tile !== undefined && tile !== TERRAIN.wall && tile !== TERRAIN.water;
}

function addLog(text) {
  state.log.unshift(text);
  state.log = state.log.slice(0, 8);
  logEl.innerHTML = state.log.map((line) => `<li>${line}</li>`).join("");
}

function actorAt(x, y, kinds = null) {
  return state.actors.find((a) => a.x === x && a.y === y && (!kinds || kinds.includes(a.kind)));
}

function movePlayer(dx, dy) {
  if (!state || state.gameOver) return;
  const nx = state.player.x + dx;
  const ny = state.player.y + dy;
  if (!walkable(nx, ny)) {
    addLog("夢の端がやわらかく押し返してくる。");
    return;
  }
  state.player.x = nx;
  state.player.y = ny;
  collectTile();
  resolveTurn("move");
}

function collectTile() {
  const tile = state.map[state.player.y][state.player.x];
  if (tile === TERRAIN.candy) {
    state.bag.candy += 1;
    state.score += 30;
    state.map[state.player.y][state.player.x] = TERRAIN.grass;
    addLog("星砂キャンディを拾った。狼への供え物にもなる。");
  }
  if (tile === TERRAIN.path && state.rng() < 0.35) {
    state.bag.wood += 1;
    state.score += 10;
    addLog("落ち枝を拾った。小屋の材料にできる。");
  }
  if (tile === TERRAIN.flower && state.rng() < 0.25) {
    state.bag.brick += 1;
    state.score += 18;
    addLog("花の下から角砂糖レンガを見つけた。");
  }
}

function resolveTurn(action) {
  state.turn += 1;
  const dieActor = ["羊", "犬", "狼", "夢"][Math.floor(state.rng() * 4)];
  const dieAction = ["移動", "特殊", "ざわめき", "休息"][Math.floor(state.rng() * 4)];
  if (dieActor === "羊") sheepStep();
  if (dieActor === "犬") dogStep();
  if (dieActor === "狼") wolfStep(dieAction === "特殊" ? 2 : 1);
  if (dieActor === "夢") dreamEvent(dieAction);
  dogGuard();
  checkSheepRescue();
  checkFloorExit();
  checkLoss();
  updateHud();
  draw();
}

function sheepStep() {
  const sheep = state.actors.filter((a) => a.kind === "sheep");
  for (const s of sheep) {
    const near = dist(s, state.player) <= 4;
    const target = near ? state.player : state.house;
    stepToward(s, target, near ? 0.8 : 0.45);
  }
  addLog("羊たちが鈴の音を追って歩いた。");
}

function dogStep() {
  const dogs = state.actors.filter((a) => a.kind === "dog");
  const wolves = state.actors.filter((a) => a.kind === "wolf");
  for (const d of dogs) {
    const target = nearest(d, wolves) || state.player;
    stepToward(d, target, 0.75);
  }
  addLog("犬が影の匂いをたどった。");
}

function wolfStep(speed = 1) {
  const wolves = state.actors.filter((a) => a.kind === "wolf");
  for (const w of wolves) {
    for (let i = 0; i < speed; i++) {
      const targets = state.actors.filter((a) => a.kind === "sheep" || a.kind === "player");
      stepToward(w, nearest(w, targets), 0.88);
      const prey = actorAt(w.x, w.y, ["sheep", "player"]);
      if (prey?.kind === "sheep") loseSheep(prey, "狼が羊を夢の霧へ連れ去った。");
      if (prey?.kind === "player") {
        state.player.hp -= 1;
        addLog("狼が主人公の名前を呼んだ。目覚めが遠のく。");
      }
    }
  }
}

function dreamEvent(kind) {
  if (kind === "休息") {
    state.player.hp = Math.min(3, state.player.hp + 1);
    addLog("月が少しだけ眠りを修復した。");
    return;
  }
  if (state.rng() < 0.45) {
    state.bag.candy += 1;
    addLog("夢のポケットにキャンディが増えていた。");
  } else {
    const wolf = { kind: "wolf", x: 18 + Math.floor(state.rng() * 4), y: 3 + Math.floor(state.rng() * 10), hungry: 2 };
    state.actors.push(wolf);
    addLog("遠くで赤ずきんの狼が遠吠えした。");
  }
}

function stepToward(actor, target, chance) {
  if (!target || state.rng() > chance) return randomStep(actor);
  const dx = Math.sign(target.x - actor.x);
  const dy = Math.sign(target.y - actor.y);
  const options = Math.abs(target.x - actor.x) > Math.abs(target.y - actor.y)
    ? [[dx, 0], [0, dy]]
    : [[0, dy], [dx, 0]];
  for (const [mx, my] of options) {
    if (tryMove(actor, mx, my)) return;
  }
  randomStep(actor);
}

function randomStep(actor) {
  const dirs = shuffle([[1, 0], [-1, 0], [0, 1], [0, -1]]);
  for (const [dx, dy] of dirs) if (tryMove(actor, dx, dy)) return;
}

function tryMove(actor, dx, dy) {
  const nx = actor.x + dx;
  const ny = actor.y + dy;
  if (!walkable(nx, ny)) return false;
  if (actor.kind !== "wolf" && actorAt(nx, ny, ["wolf"])) return false;
  actor.x = nx;
  actor.y = ny;
  return true;
}

function shuffle(arr) {
  return arr.sort(() => state.rng() - 0.5);
}

function dist(a, b) {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

function nearest(from, list) {
  return [...list].sort((a, b) => dist(from, a) - dist(from, b))[0];
}

function dogGuard() {
  const wolves = state.actors.filter((a) => a.kind === "wolf");
  const dogs = state.actors.filter((a) => a.kind === "dog");
  for (const wolf of [...wolves]) {
    const guard = dogs.find((d) => dist(d, wolf) <= 1);
    if (guard) {
      removeActor(wolf);
      state.score += 40;
      addLog("犬が狼を夜の外へ追い払った。");
    }
  }
}

function checkSheepRescue() {
  for (const sheep of state.actors.filter((a) => a.kind === "sheep")) {
    if (dist(sheep, state.house) <= 1) {
      removeActor(sheep);
      state.sheepSaved += 1;
      state.score += 60;
      addLog("羊が小さなお菓子の家へ避難した。");
    }
  }
}

function checkFloorExit() {
  if (state.player.x !== state.door.x || state.player.y !== state.door.y) return;
  if (state.floor >= 5) {
    const remainingSheep = state.actors.filter((a) => a.kind === "sheep").length;
    if (state.wolvesFed >= 3 && state.sheepLost === 0) return finish("pacifist");
    if (state.sheepSaved + remainingSheep >= Math.ceil(state.dream.sheep * 0.7)) return finish("dawn");
    return finish("lost");
  }
  state.floor += 1;
  addLog("時計の針がほどけ、次の階層へ降りた。");
  generateFloor();
}

function checkLoss() {
  if (state.player.hp <= 0) finish("devoured");
  if (state.turn >= state.dream.maxTurns) finish("lost");
  const livingSheep = state.actors.filter((a) => a.kind === "sheep").length;
  if (livingSheep + state.sheepSaved <= 0) finish("devoured");
}

function loseSheep(sheep, text) {
  removeActor(sheep);
  state.sheepLost += 1;
  addLog(text);
}

function removeActor(actor) {
  state.actors = state.actors.filter((a) => a !== actor);
}

function waitTurn() {
  if (!state || state.gameOver) return;
  addLog("息をひそめて羊の鈴を数えた。");
  resolveTurn("wait");
}

function bark() {
  if (!state || state.gameOver) return;
  const wolves = state.actors.filter((a) => a.kind === "wolf" && dist(a, state.player) <= 5);
  if (!wolves.length) {
    addLog("犬笛は淡く鳴ったが、近くに狼はいない。");
  } else {
    const wolf = nearest(state.player, wolves);
    removeActor(wolf);
    state.score += 35;
    addLog("犬笛に応えて、狼が夜の縁まで退いた。");
  }
  resolveTurn("bark");
}

function buildShelter() {
  if (!state || state.gameOver) return;
  const costWood = state.bag.brick > 0 ? 1 : 2;
  if (state.bag.wood < costWood) {
    addLog("小屋を編むには落ち枝が足りない。");
    return;
  }
  state.bag.wood -= costWood;
  if (state.bag.brick > 0) state.bag.brick -= 1;
  state.map[state.player.y][state.player.x] = TERRAIN.shelter;
  state.score += 25;
  addLog("避難用の小屋を建てた。羊が近くを通ると安心する。");
  resolveTurn("build");
}

function feedWolf() {
  if (!state || state.gameOver) return;
  const wolves = state.actors.filter((a) => a.kind === "wolf" && dist(a, state.player) <= 2);
  if (state.bag.candy <= 0 || !wolves.length) {
    addLog("供え物を渡せる狼が近くにいない。");
    return;
  }
  state.bag.candy -= 1;
  removeActor(nearest(state.player, wolves));
  state.wolvesFed += 1;
  state.score += 70;
  addLog("キャンディを置くと、狼は羊に牙を向けず森へ帰った。");
  resolveTurn("feed");
}

function finish(id) {
  if (state.gameOver) return;
  if (id === "dawn" && state.sheepSaved >= state.dream.sheep) id = "palace";
  state.gameOver = true;
  rememberEnding(id);
  loadGallery();
  const title = ENDINGS[id];
  const detail = {
    dawn: "羊に見送られ、夜明けの扉から現実へ戻った。",
    pacifist: "狼に供え物を重ね、羊と狼が同じ月を見上げた。",
    palace: "すべての羊がお菓子の家で眠り、夢は甘い宮殿になった。",
    lost: "朝の鐘に間に合わず、夢日記の文字がほどけた。",
    devoured: "赤い月の下で名前を呼ばれ、夢の出口を見失った。",
  }[id];
  overlay.innerHTML = `
    <div class="panel">
      <p class="eyebrow">ending</p>
      <h2>${title}</h2>
      <p class="lead">${detail}</p>
      <p>Score ${state.score} / 救出 ${state.sheepSaved} / 失った羊 ${state.sheepLost} / 和解した狼 ${state.wolvesFed}</p>
      <div class="choice-grid">
        <button data-dream="soft"><strong>ふわふわの夢</strong><span>もう一度、やさしく眠る。</span></button>
        <button data-dream="moon"><strong>月明かりの夢</strong><span>標準の夢へ入る。</span></button>
        <button data-dream="nightmare"><strong>悪夢の入口</strong><span>怖い夢へ挑む。</span></button>
      </div>
      <div class="gallery">${galleryEl.innerHTML}</div>
    </div>`;
  overlay.classList.add("is-visible");
}

function updateHud() {
  const minutes = 22 * 60 + 30 + state.turn * 7;
  const h = Math.floor(minutes / 60) % 24;
  const m = minutes % 60;
  clockEl.textContent = `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
  floorEl.textContent = `${state.floor}F`;
  scoreEl.textContent = `Score ${state.score}`;
  inventoryEl.innerHTML = [
    ["体力", state.player.hp],
    ["羊救出", state.sheepSaved],
    ["キャンディ", state.bag.candy],
    ["落ち枝", state.bag.wood],
    ["レンガ", state.bag.brick],
    ["和解狼", state.wolvesFed],
  ].map(([k, v]) => `<span>${k}<b>${v}</b></span>`).join("");
}

function draw() {
  if (!state) return drawTitle();
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  drawMap();
  drawActors();
  drawVignette();
  updateHud();
}

function drawTitle() {
  ctx.fillStyle = "#25233d";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
}

function drawMap() {
  for (let y = 0; y < VIEW_H; y++) {
    for (let x = 0; x < MAP_W; x++) {
      const tile = state.map[y][x];
      drawTile(tile, x * TILE, y * TILE);
    }
  }
}

function drawTile(tile, px, py) {
  const key = ["grass", "flower", "water", "wall", "path"][tile];
  ctx.fillStyle = colors[key] || colors.grass;
  ctx.fillRect(px, py, TILE, TILE);
  if (tile === TERRAIN.grass) drawGrass(px, py);
  if (tile === TERRAIN.flower) drawFlowers(px, py);
  if (tile === TERRAIN.water) drawWater(px, py);
  if (tile === TERRAIN.wall) drawWall(px, py);
  if (tile === TERRAIN.path) drawPath(px, py);
  if (tile === TERRAIN.candy) drawCandy(px, py);
  if (tile === TERRAIN.house) drawHouse(px, py);
  if (tile === TERRAIN.door) drawDoor(px, py);
  if (tile === TERRAIN.shelter) drawShelter(px, py);
  ctx.strokeStyle = "rgba(50, 40, 55, 0.12)";
  ctx.strokeRect(px, py, TILE, TILE);
}

function drawGrass(x, y) {
  ctx.strokeStyle = "rgba(61, 112, 74, 0.22)";
  for (let i = 0; i < 4; i++) {
    const ox = ((x / TILE) * 11 + i * 9) % 34 + 3;
    const oy = ((y / TILE) * 7 + i * 8) % 30 + 5;
    ctx.beginPath();
    ctx.moveTo(x + ox, y + oy + 7);
    ctx.lineTo(x + ox + 3, y + oy);
    ctx.lineTo(x + ox + 6, y + oy + 7);
    ctx.stroke();
  }
}

function drawFlowers(x, y) {
  drawGrass(x, y);
  for (let i = 0; i < 3; i++) {
    const ox = x + 10 + i * 10;
    const oy = y + 11 + ((x + y + i * 17) % 14);
    ctx.fillStyle = i % 2 ? "#f2c75c" : "#e89ab2";
    ctx.beginPath();
    ctx.arc(ox, oy, 3, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawWater(x, y) {
  ctx.strokeStyle = "rgba(255, 255, 255, 0.45)";
  ctx.lineWidth = 2;
  for (let i = 0; i < 3; i++) {
    ctx.beginPath();
    ctx.moveTo(x + 5, y + 10 + i * 9);
    ctx.quadraticCurveTo(x + 15, y + 5 + i * 9, x + 25, y + 10 + i * 9);
    ctx.quadraticCurveTo(x + 31, y + 14 + i * 9, x + 36, y + 10 + i * 9);
    ctx.stroke();
  }
  ctx.lineWidth = 1;
}

function drawWall(x, y) {
  ctx.fillStyle = "#6f667d";
  ctx.fillRect(x, y + 24, TILE, 16);
  ctx.fillStyle = "#8c849a";
  ctx.fillRect(x + 4, y + 8, 32, 20);
  ctx.strokeStyle = "rgba(45, 36, 48, 0.28)";
  ctx.beginPath();
  ctx.moveTo(x + 4, y + 18);
  ctx.lineTo(x + 36, y + 18);
  ctx.moveTo(x + 14, y + 8);
  ctx.lineTo(x + 14, y + 28);
  ctx.moveTo(x + 27, y + 8);
  ctx.lineTo(x + 27, y + 28);
  ctx.stroke();
}

function drawPath(x, y) {
  ctx.fillStyle = "rgba(255, 255, 255, 0.22)";
  for (let i = 0; i < 9; i++) {
    const ox = (i * 13 + x + y) % 38;
    const oy = (i * 7 + x) % 38;
    ctx.fillRect(x + ox, y + oy, 2, 2);
  }
}

function drawActors() {
  for (const a of state.actors) {
    const px = a.x * TILE + TILE / 2;
    const py = a.y * TILE + TILE / 2;
    if (a.kind === "player") drawPlayer(px, py);
    if (a.kind === "sheep") drawSheep(px, py);
    if (a.kind === "dog") drawDog(px, py);
    if (a.kind === "wolf") drawWolf(px, py);
  }
}

function drawPlayer(x, y) {
  ctx.fillStyle = "#ffe0eb";
  ctx.beginPath();
  ctx.arc(x, y - 4, 12, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#6f5a93";
  ctx.fillRect(x - 9, y + 4, 18, 16);
  ctx.fillStyle = "#2d2430";
  ctx.fillRect(x - 5, y - 7, 3, 3);
  ctx.fillRect(x + 4, y - 7, 3, 3);
}

function drawSheep(x, y) {
  ctx.fillStyle = "#fff7f2";
  for (let i = 0; i < 5; i++) {
    ctx.beginPath();
    ctx.arc(x - 10 + i * 5, y, 8, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = "#5f5362";
  ctx.fillRect(x + 8, y - 4, 8, 8);
}

function drawDog(x, y) {
  ctx.fillStyle = "#a86f4c";
  ctx.fillRect(x - 13, y - 7, 22, 15);
  ctx.fillStyle = "#74442f";
  ctx.fillRect(x + 6, y - 12, 10, 12);
  ctx.fillStyle = "#f4d5b1";
  ctx.fillRect(x + 11, y - 8, 3, 3);
}

function drawWolf(x, y) {
  ctx.fillStyle = state.dreamId === "nightmare" ? "#4b3340" : "#657184";
  ctx.beginPath();
  ctx.moveTo(x - 15, y + 10);
  ctx.lineTo(x - 8, y - 14);
  ctx.lineTo(x + 2, y - 4);
  ctx.lineTo(x + 12, y - 14);
  ctx.lineTo(x + 16, y + 10);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "#f2d36f";
  ctx.fillRect(x - 5, y - 2, 4, 4);
  ctx.fillRect(x + 6, y - 2, 4, 4);
}

function drawCandy(x, y) {
  ctx.fillStyle = colors.candy;
  ctx.beginPath();
  ctx.arc(x + 20, y + 20, 9, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#d96f89";
  ctx.fillRect(x + 17, y + 11, 6, 18);
}

function drawHouse(x, y) {
  ctx.fillStyle = "#f8dce2";
  ctx.fillRect(x + 8, y + 17, 24, 18);
  ctx.fillStyle = "#c35e78";
  ctx.beginPath();
  ctx.moveTo(x + 5, y + 18);
  ctx.lineTo(x + 20, y + 5);
  ctx.lineTo(x + 35, y + 18);
  ctx.fill();
}

function drawDoor(x, y) {
  ctx.fillStyle = "#574a84";
  ctx.fillRect(x + 11, y + 6, 18, 30);
  ctx.fillStyle = "#f6d46b";
  ctx.fillRect(x + 25, y + 21, 3, 3);
}

function drawShelter(x, y) {
  ctx.fillStyle = colors.shelter;
  ctx.fillRect(x + 7, y + 18, 26, 16);
  ctx.fillStyle = "#8c7444";
  ctx.beginPath();
  ctx.moveTo(x + 5, y + 19);
  ctx.lineTo(x + 20, y + 8);
  ctx.lineTo(x + 35, y + 19);
  ctx.fill();
}

function drawVignette() {
  const g = ctx.createRadialGradient(480, 300, 160, 480, 300, 620);
  g.addColorStop(0, "rgba(255,255,255,0)");
  g.addColorStop(1, state.dreamId === "nightmare" ? "rgba(58,24,45,0.38)" : "rgba(45,35,74,0.22)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
}

document.addEventListener("keydown", (e) => {
  if (e.repeat || pressed) return;
  pressed = true;
  const key = e.key.toLowerCase();
  if (key === "arrowup" || key === "w") movePlayer(0, -1);
  if (key === "arrowdown" || key === "s") movePlayer(0, 1);
  if (key === "arrowleft" || key === "a") movePlayer(-1, 0);
  if (key === "arrowright" || key === "d") movePlayer(1, 0);
  if (key === "." || key === " ") waitTurn();
  if (key === "b") bark();
  if (key === "h") buildShelter();
  if (key === "f") feedWolf();
  if (key === "r") location.reload();
});

document.addEventListener("keyup", () => {
  pressed = false;
});

document.addEventListener("click", (e) => {
  const dream = e.target.closest("[data-dream]")?.dataset.dream;
  if (dream) startGame(dream);
});

document.querySelector("#waitBtn").addEventListener("click", waitTurn);
document.querySelector("#barkBtn").addEventListener("click", bark);
document.querySelector("#buildBtn").addEventListener("click", buildShelter);
document.querySelector("#feedBtn").addEventListener("click", feedWolf);

loadGallery();
drawTitle();

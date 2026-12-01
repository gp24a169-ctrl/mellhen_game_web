// ゲームの定数・データ定義（DOM 非依存）

export const MIN_PER_TURN = 5; // 1ターン = 5分
export const WAKE_TIME = 6 * 60 + 24 * 60; // 06:00 (翌日) を 22:30 起点の通し分で表す → 1800
export const MIDNIGHT = 24 * 60; // 1440
export const FLOOR_TARGET_TURNS = 16; // この手番数を超えて同じ階層にいると「夢が深く」なる
export const MAX_ITEMS = 5;

/** 寝る前の支度（導入パート）。choice id → 効果 */
export const BEDROOM = {
  hug: {
    label: "抱いて眠るもの",
    options: [
      { id: "sheep", name: "ひつじの抱き枕", desc: "羊 +1。夢がおだやかになる。", fx: { sheep: 1 } },
      { id: "wolf", name: "オオカミのぬいぐるみ", desc: "狼が最初から少しだけ打ち解けている。", fx: { affinity: 1 } },
      { id: "dog", name: "いぬのぬいぐるみ", desc: "牧羊犬が速く、遠くまで追い払える。", fx: { dogSpeed: 1 } },
    ],
  },
  pose: {
    label: "寝かた",
    options: [
      { id: "back", name: "あおむけ", desc: "ふつうの夢。", fx: {} },
      { id: "side", name: "よこむき", desc: "キャンディ +3。狼が1匹増える。", fx: { candy: 3, wolves: 1 } },
      { id: "prone", name: "うつぶせ", desc: "悪夢。狼が速く、悪夢の狼が最初から現れる。", fx: { nightmare: true } },
    ],
  },
  before: {
    label: "眠る前にしたこと",
    options: [
      { id: "milk", name: "ホットミルク", desc: "キャンディ +2。夢の深さが浅く始まる。", fx: { candy: 2 } },
      { id: "book", name: "絵本を読んだ", desc: "ランタンを持って始まる。出来事の結末が少し読める。", fx: { item: "lantern", hints: true } },
      { id: "phone", name: "スマホを見ていた", desc: "夢が深く(+20)、ざわざわした出来事が増える。", fx: { depth: 20, chaos: true } },
    ],
  },
  count: {
    label: "何匹目で眠れた？",
    options: [
      { id: "4", name: "4匹目", desc: "羊4匹。22:30に眠りにつく。", fx: { baseSheep: 4, start: 22 * 60 + 30 } },
      { id: "7", name: "7匹目", desc: "羊7匹。23:00に眠りにつく。", fx: { baseSheep: 7, start: 23 * 60 } },
      { id: "10", name: "10匹目", desc: "羊10匹。23:30に眠りにつく（夜が短い）。", fx: { baseSheep: 10, start: 23 * 60 + 30 } },
    ],
  },
};

export const FLOORS = [
  {
    id: 1, key: "floor1", name: "ひつじが丘", sub: "Counting-Sheep Hills",
    shards: 2, wolves: [["wolf", 1]], loop: 26,
    mats: { straw: 5, wood: 2, brick: 1, sugar: 0 },
    tint: "rgba(120,90,170,0.10)", music: 0,
    intro: "柵をひとつ越えるたびに、羊がひとつ数えられる。ここは眠りの入口の丘。",
  },
  {
    id: 2, key: "floor2", name: "真夜中の舞踏庭園", sub: "Midnight Ballroom Garden",
    shards: 2, wolves: [["wolf", 2]], loop: 28,
    mats: { straw: 2, wood: 3, brick: 2, sugar: 1 },
    tint: "rgba(70,90,170,0.16)", music: 1,
    intro: "時計塔の鐘が鳴ると、魔法はとけてしまう。ガラスの靴はほどほどに。",
  },
  {
    id: 3, key: "floor3", name: "みっつの家の村", sub: "Village of Three Houses",
    shards: 3, wolves: [["wolf", 1], ["big", 1]], loop: 28, extraBuild: 1,
    mats: { straw: 3, wood: 3, brick: 3, sugar: 0 },
    tint: "rgba(110,80,140,0.14)", music: 2,
    intro: "ふーっと吹けば、わらの家も木の家も飛んでいく。れんがは重いけれど頼もしい。",
  },
  {
    id: 4, key: "floor4", name: "お菓子の森", sub: "Candy Forest",
    shards: 3, wolves: [["wolf", 2], ["nightmare", 1]], loop: 30, witch: true,
    mats: { straw: 0, wood: 1, brick: 2, sugar: 5 },
    tint: "rgba(120,60,140,0.18)", music: 3,
    intro: "甘い匂いの奥に、お菓子の家の土台がある。魔女はにこにこ笑っている。",
  },
  {
    id: 5, key: "floor5", name: "嵐の谷と夜明け", sub: "Stormy Valley before Dawn",
    shards: 3, wolves: [["wolf", 2], ["nightmare", 1]], loop: 30, white: true, final: true,
    mats: { straw: 1, wood: 2, brick: 3, sugar: 1 },
    tint: "rgba(40,50,110,0.22)", music: 4,
    intro: "嵐の夜は、だれが隣にいるのか分からない。谷の向こうに夜明けの扉がある。",
  },
];

export const DAYDREAM_FLOOR = {
  id: 0, key: "floor1", name: "ひなたの丘", sub: "Daydream Hills",
  shards: 2, wolves: [], loop: 22, daydream: true, final: true,
  mats: { straw: 3, wood: 2, brick: 1, sugar: 3 },
  tint: "rgba(255,230,160,0.18)", music: 5,
  intro: "まだお日さまが高い。ひだまりの丘で、羊たちがうとうとしている。",
};

export const WOLF_KINDS = {
  wolf: { name: "オオカミ", sprite: "wolf", speed: 1, appetite: 2, sheepCost: 1, befriend: 2 },
  nightmare: { name: "悪夢のオオカミ", sprite: "wolf_nightmare", speed: 2, appetite: 3, sheepCost: 2, befriend: 3 },
  big: { name: "おおきなオオカミ", sprite: "wolf_big", speed: 1, appetite: 4, sheepCost: 2, befriend: 3, blows: true },
  white: { name: "白いオオカミ", sprite: "wolf_white", speed: 1, appetite: 1, sheepCost: 0, befriend: 1, sacred: true },
};

export const ITEMS = {
  whistle: { name: "犬笛", icon: "whistle", price: 3, desc: "牧羊犬がいちばん近い狼を巣まで追い返す。距離は関係なし。" },
  slipper: { name: "ガラスの靴", icon: "slipper", price: 3, magic: true, desc: "このターンの出目 +3。魔法の品：鐘が鳴ると消える。" },
  lantern: { name: "ランタン", icon: "lantern", price: 2, desc: "このターン、狼はあなたに近づけない。" },
  crumbs: { name: "パンくず", icon: "crumbs", price: 2, desc: "このターンの出目を1〜6から選べる。" },
  milk: { name: "ホットミルク", icon: "milk", price: 2, desc: "夢の深さ −25。" },
  thermos: { name: "魔法瓶のミルク", icon: "milk", price: 2, magic: true, desc: "夢の深さ −40。ただし魔法瓶なので鐘が鳴ると割れる。" },
  moondrop: { name: "ムーンドロップ", icon: "moondrop", price: 3, desc: "数のダイスを2個振る。夢の深さ +10。" },
  pillow: { name: "ふかふか枕", icon: "pillow", price: 3, desc: "持っているだけで、狼の襲撃を1回ふわりと防ぐ。" },
  bell: { name: "ひつじの鈴", icon: "bell", price: 3, desc: "迷子の子羊をすべて群れに呼び戻す。" },
  pumpkin: { name: "かぼちゃの馬車", icon: "pumpkin", price: 0, magic: true, desc: "星のかけらの場所まで一気に走る。魔法の品。" },
};

export const SHOP_STOCK = ["whistle", "lantern", "crumbs", "milk", "pillow", "bell", "moondrop", "slipper", "thermos"];

export const MATERIALS = {
  straw: { name: "わら", icon: "straw", price: 1 },
  wood: { name: "木材", icon: "wood", price: 2 },
  brick: { name: "れんが", icon: "brick", price: 3 },
  sugar: { name: "お砂糖", icon: "sugar", price: 2 },
};

export const SHELTERS = {
  straw: { name: "わらの小屋", cost: { straw: 2 }, hp: 1 },
  wood: { name: "木の小屋", cost: { wood: 2 }, hp: 2 },
  brick: { name: "れんがの家", cost: { brick: 3 }, hp: 3, windproof: true },
};
export const CANDY_HOUSE_COST = { sugar: 3, brick: 2, wood: 1 };

/** マスの種類。weight は生成時の出現率 */
export const SPACES = {
  start: { name: "はじまり", color: "#fff4d6", ring: "#e9c46a" },
  clover: { name: "クローバー", color: "#cfeedd", ring: "#7cc4a0", weight: 34, desc: "キャンディがもらえる" },
  red: { name: "悪夢", color: "#f3c1cf", ring: "#c0506f", weight: 13, desc: "悪い夢を見る" },
  event: { name: "ふしぎ", color: "#e6dbff", ring: "#9a7fe0", weight: 21, desc: "夢の出来事" },
  mat: { name: "素材", color: "#fbe7c6", ring: "#d39c4e", weight: 15, desc: "家の素材が拾える" },
  clock: { name: "時計", color: "#d7ebff", ring: "#6e9ad6", weight: 4, desc: "時間がゆがむ" },
  pen: { name: "羊の囲い", color: "#fff9ee", ring: "#c9a56a", desc: "迷った羊が待っている" },
  shop: { name: "ヤギの行商", color: "#ffe2ef", ring: "#e087a8", desc: "キャンディで買い物" },
  build: { name: "建築地", color: "#efe3d0", ring: "#9c7b55", desc: "小屋を建てられる" },
  witch: { name: "お菓子の家の土台", color: "#ffd9e8", ring: "#c5487a", desc: "お菓子の家を建てる" },
  den: { name: "狼の巣", color: "#d9cce6", ring: "#5d4a78", desc: "狼が眠るところ" },
  door: { name: "夢の扉", color: "#fff0fb", ring: "#d77fc0", desc: "星のかけらが揃えば開く" },
  gift: { name: "おくりもの", color: "#fff1c9", ring: "#e0a43a", desc: "アイテムがひとつもらえる（一度だけ）" },
};

/**
 * 分かれ道の種類。chord = 内側の近道、ほかは外まわりの小道。
 * weights: 道の上のマスの出やすさ / extra: ループより何マス長いか / gift: おくりものマスを置く
 */
export const ROUTES = {
  loop: { name: "いつもの道", color: "rgba(230,160,190,0.75)", fill: "rgba(255,248,238,0.95)" },
  chord: { name: "近道", hint: "近いけれど、何が出るかはわからない", color: "rgba(160,130,220,0.75)", fill: "rgba(240,232,255,0.95)" },
  flower: { name: "花の小道", hint: "少し遠まわり。キャンディが多い", extra: 1, weights: { clover: 60, event: 20, mat: 20 }, color: "rgba(95,179,138,0.8)", fill: "rgba(232,250,238,0.95)" },
  junk: { name: "がらくた道", hint: "家の素材がたくさん落ちている", extra: 0, weights: { mat: 60, clover: 25, event: 15 }, color: "rgba(211,156,78,0.85)", fill: "rgba(255,243,224,0.95)" },
  night: { name: "悪夢の小道", hint: "悪い夢が多い。そのかわり、おくりものが眠っている", extra: 0, weights: { red: 50, event: 35, clock: 15 }, gift: true, color: "rgba(192,80,111,0.8)", fill: "rgba(250,226,234,0.95)" },
  mystery: { name: "ふしぎの小道", hint: "夢の出来事と、ゆがんだ時計", extra: 0, weights: { event: 55, clover: 25, clock: 20 }, color: "rgba(122,99,201,0.8)", fill: "rgba(236,230,255,0.95)" },
};
export const LANE_ROUTES = ["flower", "junk", "night", "mystery"];

/** おくりものマスから出るアイテム */
export const GIFT_ITEMS = ["whistle", "lantern", "crumbs", "milk", "pillow", "bell", "moondrop"];

export const ENDINGS = {
  dawn: { title: "夜明けの見送り", cg: "end_dawn", order: 1,
    hint: "羊を連れて、夜明けの扉までたどり着く。",
    text: "扉の向こうから、朝の匂いがした。\nふり返ると、羊たちが丘の上で並んでいる。いち、に、さん……数えなくても、ちゃんとそこにいる。\n「また眠れない夜があったら、数えにきてね」\nメルは手をふって、光の中へ歩きだした。" },
  tea: { title: "羊と狼のお茶会", cg: "end_tea", order: 2,
    hint: "狼と4匹以上仲良くなり、一度も羊を差し出さずに夜明けへ。",
    text: "夜明け前の草はらに、レースのテーブルクロス。\n羊はクッキーを、狼は紅茶を。だれも、だれも食べられない。\n「嵐の夜にだって、友だちはできるんだよ」\n白いオオカミが静かにうなずいた。メルはそのお茶会の最後の一杯を飲みほして、目をさました。" },
  candy: { title: "お菓子の家", cg: "end_candy", order: 3,
    hint: "お菓子の森でお菓子の家を完成させ、夜明けへ。",
    text: "わらでも、木でも、れんがでもない。\nお砂糖とビスケットでつくった、世界でいちばんおいしい避難所。\n狼はドアをノックして、お茶に呼ばれるのを待っている。\n夢の地図に、メルの家がひとつ増えた。" },
  captured: { title: "夢のとりこ", cg: "end_captured", order: 4,
    hint: "夢に深く沈みすぎると……。",
    text: "あったかい。ふわふわ。なにも怖くない。\n時計の針はもう動かない。朝は、もう来ない。\nバクが鼻先でそっとリボンを結びなおす。\n「おやすみ、メル。ずっと、ずっと」" },
  redmoon: { title: "赤い月", cg: "end_redmoon", order: 5,
    hint: "羊が一匹もいないときに、狼につかまる。",
    text: "差し出せるものは、もう何もなかった。\n赤い月が、まばたきもせずに見下ろしている。\n草の上には、三日月の杖と、片方だけのスリッパ。\n——目覚ましが鳴るまで、まだ何時間もある。" },
  lost: { title: "迷子の羊飼い", cg: "end_lost", order: 6,
    hint: "羊を一匹も連れずに扉をくぐる。",
    text: "扉は開いた。でも、ついてくる足音はひとつもない。\n霧の中で、ちいさな鈴が鳴った気がした。\n百匹のうちの一匹を探しにいく羊飼いの話を、メルは思い出していた。\n今夜は、全部いなくなってしまった。" },
  morning: { title: "ふつうの朝", cg: "end_morning", order: 7,
    hint: "6:00の目覚ましが鳴るまで、扉にたどり着けない。",
    text: "ジリリリリ。\n6:00。カーテンのすきまから、いつもの朝。\nどんな夢を見ていたんだっけ。羊が、いたような。\nメルは夢日記に一行だけ書いた。『ひつじ。たくさん。』" },
  daydream: { title: "白昼夢", cg: "end_daydream", order: 8, secret: true,
    hint: "まだ明るいうちに眠ったら……？（寝室の時計）",
    text: "チャイムの音で目をあけると、窓の外を羊がひとつ、雲になって流れていった。\n昼の夢は短くて、まぶしくて、少しだけ得をした気分。\n「……いまの、ほんとうに夢？」" },
  swapped: { title: "鏡の中のわたし", cg: "end_swapped", order: 9, secret: true,
    hint: "鏡のかけらを集めすぎると、だれかが代わりに起きる。",
    text: "「おはよう」と、ベッドの上のわたしが言った。\nちがう。それはわたしじゃない。\n鏡を内側からたたいても、声は届かない。\nもうひとりのメルは、完璧な笑顔で夢日記を閉じた。" },
  chaos: { title: "まざりあう朝", cg: "end_chaos", order: 10, secret: true,
    hint: "画面の光を見たまま眠り、深い夢のまま扉をくぐる。",
    text: "目覚ましを止めて外に出ると、横断歩道を羊がわたっていた。\n空にはスマホの通知がぷかぷか浮かんでいる。\nどこまでが夢で、どこからが朝なのか、もうだれにも分からない。\n「……ま、いっか」" },
};

/** 「今日の出来事」：階層移動のロード中に表示する（企画書：夢は今日の出来事からつくられる） */
export const TODAY_LINES = [
  "今日の出来事：給食のプリンをじゃんけんで勝ち取った。",
  "今日の出来事：帰り道、知らない犬にずっとついてこられた。",
  "今日の出来事：理科の時間に時計の針の仕組みを習った。",
  "今日の出来事：友だちと『オオカミが来たぞ』の劇の練習をした。",
  "今日の出来事：図書室で古い童話集を見つけた。",
  "今日の出来事：おばあちゃんから手編みの靴下が届いた。",
  "今日の出来事：雨の匂いがして、少しだけ眠かった。",
  "今日の出来事：鏡の前で前髪を切って、ちょっと失敗した。",
  "今日の出来事：駄菓子屋で当たりのキャンディが出た。",
  "今日の出来事：夕焼けがやけにピンク色だった。",
];

export function fmtTime(min) {
  const m = ((min % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

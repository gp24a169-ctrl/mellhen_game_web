// 夢の出来事カード（？マス）、悪夢カード（悪夢マス）、月の出来事（夢のダイス「月」）。
// run(s, o) は結果の文章を返す。
import {
  addCandy, addSheep, loseSheep, addDepth, addMat, addItem, addTime, spawnLamb, relocateStar,
  nearestHostile, wolfToDen, say, sfx, chance, pick,
} from "./effects.js";
import { MIDNIGHT } from "./data.js";
import { forwardDistance, nodesWithin } from "./board.js";

const ALL = [1, 2, 3, 4, 5];

function befriendStep(s, o, w, n = 1) {
  w.aff += n;
  if (!w.friend && w.aff >= kindBefriend(w)) {
    w.friend = true;
    s.stats.befriended += 1;
    o.fx.push({ t: "heart", who: `wolf:${w.id}` });
    sfx(o, "friend");
    return true;
  }
  return false;
}
function kindBefriend(w) {
  return { wolf: 2, nightmare: 3, big: 3, white: 1 }[w.kind];
}
export { befriendStep };

function allWolvesAff(s, o, n) {
  let made = 0;
  s.wolves.filter((w) => !w.friend).forEach((w) => {
    if (befriendStep(s, o, w, n)) made++;
  });
  return made;
}

function starNear(s, o) {
  const ahead = s.board.nodes.filter((n) => {
    const d = forwardDistance(s.board, s.girl.node, n.id);
    return d >= 1 && d <= 3 && !["door", "den", "shop", "witch"].includes(n.type);
  });
  if (ahead.length) {
    s.star = pick(s.rng, ahead).id;
    o.fx.push({ t: "star", node: s.star });
  }
}

export const EVENTS = [
  {
    id: "wolfboy", floors: [1, 2, 3], weight: 3, sprite: "lamb", title: "オオカミが来たぞー！",
    text: "丘の上で男の子が叫んでいる。「オオカミが来たぞー！」\nでも、この子はきのうも同じことを言っていた気がする。",
    choices: [
      { label: "信じて身をかくす", hint: "近くに本当に狼がいれば助かる",
        run(s, o) {
          const h = nearestHostile(s, s.girl.node);
          if (h && h.dist <= 4) {
            h.wolf.sleep = Math.max(h.wolf.sleep, 2);
            return "本当に来ていた！ 草むらで息をひそめると、狼はあなたを見失った。";
          }
          addDepth(s, o, 4);
          return "……何も来なかった。男の子はけらけら笑って走っていった。";
        } },
      { label: "「うそでしょ」と笑う", hint: "近くに狼がいると危ない",
        run(s, o) {
          const h = nearestHostile(s, s.girl.node);
          if (h && h.dist <= 4) {
            loseSheep(s, o, 1, "本当だった。騒ぎにまぎれて羊が1匹さらわれた。");
            s.stats.lambsLost += 1;
            return "今日に限って、本当だった。";
          }
          addCandy(s, o, 2);
          return "男の子はばつが悪そうに、キャンディを2つくれた。";
        } },
      { label: "いっしょに羊を数える",
        run(s, o) { addDepth(s, o, -8); return "いち、に、さん……男の子はすぐに寝息を立てた。夢の中で眠るなんて、変なの。"; } },
    ],
  },
  {
    id: "redhood", floors: [1, 4], weight: 2, sprite: null, title: "赤いずきんの女の子",
    text: "赤いずきんの女の子が、お見舞いのかごを抱えて道をたずねてきた。\n「おばあさんの家って、どっち？」",
    choices: [
      { label: "近道を教える", hint: "キャンディ。でも狼も道を聞いていたかも",
        run(s, o) {
          addCandy(s, o, 3);
          const h = nearestHostile(s, s.girl.node);
          if (h) h.wolf.sleep = 0;
          return "女の子はキャンディを分けてくれた。木の陰で、だれかが耳をそばだてていた気がする。";
        } },
      { label: "森の入口まで送る", hint: "時間はかかるが、お礼をもらえる",
        run(s, o) { addTime(s, o, 10); addItem(s, o, "lantern"); return "お礼にランタンをもらった。「狼さんにも、やさしくね」"; } },
      { label: "寄り道しないでね、と忠告する",
        run(s, o) { addDepth(s, o, -4); addCandy(s, o, 1); return "「はーい！」元気な返事。きっと寄り道する。"; } },
    ],
  },
  {
    id: "lostlamb", floors: ALL, weight: 3, sprite: "lamb", title: "迷える子羊",
    text: "遠くで、ちいさな鈴の音がする。\n百匹のうち一匹がいなくなっても、羊飼いは探しにいく——そんな話を思い出した。",
    choices: [
      { label: "探しにいく", hint: "時間 +15分。羊と、なにかの加護",
        run(s, o) {
          addTime(s, o, 15);
          addSheep(s, o, 1);
          s.blessing += 1;
          return "霧の奥で子羊を抱きあげた。帰り道、白い影がこちらを見ていた。（白いオオカミの加護 +1）";
        } },
      { label: "群れのそばにいる",
        run(s, o) { addDepth(s, o, -3); return "鈴の音は、だんだん遠くなっていった。"; } },
    ],
  },
  {
    id: "flystrike", floors: [1, 2, 3], weight: 2, sprite: "sheep", title: "かゆがる羊",
    text: "一匹の羊が、しきりに柵に体をこすりつけている。\n毛の奥に、なにかいる……？ 羊の病気は見つけにくいと本に書いてあった。",
    choices: [
      { label: "キャンディ2つで薬草を買って手当て", req: (s) => s.candy >= 2, reqText: "キャンディ2",
        run(s, o) { addCandy(s, o, -2); addDepth(s, o, -3); return "毛を刈って薬を塗ると、羊はほっとしたように鳴いた。"; } },
      { label: "しばらく様子を見る", hint: "運しだい",
        run(s, o) {
          if (chance(s.rng, 0.5)) return "気のせいだったみたい。羊はもう草を食べている。";
          loseSheep(s, o, 1, "手当てが遅れて、羊が1匹弱ってしまった。");
          s.stats.lambsLost += 1;
          return "……見つけたときには、もう遅かった。";
        } },
    ],
  },
  {
    id: "goat", floors: [1, 2, 3, 4], weight: 2, sprite: "goat", title: "群れに入りたいヤギ",
    text: "気の強そうなヤギが、群れに入りたそうにこちらを見ている。\n羊の群れにヤギを混ぜると、群れがまとまるという話がある。",
    choices: [
      { label: "群れに入れる", hint: "この階層では羊がはぐれなくなる",
        run(s, o) { s.goatJoined = true; sfx(o, "baa"); return "ヤギが先頭に立つと、羊たちはぴたりと並んで歩きはじめた。"; } },
      { label: "キャンディをあげて見送る", req: (s) => s.candy >= 1, reqText: "キャンディ1",
        run(s, o) { addCandy(s, o, -1); addItem(s, o, "bell"); return "ヤギはお礼に、首の鈴をくれた。"; } },
    ],
  },
  {
    id: "pigs", floors: [3], weight: 5, sprite: null, title: "三匹の子ぶたの交換所",
    text: "三匹の子ぶたが、建築資材の交換所を開いていた。\n「わらは軽い、木はほどほど、れんがは重い。でも狼にはれんがだよ」",
    choices: [
      { label: "わら2 → 木1", req: (s) => s.mats.straw >= 2, reqText: "わら2",
        run(s, o) { addMat(s, o, "straw", -2); addMat(s, o, "wood", 1); return "わらを木材に交換した。"; } },
      { label: "木2 → れんが1", req: (s) => s.mats.wood >= 2, reqText: "木材2",
        run(s, o) { addMat(s, o, "wood", -2); addMat(s, o, "brick", 1); return "木材をれんがに交換した。"; } },
      { label: "キャンディ3 → れんが1", req: (s) => s.candy >= 3, reqText: "キャンディ3",
        run(s, o) { addCandy(s, o, -3); addMat(s, o, "brick", 1); return "キャンディでれんがを買った。"; } },
      { label: "またこんど", run() { return "子ぶたたちは手をふった。"; } },
    ],
  },
  {
    id: "godmother", floors: [2], weight: 4, sprite: null, title: "魔法使いのおばあさん",
    text: "星くずの杖をもったおばあさんが現れた。\n「舞踏会に遅れちゃうよ！ ほら、魔法をかけてあげよう」\n——魔法は、鐘が鳴るまで。",
    choices: [
      { label: "かぼちゃの馬車をもらう", hint: "星のかけらまで一気に走れる",
        run(s, o) { addItem(s, o, "pumpkin"); return "ぽん！ かぼちゃが馬車になった。"; } },
      { label: "ガラスの靴をもらう", hint: "出目 +3",
        run(s, o) { addItem(s, o, "slipper"); return "足もとがきらきらした。サイズはぴったり。"; } },
      { label: "「魔法はいらない」",
        run(s, o) { addCandy(s, o, 3); return "おばあさんは少しさびしそうに笑って、キャンディを3つくれた。"; } },
    ],
  },
  {
    id: "clocktower", floors: [2], weight: 3, sprite: null, title: "くるう時計塔",
    text: "時計塔の針が、ひとりでにぐるぐる回っている。\n手をのばせば、針にとどきそう。",
    choices: [
      { label: "針を戻す", hint: "時間 −15分。夢は深くなる",
        run(s, o) { addTime(s, o, -15); addDepth(s, o, 8); return "カチ、カチ、カチ。夜が少しだけ長くなった。"; } },
      { label: "針を進める", hint: "時間 +15分。キャンディ +4",
        run(s, o) { addTime(s, o, 15); addCandy(s, o, 4); return "針の先から、キャンディがこぼれ落ちてきた。"; } },
      { label: "見なかったことにする", run() { return "知らないふり。"; } },
    ],
  },
  {
    id: "midnightstairs", floors: [2], weight: 3, sprite: null, title: "階段のガラスの靴",
    cond: (s) => s.time < MIDNIGHT,
    text: "「12時までに帰らなきゃ！」\nドレスの女の子が階段を駆けおりていった。踊り場に、ガラスの靴が片方。",
    choices: [
      { label: "拾ってはいてみる", hint: "出目 +3。12時の鐘で消える",
        run(s, o) { addItem(s, o, "slipper"); return "ぴったり。でも、これはきっと借りもの。"; } },
      { label: "追いかけて届ける", hint: "時間 +10分",
        run(s, o) { addTime(s, o, 10); addCandy(s, o, 4); return "女の子は何度もお辞儀をして、キャンディをくれた。"; } },
    ],
  },
  {
    id: "storm", floors: [3, 5], weight: 4, sprite: null, title: "あらしの夜の小屋",
    text: "ひどい嵐。まっくらな小屋に飛びこむと、先に誰かが雨宿りしていた。\n息づかいだけが聞こえる。においは、雨でよく分からない。",
    choices: [
      { label: "夜どおしおしゃべりする", hint: "だれかと打ち解けるかも",
        run(s, o) {
          addDepth(s, o, 5);
          const h = nearestHostile(s, s.girl.node);
          if (h && h.wolf.kind !== "white") {
            const f = befriendStep(s, o, h.wolf, 2);
            return f
              ? `朝、「また会おう」と言った声は、少しだけ低かった。（${h.wolf.kind === "nightmare" ? "悪夢の" : ""}オオカミと友だちになった）`
              : "笑い声が二つ重なった。相手は少し、こちらを好きになったみたい。";
          }
          addCandy(s, o, 2);
          return "相手は羊飼いのおじいさんだった。キャンディを2つくれた。";
        } },
      { label: "だまって朝を待つ", run(s, o) { addTime(s, o, 10); return "雨の音を数えているうちに、嵐は過ぎていった。"; } },
    ],
  },
  {
    id: "shrine", floors: [3, 5], weight: 3, sprite: "wolf_white", title: "大神の祠",
    text: "山道に小さな祠がある。古い札には『大神』の文字。\nむかし、このあたりでは狼は神さまの使いだったらしい。",
    choices: [
      { label: "キャンディを2つ供える", req: (s) => s.candy >= 2, reqText: "キャンディ2", hint: "白いオオカミの加護 +1",
        run(s, o) { addCandy(s, o, -2); s.blessing += 1; sfx(o, "chime"); return "風が止まり、どこかで遠吠えがひとつ。（白いオオカミの加護 +1）"; } },
      { label: "手を合わせるだけ", run(s, o) { addDepth(s, o, -6); return "しんとした空気で、頭がすっきりした。"; } },
    ],
  },
  {
    id: "fenrir", floors: [4, 5], weight: 2, sprite: null, title: "しばられた大きな狼",
    text: "光るリボンでぐるぐる巻きにされた、山のように大きな狼が眠っている。\nリボンの結び目が、ゆるみかけている。",
    choices: [
      { label: "リボンを結びなおす", run(s, o) { addTime(s, o, 5); addCandy(s, o, 2); return "大きな狼は寝言で「ありがと」と言った。……たぶん。"; } },
      { label: "そっとほどいてあげる", hint: "狼たち全員と少し打ち解ける。代わりに……",
        run(s, o) {
          const n = allWolvesAff(s, o, 1);
          const w = { id: s.nextId++, kind: "wolf", node: s.board.den, aff: 0, friend: false, sleep: 1 };
          s.wolves.push(w);
          o.fx.push({ t: "spawn", who: `wolf:${w.id}`, node: w.node });
          return `自由になった大狼は、遠吠えをひとつ残して夜に溶けた。狼たちの目が、少しやさしくなった。${n ? `（${n}匹と友だちに）` : ""}でも、巣から新しい足音がする。`;
        } },
      { label: "見なかったことにする", run() { return "そっと通りすぎた。"; } },
    ],
  },
  {
    id: "wolfmother", floors: [2, 3, 4, 5], weight: 2, sprite: "wolf", title: "狼のおかあさん",
    text: "母狼が、ふたりの人間の赤ちゃんに寄りそって眠っている。\nむかし、狼に育てられた双子が国をつくったという話があった。",
    choices: [
      { label: "毛布をかけてあげる", hint: "狼たちと少し打ち解ける",
        run(s, o) { addTime(s, o, 5); const n = allWolvesAff(s, o, 1); return `母狼は片目をあけて、またとじた。${n ? `（${n}匹と友だちに）` : "狼たちの気配がやわらいだ。"}`; } },
      { label: "そっと離れる", run() { return "起こさないように、つま先で。"; } },
    ],
  },
  {
    id: "baku", floors: [2, 3, 4, 5], weight: 3, sprite: "baku", title: "夢を食べるバク",
    text: "鼻の長い、まるくてふわふわの生き物——バクが、くんくんとこちらの夢をかいでいる。\n「わるいゆめ、ある？」",
    choices: [
      { label: "キャンディ2つで悪夢を食べてもらう", req: (s) => s.candy >= 2, reqText: "キャンディ2", hint: "夢の深さ −30。近くの悪夢マスが消える",
        run(s, o) {
          addCandy(s, o, -2);
          addDepth(s, o, -30);
          const reds = nodesWithin(s.board, s.girl.node, 0, 8).filter((id) => s.board.nodes[id].type === "red").slice(0, 3);
          reds.forEach((id) => { s.board.nodes[id].type = "clover"; o.fx.push({ t: "retype", node: id }); });
          return `バクはもぐもぐと悪い夢を食べた。${reds.length ? `悪夢のマスが${reds.length}つ、クローバーに変わった。` : ""}`;
        } },
      { label: "なでる", run(s, o) { addDepth(s, o, -8); return "ふかふか。バクはうれしそうに目を細めた。"; } },
    ],
  },
  {
    id: "mirror", floors: [2, 3, 4, 5], weight: 2, sprite: "mirror_mel", title: "割れた鏡",
    cond: (s) => s.mirror < 3,
    text: "道ばたに割れた鏡が落ちている。\nのぞきこむと、自分ではない自分が、にっこり手まねきした。",
    choices: [
      { label: "かけらを拾う", hint: "鏡のかけら +1。集めすぎると……",
        run(s, o) {
          s.mirror += 1;
          addDepth(s, o, 6);
          o.fx.push({ t: "gain", icon: "mirror" });
          sfx(o, "glass");
          return s.mirror >= 3
            ? "三つめのかけら。うしろで、だれかがわたしと同じ足音で歩いている。"
            : `かけらはひんやりしていた。（鏡のかけら ${s.mirror}/3）`;
        } },
      { label: "鏡を伏せる", run() { return "鏡の中の声が、くすくす笑った気がした。"; } },
    ],
  },
  {
    id: "phone", floors: ALL, weight: 4, sprite: null, title: "夢の中の通知",
    cond: (s) => s.mods.chaos,
    text: "ポケットの中でスマホが震えた。夢の中なのに、通知が21件。\n画面の光が、夢の色を少しだけ塗りかえる。",
    choices: [
      { label: "見る", hint: "夢が深くなる。ざわざわする",
        run(s, o) { addDepth(s, o, 10); addCandy(s, o, 3); s.flags.chaos = (s.flags.chaos || 0) + 1; return "スタンプがキャンディになって降ってきた。空に既読マークが浮かんでいる。"; } },
      { label: "見ない", run(s, o) { addDepth(s, o, -5); return "電源を切った。夜が静かになった。"; } },
    ],
  },
  {
    id: "thermos", floors: ALL, weight: 2, sprite: "goat", title: "魔法瓶の落とし物",
    text: "行商ヤギの落とし物。ラベルには『魔法がとけない魔法瓶』。\n……前にも同じのを買って、割れた気がする。",
    choices: [
      { label: "もらっておく", hint: "夢の深さ −40 の飲み物。鐘で割れる",
        run(s, o) { addItem(s, o, "thermos"); return "あたたかい。次は、魔法がとけないのを買わなきゃ。"; } },
      { label: "持ち主に届ける", run(s, o) { addCandy(s, o, 3); return "ヤギのおじいさんはキャンディを3つくれた。"; } },
    ],
  },
  {
    id: "medicine", floors: [3, 4, 5], weight: 2, sprite: "goat", title: "ふるえるヤギのおじいさん",
    text: "ヤギのおじいさんが寒さにふるえている。荷物の中に『薬用酒』のびんが見える。\n子どもは飲んじゃだめなやつだ。",
    choices: [
      { label: "びんを取りだして渡してあげる",
        run(s, o) { addCandy(s, o, 2); addItem(s, o, pick(s.rng, ["whistle", "pillow", "crumbs"])); return "「ありがとう、ありがとう」おじいさんは品物をひとつ、おまけにくれた。"; } },
      { label: "毛布をかけてあげる", run(s, o) { addDepth(s, o, -6); return "おじいさんは、すうすうと眠ってしまった。"; } },
    ],
  },
  {
    id: "lullaby", floors: ALL, weight: 3, sprite: "sheep", title: "羊たちの子守唄",
    text: "草の上で、羊たちが小さな声で子守唄を歌っている。",
    choices: [
      { label: "いっしょに歌う", hint: "夢の深さ −12",
        run(s, o) { addTime(s, o, 5); addDepth(s, o, -12); return "めえ、めえ、めええ。夢のふちが、やわらかくなった。"; } },
      { label: "羊の数をかぞえる", hint: "羊が多いほどキャンディ",
        run(s, o) { const n = Math.max(1, Math.floor(s.sheep / 2)); addCandy(s, o, n); return `${s.sheep}匹。数えるたびに、ポケットのキャンディが増えた。`; } },
    ],
  },
  {
    id: "witchdeal", floors: [4], weight: 4, sprite: "witch", title: "魔女のお菓子屋さん",
    text: "「あまいお砂糖はいかが？ お代は……そうねぇ」\n魔女は、群れの羊をじっと見ている。",
    choices: [
      { label: "羊1匹でお砂糖3つ", req: (s) => s.sheep >= 1, reqText: "羊1", hint: "羊を差し出したことになる",
        run(s, o) { loseSheep(s, o, 1); s.stats.sacrificed += 1; addMat(s, o, "sugar", 3); return "「まいどあり」羊の鳴き声が、窓の奥に消えた。"; } },
      { label: "キャンディ4つでお砂糖2つ", req: (s) => s.candy >= 4, reqText: "キャンディ4",
        run(s, o) { addCandy(s, o, -4); addMat(s, o, "sugar", 2); return "「あら、お行儀がいいのね」"; } },
      { label: "ことわる", run() { return "魔女はにこにこしたまま、扉を閉めた。"; } },
    ],
  },
  {
    id: "crumbs", floors: [4], weight: 3, sprite: null, title: "パンくずの道",
    text: "道に、パンくずが点々と落ちている。\n小鳥たちが、それをついばみながら森の奥へ跳ねていく。",
    choices: [
      { label: "拾い集める", hint: "パンくず：出目を選べる",
        run(s, o) { addItem(s, o, "crumbs"); return "ポケットがパンくずでいっぱい。"; } },
      { label: "小鳥についていく", hint: "星のかけらが近くに",
        run(s, o) { starNear(s, o); addCandy(s, o, 1); return "小鳥たちは、きらきら光るものの上でとまった。"; } },
    ],
  },
  {
    id: "overgrazed", floors: [4, 5], weight: 6, sprite: "sheep", title: "狼のいない丘",
    cond: (s) => s.stats.chased >= 4,
    text: "狼を追い払いつづけた丘では、ふえすぎた獣たちが草を食べつくしていた。\n羊たちが、おなかをすかせて鳴いている。",
    choices: [
      { label: "草のある場所を探す", hint: "時間 +15分",
        run(s, o) { addTime(s, o, 15); return "遠くの谷でようやく草を見つけた。狼がいないことは、いいことばかりじゃない。"; } },
      { label: "がまんさせる",
        run(s, o) { loseSheep(s, o, 1, "おなかをすかせた羊が1匹、群れを離れていった。"); s.stats.lambsLost += 1; return "鳴き声が、ひとつ減った。"; } },
    ],
  },
  {
    id: "starfall", floors: ALL, weight: 2, sprite: null, title: "流れ星",
    text: "流れ星がひとつ、すぐ近くに落ちた。",
    choices: [
      { label: "落ちたところへ行く", hint: "星のかけらが近くに",
        run(s, o) { starNear(s, o); return "きらきらしたものが、すぐ先で光っている。"; } },
      { label: "願いごとをする",
        run(s, o) { addCandy(s, o, 2); addDepth(s, o, -5); return "「みんなで朝をむかえられますように」"; } },
    ],
  },
  {
    id: "fencejump", floors: [1], weight: 3, sprite: "sheep", title: "柵跳びの練習",
    text: "羊たちが柵跳びの練習をしている。\n一匹だけ、どうしても跳べない子がいる。",
    choices: [
      { label: "柵を低くしてあげる", hint: "羊 +1",
        run(s, o) { addSheep(s, o, 1); return "ぴょん！ 跳べた子は、そのまま群れについてきた。"; } },
      { label: "拍手する", run(s, o) { addCandy(s, o, 2); return "羊たちは誇らしげに、キャンディを2つくれた。"; } },
    ],
  },
  {
    id: "whitewolf", floors: [5], weight: 4, sprite: "wolf_white", title: "嵐の切れ間の白いオオカミ",
    text: "嵐の切れ間に、白いオオカミが立っていた。\n青い瞳が、群れの羊を一匹ずつ数えている。",
    choices: [
      { label: "近づく", hint: "羊を差し出したことがなければ……",
        run(s, o) {
          if (s.stats.sacrificed === 0) {
            s.blessing += 2;
            return "白いオオカミは、あなたが一匹も羊を差し出さなかったことを知っていた。（加護 +2）";
          }
          s.blessing += 1;
          return "白いオオカミは少しだけ悲しそうに、それでも鼻先をすり寄せた。（加護 +1）";
        } },
      { label: "頭を下げる", run(s, o) { addDepth(s, o, -10); return "顔をあげると、もういなかった。"; } },
    ],
  },
  // --- 白昼夢専用 ---
  {
    id: "napcat", floors: [0], weight: 3, sprite: null, title: "ひだまりの猫",
    text: "ひだまりで、猫がまるくなっている。\n羊たちも、そのまわりでうとうと。",
    choices: [
      { label: "いっしょにひなたぼっこ", run(s, o) { addCandy(s, o, 2); return "ぽかぽか。ポケットのキャンディが溶けかけた。"; } },
      { label: "そっと通りすぎる", run(s, o) { addTime(s, o, -5); return "時間がゆっくり流れた。"; } },
    ],
  },
  {
    id: "cloudsheep", floors: [0], weight: 3, sprite: "sheep", title: "雲の羊",
    text: "空から、雲の形をした羊がふわふわ降りてきた。",
    choices: [
      { label: "群れに入れる", run(s, o) { addSheep(s, o, 1); return "さわると、少しだけ冷たかった。"; } },
      { label: "空に返す", run(s, o) { starNear(s, o); return "雲の羊は、星のかけらのある場所を教えてくれた。"; } },
    ],
  },
];

export const NIGHTMARES = [
  { id: "whisper", weight: 3, title: "ささやき", text: "「ずっとここにいればいいのに」\n耳もとで、だれかがささやいた。",
    run(s, o) { addDepth(s, o, 10); } },
  { id: "scatter", weight: 3, title: "雷鳴", text: "雷の音におどろいて、羊が一匹逃げだした！",
    run(s, o) { if (s.sheep > 0 && !s.goatJoined) { s.sheep -= 1; spawnLamb(s, o); } else addDepth(s, o, 6); } },
  { id: "thief", weight: 2, title: "黒い手", text: "地面から黒い手がのびて、キャンディを2つ奪っていった。",
    run(s, o) { addCandy(s, o, -Math.min(2, s.candy)); } },
  { id: "howl", weight: 3, title: "遠吠え", text: "遠吠えが重なる。眠っていた狼たちが目をさました。",
    run(s, o) { s.wolves.forEach((w) => { if (!w.friend) w.sleep = 0; }); s.turnMods.wolfDash = true; sfx(o, "howl"); } },
  { id: "fall", weight: 2, title: "落ちる夢", text: "足もとがふっと抜けて、ずっと下まで落ちた。\n……気がついたら、時間がたっていた。",
    run(s, o) { addTime(s, o, 10); addDepth(s, o, 4); } },
  { id: "shadow", weight: 2, title: "影のオオカミ", text: "悪夢の影が、もう一匹の狼のかたちになった。",
    cond: (s) => s.mods.nightmare && s.wolves.length < 6,
    run(s, o) {
      const w = { id: s.nextId++, kind: "nightmare", node: s.board.den, aff: 0, friend: false, sleep: 1 };
      s.wolves.push(w);
      o.fx.push({ t: "spawn", who: `wolf:${w.id}`, node: w.node });
      sfx(o, "howl");
    } },
];

export const MOON = [
  { id: "shooting", title: "流れ星", text: "流れ星が降ってきた。キャンディ +3", run(s, o) { addCandy(s, o, 3); } },
  { id: "fog", title: "月がかくれた", text: "月が雲にかくれた。このターン、狼は動けない。", run(s) { s.turnMods.fog = true; } },
  { id: "lull", title: "月の子守唄", text: "月の子守唄。夢の深さ −10", run(s, o) { addDepth(s, o, -10); } },
  { id: "starhop", title: "月明かり", text: "月明かりが、星のかけらを照らしなおした。", run(s, o) { relocateStar(s, o); } },
  { id: "sugar", title: "三日月のお砂糖", text: "三日月のふちから、お砂糖がこぼれ落ちた。", run(s, o) { addMat(s, o, "sugar", 1); } },
];

export function eventById(id) {
  return EVENTS.find((e) => e.id === id);
}

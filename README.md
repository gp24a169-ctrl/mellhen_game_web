# ゆめひつじ — Melhen Dream Shepherd

夢の中の羊飼いの少女「メル」が、羊を連れて 22:30 から 06:00 までの5つの夢を抜ける、
ボードゲーム風ローグライク（`plan_proposal/` の企画をもとに制作）。

- 毎回ちがう盤面（手続き生成のすごろく盤）。1周に4〜5か所の分かれ道：内側の**近道**と、外まわりの**花の小道**（キャンディ）／**がらくた道**（素材）／**悪夢の小道**（危険だがおくりもの付き）／**ふしぎの小道**（出来事）
- 店や建築地を通りかかったら「ここで止まる」寄り道もできる
- 2つのダイス：**数のダイス**で進み、**夢のダイス**（羊・犬・狼・月・★）がそのターンの出来事を決める
- 羊＝ライフ。狼にはキャンディで仲よくなる／牧羊犬で追い返す／小屋に逃げこむ／羊を差し出す
- 5つの夢：ひつじが丘 → 真夜中の舞踏庭園 → みっつの家の村 → お菓子の森 → 嵐の谷と夜明け
- 寝る前の支度（抱き枕・寝かた・寝る前にしたこと・何匹目で眠れたか）で難易度と初期装備が変わる。うつぶせ＝悪夢モード
- エンディング10種（隠し3種）を夢日記に収集
- 画像はすべて Codex の画像生成、BGM・効果音は Web Audio でその場で合成

## 起動

ES モジュールを使うのでローカルサーバー経由で開きます。

```powershell
npm start
```

http://127.0.0.1:4173 を開く。

## 操作

| 操作 | |
|---|---|
| ダイスをふる | Space / ボタン |
| 分かれ道 | 光るマスをクリック、または 1 / 2 キー |
| アイテム | ダイスの前に左下のスロットをクリック |
| マスや狼の説明 | マウスを乗せる |

## テスト

```powershell
npm test
```

盤面生成・全イベント・セーブ互換性のチェックと、ボットによる300ゲームの通しプレイ（エンディング分布を表示）。

## 構成

```
index.html, src/styles.css
src/main.js            画面遷移・HUD・ダイアログ・ターン進行
src/engine/            ルール（DOM 非依存）: data / board / game / events / effects / rng
src/ui/                renderer（Canvas 描画）/ audio（合成音）/ assets（画像読み込み）
src/data/manifest.js   tools/process_assets.py が生成
tools/assets.json      画像のプロンプト一覧（主人公が出るスチルは "ref": "mel" で立ち絵を参照画像として渡す）
tools/gen_images.sh    Codex で assets/raw/ に生成（既存ファイルはスキップ）
tools/process_assets.py 透過・切り出し・縮小して assets/ に配置
legacy/prototype_v0/   以前の試作
```

### 画像の作り直し

```powershell
Remove-Item assets\raw\end_dawn.png
```

```powershell
bash tools/gen_images.sh 4 end_dawn
```

```powershell
python tools/process_assets.py
```

（`python` は opencv-python と numpy が入っている環境を使う）

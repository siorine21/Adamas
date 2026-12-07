# gamewith-data

GameWith の「内定ポケモン一覧」ページに埋め込まれている図鑑データを取り出し、
新しいレギュレーションの反映（内定ポケモン・習得技・技の性能）に使う。

## なぜこのデータか

ページには `window.wmt.pokemonDatas` などの JavaScript の配列が入っていて、

| 配列 | 中身 |
|---|---|
| `pokemonDatas` | 内定ポケモン全フォルムの 種族値・タイプ・特性・覚える技・**使えるレギュレーション**（a=M-A … d=M-D） |
| `moveDatas` | 全技の 威力・命中・PP・タイプ・分類（チャンピオンズの値） |
| `abilityDatas` | 全特性の説明（チャンピオンズの表記） |
| `regulationDatas` | レギュレーションの一覧 |

がそろっている。以前は個別ページを270枚開いて「覚える技」を読んでいた（約40分）が、
この1ページで同じものが取れる。2026/12（レギュM-D）に突き合わせた結果:

- 内定表（confirmed.ts）の既存350フォルム … 種族値・タイプ・特性とも**全件一致**
- 追加の32フォルム … PokeAPI とも全件一致
- 習得技 … 以前の個別ページの取得結果と全270種族で一致（M-Dで増えた技と、
  以前の読み取りで落ちていた「ＤＤラリアット」「Ｇのちから」を除く）

配列は eval せずに、`fetch-gamewith-data.mjs` の小さなパーサーで読む（外部のページのコードは実行しない）。

## 新しいレギュレーションを反映する手順

```bash
# 1. データを取る（開発環境の Claude Code ではプロキシ経由にする）
NODE_USE_ENV_PROXY=1 node tools/gamewith-data/fetch-gamewith-data.mjs
#    ネットワークが無いときは Actions → Scrape Champ Data → target: gamewith-data
#    → bot/gamewith-data の tools/gamewith-data/gamewith_data.json を持ってくる

# 2. 内定表に増えたフォルムを足す（既存の行の違いも表示される。違いは手で確認して直す）
node tools/gamewith-data/sync-confirmed.mjs          # 差を見る
node tools/gamewith-data/sync-confirmed.mjs --write  # 差し込む

# 3. 内定表から作るものを作り直す
node tools/gen-dex/gen-dex.mjs                                 # 図鑑（dexAll.ts）
NODE_USE_ENV_PROXY=1 node tools/gen-species-meta/gen-species-meta.mjs  # 分類・体型など
NODE_USE_ENV_PROXY=1 node tools/gen-abilities/gen-abilities.mjs        # 特性の説明

# 4. 習得技・技の性能を作り直す
node tools/scrape-learnsets/gen-learnsets.mjs         # はがね・あく（LEARNSETS）
node tools/scrape-learnsets/gen-threat-learnsets.mjs  # 内定全種族（THREAT_LEARNSETS）
node tools/gen-champ-stats/gen-champ-stats.mjs        # 威力・命中・PP（CHAMP_STATS）
```

そのあと手で見るもの:

- **新しい特性** … `gen-abilities` が「ABILITY_META 未記入」と出したものを `src/data/abilities.ts` に書く。
  ダメージに効く特性は `src/calc.ts` と `tools/verify-damage` にも足す
- **持ち物** … GameWith「持ち物（道具・アイテム）一覧」と `src/data/items.ts` を突き合わせ、
  新しいものに `reg: "M-○"` を付ける（メガストーンも）
- **特性・技の調整** … GameWith「バランス調整されたポケモン一覧」に載る。技の性能は手順4で入るが、
  特性の倍率の変更（例: M-D の どくぼうそう ×1.5→×2）は `src/calc.ts` を直す
- **画面の表記** … `src/App.tsx` のヘッダーの「レギュM-○」

## ファイル

- `fetch-gamewith-data.mjs` … ページを取得して `gamewith_data.json` に保存（保存済みHTMLからも作れる）
- `gamewith_data.json` … 取得結果（1件1行。差分で変化が読める）
- `sync-confirmed.mjs` … 内定表との突き合わせと、増えたフォルムの差し込み
- `gw-lookup.mjs` … アプリの名前で GameWith のデータを引く小道具（習得技・技の性能の生成で共有）

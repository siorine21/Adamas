# ダメージ計算の検証

`src/calc.ts` の `computeDamage` が本編どおりに計算できているかを、
本家の [@smogon/calc](https://github.com/smogon/damage-calc) と突き合わせて確かめます。

```bash
npm i --no-save @smogon/calc esbuild
npx esbuild src/calc.ts --bundle --format=esm --outfile=tools/verify-damage/ours.mjs
node tools/verify-damage/verify-damage.mjs
```

16乱数がすべて一致すれば OK です（`一致 88 / 不一致 0`）。

## 確定数・連続技・耐久調整の検証

```bash
npx esbuild src/attack.ts --bundle --format=esm --outfile=tools/verify-damage/attack.mjs
node tools/verify-damage/verify-ko.mjs      # 確定数のDP ↔ 総当たり・モンテカルロ（タスキ・がんじょう・ばけのかわ・ステロ・半減きのみ・オボンのみ・たべのこし）
node tools/verify-damage/verify-attack.mjs  # 連続技・マルチスケイル込みの確定数 ↔ 本家の1発乱数を畳み込んだもの
node tools/verify-damage/verify-bulk.mjs    # 耐久調整の逆算 ↔ H×B 全33×33通りの総当たり
```

## なぜ必要か

ダメージ計算は「どの順番で補正を掛けるか」で答えが変わります。本家は補正を
4種類の連鎖に分けていて、それぞれ最後に1回だけ丸めます。

| 連鎖 | 中身の例 |
| --- | --- |
| 威力補正 | かたいツメ・ちからずく・テクニシャン・てつのこぶし・てだすけ・そうだいしょう・タイプ強化アイテム（メタルコート等）・ちからのハチマキ／ものしりメガネ・フィールド |
| 攻撃補正 | ちからもち・こんじょう・こだわり系・ピンチ特性・あついしぼう |
| 防御補正 | とつげきチョッキ・しんかのきせき・ファーコート・ふしぎなうろこ |
| 最終補正 | いのちのたま・たつじんのおび・壁・マルチスケイル・フィルター・スナイパー・半減きのみ（最後） |

複数体攻撃（0.75倍）と天候は**乱数の前**に基本ダメージへ掛かります。
これを取り違えると数点ずれるので、計算式に手を入れたら必ずこのテストを通してください。

## 対象外

- 技の威力・命中・PP そのもの（チャンピオンズ独自の値は `tools/audit-moves` で検証）
- チャンピオンズにしか無い特性（はどうのぼうご など）は本家に無いので比較できない

/*
 * GameWith の図鑑データ（tools/gamewith-data/gamewith_data.json）から
 * src/data/threatLearnsets.ts を生成する。被ダメ計算で仮想敵の技を「覚える技」に絞るためのデータ。
 *
 *   node tools/gamewith-data/fetch-gamewith-data.mjs   # 先にデータを最新にする
 *   node tools/scrape-learnsets/gen-threat-learnsets.mjs
 *
 * ・技ライブラリ（moves.ts の MOVE_LIB）にある技名だけを、ライブラリの並び順で収録する
 *   （GameWith は「Gのちから」と半角で書くので、ライブラリの表記「Ｇのちから」に直す）
 * ・メガは元の姿の習得表を使う（MEGA_BASE）
 * ・はがね・あく系統は moves.ts の LEARNSETS（実機確認の補正つき）を
 *   アプリ側で優先するので、ここでは突き合わせだけ行い、差をログに出す
 *
 * 以前は個別ページを270枚開いて取得していた（scrape-threats.cjs・gamewith_threat_moves.json）。
 * 2026/12 に図鑑データと突き合わせ、全270種族で一致したので図鑑データに切り替えた
 * （そのとき個別ページの読み取りで「ＤＤラリアット」「Ｇのちから」が落ちていたのも直った）。
 */
import fs from "node:fs";
import { createRequire } from "node:module";
import { libraryNames, loadGameWith } from "../gamewith-data/gw-lookup.mjs";

const require = createRequire(import.meta.url);
const { threatTargets } = require("./threat-targets.cjs");

const OUT = "src/data/threatLearnsets.ts";
const gw = loadGameWith();
const src = fs.readFileSync("src/data/moves.ts", "utf8");
const { order, toLib } = libraryNames(src);

// はがね・あく系統の習得表（突き合わせ用）
const lsBlock = src.slice(src.indexOf("export const LEARNSETS"));
const verified = Object.fromEntries([...lsBlock.matchAll(/"([^"]+)": \{ status: "[^"]+", source: "[^"]*", moves: \[([^\]]*)\]/g)]
  .map((m) => [m[1], [...m[2].matchAll(/"([^"]+)"/g)].map((x) => x[1])]));

const { targets, megaOf } = threatTargets();
const lines = [];
const unknown = new Map(); // ライブラリに無い技名 → 種族
const missing = [];
const report = [];
let count = 0;
for (const t of targets) {
  const got = gw.pokemon(t);
  if (!got || got.moves.length === 0) { missing.push(t); continue; }
  const moves = [...new Set(got.moves.map((m) => {
    const n = toLib(m);
    if (!n) unknown.set(m, [...(unknown.get(m) ?? []), t]);
    return n;
  }).filter(Boolean))].sort((a, b) => order.get(a) - order.get(b));
  lines.push(`  ${JSON.stringify(t)}: ${JSON.stringify(moves.join(" "))},`);
  count++;
  // はがね・あく系統は既存の習得表と比べる（フォルム名を外した名前でも引く）
  const vkey = verified[t] ? t : verified[t.replace(/[(（].*$/, "")] ? t.replace(/[(（].*$/, "") : null;
  if (vkey) {
    const a = new Set(verified[vkey]), b = new Set(moves);
    const onlyGw = moves.filter((m) => !a.has(m));
    const onlyLs = verified[vkey].filter((m) => !b.has(m));
    report.push(`${t}: ${onlyGw.length || onlyLs.length ? `差あり 今回だけ[${onlyGw.join(" ")}] 既存だけ[${onlyLs.join(" ")}]` : "一致"}`);
  }
}

const megaLines = Object.entries(megaOf).map(([m, b]) => `  ${JSON.stringify(m)}: ${JSON.stringify(b)},`);
const out = `/* ============================================================
   内定ポケモン全種族の習得技（ポケモンチャンピオンズで覚える技）
   出典: GameWith の内定ポケモン一覧に埋め込まれた図鑑データ（${gw.data.fetchedAt} 取得・
        ${gw.data.regulations.at(-1)} 時点）。tools/gamewith-data/fetch-gamewith-data.mjs で取得し、
        tools/scrape-learnsets/gen-threat-learnsets.mjs で生成（手で書き換えない）。
   ・技名は空白区切り。技ライブラリ（MOVE_LIB）にある技だけを収録
   ・はがね・あく系統は moves.ts の LEARNSETS（実機確認の手当てつき）を優先して使う
   ============================================================ */

/** メガシンカ → 元の姿（習得技は元の姿と同じ） */
export const MEGA_BASE: Record<string, string> = {
${megaLines.join("\n")}
};

/** 種族（内定表の名前）→ 覚える技（空白区切り） */
export const THREAT_LEARNSETS: Record<string, string> = {
${lines.join("\n")}
};
`;
fs.writeFileSync(OUT, out);
console.log(`習得表 ${count}/${targets.length}種族を収録 → ${OUT}`);
if (missing.length) console.log(`未収録 ${missing.length}: ${missing.join(" ")}`);
if (unknown.size) console.log(`ライブラリに無い技 ${unknown.size}: ${[...unknown].map(([m, ts]) => `${m}(${ts.length})`).join(" ")}`);
if (report.length) console.log(`\nはがね・あく系統の突き合わせ\n${report.join("\n")}`);

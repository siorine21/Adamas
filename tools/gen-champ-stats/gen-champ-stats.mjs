/* src/data/champStats.ts（チャンピオンズ版の威力・命中率・PP）を再生成するスクリプト。
 *
 *   node tools/gen-champ-stats/gen-champ-stats.mjs
 *
 * 出典は GameWith の図鑑データ（tools/gamewith-data/gamewith_data.json の moves。
 * 内定ポケモン一覧に埋め込まれた全技の 威力・命中・PP・タイプ・分類）。
 * 無ければ以前の取得結果（tools/scrape-learnsets/gamewith_move_stats.json）を使う。
 * レギュレーションごとの調整（M-D の命中率見直し等）は、データを取り直して再生成すれば入る。
 *
 * チャンピオンズは本編から PP を作り直していて、本編値からの単純な換算にもならない
 * （本編10でも まもる→8 / のろい→12）。PP 列を持つ出典は GameWith だけなので、
 * ここを唯一の出典として MOVE_META（PokeAPI＝本編値）に上書きをかける。
 *
 * 本編と同じ値は書き出さない（差分だけを持つ）ので、取得できた技が増えても
 * ファイルは必要なぶんしか育たない。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");

/** 技名 → { power, acc, pp }（acc: null = 命中判定なし）。名前はライブラリの表記に直す */
const stats = (() => {
  const gwFile = path.join(ROOT, "tools/gamewith-data/gamewith_data.json");
  if (!fs.existsSync(gwFile)) return JSON.parse(read("tools/scrape-learnsets/gamewith_move_stats.json"));
  const key = (s) => s.normalize("NFKC").replace(/\s/g, "");
  const libKey = new Map([...read("src/data/moves.ts").matchAll(/M\("([^"]+)"/g)].map((m) => [key(m[1]), m[1]]));
  const out = {};
  for (const m of JSON.parse(fs.readFileSync(gwFile, "utf8")).moves) {
    const name = libKey.get(key(m.name));
    if (name) out[name] = { power: m.power, acc: m.acc, pp: m.pp };
  }
  return out;
})();

// MOVE_LIB の収録技・威力・並び順（moves.ts を素のテキストとして読む。gen-learnsets と同じ作法）
const movesSrc = read("src/data/moves.ts");
const entries = [...movesSrc.slice(0, movesSrc.indexOf("/* ====")).matchAll(/M\("([^"]+)",\s*"[^"]+",\s*(\d+),/g)]
  .map((m) => [m[1], Number(m[2])]);
const lib = entries.map(([n]) => n);
const libPower = new Map(entries);
const order = new Map(lib.map((n, i) => [n, i]));

// 本編の命中率・PP
const meta = new Map(
  [...read("src/data/moveMeta.ts").matchAll(/^ {2}"([^"]+)": \[(\d+), (\d+)\],$/gm)]
    .map((m) => [m[1], { acc: Number(m[2]), pp: Number(m[3]) }]));

const rows = [];
const unknown = [];
for (const name of lib) {
  const gw = stats[name];
  if (!gw) continue;
  const base = meta.get(name);
  if (!base) { unknown.push(name); continue; }
  // GameWith の「-」は命中判定なし。MOVE_META では 0 で表す
  const acc = gw.acc === null ? 0 : gw.acc;
  const diff = {};
  // 威力は MOVE_LIB 側の値と比べる。0＝威力変動技（GameWithも「-」）なので触らない
  const power = libPower.get(name) ?? 0;
  if (gw.power !== null && power > 0 && gw.power !== power) diff.power = gw.power;
  if (acc !== base.acc) diff.acc = acc;
  if (gw.pp !== base.pp) diff.pp = gw.pp;
  if (Object.keys(diff).length === 0) continue;
  rows.push([name, diff]);
}
rows.sort((a, b) => (order.get(a[0]) ?? 9999) - (order.get(b[0]) ?? 9999));

const body = rows.map(([name, d]) => {
  const parts = [];
  if (d.power !== undefined) parts.push(`power: ${d.power}`);
  if (d.acc !== undefined) parts.push(`acc: ${d.acc}`);
  if (d.pp !== undefined) parts.push(`pp: ${d.pp}`);
  return `  "${name}": { ${parts.join(", ")} },`;
}).join("\n");

const covered = lib.filter((n) => stats[n]).length;
const buffed = rows.filter(([, d]) => d.power !== undefined);
const out = `/* ---------- チャンピオンズ版の威力・命中率・PP（本編との差分） ----------
   出典: GameWith の図鑑データ（内定ポケモン一覧に埋め込まれた全技の性能・最新レギュ時点）。
        tools/gamewith-data/fetch-gamewith-data.mjs で取得 → 本ファイルを自動生成。
   ・MOVE_LIB / MOVE_META（PokeAPI＝本編値）に対する上書き。本編と同じ値は載せない。
   ・命中率 0 は「必中（命中判定なし）」。GameWith の「-」がこれに当たる。
   ・威力変動技（MOVE_LIB で威力0）は対象外。手動で威力を入れるため。
   ・照合できた技 ${covered}/${lib.length} のうち、差があるのは ${rows.length} 技
     （うち威力が違うのは ${buffed.length} 技＝チャンピオンズで強化された専用技）。
     未照合の技は本編値のままなので、値がずれている可能性がある。
   ・再生成: node tools/gen-champ-stats/gen-champ-stats.mjs */
export const CHAMP_STATS: Record<string, { power?: number; acc?: number; pp?: number }> = {
${body}
};
`;
fs.writeFileSync(path.join(ROOT, "src/data/champStats.ts"), out);
if (unknown.length) console.warn(`MOVE_META に無い技 ${unknown.length} 件:`, unknown.join(", "));
console.log(`src/data/champStats.ts を更新しました（照合 ${covered}技 / 差分 ${rows.length}技）。`);

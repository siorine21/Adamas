/*
 * 内定表（src/data/confirmed.ts）を GameWith の図鑑データ（gamewith_data.json）と突き合わせ、
 * 新しいレギュレーションで増えたフォルムを足す。
 *
 *   node tools/gamewith-data/sync-confirmed.mjs          # 差を表示するだけ
 *   node tools/gamewith-data/sync-confirmed.mjs --write  # 増えたフォルムを confirmed.ts に差し込む
 *
 * ・すでにある行の 種族値・タイプ・特性 が違えば表示する（書き換えはしない。調整なら手で直す）
 * ・増えたフォルムは図鑑番号順の位置に差し込む（同じ番号の中では既存の行の後ろ）
 * ・名前は NFKC で正規化する（GameWith は「ポリゴンＺ」と全角で書く）
 *
 * 2026/12（レギュM-D）時点で、既存350フォルムは 種族値・タイプ・特性 とも全件一致した。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const CONFIRMED = path.join(ROOT, "src/data/confirmed.ts");
const gw = JSON.parse(fs.readFileSync(path.join(ROOT, "tools/gamewith-data/gamewith_data.json"), "utf8"));
let src = fs.readFileSync(CONFIRMED, "utf8");

/** 内定表と GameWith で「同じポケモン」の扱いが違うもの（GameWith 側の名前 → 内定表の名前）。
 *  性能が同じなので内定表では1行にまとめている（GameWith は性別・フォルムで分けて数える）。 */
const SAME_AS = {
  "カエンジシ(メスのすがた)": "カエンジシ(オスのすがた)",
  "イッカネズミ": "イッカネズミ(3びきかぞく)",
};
/** 逆に、内定表では分けているが GameWith では1行のもの（性能は同じ） */
const ALSO_COVERED = ["イッカネズミ(4ひきかぞく)"];

const key = (s) => s.normalize("NFKC").replace(/[()（）\s]/g, "");
const RE = /^ {2}\{ no: (\d+), name: "([^"]+)", types: \[([^\]]*)\], base: B\(([^)]*)\), abilities: \[([^\]]*)\]/;
const lines = src.split("\n");
const ours = [];
lines.forEach((line, i) => {
  const m = RE.exec(line);
  if (!m) return;
  ours.push({
    line: i, no: Number(m[1]), name: m[2],
    types: [...m[3].matchAll(/"([^"]+)"/g)].map((x) => x[1]),
    base: m[4].split(",").map((s) => Number(s.trim())),
    abilities: [...m[5].matchAll(/"([^"]+)"/g)].map((x) => x[1]),
  });
});
const byKey = new Map(ours.map((o) => [key(o.name), o]));

const diffs = [];
const added = [];
for (const p of gw.pokemon) {
  const o = byKey.get(key(SAME_AS[p.name] ?? p.name));
  const base = [p.base.H, p.base.A, p.base.B, p.base.C, p.base.D, p.base.S];
  if (!o) { added.push({ ...p, name: p.name.normalize("NFKC"), baseArr: base }); continue; }
  const d = [];
  if (o.types.join("/") !== p.types.join("/")) d.push(`タイプ ${o.types.join("/")} → ${p.types.join("/")}`);
  if (o.base.join("-") !== base.join("-")) d.push(`種族値 ${o.base.join("-")} → ${base.join("-")}`);
  if ([...new Set(o.abilities)].sort().join("/") !== [...p.abilities].sort().join("/")) {
    d.push(`特性 ${o.abilities.join("/")} → ${p.abilities.join("/")}`);
  }
  if (d.length) diffs.push(`${o.name}: ${d.join(" / ")}`);
}
const gwKeys = new Set(gw.pokemon.map((p) => key(SAME_AS[p.name] ?? p.name)));
const missing = ours
  .filter((o) => !gwKeys.has(key(o.name)) && !ALSO_COVERED.includes(o.name) && o.name !== "手動入力")
  .map((o) => o.name);

console.log(`GameWith ${gw.pokemon.length}フォルム / 内定表 ${ours.length}行`);
console.log(`既存の行で違いがあるもの: ${diffs.length}${diffs.length ? `\n  ${diffs.join("\n  ")}` : ""}`);
console.log(`GameWith に無い行: ${missing.length}${missing.length ? ` ${missing.join(" ")}` : ""}`);
console.log(`増えたフォルム: ${added.length}${added.length ? `\n  ${added.map((p) => `${p.no} ${p.name}（${p.regulations.join(",")}）`).join("\n  ")}` : ""}`);

if (process.argv.includes("--write") && added.length) {
  const row = (p) => `  { no: ${p.no}, name: "${p.name}", types: [${p.types.map((t) => `"${t}"`).join(", ")}], `
    + `base: B(${p.baseArr.join(", ")}), abilities: [${p.abilities.map((a) => `"${a}"`).join(", ")}], `
    + `total: ${p.baseArr.reduce((s, v) => s + v, 0)}, typeVerified: true },`;
  // 後ろから差し込むと、前の行番号がずれない
  const inserts = added.map((p) => {
    const before = ours.filter((o) => o.no <= p.no);
    const at = before.length ? before[before.length - 1].line + 1 : ours[0].line;
    return { at, text: row(p) };
  });
  // 同じ位置に入るものは GameWith の並び順を保つ
  const byPos = new Map();
  for (const ins of inserts) byPos.set(ins.at, [...(byPos.get(ins.at) ?? []), ins.text]);
  for (const at of [...byPos.keys()].sort((a, b) => b - a)) lines.splice(at, 0, ...byPos.get(at));
  src = lines.join("\n");
  fs.writeFileSync(CONFIRMED, src);
  console.log(`confirmed.ts に ${added.length}行を差し込みました。`);
}

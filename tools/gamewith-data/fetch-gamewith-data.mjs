/*
 * GameWith の「内定ポケモン一覧」ページに埋め込まれている図鑑データを取り出して保存する。
 *
 *   node tools/gamewith-data/fetch-gamewith-data.mjs            # ページを取得して保存
 *   node tools/gamewith-data/fetch-gamewith-data.mjs page.html  # 保存済みの HTML から作る
 *
 * （開発環境の Claude Code では NODE_USE_ENV_PROXY=1 を付けて実行する。プロキシ経由になる）
 *
 * ページには window.wmt.pokemonDatas / moveDatas / abilityDatas / regulationDatas という
 * JavaScript の配列が埋め込まれていて、内定ポケモン全フォルムの
 *   ・種族値・タイプ・特性・覚える技
 *   ・使えるレギュレーション（a=M-A, b=M-B, c=M-C, d=M-D …）
 * と、全技の 威力・命中・PP・タイプ・分類、全特性の説明（チャンピオンズの表記）が入っている。
 * 以前は個別ページを270枚開いて「覚える技」を読んでいた（scrape-threats.cjs・約40分）が、
 * この1ページで同じものがそろう（2026/12 に突き合わせ、習得技は全270種族で一致した）。
 *
 * 配列は JavaScript のオブジェクト表記（キーに引用符が無い・文字列は '…'）なので、
 * eval せずに、下の小さなパーサーで読む（外部のページのコードは実行しない）。
 *
 * 出力: tools/gamewith-data/gamewith_data.json
 *   { source, fetchedAt, regulations, pokemon[], moves[], abilities[] }
 *   名前はアプリの表記に合わせて NFKC で正規化しない（技名は「Ｇのちから」のように全角を含む）。
 *   タイプ・分類の略字（炎・物 など）はアプリの表記（ほのお・物理）に直す。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const URL = "https://gamewith.jp/pokemon-champions/546414";
const OUT = path.join(ROOT, "tools/gamewith-data/gamewith_data.json");

/** タイプの略字 → アプリの表記 */
const TYPE = {
  ノ: "ノーマル", 炎: "ほのお", 水: "みず", 電: "でんき", 草: "くさ", 氷: "こおり", 格: "かくとう", 毒: "どく",
  地: "じめん", 飛: "ひこう", エ: "エスパー", 虫: "むし", 岩: "いわ", ゴ: "ゴースト", ド: "ドラゴン", 悪: "あく",
  鋼: "はがね", 妖: "フェアリー",
};
const CAT = { 物: "物理", 特: "特殊", 変: "変化" };

/* ---------- JavaScript のオブジェクト表記を読む（eval しない） ---------- */
function parseValue(s, i) {
  const c = s[i];
  if (c === "'" || c === '"') {
    let j = i + 1, buf = "";
    while (s[j] !== c) {
      if (s[j] === "\\") { buf += s[j + 1]; j += 2; continue; }
      buf += s[j]; j++;
    }
    return [buf, j + 1];
  }
  if (c === "[") {
    const arr = []; i++;
    for (;;) {
      while (" \n\r\t,".includes(s[i])) i++;
      if (s[i] === "]") return [arr, i + 1];
      const [v, j] = parseValue(s, i); arr.push(v); i = j;
    }
  }
  if (c === "{") {
    const obj = {}; i++;
    for (;;) {
      while (" \n\r\t,".includes(s[i])) i++;
      if (s[i] === "}") return [obj, i + 1];
      const m = /^['"]?([\w$]+)['"]?\s*:/u.exec(s.slice(i, i + 80));
      if (!m) throw new Error(`キーが読めません（${i}文字目）: ${s.slice(i, i + 40)}`);
      i += m[0].length;
      while (" \n\r\t".includes(s[i])) i++;
      const [v, j] = parseValue(s, i); obj[m[1]] = v; i = j;
    }
  }
  const m = /^(-?\d+(\.\d+)?|true|false|null)/.exec(s.slice(i, i + 40));
  if (!m) throw new Error(`値が読めません（${i}文字目）: ${s.slice(i, i + 40)}`);
  const t = m[0];
  return [t === "true" ? true : t === "false" ? false : t === "null" ? null : Number(t), i + t.length];
}

function extract(html, name) {
  const key = `window.wmt.${name}=`;
  const at = html.indexOf(key);
  if (at < 0) throw new Error(`${name} がページにありません（ページの作りが変わった可能性）`);
  return parseValue(html, at + key.length)[0];
}

/* ---------- 取得 ---------- */
const html = process.argv[2]
  ? fs.readFileSync(process.argv[2], "utf8")
  : await (async () => {
    const res = await fetch(URL, {
      headers: { "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36", "accept-language": "ja" },
    });
    if (!res.ok) throw new Error(`取得に失敗しました: HTTP ${res.status}`);
    return res.text();
  })();

const rawP = extract(html, "pokemonDatas");
const rawM = extract(html, "moveDatas");
const rawA = extract(html, "abilityDatas");
const rawR = extract(html, "regulationDatas");

const moveName = new Map(rawM.map((m) => [m.id, m.n]));
const abilityName = new Map(rawA.map((a) => [a.id, a.n]));
const regName = new Map(rawR.map((r) => [r.id, r.n.replace("レギュレーション", "")])); // a → M-A
const num = (s) => (s === "" || s === undefined ? null : Number(s));
const ids = (s) => (s ? String(s).split(",").filter(Boolean) : []);

const unknownType = new Set();
const type = (t) => { if (t && !TYPE[t]) unknownType.add(t); return TYPE[t]; };

const pokemon = rawP.map((p) => {
  const [H, A, B, C, D, S] = p.st.split("-").map(Number);
  return {
    no: Number(p.no),
    name: p.n,
    types: [type(p.t1), p.t2 ? type(p.t2) : null].filter(Boolean),
    base: { H, A, B, C, D, S },
    abilities: ids(p.abs).map((id) => abilityName.get(id) ?? `?${id}`),
    moves: ids(p.mvs).map((id) => moveName.get(id) ?? `?${id}`),
    regulations: ids(p.rg).map((r) => regName.get(r) ?? r),
    mega: (p.fg ?? []).includes("mg"),
  };
});

const moves = rawM.map((m) => {
  const [power, acc, pp] = String(m.st ?? "").split(",");
  return {
    name: m.n,
    type: type(m.t),
    cat: CAT[m.c] ?? m.c,
    power: num(power),   // null = 威力なし／変動
    acc: num(acc),       // null = 必中（命中判定なし）
    pp: num(pp),
    text: m.tx ?? "",
  };
});

const abilities = rawA.map((a) => ({ name: a.n, text: a.tx ?? "" }));
const regulations = rawR.map((r) => r.n);

if (unknownType.size) throw new Error(`知らないタイプの略字: ${[...unknownType].join(" ")}`);

const out = {
  source: URL,
  fetchedAt: new Date().toISOString().slice(0, 10),
  regulations,
  pokemon,
  moves,
  abilities,
};
// 1件1行で書く（差分が読みやすく、ファイルも小さい）
const lines = (arr) => arr.map((x) => `  ${JSON.stringify(x)}`).join(",\n");
fs.writeFileSync(OUT, `{
 "source": ${JSON.stringify(out.source)},
 "fetchedAt": ${JSON.stringify(out.fetchedAt)},
 "regulations": ${JSON.stringify(out.regulations)},
 "pokemon": [
${lines(pokemon)}
 ],
 "moves": [
${lines(moves)}
 ],
 "abilities": [
${lines(abilities)}
 ]
}
`);
const latest = regulations.at(-1)?.replace("レギュレーション", "");
console.log(`保存しました: ${path.relative(ROOT, OUT)}`);
console.log(`  ポケモン ${pokemon.length}（${latest} で使える ${pokemon.filter((p) => p.regulations.includes(latest)).length}）`
  + ` / 技 ${moves.length} / 特性 ${abilities.length} / レギュ ${regulations.join("・")}`);

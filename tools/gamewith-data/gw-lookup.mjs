/*
 * GameWith の図鑑データ（gamewith_data.json）を、アプリの名前で引くための小道具。
 * 習得技の生成（gen-learnsets.mjs / gen-threat-learnsets.mjs）と技の性能の生成で共有する。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const GW_FILE = path.join(ROOT, "tools/gamewith-data/gamewith_data.json");

/** 表記ゆれを吸収した比較用の名前（全角英数→半角、括弧・空白を外す） */
export const key = (s) => s.normalize("NFKC").replace(/[()（）\s]/g, "");

/** 内定表（アプリ）では分けているが GameWith では1行のもの。性能も覚える技も同じ */
const SAME_AS = {
  "イッカネズミ(3びきかぞく)": "イッカネズミ",
  "イッカネズミ(4ひきかぞく)": "イッカネズミ",
};

export function loadGameWith() {
  const data = JSON.parse(fs.readFileSync(GW_FILE, "utf8"));
  const byKey = new Map(data.pokemon.map((p) => [key(p.name), p]));
  /** アプリの名前でポケモンを引く。
   *  はがね図鑑の「ギルガルド」のように、内定表ではフォルム名付き
   *  （ギルガルド(シールドフォルム)）でしか載っていない名前は、前方一致で引く */
  const pokemon = (name) => {
    const k = key(SAME_AS[name] ?? name);
    if (byKey.has(k)) return byKey.get(k);
    for (const [kk, p] of byKey) if (kk.startsWith(k) && !p.mega) return p;
    return undefined;
  };
  return { data, pokemon };
}

/** GameWith の技名 → 技ライブラリ（moves.ts の MOVE_LIB）の表記。
 *  ライブラリは「Ｇのちから」「ＤＤラリアット」と全角で持っているが、
 *  GameWith は半角で書くので、正規化して突き合わせる（以前はここで落ちていた） */
export function libraryNames(movesSrc) {
  const lib = [...movesSrc.slice(0, movesSrc.indexOf("/* ====")).matchAll(/M\("([^"]+)"/g)].map((m) => m[1]);
  const byKey = new Map(lib.map((n) => [key(n), n]));
  return {
    lib,
    order: new Map(lib.map((n, i) => [n, i])),
    toLib: (gwName) => byKey.get(key(gwName)),
  };
}

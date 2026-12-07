/*
 * src/data/moves.ts の LEARNSETS ブロック（はがね・あく系統の習得技）を再生成する。
 * MOVE_LIB に存在する技名のみを、MOVE_LIB の並び順で収録する。
 * 実行: node tools/scrape-learnsets/gen-learnsets.mjs
 *
 * 出典の優先順:
 *   1. GameWith の図鑑データ（tools/gamewith-data/gamewith_data.json・最新レギュ時点）
 *   2. 無ければ、以前の個別ページの取得結果（はがね＝AppMedia champ_moves.json、あく＝GameWith）
 * どちらにも下の EXTRA（足す）/ EXCLUDE（外す）を重ねる（実機確認ぶんの補正）。
 *
 * 2026/12 に図鑑データと以前の習得表（AppMedia＋補正）を突き合わせ、レギュM-Dで増えた技
 * （じこあんじ・じゃれつく 等）と、以前の読み取りで落ちていた ＤＤラリアット 以外は全件一致した。
 */
import fs from "node:fs";
import { libraryNames, loadGameWith } from "../gamewith-data/gw-lookup.mjs";

const MOVES = "src/data/moves.ts";
const cm = JSON.parse(fs.readFileSync("tools/scrape-learnsets/champ_moves.json", "utf8"));
const src = fs.readFileSync(MOVES, "utf8");
const head = src.slice(0, src.indexOf("/* ===="));
const { lib, order, toLib } = libraryNames(src);
const libset = new Set(lib);
const missing = [];
const GW = loadGameWith();
const GW_SOURCE = `GameWith図鑑データ（${GW.data.regulations.at(-1).replace("レギュレーション", "レギュ")}・${GW.data.fetchedAt}）`;
/** 図鑑データの習得技（ライブラリの表記に直したもの）。無ければ null */
const gwMoves = (t) => {
  const p = GW.pokemon(t);
  return p && p.moves.length ? p.moves.map(toLib).filter(Boolean) : null;
};

/* AppMedia の表には無いが、二つ目の出典（GameWith）にはある技。
   AppMedia のページはレギュM-Cで解禁された技が反映されていないことがある。
   champ_moves.json は再取得で上書きされるので、追加はここに置く。
   ※ 片方の出典にしか無いものを足すので、根拠を必ずコメントに書くこと。 */
const EXTRA = {
  // きりさく: レギュM-Cで解禁（本編威力70→80・急所ランク+1）。
  // GameWith の個別ページでは下の5系統に載っているが、AppMedia の表は未更新。
  "ハッサム": ["きりさく", "ダブルウイング"], // ダブルウイング: 2026/9 実機確認
  "エアームド": ["きりさく"],
  "ドリュウズ": ["きりさく"],
  "ドドゲザン": ["きりさく"],
  "ブリジュラス": ["きりさく"],
  "メタグロス": ["でんじふゆう"], // 2026/9 実機確認（AppMediaは「でんじは」と誤記）
  // きりさく: 上と同じレギュM-C解禁。ギルガルドは以前 GameWith のページを引けず
  // 突き合わせていなかったが、内定全種族の取得（scrape-threats.cjs）で GameWith に載っていると判明
  "ギルガルド": ["きりさく"],
};

/* AppMedia の表にあるが、実機では覚えない技。
   AppMedia の誤記・古い記載を打ち消す。EXTRA と同じく再取得では消えない。
   ※ 必ず実機かGameWithの裏取りを添えること。 */
const EXCLUDE = {
  // 2026/9 実機確認。技おしえ画面で でんき欄は「かみなりパンチ / でんじふゆう」のみ
  "メタグロス": ["でんじは"],
  // 2026/9 実機確認。技おしえ画面で
  //   かくとう＝かわらわり・きあいだま のみ／ひこう＝つばめがえし のみ／
  //   エスパー＝ねむる のみ／じめんは どろかけ で終端（まきびし無し）。
  //   もろはのずつき は画面外だが GameWith にも無いため併せて外す。
  "ドリュウズ": ["きあいパンチ", "ばかぢから", "インファイト", "まきびし",
    "エアスラッシュ", "サイコカッター", "もろはのずつき"],
};

/** はがね24系統。AppMedia（champ_moves.json）を主、GameWith を裏取りに使う */
const STEEL = ["フォレトス","ハガネール","ハッサム","エアームド","クチート","ボスゴドラ","チリーン",
 "メタグロス","エンペルト","トリデプス","ルカリオ","ドリュウズ","ガラルマッギョ","ギルガルド",
 "ヒスイヌメルゴン","クレッフィ","グソクムシャ","アーマーガア","ニャイキング","デカヌチャン","ミミズズ","ドドゲザン","サーフゴー","ブリジュラス"];

/** あく系統。AppMedia 側のあく一覧URLが未調査なので、こちらは GameWith を主にする。
 *  ドドゲザン（あく/はがね）は STEEL 側で既に出しているのでここには入れない。 */
const DARK = ["アローラペルシアン","ブラッキー","ヘルガー","バンギラス","ヤミラミ","サメハダー","アブソル",
 "ミカルゲ","マニューラ","レパルダス","ワルビアル","ズルズキン","ゾロアーク","サザンドラ","ゲッコウガ",
 "ゴロンダ","カラマネロ","ガオガエン","フォクスライ","オーロンゲ","モルペコ","マスカーニャ","マフィティフ",
 "ヒスイダイケンキ","ハリーマン","ギャラドス"];

/** 以前の GameWith 個別ページの取得結果（scrape-gamewith.cjs）。図鑑データに無い系統だけの予備 */
const gw = fs.existsSync("tools/scrape-learnsets/gamewith_moves.json")
  ? JSON.parse(fs.readFileSync("tools/scrape-learnsets/gamewith_moves.json", "utf8"))
  : {};

const clean = (names, t) => {
  const drop = new Set(EXCLUDE[t] || []);
  return [...new Set(names)]
    .filter((m) => libset.has(m) && !drop.has(m))
    .sort((a, b) => (order.get(a) ?? 9999) - (order.get(b) ?? 9999));
};

const blocks = [
  ...[...STEEL.map((t) => [t, "AppMedia個別ページ", cm[t]]), ...DARK.map((t) => [t, "GameWith個別ページ", gw[t]])]
    .map(([t, oldLabel, oldMoves]) => {
      const fromGw = gwMoves(t);
      const mv = clean([...(fromGw ?? oldMoves ?? []), ...(EXTRA[t] || [])], t);
      // 取得できなかった系統は収録しない（空の習得表を置くと「覚える技なし」に見えるため）
      if (mv.length === 0) { missing.push(t); return null; }
      const base = fromGw ? GW_SOURCE : `${oldLabel}（チャンピオンズ覚えるワザ）2026/9`;
      const label = EXTRA[t] || EXCLUDE[t] ? `${base}＋補正（実機確認）` : base;
      return `  "${t}": { status: "full", source: "${label}", moves: [${mv.map((m) => `"${m}"`).join(", ")}] },`;
    }).filter(Boolean),
];

const ls = `/* ============================================================
   種族別習得技データベース（ポケモンチャンピオンズ準拠）
   出典: GameWith の図鑑データ（内定ポケモン一覧に埋め込まれたもの・最新レギュ時点）。
        tools/gamewith-data で取得し、tools/scrape-learnsets/gen-learnsets.mjs で自動生成。
        実機確認で分かった差は gen-learnsets.mjs の EXTRA / EXCLUDE で補正している。
        （以前ははがね＝AppMedia、あく＝GameWith の個別ページの表を描画取得していた）
        メガ/フォルムは基本種の習得を共有。
   ※レギュレーションで使用禁止の技は別管理（このファイルの BANNED_MOVES）。
   ※未収録の種族は全技ライブラリ＋「習得可否未検証」警告で表示。
   ============================================================ */
export const LEARNSETS: Record<string, Learnset> = {
${blocks.join("\n")}
};
`;
fs.writeFileSync(MOVES, head + ls);
console.log("LEARNSETS regenerated for", blocks.length, "species");
if (missing.length) console.warn("取得できず未収録:", missing.join(", "));

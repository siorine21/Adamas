import { useEffect, useMemo, useRef, useState } from "react";
import type { DexEntry, StatKey } from "../types";
import { useStore } from "../store";
import { ALL_DEX, dexOfType, megaOnlyFor } from "../data/dex";
import { MAX_STARRED, STAT_KEYS, STAT_LABEL, TYPES, TYPE_COLORS } from "../data/game";
import { typeEffectiveness } from "../calc";
import { MOVE_BY_NAME } from "../data/moves";
import { bannedMovesOf, learnsetOf } from "../data/learnsets";
import type { Move } from "../types";
import { dexFitsMainType, displayName, entryFromDex } from "../data/roster";
import { usePersistedState } from "../uiState";
import { Panel } from "./Panel";
import { Segmented } from "./Segmented";
import { SelectMenu } from "./SelectMenu";
import { kanaMatcher } from "../search";
import { abilitySummary } from "../data/abilities";
import { AbilityNote } from "./AbilityNote";
import { SHAPES, type SpeciesMeta } from "../data/speciesMeta";
import { THEME_TEMPLATES, isTheme, metaOf, templateMatches, type Theme } from "../data/themes";

/** 1フォルム */
interface Form {
  form: string;
  label: string; // 表示名（メガ○○ など）
  short: string; // フォルム切替チップの表示（通常 / メガ / メガZ など）
  types: string[];
  /** そのフォルムが持ちうる特性（夢特性を含む） */
  abilities: string[];
  stats: Record<StatKey, number>;
  total: number;
  /** 弱点（等倍超）。倍率つき */
  weak: { type: string; mul: number }[];
  /** 無効化できるタイプ */
  immune: string[];
}
/** 1系統（フォルムをまとめたもの） */
interface Species {
  name: string;
  /** メガシンカで初めて図鑑のタイプが付く（グソクムシャ→はがね 等）。「すべて」では常に false */
  megaOnly: boolean;
  /** メガシンカのフォルムを持つ */
  hasMega: boolean;
  /** 分類・体型・タマゴグループ・色（テーマ探し用）。PokeAPI に無ければ undefined */
  meta?: SpeciesMeta;
  /** 覚える攻撃技のタイプ数（打点の広さ）。習得表が無い系統は0 */
  coverage: number;
  forms: Form[];
}

type SortKey = StatKey | "total" | "name";
const SORT_KEYS: SortKey[] = ["name", ...STAT_KEYS, "total"];
const SORT_LABEL: Record<SortKey, string> = {
  name: "名前", total: "合計",
  H: "H", A: "A", B: "B", C: "C", D: "D", S: "S",
};

/** メガ絞り込み。has=メガを持つ / none=持たない / steel=メガで初めて図鑑のタイプが付く */
type MegaMode = "all" | "has" | "none" | "steel";
const MEGA_MODES: { key: MegaMode; label: string; title: string }[] = [
  { key: "all", label: "すべて", title: "メガの有無で絞らない" },
  { key: "has", label: "メガあり", title: "メガシンカを持つ系統" },
  { key: "none", label: "メガなし", title: "メガシンカを持たない系統（メガ枠を空けたいとき）" },
  { key: "steel", label: "メガで初獲得", title: "通常フォルムはそのタイプを持たず、メガシンカで初めて付く" },
];

/** タイプボタンの意味 */
type TypeMode = "self" | "move" | "safe";
const TYPE_MODES: { key: TypeMode; label: string; title: string }[] = [
  { key: "self", label: "本人のタイプ", title: "そのタイプを持つポケモンを探す" },
  { key: "move", label: "覚える技", title: "そのタイプの技を覚えるポケモンを探す" },
  { key: "safe", label: "弱点でない", title: "そのタイプが弱点にならないポケモンを探す（ほのお受けを探すときなど）" },
];

/** 覚える攻撃技が何タイプあるか（打点の広さ）。没収技は除く */
function coverageOf(name: string): number {
  const banned = bannedMovesOf(name);
  const types = new Set<string>();
  for (const n of learnsetOf(name)?.moves ?? []) {
    if (banned.includes(n)) continue;
    const m = MOVE_BY_NAME[n];
    if (m && m.cat !== "変化") types.add(m.type);
  }
  return types.size;
}

/** 1タイプぶんの図鑑データ。タイプごとに初めて開いたときに組み、以後は使い回す
 *  （全269系統を18タイプぶん起動時に組むと重いので、開いたタイプだけ）。 */
interface Dataset {
  species: Species[];
  movesByType: Record<string, Record<string, Move[]>>;
  moveSet: Record<string, Set<string>>;
  moveOptions: { value: string; label: string; sub: string }[];
  abilityOptions: { value: string; label: string; sub: string }[];
  allForms: Form[];
  statMax: number;
  usedTypes: string[];
  weakTypes: string[];
  /** 習得技データを持つ系統の数。0なら技での絞り込みは出さない */
  withLearnset: number;
}

function buildDataset(dex: DexEntry[], type: string): Dataset {
  const species: Species[] = dex.map((d) => ({
    name: d.name,
    megaOnly: megaOnlyFor(d, type),
    meta: metaOf(d),
    hasMega: d.forms.some((f) => f.form.startsWith("メガ")),
    coverage: coverageOf(d.name),
    forms: d.forms.map((f) => {
      const weak: { type: string; mul: number }[] = [];
      const immune: string[] = [];
      for (const t of TYPES) {
        const e = typeEffectiveness(t, f.types);
        if (e === 0) immune.push(t);
        else if (e > 1) weak.push({ type: t, mul: e });
      }
      weak.sort((a, b) => b.mul - a.mul);
      return {
        form: f.form,
        label: displayName(d.name, f.form),
        short: f.form,
        types: f.types,
        abilities: f.ability.split("/").map((a) => a.trim()).filter(Boolean),
        stats: f.base,
        total: STAT_KEYS.reduce((s, k) => s + f.base[k], 0),
        weak,
        immune,
      };
    }),
  }));

  /* 系統ごとに「覚える技をタイプ別にまとめたもの」。
     例: こおりを選ぶと、こおり技を覚える系統だけに絞って技名を出せる。
     レギュレーションで没収された技は除く。並びは 威力の高い順（変化技は最後）。 */
  const movesByType: Record<string, Record<string, Move[]>> = {};
  const moveSet: Record<string, Set<string>> = {};
  for (const sp of species) {
    const banned = bannedMovesOf(sp.name);
    const byType: Record<string, Move[]> = {};
    const names = new Set<string>();
    for (const n of learnsetOf(sp.name)?.moves ?? []) {
      if (banned.includes(n)) continue;
      const m = MOVE_BY_NAME[n];
      if (!m) continue;
      (byType[m.type] ??= []).push(m);
      names.add(n);
    }
    for (const list of Object.values(byType)) {
      list.sort((a, b) => (b.power || -1) - (a.power || -1) || a.name.localeCompare(b.name, "ja"));
    }
    movesByType[sp.name] = byType;
    moveSet[sp.name] = names;
  }

  /* 技名の選択肢。図鑑の誰かが覚える技だけを、覚える系統の多い順に並べる。
     全833技から選ばせても、その図鑑の面々が覚えない技が大半で空振りするため。 */
  const moveCount = new Map<string, number>();
  for (const set of Object.values(moveSet)) {
    for (const n of set) moveCount.set(n, (moveCount.get(n) ?? 0) + 1);
  }
  const moveOptions = [...moveCount.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "ja"))
    .map(([name, n]) => {
      const m = MOVE_BY_NAME[name];
      return {
        value: name,
        label: name,
        sub: `${m.type}・${m.power > 0 ? `威力${m.power}` : m.cat}・${n}系統`,
      };
    });

  const allForms = species.flatMap((sp) => sp.forms);

  /* 特性の選択肢。図鑑に出てくるものだけを、持つフォルムの多い順に並べる */
  const abCount = new Map<string, number>();
  for (const f of allForms) for (const a of f.abilities) abCount.set(a, (abCount.get(a) ?? 0) + 1);
  const abilityOptions = [...abCount.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "ja"))
    .map(([name, n]) => ({ value: name, label: name, sub: abilitySummary(name) ?? `${n}フォルム` }));

  return {
    species,
    movesByType,
    moveSet,
    moveOptions,
    abilityOptions,
    allForms,
    /** 種族値バーの基準。図鑑内の最大値に合わせると差が見やすい */
    statMax: Math.max(...allForms.flatMap((f) => STAT_KEYS.map((k) => f.stats[k]))),
    /** 図鑑に実際に出てくるタイプだけを絞り込みボタンに出す（18個並べても押せないタイプが大半なので） */
    usedTypes: TYPES.filter((t) => allForms.some((f) => f.types.includes(t))),
    /** 誰かの弱点になりうるタイプ。「弱点でない」で絞るときはこれだけ出す
     *  （誰の弱点でもないタイプを押しても全員が残るだけなので） */
    weakTypes: TYPES.filter((t) => allForms.some((f) => f.weak.some((w) => w.type === t))),
    withLearnset: species.filter((sp) => (moveSet[sp.name]?.size ?? 0) > 0).length,
  };
}

const datasets = new Map<string, Dataset>();
/** 図鑑のタイプ（"" はすべて）の図鑑データ */
function datasetFor(type: string): Dataset {
  let d = datasets.get(type);
  if (!d) { d = buildDataset(dexOfType(type), type); datasets.set(type, d); }
  return d;
}

/** 図鑑の切り替え。すべて＋18タイプ（系統数つき） */
const DEX_TYPE_ITEMS = [
  { value: "", label: "すべての内定ポケモン", sub: `${ALL_DEX.length}系統` },
  ...TYPES.map((t) => ({ value: t, label: `${t}図鑑`, swatch: TYPE_COLORS[t], sub: `${dexOfType(t).length}系統` })),
];

/** 体型・タマゴグループ・色の絞り込み。"" は絞らない */
const ANY = "";
const EGG_GROUPS = ["すいちゅう1", "すいちゅう2", "すいちゅう3", "ひこう", "むし", "りくじょう", "かいじゅう",
  "ドラゴン", "ようせい", "しょくぶつ", "ひとがた", "ふていけい", "こうぶつ"];
const COLOR_NAMES = ["あかいろ", "あおいろ", "きいろ", "みどりいろ", "くろいろ", "しろいろ", "ちゃいろ", "むらさきいろ", "ももいろ", "はいいろ"];
const metaItems = (label: string, values: string[]) =>
  [{ value: ANY, label: `${label}（すべて）` }, ...values.map((v) => ({ value: v, label: v }))];

/** ひな形ごとの該当数（図鑑は固定データなので起動時に1回だけ数える） */
const TEMPLATE_ITEMS = THEME_TEMPLATES.map((t) => ({
  value: t.id, label: t.name, sub: `${templateMatches(t.id).length}体・${t.rule}`,
}));

/** テーマで図鑑をどう見せるか。all=全部 / in=テーマの候補だけ / suggest=条件に合うがまだ入れていない系統 */
type ThemeView = "all" | "in" | "suggest";

const ADD_MOVE = "（技を追加…）";
const ANY_ABILITY = "（すべて）";

/** 打点の広さのしきい値。図鑑の分布（5〜16タイプ）に合わせた刻み */
const COVERAGE_STEPS = [0, 10, 12];

const valueOf = (f: Form, k: SortKey): number =>
  k === "total" ? f.total : k === "name" ? 0 : f.stats[k];

const isStrRecord = (v: unknown) =>
  !!v && typeof v === "object" && !Array.isArray(v)
  && Object.values(v as object).every((x) => typeof x === "string");

export function DexTab() {
  const { addEntry, roster, starredCount, mainType } = useStore();
  // どのタイプの図鑑を見るか（"" はすべての内定ポケモン）
  const [dexType, setDexType] = usePersistedState<string>(
    "dex.type", "はがね", (v) => v === "" || TYPES.includes(v as string));
  const D = datasetFor(dexType);
  // チームを切り替えたら、その統一タイプの図鑑を開く（統一なしのチームなら全系統）。
  // 別タイプの図鑑では何も追加できないため。開いたあとに手で切り替えるのは自由。
  // 開いた直後（初回の描画）は保存してある図鑑のまま。チームを替えたときだけ合わせる
  const prevMainType = useRef(mainType);
  useEffect(() => {
    if (prevMainType.current === mainType) return;
    prevMainType.current = mainType;
    setDexType(mainType);
  }, [mainType, setDexType]);
  const [q, setQ] = useState(""); // 検索語は一時的なものなので保存しない
  const [typeFilter, setTypeFilter] = usePersistedState<string[]>(
    "dex.types", [], (v) => Array.isArray(v) && v.every((x) => typeof x === "string"));
  // タイプボタンの意味。self=本人のタイプ / move=覚える技のタイプ / safe=そのタイプが弱点でない
  const [typeMode, setTypeMode] = usePersistedState<TypeMode>(
    "dex.typeMode", "self", (v) => TYPE_MODES.some((m) => m.key === v));
  const [megaMode, setMegaMode] = usePersistedState<MegaMode>(
    "dex.mega", "all", (v) => MEGA_MODES.some((m) => m.key === v));
  const [ability, setAbility] = usePersistedState(
    "dex.ability", ANY_ABILITY,
    (v) => v === ANY_ABILITY || D.abilityOptions.some((a) => a.value === v));
  // 「すべて」に切り替えたとき「メガで初獲得」のままだと誰も残らないので戻す
  useEffect(() => { if (!dexType && megaMode === "steel") setMegaMode("all"); }, [dexType, megaMode, setMegaMode]);
  // 自軍に1フォルムも入れていない系統だけ（6体を埋めていくとき用）
  const [unowned, setUnowned] = usePersistedState("dex.unowned", false, (v) => typeof v === "boolean");
  const [minCoverage, setMinCoverage] = usePersistedState(
    "dex.coverage", 0, (v) => typeof v === "number" && COVERAGE_STEPS.includes(v));
  // 技名で絞る（複数選ぶと「すべて覚える」系統だけ残る）
  const [moveFilter, setMoveFilter] = usePersistedState<string[]>(
    "dex.moves", [],
    (v) => Array.isArray(v) && v.every((x) => typeof x === "string" && !!MOVE_BY_NAME[x as string]));
  const [sortKey, setSortKey] = usePersistedState<SortKey>(
    "dex.sortKey", "total", (v) => SORT_KEYS.includes(v as SortKey));
  const [asc, setAsc] = usePersistedState("dex.asc", false, (v) => typeof v === "boolean");
  const [compact, setCompact] = usePersistedState("dex.compact", false, (v) => typeof v === "boolean");
  // 弱点を開いている系統
  const [open, setOpen] = usePersistedState<string[]>(
    "dex.open", [], (v) => Array.isArray(v) && v.every((x) => typeof x === "string"));
  // 手動で選んだフォルム（系統名 → フォルム名）。未選択なら並び替えに合わせて自動で選ぶ
  const [picked, setPicked] = usePersistedState<Record<string, string>>(
    "dex.form", {}, isStrRecord);
  // 体型・タマゴグループ・色（テーマ探し用）
  const isStr = (v: unknown) => typeof v === "string";
  const [shapeF, setShapeF] = usePersistedState("dex.shape", ANY, isStr);
  const [eggF, setEggF] = usePersistedState("dex.egg", ANY, isStr);
  const [colorF, setColorF] = usePersistedState("dex.color", ANY, isStr);

  /* ---------- テーマ ----------
     テーマは「候補の系統名の集まり」。選んでいるテーマがあると、各行に出し入れのボタンが出て、
     図鑑を「テーマの候補だけ」「おすすめ（ひな形の条件に合う未登録）」に切り替えられる。 */
  const [themes, setThemes] = usePersistedState<Theme[]>(
    "themes", [], (v) => Array.isArray(v) && v.every(isTheme));
  const [themeId, setThemeId] = usePersistedState("dex.themeId", "", isStr);
  const [themeView, setThemeView] = usePersistedState<ThemeView>(
    "dex.themeView", "all", (v) => v === "all" || v === "in" || v === "suggest");
  const theme = themes.find((t) => t.id === themeId);
  const members = useMemo(() => new Set(theme?.members ?? []), [theme]);
  // ひな形の条件に合うが、まだテーマに入れていない系統
  const suggested = useMemo(() => {
    if (!theme?.template) return new Set<string>();
    return new Set(templateMatches(theme.template).filter((n) => !members.has(n)));
  }, [theme, members]);
  const view: ThemeView = !theme ? "all" : themeView === "suggest" && !theme.template ? "all" : themeView;
  const updateTheme = (fn: (t: Theme) => Theme) =>
    setThemes((prev) => prev.map((t) => (t.id === themeId ? fn(t) : t)));
  const toggleMember = (name: string) =>
    updateTheme((t) => ({
      ...t,
      members: t.members.includes(name) ? t.members.filter((x) => x !== name) : [...t.members, name],
    }));
  const newTheme = (name: string, templateId?: string) => {
    const id = `th_${Date.now().toString(36)}`;
    const memberList = templateId ? templateMatches(templateId) : [];
    setThemes((prev) => [...prev, { id, name, members: memberList, template: templateId }]);
    setThemeId(id);
    setThemeView(memberList.length ? "in" : "all");
  };
  const createBlank = () => {
    const name = prompt("テーマの名前（例: へびパ）");
    if (name?.trim()) newTheme(name.trim());
  };
  const createFromTemplate = (templateId: string) => {
    const t = THEME_TEMPLATES.find((x) => x.id === templateId);
    if (!t) return;
    const name = prompt("テーマの名前", `${t.name}パ`);
    if (name?.trim()) newTheme(name.trim(), templateId);
  };
  const renameTheme = () => {
    if (!theme) return;
    const name = prompt("テーマの名前", theme.name);
    if (name?.trim()) updateTheme((t) => ({ ...t, name: name.trim() }));
  };
  const deleteTheme = () => {
    if (!theme || !confirm(`テーマ「${theme.name}」を削除します。よろしいですか？`)) return;
    setThemes((prev) => prev.filter((t) => t.id !== themeId));
    setThemeId("");
  };

  const starDisabled = starredCount >= MAX_STARRED;
  /** この系統を今のチームに入れられるか。メインタイプを持つフォルムが1つでもあればよい */
  const fits = (name: string) => {
    const d = ALL_DEX.find((x) => x.name === name);
    return !!d && dexFitsMainType(d, mainType);
  };

  // すでに自軍にいるフォルムには印を付ける（同じ個体を二重に足すミスを防ぐ）
  const owned = useMemo(() => {
    const s = new Set<string>();
    for (const e of roster) {
      const f = e.forms[e.activeForm] ?? e.forms[0];
      if (f) s.add(`${e.name}/${f.form}`);
    }
    return s;
  }, [roster]);

  /** 検索・絞り込みを通したうえで、系統ごとに表示するフォルムを決めて並べ替える。
   *  表示フォルム＝手動で選んだもの。未選択なら、能力順ならその能力が最も高いフォルム。
   *  並び替えは「表示しているフォルムの値」で行うので、見えている数字と順位が一致する。 */
  const list = useMemo(() => {
    const qq = q.trim();
    const hitQ = kanaMatcher(q);
    const out: { sp: Species; forms: Form[]; sel: Form; sortVal: number; hitMoves: Move[] }[] = [];
    for (const sp of D.species) {
      if (view === "in" && !members.has(sp.name)) continue;
      if (view === "suggest" && !suggested.has(sp.name)) continue;
      if (shapeF && sp.meta?.shape !== shapeF) continue;
      if (eggF && !sp.meta?.eggs.includes(eggF)) continue;
      if (colorF && sp.meta?.color !== colorF) continue;
      if (megaMode === "has" && !sp.hasMega) continue;
      if (megaMode === "none" && sp.hasMega) continue;
      if (megaMode === "steel" && !sp.megaOnly) continue;
      if (sp.coverage < minCoverage) continue;
      // 系統として1体も入れていないものだけ（フォルム違いは同じ個体なので系統で見る）
      if (unowned && sp.forms.some((f) => owned.has(`${sp.name}/${f.form}`))) continue;
      let forms = sp.forms;
      if (ability !== ANY_ABILITY) forms = forms.filter((f) => f.abilities.includes(ability));
      // 覚える技で絞るときはフォルムではなく系統で判定する（習得技は系統で共通）
      const hitMoves: Move[] = [];
      // 技名での絞り込み。複数選んだら「すべて覚える」系統だけ残す
      if (moveFilter.length > 0) {
        const set = D.moveSet[sp.name];
        if (!moveFilter.every((n) => set?.has(n))) continue;
        for (const n of moveFilter) hitMoves.push(MOVE_BY_NAME[n]);
      }
      if (typeFilter.length > 0) {
        if (typeMode === "move") {
          const byType = D.movesByType[sp.name] ?? {};
          if (!typeFilter.every((t) => (byType[t]?.length ?? 0) > 0)) continue;
          for (const t of typeFilter) hitMoves.push(...(byType[t] ?? []));
        } else if (typeMode === "safe") {
          // 選んだタイプがどれも弱点にならないフォルムだけ残す
          forms = forms.filter((f) => typeFilter.every((t) => !f.weak.some((w) => w.type === t)));
        } else {
          forms = forms.filter((f) => typeFilter.every((t) => f.types.includes(t)));
        }
      }
      // 名前のほか、分類（「すなへびポケモン」等）・体型（へび型）・タマゴグループ（すいちゅう1）でも
      // 引けるようにする。「へび」「すいちゅう」でテーマの候補をまとめて探せる
      const metaHit = !!sp.meta && [sp.meta.genus, sp.meta.shape, ...sp.meta.eggs].some((x) => hitQ(x));
      if (qq && !hitQ(sp.name) && !metaHit) forms = forms.filter((f) => hitQ(f.label));
      if (forms.length === 0) continue;
      const auto = sortKey === "name"
        ? forms[0]
        : forms.reduce((a, b) => (valueOf(b, sortKey) > valueOf(a, sortKey) ? b : a));
      const sel = forms.find((f) => f.form === picked[sp.name]) ?? auto;
      out.push({ sp, forms, sel, sortVal: valueOf(sel, sortKey), hitMoves });
    }
    return out.sort((a, b) => {
      if (sortKey === "name") {
        return asc ? a.sp.name.localeCompare(b.sp.name, "ja") : b.sp.name.localeCompare(a.sp.name, "ja");
      }
      return asc ? a.sortVal - b.sortVal : b.sortVal - a.sortVal;
    });
  }, [D, q, typeFilter, typeMode, megaMode, ability, unowned, minCoverage, moveFilter, owned, sortKey, asc, picked,
      view, members, suggested, shapeF, eggF, colorF]);

  const shownForms = list.reduce((n, x) => n + x.forms.length, 0);

  const toggleType = (t: string) =>
    setTypeFilter((prev) => (prev.includes(t) ? prev.filter((x) => x !== t) : [...prev, t]));
  const toggleOpen = (name: string) =>
    setOpen((prev) => (prev.includes(name) ? prev.filter((x) => x !== name) : [...prev, name]));
  const pickForm = (name: string, form: string) =>
    setPicked((prev) => ({ ...prev, [name]: form }));
  const setSort = (k: SortKey) => {
    if (sortKey === k) setAsc((v) => !v);
    else { setSortKey(k); setAsc(k === "name"); }
  };

  // 絞り込みが増えたので、何か効いているときだけ「まとめて解除」を出す
  const filtered = typeFilter.length > 0 || megaMode !== "all"
    || ability !== ANY_ABILITY || unowned || minCoverage > 0 || moveFilter.length > 0
    || !!shapeF || !!eggF || !!colorF;
  const clearFilters = () => {
    setTypeFilter([]); setMegaMode("all"); setAbility(ANY_ABILITY);
    setUnowned(false); setMinCoverage(0); setMoveFilter([]);
    setShapeF(ANY); setEggF(ANY); setColorF(ANY);
  };
  /** 畳んだままでも何が効いているか分かるよう、見出しに出す要約 */
  const filterSummary = useMemo(() => {
    const parts: string[] = [];
    if (megaMode !== "all") parts.push(MEGA_MODES.find((m) => m.key === megaMode)?.label ?? "");
    if (ability !== ANY_ABILITY) parts.push(ability);
    if (moveFilter.length > 0) parts.push(moveFilter.join("・"));
    if (minCoverage > 0) parts.push(`打点${minCoverage}+`);
    if (shapeF) parts.push(shapeF);
    if (eggF) parts.push(`タマゴ:${eggF}`);
    if (colorF) parts.push(colorF);
    if (typeFilter.length > 0) {
      const how = typeMode === "move" ? "の技" : typeMode === "safe" ? "が弱点でない" : "";
      parts.push(typeFilter.join("・") + how);
    }
    return parts.length > 0 ? parts.join(" / ") : "未設定";
  }, [megaMode, ability, moveFilter, minCoverage, typeFilter, typeMode, shapeF, eggF, colorF]);

  /** 図鑑から自軍へ。star=true なら★手持ちとして入れる。
   *  入れる姿は、行のフォルム切替で選んでいればその姿、選んでいなければ通常の姿。
   *  合計順などで並べるとメガの姿が行の代表に出るが、それをそのまま入れると
   *  ガブリアスもカイリューもメガで入ってしまう（メガシンカは1戦に1体まで）。
   *  ただし統一のタイプがメガで初めて付く系統（はがね統一のグソクムシャ等）は、
   *  そのタイプを持つ姿で入れる（その姿で使うために入れるので）。 */
  const addFormIndex = (sp: Species): number => {
    const chosen = picked[sp.name];
    const i = chosen ? sp.forms.findIndex((f) => f.form === chosen) : -1;
    if (i >= 0) return i;
    if (mainType && !sp.forms[0]?.types.includes(mainType)) {
      return Math.max(0, sp.forms.findIndex((f) => f.types.includes(mainType)));
    }
    return 0;
  };
  const add = (sp: Species, star: boolean) => {
    const e = entryFromDex(sp.name);
    if (!e) return;
    const form = sp.forms[addFormIndex(sp)]?.form;
    e.activeForm = Math.max(0, e.forms.findIndex((f) => f.form === form));
    e.starred = star;
    addEntry(e);
  };

  return (
    <div>
      {/* テーマ（へびパ・水生生物パ など）。選んでいるテーマがあると、各行にテーマの
          出し入れボタンが出て、図鑑を「テーマ内」「おすすめ」に切り替えられる */}
      <Panel
        id="dex.theme"
        title="テーマ"
        summary={theme ? `${theme.name}・${theme.members.length}体` : `未選択・${themes.length}テーマ`}
        always={(
          <>
            <div className="row tight" style={{ marginTop: 8 }}>
              <SelectMenu
                style={{ flex: "1 1 160px", minWidth: 0 }}
                items={[
                  { value: "", label: "（テーマなし）" },
                  ...themes.map((t) => ({ value: t.id, label: t.name, sub: `${t.members.length}体` })),
                ]}
                value={themeId}
                onChange={setThemeId}
              />
              <button type="button" className="btn small" onClick={createBlank}>＋新規</button>
            </div>
            {theme && (
              <Segmented<ThemeView>
                ariaLabel="テーマでの表示"
                style={{ marginTop: 6 }}
                options={[
                  { value: "all", label: "すべて" },
                  { value: "in", label: "テーマ内", sub: `${members.size}体` },
                  ...(theme.template ? [{ value: "suggest" as ThemeView, label: "おすすめ", sub: `未登録${suggested.size}体` }] : []),
                ]}
                value={view}
                onChange={setThemeView}
              />
            )}
          </>
        )}
      >
        <div className="sub-head">ひな形から作る</div>
        <SelectMenu
          items={TEMPLATE_ITEMS}
          value=""
          placeholder="ひな形を選ぶ（水生生物・へび・色 など）…"
          stacked
          onChange={createFromTemplate}
        />
        <div className="small muted" style={{ marginTop: 4 }}>
          条件に合う系統が最初から入ります。データだけでは分けきれないので
          （へび型にミミッキュが入る等）、図鑑の各行の「テーマ」ボタンで出し入れして仕上げてください。
          名前の検索は分類・体型・タマゴグループにも当たり（「へび」「すいちゅう」等）、
          絞り込みでは体型・タマゴグループ・色も選べます。
        </div>
        {theme && (
          <>
            <div className="sub-head">「{theme.name}」の候補（{theme.members.length}体・タップで外す）</div>
            {theme.members.length === 0 && (
              <div className="small muted">まだ候補がいません。図鑑の各行の「＋テーマ」で入れてください。</div>
            )}
            <div className="theme-members">
              {theme.members.map((n) => (
                <button key={n} type="button" className="sort-chip on" onClick={() => toggleMember(n)} title="テーマから外す">
                  {n} ✕
                </button>
              ))}
            </div>
            {theme.template && (
              <div className="small muted" style={{ marginTop: 4 }}>
                ひな形の条件: {THEME_TEMPLATES.find((t) => t.id === theme.template)?.rule}
              </div>
            )}
            <div className="danger-zone">
              <button type="button" className="btn small" onClick={renameTheme}>名前を変える</button>
              <button type="button" className="btn small danger" onClick={deleteTheme}>このテーマを削除</button>
            </div>
          </>
        )}
      </Panel>

      {/* 検索・絞り込み・並び替えを1枚にまとめる。以前は3枚に分かれていて、
          一覧までのスクロールが長かった。図鑑の切替と名前検索は畳んでも出しておく */}
      <Panel
        id="dex.search"
        title="検索・絞り込み"
        defaultOpen={false}
        summary={`${filterSummary}・${SORT_LABEL[sortKey]}${asc ? "▲" : "▼"}`}
        always={(
          <>
            {/* 図鑑のタイプ。統一チームならそのタイプ、統一なしなら全内定ポケモンから始まる */}
            <div className="row tight" style={{ margin: "8px 0" }}>
              <SelectMenu
                style={{ flex: "0 1 190px", minWidth: 150 }}
                items={DEX_TYPE_ITEMS}
                value={dexType}
                subInListOnly /* 系統数は右隣に出しているので、閉じたボタンには出さない */
                onChange={setDexType}
                searchPlaceholder="タイプで探す…"
              />
              <span className="small muted">
                {D.species.length}系統 / {D.allForms.length}フォルム
                {D.withLearnset < D.species.length
                  && `　習得技データ ${D.withLearnset}/${D.species.length}系統`}
              </span>
            </div>
            <div className="row">
              <input
                type="text"
                placeholder="名前・分類・体型で検索（例: へび）…"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                style={{ flex: "1 1 160px" }}
              />
              <label className="row tight small" style={{ cursor: "pointer" }} title="自軍にまだ1体も入れていない系統だけ">
                <input type="checkbox" checked={unowned} onChange={(e) => setUnowned(e.target.checked)} />
                未追加のみ
              </label>
              <label className="row tight small" style={{ cursor: "pointer" }} title="バーと余白を省いて一度に多く見る">
                <input type="checkbox" checked={compact} onChange={(e) => setCompact(e.target.checked)} />
                コンパクト
              </label>
              {filtered && (
                <button className="btn small" onClick={clearFilters}>絞り込みを解除</button>
              )}
            </div>
          </>
        )}
      >
        <div className="sub-head">絞り込み</div>
          {/* メガシンカで絞る。チャンピオンズはメガを1体しか入れられないので、
              「あり」だけでなく「なし」も要る（メガ枠を空けた構成を組むとき） */}
          <div className="row tight" style={{ marginTop: 8 }}>
            <span className="small muted">メガシンカ</span>
            <Segmented
              ariaLabel="メガシンカ"
              style={{ flex: "1 1 220px" }}
              // 「メガで初獲得」はタイプ図鑑のときだけ意味がある（すべてでは誰も当たらない）
              options={MEGA_MODES.filter((m) => dexType || m.key !== "steel").map((m) => ({ value: m.key, label: m.label, title: m.title }))}
              value={megaMode}
              onChange={setMegaMode}
            />
          </div>
          {/* 特性と打点。特性は図鑑に出てくるものだけ、持つフォルム数の多い順 */}
          <div className="row tight" style={{ marginTop: 8 }}>
            <span className="small muted">特性</span>
            <SelectMenu
              style={{ flex: "1 1 150px", minWidth: 130 }}
              items={[{ value: ANY_ABILITY, label: ANY_ABILITY }, ...D.abilityOptions]}
              value={ability}
              stacked /* 効果の説明を名前の下に出す */
              onChange={setAbility}
              searchPlaceholder="特性を絞り込み…"
            />
          </div>
          {/* 技名で絞る。タイプ絞り込みと違い「この技が使える枠を探す」用 */}
          <div className="row tight" style={{ marginTop: 8 }}>
            <span className="small muted" title="複数選ぶと、すべて覚える系統だけが残ります">
              覚える技{moveFilter.length > 1 && "（すべて覚える）"}
            </span>
            <SelectMenu
              style={{ flex: "1 1 150px", minWidth: 130 }}
              items={[
                { value: ADD_MOVE, label: ADD_MOVE },
                ...D.moveOptions.filter((m) => !moveFilter.includes(m.value)),
              ]}
              value={ADD_MOVE}
              onChange={(v) => { if (v !== ADD_MOVE) setMoveFilter((prev) => [...prev, v]); }}
              searchable
              stacked
              searchPlaceholder="技名で絞り込み…"
            />
          </div>
          {moveFilter.length > 0 && (
            <div className="row tight" style={{ marginTop: 6 }}>
              {moveFilter.map((n) => (
                <button
                  key={n}
                  className="sort-chip on"
                  title="タップで外す"
                  onClick={() => setMoveFilter((prev) => prev.filter((x) => x !== n))}
                >
                  {n} ✕
                </button>
              ))}
            </div>
          )}

          {/* 打点の広さ。覚える攻撃技が何タイプあるか（ルカリオ16〜ミミズズ5） */}
          <div className="row tight" style={{ marginTop: 8 }}>
            <span className="small muted" title="覚える攻撃技のタイプ数">打点の広さ</span>
            <Segmented
              ariaLabel="打点の広さ"
              style={{ flex: "1 1 220px" }}
              options={COVERAGE_STEPS.map((n) => ({
                value: n,
                label: n === 0 ? "すべて" : `${n}タイプ以上`,
                title: n === 0 ? "打点で絞らない" : `攻撃技が${n}タイプ以上`,
              }))}
              value={minCoverage}
              onChange={setMinCoverage}
            />
          </div>
          {/* タイプボタンの意味を切り替える。「覚える技」なら、そのタイプの技を
              覚える系統だけに絞って技名をカードに出す。「弱点でない」は受け役を探すとき */}
          <div className="row tight" style={{ marginTop: 8 }}>
            <span className="small muted">タイプで絞る</span>
            <Segmented
              ariaLabel="タイプで絞る意味"
              style={{ flex: "1 1 220px" }}
              options={TYPE_MODES.map((m) => ({ value: m.key, label: m.label, title: m.title }))}
              value={typeMode}
              onChange={setTypeMode}
            />
          </div>
          <div className="filter-types" style={{ marginTop: 6 }}>
            {(typeMode === "move" ? TYPES : typeMode === "safe" ? D.weakTypes : D.usedTypes).map((t) => (
              <button
                key={t}
                className={typeFilter.includes(t) ? "on" : ""}
                style={{ background: TYPE_COLORS[t], color: "#14171c" }}
                onClick={() => toggleType(t)}
              >
                {t}
              </button>
            ))}
          </div>
        {/* 体型・タマゴグループ・色。テーマ（へび型・すいちゅう・あかいろ 等）の候補探しに */}
        <div className="row tight" style={{ marginTop: 8 }}>
          <SelectMenu style={{ flex: "1 1 110px", minWidth: 0 }} items={metaItems("体型", SHAPES)} value={shapeF} onChange={setShapeF} />
          <SelectMenu style={{ flex: "1 1 110px", minWidth: 0 }} items={metaItems("タマゴ", EGG_GROUPS)} value={eggF} onChange={setEggF} />
          <SelectMenu style={{ flex: "1 1 110px", minWidth: 0 }} items={metaItems("色", COLOR_NAMES)} value={colorF} onChange={setColorF} />
        </div>
        <div className="sub-head">並び替え</div>
        {/* 表のヘッダーをタップして並べ替える代わりの操作。横スクロールが無くなったぶんここに出す */}
        <div className="sort-bar">
          {SORT_KEYS.map((k) => (
            <button
              key={k}
              className={`sort-chip ${sortKey === k ? "on" : ""}`}
              title={k === "name" || k === "total" ? SORT_LABEL[k] : `${SORT_LABEL[k]}（${STAT_LABEL[k as StatKey]}）`}
              onClick={() => setSort(k)}
            >
              {SORT_LABEL[k]}{sortKey === k ? (asc ? " ▲" : " ▼") : ""}
            </button>
          ))}
          {Object.keys(picked).length > 0 && (
            <button className="sort-chip" onClick={() => setPicked({})} title="選んだフォルムを既定に戻す">
              フォルム選択を戻す
            </button>
          )}
        </div>

      </Panel>

      <Panel id="dex.list" title="一覧" summary={`${list.length}系統 / ${shownForms}フォルム`}>
        {(typeFilter.length > 0 || moveFilter.length > 0) && (
          <div className="small muted" style={{ margin: "6px 0" }}>
            {typeFilter.length > 0 && `　絞り込み: ${typeFilter.join("・")}${
            typeMode === "move" ? "の技を覚える" : typeMode === "safe" ? "が弱点でない" : "を含む"}`}
            {moveFilter.length > 0 && `　${moveFilter.join("・")}を覚える`}
          </div>
        )}
        <div className={`dex-list ${compact ? "compact" : ""}`}>
        {list.map(({ sp, forms, sel, hitMoves }) => {
          const isOpen = open.includes(sp.name);
          // 「自軍」は系統で見る。追加は通常の姿で入るので、行にメガが出ていても印が付くように
          const isOwned = sp.forms.some((f) => owned.has(`${sp.name}/${f.form}`));
          const addLabel = sp.forms[addFormIndex(sp)]?.label ?? sp.name;
          // 別タイプの統一チームを開いているときは、その図鑑から入れられない
          const offType = !fits(sp.name);
          const offReason = `このチームは${mainType}統一です（${sp.name}は${mainType}を持ちません）`;
          return (
            <div className="dex-row" key={sp.name}>
              {/* 1行目: 名前と追加ボタン */}
              <div className="dex-head">
                <span className="dex-name">
                  {sel.label}
                  {sp.megaOnly && <span className="small amber" title={`メガシンカで初めて${dexType}が付く`}> ⚑</span>}
                  {isOwned && <span className="small dex-owned" title="すでに自軍にいます"> 自軍</span>}
                  {sp.meta?.genus && <span className="small muted dex-genus">{sp.meta.genus}</span>}
                </span>
                <span className="dex-actions">
                  {theme && (
                    <button
                      className={`btn small ${members.has(sp.name) ? "primary" : ""}`}
                      title={members.has(sp.name) ? `「${theme.name}」から外す` : `「${theme.name}」に入れる`}
                      onClick={() => toggleMember(sp.name)}
                    >
                      {members.has(sp.name) ? "テーマ✓" : "＋テーマ"}
                    </button>
                  )}
                  <button
                    className="btn small"
                    title={offType ? offReason : starDisabled ? "★手持ちは最大6体まで" : `${addLabel}を★手持ちに追加`}
                    disabled={starDisabled || offType}
                    onClick={() => add(sp, true)}
                  >
                    ★手持ち
                  </button>
                  <button
                    className="btn small"
                    title={offType ? offReason : `${addLabel}を控えへ追加`}
                    disabled={offType}
                    onClick={() => add(sp, false)}
                  >
                    ＋控え
                  </button>
                </span>
              </div>

              {/* 2行目: タイプ（幅を固定して縦に揃える）とフォルム切替 */}
              <div className="dex-meta">
                <span className="dex-types">
                  {sel.types.map((t) => (
                    <span key={t} className="tbadge" style={{ background: TYPE_COLORS[t] }}>{t}</span>
                  ))}
                </span>
                {forms.length > 1 && (
                  <span className="dex-forms" title="表示するフォルムを切り替える">
                    {forms.map((f) => (
                      <button
                        key={f.form}
                        className={`form-chip ${f === sel ? "on" : ""}`}
                        onClick={() => pickForm(sp.name, f.form)}
                      >
                        {f.short}
                      </button>
                    ))}
                  </span>
                )}
                {/* 打点で絞っているときだけ実数を出す（普段は情報量を増やさない） */}
                {minCoverage > 0 && (
                  <span className="small muted" title="覚える攻撃技のタイプ数">打点{sp.coverage}</span>
                )}
                <button className="dex-more" onClick={() => toggleOpen(sp.name)} aria-expanded={isOpen}>
                  <span className={`card-caret ${isOpen ? "open" : ""}`}>▶</span>
                  特性・弱点
                </button>
              </div>

              {/* 3行目: 6つの種族値を等幅で並べる。行をまたいで縦に揃うので表と同じように読める */}
              <div className="dex-stats">
                {STAT_KEYS.map((k) => (
                  <div className={`dex-stat ${sortKey === k ? "on" : ""}`} key={k} title={STAT_LABEL[k]}>
                    <span className="k">{k}</span>
                    <span className="v tnum">{sel.stats[k]}</span>
                    {!compact && <span className="bar"><i style={{ width: `${(sel.stats[k] / D.statMax) * 100}%` }} /></span>}
                  </div>
                ))}
                <div className={`dex-stat total ${sortKey === "total" ? "on" : ""}`} title="種族値合計">
                  <span className="k">計</span>
                  <span className="v tnum">{sel.total}</span>
                  {!compact && <span className="bar" />}
                </div>
              </div>

              {/* 「覚える技」で絞ったときは、該当する技をそのまま並べる */}
              {hitMoves.length > 0 && (
                <div className="dex-hits">
                  {hitMoves.map((m) => (
                    <span key={m.name} className="hit-chip" style={{ borderColor: TYPE_COLORS[m.type] }}>
                      {m.name}
                      <i>{m.power > 0 ? m.power : m.cat === "変化" ? "変化" : "可変"}</i>
                    </span>
                  ))}
                </div>
              )}

              {isOpen && (
                /* 特性は行が伸びるので、弱点と同じここに畳んでおく */
                <div className="dex-abil">
                  <span className="small muted">特性</span>
                  <AbilityNote name={sel.abilities.join("/")} withName />
                </div>
              )}

              {isOpen && (
                /* はがね・あくとも耐性は多いので、突かれる側だけ出す */
                <div className="dex-weak">
                  <span className="small muted">弱点</span>
                  {sel.weak.length === 0 && <span className="small muted">なし</span>}
                  {sel.weak.map((w) => (
                    <span
                      key={w.type}
                      className={`weak-chip ${w.mul >= 4 ? "x4" : ""}`}
                      style={{ borderColor: TYPE_COLORS[w.type] }}
                    >
                      {w.type}×{w.mul}
                    </span>
                  ))}
                  {sel.immune.length > 0 && (
                    <>
                      <span className="small muted" style={{ marginLeft: 6 }}>無効</span>
                      {sel.immune.map((t) => (
                        <span key={t} className="weak-chip immune" style={{ borderColor: TYPE_COLORS[t] }}>{t}</span>
                      ))}
                    </>
                  )}
                </div>
              )}
            </div>
          );
        })}
        {list.length === 0 && <div className="small muted">条件に合うポケモンがいません。</div>}
        </div>
      </Panel>
    </div>
  );
}

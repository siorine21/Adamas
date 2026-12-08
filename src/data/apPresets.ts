import type { StatBlock } from "../types";

/* ============================================================
   AP の「よくある振り方」。チャンピオンズは各32・合計66なので、
   2つの能力に32ずつ振ると2余る。余りは
     ・AS / CS（HPを振らない型）… HP
     ・HB … 特防、それ以外のH振り … 防御
   に入れる（初期プリセットのボスゴドラ・ギルガルドなどと同じ）。
   ============================================================ */

export interface ApPreset {
  /** チップの表示（AS・HB など） */
  id: string;
  /** 長押し・ホバーで出す説明 */
  title: string;
  ap: StatBlock;
  /** この振り方によく合わせる性格。physical＝攻撃が特攻以上の種族（物理寄り）なら先頭を物理向きに */
  natures: (physical: boolean) => string[];
}

const ap = (H: number, A: number, B: number, C: number, D: number, S: number): StatBlock =>
  ({ H, A, B, C, D, S });

export const AP_PRESETS: ApPreset[] = [
  {
    id: "AS", title: "攻撃・素早さに32（残り2はHP）", ap: ap(2, 32, 0, 0, 0, 32),
    natures: () => ["ようき（S↑C↓）", "いじっぱり（A↑C↓）"],
  },
  {
    id: "CS", title: "特攻・素早さに32（残り2はHP）", ap: ap(2, 0, 0, 32, 0, 32),
    natures: () => ["おくびょう（S↑A↓）", "ひかえめ（C↑A↓）"],
  },
  {
    id: "HA", title: "HP・攻撃に32（残り2は防御）", ap: ap(32, 32, 2, 0, 0, 0),
    natures: () => ["いじっぱり（A↑C↓）", "ゆうかん（A↑S↓）"],
  },
  {
    id: "HC", title: "HP・特攻に32（残り2は防御）", ap: ap(32, 0, 2, 32, 0, 0),
    natures: () => ["ひかえめ（C↑A↓）", "れいせい（C↑S↓）"],
  },
  {
    id: "HB", title: "HP・防御に32（残り2は特防）", ap: ap(32, 0, 32, 0, 2, 0),
    natures: (physical) => (physical
      ? ["わんぱく（B↑C↓）", "ずぶとい（B↑A↓）"]
      : ["ずぶとい（B↑A↓）", "わんぱく（B↑C↓）"]),
  },
  {
    id: "HD", title: "HP・特防に32（残り2は防御）", ap: ap(32, 0, 2, 0, 32, 0),
    natures: (physical) => (physical
      ? ["しんちょう（D↑C↓）", "おだやか（D↑A↓）"]
      : ["おだやか（D↑A↓）", "しんちょう（D↑C↓）"]),
  },
  {
    id: "HS", title: "HP・素早さに32（残り2は防御）", ap: ap(32, 0, 2, 0, 0, 32),
    natures: (physical) => (physical
      ? ["ようき（S↑C↓）", "おくびょう（S↑A↓）"]
      : ["おくびょう（S↑A↓）", "ようき（S↑C↓）"]),
  },
];

export const AP_ZERO: StatBlock = ap(0, 0, 0, 0, 0, 0);

const sameAp = (a: StatBlock, b: StatBlock) =>
  a.H === b.H && a.A === b.A && a.B === b.B && a.C === b.C && a.D === b.D && a.S === b.S;

/** 今の配分がどの振り方と同じか（少しでも変えていれば undefined） */
export function matchPreset(cur: StatBlock): ApPreset | undefined {
  return AP_PRESETS.find((p) => sameAp(p.ap, cur));
}

export function isZeroAp(cur: StatBlock): boolean {
  return sameAp(cur, AP_ZERO);
}

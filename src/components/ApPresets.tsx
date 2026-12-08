import type { StatBlock } from "../types";
import { AP_PRESETS, AP_ZERO, isZeroAp, matchPreset } from "../data/apPresets";

interface Props {
  ap: StatBlock;
  /** 種族値。攻撃と特攻のどちらが高いかで、おすすめの性格の並びを変える */
  base: StatBlock;
  nature: string;
  /** AP をロックしているときは振り方を押せない（性格は押せる） */
  locked?: boolean;
  onAp: (ap: StatBlock) => void;
  onNature: (nature: string) => void;
}

/** AP の「よくある振り方」と、それに合う性格をワンタップで入れる。
 *  チーム管理のカード・ダメージ計算の自軍と仮想敵で共通に使う。
 *  AS なら A32・S32・H2 を一度に入れ、続けて性格（ようき／いじっぱり）を選べる。
 *  性格の候補は、今の配分がどれかの振り方と同じときだけ出す（少し変えたら引っ込める）。 */
export function ApPresets({ ap, base, nature, locked, onAp, onNature }: Props) {
  const cur = matchPreset(ap);
  const zero = isZeroAp(ap);
  const physical = base.A >= base.C;
  return (
    <div className="ap-presets">
      <div className="preset-row" role="group" aria-label="よくある振り方">
        <span className="preset-label small muted">よくある振り方</span>
        {AP_PRESETS.map((p) => (
          <button
            key={p.id}
            type="button"
            className={`preset-chip ${cur?.id === p.id ? "on" : ""}`}
            title={locked ? "APをロック中です" : p.title}
            aria-pressed={cur?.id === p.id}
            disabled={locked}
            onClick={() => onAp({ ...p.ap })}
          >
            {p.id}
          </button>
        ))}
        <button
          type="button"
          className={`preset-chip ${zero ? "on" : ""}`}
          title={locked ? "APをロック中です" : "すべて0にする"}
          aria-pressed={zero}
          disabled={locked}
          onClick={() => onAp({ ...AP_ZERO })}
        >
          無振り
        </button>
      </div>
      {cur && (
        <div className="preset-row" role="group" aria-label="この振り方に合う性格">
          <span className="preset-label small muted">性格</span>
          {cur.natures(physical).map((n) => (
            <button
              key={n}
              type="button"
              className={`preset-chip nature ${nature === n ? "on" : ""}`}
              aria-pressed={nature === n}
              onClick={() => onNature(n)}
            >
              {n}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

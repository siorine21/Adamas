import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { Move } from "../types";
import { TYPE_COLORS } from "../data/game";
import { accLabel, moveWithMeta } from "../data/moves";
import { usePopupPlacement } from "./popupPlacement";
import { kanaMatcher } from "../search";

interface Props {
  moves: Move[];
  value: string; // 選択中の技名
  onChange: (name: string) => void;
  placeholder?: string;
  style?: CSSProperties; // ラッパー（flexレイアウト等）
  /** ポップアップ内に検索欄を出す。省略時は候補が12件を超えたら出す（SelectMenu と同じ） */
  searchable?: boolean;
  clearLabel?: string; // 先頭に「空にする」行を出す
  onClear?: () => void;
  manualLabel?: string; // 末尾に「手動入力」行を出す
  onManual?: () => void;
  extraLabel?: string; // 末尾に「候補を広げる」行を出す（習得表→全技など）
  onExtra?: () => void;
  manualActive?: boolean; // 手動入力モード表示
}

/** 分類の読み。分類は漢字なので、ひらがなで打っても当たるようにする */
const CAT_ALIAS: Record<string, string> = {
  "ぶつり": "物理", "とくしゅ": "特殊", "へんか": "変化",
  "ブツリ": "物理", "トクシュ": "特殊", "ヘンカ": "変化",
};

/** タイプ色バッジ付きのカスタム技ドロップダウン。
 *  ネイティブ <select> は option に背景色が付けられない（特にiOS）ため自前で描画する。 */
export function MoveSelect({
  moves, value, onChange, placeholder, style, searchable: searchableProp,
  clearLabel, onClear, manualLabel, onManual, manualActive, extraLabel, onExtra,
}: Props) {
  // 覚える技は60件前後あり、指でたどると時間がかかるので、既定で検索欄を出す
  const searchable = searchableProp ?? moves.length > 12;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const { style: popStyle, sheet } = usePopupPlacement(open, ref);
  const selected = moves.find((m) => m.name === value);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent | TouchEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("touchstart", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("touchstart", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  useEffect(() => {
    // タッチ端末では自動フォーカスしない（ソフトキーボードで一覧が隠れるため）
    const coarse = window.matchMedia?.("(pointer: coarse)").matches;
    if (open && searchable && !coarse) searchRef.current?.focus();
    if (!open) setQuery("");
  }, [open, searchable]);

  /* 技名のほか、タイプ（「じめん」）や分類（「とくしゅ」→特殊）でも引ける。
     空白で区切ると AND（「じめん ぶつり」で じめんの物理技）。ひらがなでもよい */
  const filtered = useMemo(() => {
    const words = query.trim().split(/\s+/).filter(Boolean).map((w) => kanaMatcher(CAT_ALIAS[w] ?? w));
    if (words.length === 0) return moves;
    return moves.filter((m) => words.every((hit) => hit(m.name) || hit(m.type) || hit(m.cat)));
  }, [moves, query]);

  const close = () => setOpen(false);

  return (
    <div className="mvsel" ref={ref} style={style}>
      <button type="button" className="mvsel-btn" onClick={() => setOpen((o) => !o)}>
        {manualActive ? (
          <span className="muted">✏️ {manualLabel ?? "手動入力"}</span>
        ) : selected ? (
          <MoveRow m={selected} />
        ) : (
          <span className="muted">{placeholder ?? "技を選択"}</span>
        )}
        <span className="mvsel-caret">▾</span>
      </button>
      {open && sheet && (
        /* 画面下部のシートで開いているときの背景。タップで閉じる */
        <div className="mvsel-veil" onClick={(e) => { e.preventDefault(); close(); }} />
      )}
      {open && (
        <div
          className={`mvsel-pop ${sheet ? "sheet" : ""}`}
          role="listbox"
          style={popStyle}
          // このメニューは <label> の中に置かれることがある。ラベル内のクリックは
          // ラベルの対象コントロール（＝開閉ボタン）へ転送され、選んだ直後に
          // メニューが開き直してしまうため、既定動作を止めておく。
          onClick={(e) => e.preventDefault()}
        >
          {searchable && (
            <input
              ref={searchRef}
              className="mvsel-search"
              type="text"
              placeholder="技名・タイプで検索（例: じめん）…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          )}
          <div className="mvsel-list">
          {clearLabel && onClear && !query && (
            <button type="button" className="mvsel-opt special" onClick={() => { onClear(); close(); }}>
              {clearLabel}
            </button>
          )}
          {filtered.map((m) => (
            <button
              type="button"
              key={m.name}
              role="option"
              aria-selected={m.name === value}
              className={`mvsel-opt ${m.name === value ? "sel" : ""}`}
              onClick={() => { onChange(m.name); close(); }}
            >
              <MoveRow m={m} />
            </button>
          ))}
          {filtered.length === 0 && <div className="mvsel-empty muted">該当なし</div>}
          {extraLabel && onExtra && !query && (
            <button type="button" className="mvsel-opt special" onClick={() => { onExtra(); }}>
              ＋ {extraLabel}
            </button>
          )}
          {manualLabel && onManual && !query && (
            <button type="button" className="mvsel-opt special" onClick={() => { onManual(); close(); }}>
              ✏️ {manualLabel}
            </button>
          )}
          </div>
        </div>
      )}
    </div>
  );
}

function MoveRow({ m }: { m: Move }) {
  const color = TYPE_COLORS[m.type] ?? "#666";
  // 保存済みの技には命中率・PPが無い場合があるのでライブラリから補う
  const full = moveWithMeta(m);
  return (
    <span className="mvsel-row">
      <span className="tbadge" style={{ background: color }}>{m.type}</span>
      <span className="mvsel-name">{m.name}</span>
      <span className="mvsel-meta">
        威力{full.power > 0 ? full.power : "—"}・{accLabel(full.acc)}・PP{full.pp ?? "—"}・{full.cat}{full.critUp ? "・急所+1" : ""}
      </span>
    </span>
  );
}

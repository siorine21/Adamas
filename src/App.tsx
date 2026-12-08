import { useEffect, useLayoutEffect, useRef } from "react";
import { useStore } from "./store";
import { usePersistedState } from "./uiState";
import { TeamTab } from "./components/TeamTab";
import { DexTab } from "./components/DexTab";
import { DamageTab } from "./components/DamageTab";
import { SpeedTab } from "./components/SpeedTab";
import { ToolsTab } from "./components/ToolsTab";

type Tab = "team" | "dex" | "damage" | "speed" | "tools";

const TABS: { id: Tab; label: string }[] = [
  { id: "team", label: "チーム管理" },
  { id: "dex", label: "図鑑" },
  { id: "damage", label: "ダメージ計算" },
  { id: "speed", label: "素早さ比較" },
  { id: "tools", label: "ツール" },
];

/** 保存に失敗したときだけ、貼り付いたタブの上に出す（タイトル行はスクロールで流れるため） */
function NavSaveAlert() {
  const { saveState, saveError } = useStore();
  if (saveState !== "error") return null;
  return <span className="nav-save-error" role="alert" title={saveError ?? undefined}>保存失敗</span>;
}

function SaveBadge() {
  const { saveState, saveError } = useStore();
  const text =
    saveState === "saving" ? "保存中…"
    : saveState === "saved" ? "保存済み"
    : saveState === "error" ? "保存失敗"
    : "自動保存";
  return (
    <span className={`save-badge ${saveState}`} title={saveError ?? undefined}>
      {text}
      {saveState === "error" && saveError ? `：${saveError}` : ""}
    </span>
  );
}

export default function App() {
  // 開いていたタブを覚えておく（リロード・ホーム画面から再起動しても同じ画面に戻る）
  const [tab, setTab] = usePersistedState<Tab>(
    "tab", "team",
    (v) => typeof v === "string" && TABS.some((t) => t.id === v),
  );
  /* タブごとのスクロール位置。タブは表示を切り替えているだけでページ（window）の
     スクロールを共有しているので、覚えておかないと、ダメージ計算の下のほうにいたまま
     素早さ比較や図鑑を開くと、その高さから始まってしまう。
     初めて開くタブは一番上から。開いているタブをもう一度押すと一番上へ戻る。 */
  const scrollPos = useRef<Partial<Record<Tab, number>>>({});
  const firstTab = useRef(true);
  const switchTab = (id: Tab) => {
    if (id === tab) {
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    scrollPos.current[tab] = window.scrollY;
    setTab(id);
  };
  // 描画のあと・画面に出る前に戻す（いったん前のタブの高さで見えてしまうのを防ぐ）
  useLayoutEffect(() => {
    // 起動直後はブラウザの復元（リロード前の位置）に任せる
    if (firstTab.current) { firstTab.current = false; return; }
    window.scrollTo(0, scrollPos.current[tab] ?? 0);
  }, [tab]);
  // 貼り付くタブの高さを CSS 変数に入れる。表の見出し行をその下に貼り付けるため
  const navRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const el = navRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const set = () => document.documentElement.style.setProperty("--hdr-h", `${el.offsetHeight}px`);
    set();
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div className="app">
      <header className="app-header">
        <div className="app-title">
          <h1>アダマス工房</h1>
          <span className="sub">内定ポケモンのチーム構成支援 ／ レギュM-D・Lv50</span>
          <SaveBadge />
        </div>
      </header>
      {/* 画面上部に貼り付くのはタブだけ。タイトル行はスクロールで流し、画面を広く使う
          （以前はタイトル行ごと貼り付いて、常に124pxを使っていた） */}
      <nav className="tabbar" ref={navRef}>
        {TABS.map((t) => (
          <button
            key={t.id}
            className={tab === t.id ? "active" : ""}
            aria-current={tab === t.id ? "page" : undefined}
            onClick={() => switchTab(t.id)}
          >
            {t.label}
          </button>
        ))}
        <NavSaveAlert />
      </nav>
      {/* 各タブは常時マウントし表示切替のみ行う（タブ移動で入力状態が初期化されないように） */}
      <main>
        <div style={{ display: tab === "team" ? "block" : "none" }}><TeamTab /></div>
        <div style={{ display: tab === "dex" ? "block" : "none" }}><DexTab /></div>
        <div style={{ display: tab === "damage" ? "block" : "none" }}><DamageTab /></div>
        <div style={{ display: tab === "speed" ? "block" : "none" }}><SpeedTab /></div>
        <div style={{ display: tab === "tools" ? "block" : "none" }}><ToolsTab /></div>
      </main>
    </div>
  );
}

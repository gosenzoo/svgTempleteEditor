// ============================================================
// キャンバスのタブ（spec.md §6「タブ: 本体 | 関数A | 関数B | ＋」・§7）。
// 段階2c では「本体」だけ。段階5で関数定義ごとのタブを足した（docs/design/05-functions.md §2）。
// - 本体のタブ: 関数定義（svg 直下の lcd-funcDef）を除いた文書
// - 関数のタブ: その関数定義の中身だけ（表示範囲は funcArea の範囲に少し余白）
// 要素がどのタブに属するか（tabOfElement）は、警告の一覧などからの移動でタブを自動で切り替えるのに使う。
// ============================================================
import { funcAreaOf, funcAreaBox, funcCanvasBox, listFuncDefs, type Box, type SvgDocument } from "@/src/model";

/** キャンバスのタブ */
export type CanvasTab =
    | { kind: "main" } // 本体
    | { kind: "func"; defId: string }; // 関数定義（段階5）

/** タブの表示用の情報 */
export interface CanvasTabInfo {
    tab: CanvasTab;
    key: string;
    label: string;
    /** 関数のタブ: funcArea の左上が (0, 0) でない（「左上へ移す」を出す。spec.md §7） */
    offOrigin?: boolean;
    /** 関数のタブ: funcArea が無い（エンジンに登録されない） */
    noArea?: boolean;
    /** 関数のタブ: 同じ名前の定義が後にもある（この定義は使われない） */
    shadowed?: boolean;
}

/** 本体のタブ */
export const MAIN_TAB: CanvasTab = { kind: "main" };

/** タブを一意に表す文字列（React の key・比較に使う） */
export function tabKey(tab: CanvasTab): string {
    return tab.kind === "main" ? "main" : `func:${tab.defId}`;
}

/** 同じタブか */
export function sameTab(a: CanvasTab, b: CanvasTab): boolean {
    return tabKey(a) === tabKey(b);
}

/** funcArea の左上が (0, 0) か（funcArea が無ければ判定しない = true） */
export function isAreaAtOrigin(area: Box | null): boolean {
    return !area || (area.x === 0 && area.y === 0);
}

/** 表示するタブの一覧（本体 + 関数定義ごと。文書順） */
export function listCanvasTabs(doc: SvgDocument): CanvasTabInfo[] {
    const tabs: CanvasTabInfo[] = [{ tab: MAIN_TAB, key: tabKey(MAIN_TAB), label: "本体" }];
    for (const d of listFuncDefs(doc)) {
        const tab: CanvasTab = { kind: "func", defId: d.id };
        tabs.push({
            tab,
            key: tabKey(tab),
            label: d.name || "（名前なし）",
            offOrigin: !isAreaAtOrigin(d.area),
            noArea: d.areaId === null,
            shadowed: d.shadowed,
        });
    }
    return tabs;
}

/** タブが今の文書でまだ有効か（関数定義が消えたら本体に戻すため） */
export function isTabValid(doc: SvgDocument, tab: CanvasTab): boolean {
    if (tab.kind === "main") return true;
    const el = doc.getElement(tab.defId);
    return el !== null && el.parentElement === doc.root && el.hasAttribute("lcd-funcDef");
}

/**
 * 要素が属する関数定義（svg 直下の lcd-funcDef の g）の ID。本体の要素・ルート・関数定義の外なら null。
 * 関数定義そのものも、その関数のタブに属する。
 */
export function funcDefOf(doc: SvgDocument, id: string): string | null {
    let el = doc.getElement(id);
    if (!el || el === doc.root) return null;
    while (el.parentElement && el.parentElement !== doc.root) el = el.parentElement;
    return el.parentElement === doc.root && el.localName === "g" && el.hasAttribute("lcd-funcDef") ? doc.idOf(el) : null;
}

/** 要素が属するタブ（関数定義の中なら関数のタブ、それ以外は本体） */
export function tabOfElement(doc: SvgDocument, id: string): CanvasTab {
    const def = funcDefOf(doc, id);
    return def ? { kind: "func", defId: def } : MAIN_TAB;
}

/** svg 直下の defs の中（defs そのものを含む）か。グラデーションなどはどのタブからも参照するので、どのタブにも属するものとする */
function inRootDefs(doc: SvgDocument, id: string): boolean {
    let el = doc.getElement(id);
    if (!el || el === doc.root) return false;
    while (el.parentElement && el.parentElement !== doc.root) el = el.parentElement;
    return el.localName === "defs";
}

/** 要素がタブに属するか（ルートと defs の中はどのタブにも属するものとする） */
export function isInTab(doc: SvgDocument, id: string, tab: CanvasTab): boolean {
    if (id === doc.rootId || inRootDefs(doc, id)) return true;
    return sameTab(tabOfElement(doc, id), tab);
}

/** 関数のタブの表示範囲の余白（funcArea の大きい方の辺に対する割合と、最小値） */
export const FUNC_VIEW_MARGIN_RATIO = 0.08;
export const FUNC_VIEW_MARGIN_MIN = 10;

/**
 * タブの表示範囲（viewBox）。本体はルートの viewBox（rootViewBox）、関数は funcArea の範囲に少し余白を付けたもの。
 * funcArea が無い・大きさ 0 の関数は中身の範囲、それも無ければ本体と同じ。
 */
export function tabViewBox(doc: SvgDocument, tab: CanvasTab, rootViewBox: Box): Box {
    if (tab.kind === "main") return rootViewBox;
    const box = funcCanvasBox(doc, tab.defId);
    if (!box || !(box.width > 0) || !(box.height > 0)) return rootViewBox;
    const m = Math.max(FUNC_VIEW_MARGIN_MIN, Math.max(box.width, box.height) * FUNC_VIEW_MARGIN_RATIO);
    return { x: box.x - m, y: box.y - m, width: box.width + m * 2, height: box.height + m * 2 };
}

/** 関数のタブの情報（名前・funcArea・左上が (0,0) か） */
export interface FuncTabInfo {
    defId: string;
    name: string;
    areaId: string | null;
    area: Box | null;
    atOrigin: boolean;
}

/** 関数定義の ID からタブの情報を作る（定義でなければ null） */
export function funcTabInfo(doc: SvgDocument, defId: string): FuncTabInfo | null {
    const def = doc.getElement(defId);
    if (!def || !def.hasAttribute("lcd-funcDef")) return null;
    const area = funcAreaOf(def);
    const box = area ? funcAreaBox(area) : null;
    return {
        defId,
        name: def.getAttribute("lcd-funcDef") ?? "",
        areaId: area ? doc.idOf(area) : null,
        area: box,
        atOrigin: isAreaAtOrigin(box),
    };
}

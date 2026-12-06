// ============================================================
// キャンバスの「編集表示」（spec.md §6.2）: テンプレートの SVG をそのまま表示するための複製を作る。
// - 文書の DOM は直接表示しない（02b §10「DOM を直接書き換えない」）。cloneNode した複製を表示する
// - 複製の各要素に data-eid（エディタ内の ID）を付け、クリックした要素から ID を引けるようにする
// - 表示・非表示（エディタ上だけ）、関数定義（本体のタブでは表示しない）を反映する
// - 安全のため script 要素と on〜 属性は複製から除く
// ============================================================
import { parseJsonAttr, type SvgDocument } from "@/src/model";
import { getGenfuncDef } from "@/src/schema";
import { funcCallScale, readRectBox, resolveCallTarget } from "./funcCanvas";

/** 複製の要素に付ける、エディタ内の ID の属性名 */
export const EID_ATTR = "data-eid";

export interface EditDisplayOptions {
    /** 表示しない要素の ID（エディタ上だけの非表示） */
    hidden?: ReadonlySet<string>;
    /** 関数定義（svg 直下の lcd-funcDef）を表示するか（本体のタブでは表示しない） */
    showFuncDefs?: boolean;
    /**
     * 関数のタブ（段階5）: この関数定義の ID を渡すと、svg 直下はその関数定義と defs だけを表示する
     * （本体の要素・ほかの関数定義は display="none"）。showFuncDefs より優先する
     */
    scopeDefId?: string | null;
    /**
     * 見やすさの飾り（段階3。エディタ上だけで SVG には保存しない）:
     * textBox の枠の中に lcdText の文字列を小さく表示し、各 Area を種類ごとの色の破線の枠にする
     */
    decorate?: boolean;
    /** 下絵（lcdParts の無い要素。spec.md §4）の表示と不透明度（0〜1）。省略するとそのまま表示 */
    underlay?: { visible: boolean; opacity: number };
}

/** 飾りの印（textBox の文字の表示に付ける。当たり判定から外すため） */
export const EDITOR_LABEL_ATTR = "data-editor-label";

/** Area の種類ごとの枠の色（編集表示だけ） */
export const AREA_COLORS: Readonly<Record<string, string>> = {
    arrangeArea: "#ff8c1a",
    groupArea: "#2fae4f",
    slotArea: "#a35bff",
    funcArea: "#00a3a3",
    textArea: "#ff4f9a",
};

/**
 * 編集表示用の複製を作る。戻り値は文書（doc.xml）側の要素なので、表示先の文書へ importNode して使う。
 * 複製ともとの文書は同じ構造なので、子要素を同じ順に辿って ID を付ける。
 */
export function buildEditDisplay(doc: SvgDocument, options: EditDisplayOptions = {}): Element {
    const hidden = options.hidden ?? new Set<string>();
    const root = doc.root;
    const clone = root.cloneNode(true) as Element;
    const walk = (orig: Element, copy: Element) => {
        const id = doc.idOf(orig);
        copy.setAttribute(EID_ATTR, id);
        sanitize(copy);
        const isFuncDef = orig.parentElement === root && orig.hasAttribute("lcd-funcDef");
        // 関数のタブ（段階5）では svg 直下はその関数定義と defs だけ、本体のタブでは関数定義を出さない
        const outOfScope = options.scopeDefId
            ? orig.parentElement === root && orig.localName !== "defs" && id !== options.scopeDefId
            : isFuncDef && !options.showFuncDefs;
        if (hidden.has(id) || outOfScope) {
            copy.setAttribute("display", "none");
        }
        const oc = orig.children;
        const cc = copy.children;
        for (let i = 0; i < oc.length && i < cc.length; i++) walk(oc[i], cc[i]);
    };
    walk(root, clone);
    // script 要素を除く（子を辿った後に外す。外すと children の対応がずれるため）
    for (const s of Array.from(clone.getElementsByTagName("script"))) s.parentNode?.removeChild(s);
    // 飾りと下絵の表示（子を辿った後に足す。足すと children の対応がずれるため）
    if (options.decorate || options.underlay) decorateClone(doc, clone, options);
    return clone;
}

const SVG_NS = "http://www.w3.org/2000/svg";

/** 編集表示の複製に、textBox の文字・Area の枠・下絵の表示を反映する */
function decorateClone(doc: SvgDocument, clone: Element, options: EditDisplayOptions): void {
    const xml = clone.ownerDocument;
    for (const el of Array.from(clone.querySelectorAll(`[${EID_ATTR}]`))) {
        const id = el.getAttribute(EID_ATTR)!;
        const kind = doc.kindOf(id);
        if (kind === "underlay" && options.underlay) {
            if (!options.underlay.visible) el.setAttribute("display", "none");
            else if (options.underlay.opacity < 1) el.setAttribute("opacity", String(Math.max(0, options.underlay.opacity)));
            continue;
        }
        if (!options.decorate) continue;
        if (kind && AREA_COLORS[kind] && el.localName === "rect") {
            // 種類が分かる色の破線の枠（元の見た目は描画機構では描かれないので上書きしてよい。表示だけ）
            const c = AREA_COLORS[kind];
            el.setAttribute("style", `fill:${c};fill-opacity:0.06;stroke:${c};stroke-width:2;stroke-dasharray:8 5`);
            continue;
        }
        if (kind === "textBox" && el.localName === "rect") {
            const label = buildTextBoxLabel(xml, el);
            if (label) el.parentNode?.insertBefore(label, el.nextSibling);
            continue;
        }
        if (kind === "generate") {
            // 生成部品（段階6）: 中身が空で見えないので、基準の位置に目印を置く（generate の子に入れるのでクリックで選べる）
            const orig = doc.getElement(id);
            if (orig) el.appendChild(buildGenerateMarker(xml, orig));
            continue;
        }
        if (kind === "funcCall") {
            // 呼び出しの枠（段階5）: 色の破線の枠と薄い塗り（fill="none" でもクリックで選べるように）。
            // 枠の中に関数の中身を縮尺に合わせて薄く表示する（当たり判定は枠だけ）
            const c = FUNC_CALL_COLOR;
            el.setAttribute("style", `fill:${c};fill-opacity:0.05;stroke:${c};stroke-width:2;stroke-dasharray:10 4`);
            const orig = doc.getElement(id);
            const ghost = orig ? buildFuncGhost(doc, xml, orig, el, 1) : null;
            if (ghost) el.parentNode?.insertBefore(ghost, el.nextSibling);
        }
    }
}

/** 生成部品の目印の印（編集表示だけ） */
export const GENERATE_MARKER_ATTR = "data-editor-generate";

/** 生成部品の基準の位置のキー（genfunc ごと。genfunc-params の値が数値でなければ定義表の初期値） */
const GENERATE_ANCHOR_KEYS: Readonly<Record<string, readonly [string, string]>> = {
    rail: ["anchorX", "anchorY"],
    platform: ["anchorX", "anchorY"],
    train: ["baseX", "baseY"],
};

/**
 * 生成部品の基準の位置（目印を置く場所）。genfunc-params の値（数値）→ 定義表の初期値 → 0 の順。
 * 位置が変数（#{…}）のときは初期値を使う（実際の位置はプレビューで確かめる）
 */
export function generateAnchor(el: Element): { x: number; y: number; genfunc: string } {
    const genfunc = el.getAttribute("genfunc") ?? "";
    const keys = GENERATE_ANCHOR_KEYS[genfunc] ?? ["anchorX", "anchorY"];
    const p = parseJsonAttr(el.getAttribute("genfunc-params"));
    const params = p.ok ? p.value : {};
    const def = getGenfuncDef(genfunc);
    const read = (key: string) => {
        const v = params[key];
        if (typeof v === "number" && Number.isFinite(v)) return v;
        const d = def?.params.find((k) => k.key === key)?.default;
        return typeof d === "number" ? d : 0;
    };
    return { x: read(keys[0]), y: read(keys[1]), genfunc };
}

/** 生成部品の目印（基準の位置に「⚙ genfunc」の小さな札） */
function buildGenerateMarker(xml: Document, orig: Element): Element {
    const a = generateAnchor(orig);
    const g = xml.createElementNS(SVG_NS, "g");
    g.setAttribute(GENERATE_MARKER_ATTR, "1");
    const label = `⚙ ${a.genfunc || "generate"}`;
    const w = 24 + label.length * 14;
    const r = xml.createElementNS(SVG_NS, "rect");
    for (const [k, v] of Object.entries({ x: a.x, y: a.y - 36, width: w, height: 32, rx: 4 })) r.setAttribute(k, String(v));
    r.setAttribute("style", "fill:#ffe9c7;fill-opacity:0.85;stroke:#d2691e;stroke-width:2;stroke-dasharray:6 3");
    const t = xml.createElementNS(SVG_NS, "text");
    t.setAttribute("x", String(a.x + 8));
    t.setAttribute("y", String(a.y - 13));
    t.setAttribute("font-size", "20");
    t.setAttribute("font-family", "sans-serif");
    t.setAttribute("fill", "#8a4b0f");
    t.textContent = label;
    g.appendChild(r);
    g.appendChild(t);
    return g;
}

/** 呼び出しの枠の色（編集表示だけ） */
export const FUNC_CALL_COLOR = "#6a5acd";

/** 関数の中身の薄い表示の不透明度 */
export const FUNC_GHOST_OPACITY = 0.5;

/** 関数の中身の薄い表示の入れ子の上限（循環した呼び出しでも止まるように。spec.md §7「循環した呼び出し」） */
export const FUNC_GHOST_MAX_DEPTH = 4;

/** 薄い表示の目印（当たり判定から外すため） */
export const FUNC_GHOST_ATTR = "data-editor-ghost";

/**
 * 呼び出しの枠の中に、関数の中身を縮尺に合わせて薄く表示する要素を作る（段階5）。
 * 倍率はエンジンの展開と同じ（呼び出しの width/height ÷ funcArea の width/height。funcCanvas.funcCallScale）。
 * 中身は transform で拡大縮小する（表示だけなので座標は書き換えない）。中の呼び出しも depth の上限まで同じように表示する。
 * @param orig 文書の呼び出し要素（関数名を読む）
 * @param shown 表示の複製の中の呼び出し要素（transform・非表示を写す）
 */
function buildFuncGhost(doc: SvgDocument, xml: Document, orig: Element, shown: Element, depth: number): Element | null {
    if (depth > FUNC_GHOST_MAX_DEPTH) return null;
    const target = resolveCallTarget(doc, orig);
    if (!target) return null;
    const sc = funcCallScale(readRectBox(orig), target.area);
    const wrap = xml.createElementNS(SVG_NS, "g");
    wrap.setAttribute(FUNC_GHOST_ATTR, String(depth));
    wrap.setAttribute(EDITOR_LABEL_ATTR, "1");
    wrap.setAttribute("pointer-events", "none");
    wrap.setAttribute("opacity", String(FUNC_GHOST_OPACITY));
    const tf = shown.getAttribute("transform");
    wrap.setAttribute("transform", `${tf ? tf + " " : ""}translate(${sc.tx},${sc.ty}) scale(${sc.sx},${sc.sy})`);
    if (shown.getAttribute("display") === "none") wrap.setAttribute("display", "none");
    for (const c of Array.from(target.def.children)) {
        if (c.getAttribute("lcdParts") === "funcArea") continue;
        const copy = c.cloneNode(true) as Element;
        wrap.appendChild(copy);
        // 中身の中の要素も、文書の要素と同じ順に辿って textBox の文字・呼び出しの薄い表示を足す（親に入れた後に行う）
        decorateGhost(doc, xml, c, copy, depth);
    }
    for (const s of Array.from(wrap.getElementsByTagName("script"))) s.parentNode?.removeChild(s);
    return wrap;
}

/** 薄い表示の中身の飾り（安全のための除去・textBox の文字・中の呼び出し） */
function decorateGhost(doc: SvgDocument, xml: Document, orig: Element, copy: Element, depth: number): void {
    sanitize(copy);
    // 先に子を辿る（足すと children の対応がずれるため、足すのは子を辿った後）
    const oc = orig.children;
    const cc = Array.from(copy.children);
    for (let i = 0; i < oc.length && i < cc.length; i++) decorateGhost(doc, xml, oc[i], cc[i], depth);
    if (orig.getAttribute("lcdParts") === "textBox" && copy.localName === "rect") {
        const label = buildTextBoxLabel(xml, copy);
        if (label) copy.parentNode?.insertBefore(label, copy.nextSibling);
    } else if (orig.hasAttribute("lcd-funcCall")) {
        const inner = buildFuncGhost(doc, xml, orig, copy, depth + 1);
        if (inner) copy.parentNode?.insertBefore(inner, copy.nextSibling);
    }
}

/**
 * textBox の枠の中に lcdText の文字列を小さく表示する要素（枠からはみ出さないよう入れ子の svg で切り取る）。
 * 当たり判定は枠（rect）に任せるため pointer-events="none"。
 */
function buildTextBoxLabel(xml: Document, rect: Element): Element | null {
    const text = rect.getAttribute("lcdText");
    if (!text) return null;
    const n = (name: string) => {
        const v = parseFloat(rect.getAttribute(name) ?? "");
        return Number.isFinite(v) ? v : 0;
    };
    const w = n("width");
    const h = n("height");
    if (w <= 0 || h <= 0) return null;
    const box = xml.createElementNS(SVG_NS, "svg");
    box.setAttribute("x", String(n("x")));
    box.setAttribute("y", String(n("y")));
    box.setAttribute("width", String(w));
    box.setAttribute("height", String(h));
    box.setAttribute("overflow", "hidden");
    const t = xml.createElementNS(SVG_NS, "text");
    t.setAttribute("x", "3");
    t.setAttribute("y", String(h / 2));
    t.setAttribute("dominant-baseline", "central");
    t.setAttribute("font-size", String(Math.max(6, Math.min(h * 0.45, 22))));
    t.setAttribute("font-family", "sans-serif");
    t.setAttribute("fill", "#1565c0");
    t.setAttribute("fill-opacity", "0.85");
    t.textContent = text;
    box.appendChild(t);
    // transform・非表示は枠と同じにする
    const wrap = xml.createElementNS(SVG_NS, "g");
    wrap.setAttribute(EDITOR_LABEL_ATTR, "1");
    wrap.setAttribute("pointer-events", "none");
    const tf = rect.getAttribute("transform");
    if (tf) wrap.setAttribute("transform", tf);
    if (rect.getAttribute("display") === "none") wrap.setAttribute("display", "none");
    wrap.appendChild(box);
    return wrap;
}

/** on〜 の属性（イベントハンドラー）と javascript: の参照を除き、外部の defs への参照を直す */
function sanitize(el: Element): void {
    for (const a of Array.from(el.attributes)) {
        if (/^on/i.test(a.localName) || (/href$/i.test(a.localName) && /^\s*javascript:/i.test(a.value))) {
            el.removeAttributeNode(a);
        } else if (a.value.includes("url(") && /url\(\s*['"]?[^)#'"]+\.svg#/.test(a.value)) {
            a.value = fixDefsUrl(a.value);
        }
    }
}

/**
 * url(./defs.svg#id) の古い書き方を url(#id) に直す（エンジンも読み込み時に同じ置き換えをする。kinds.ts の defsItem の注意）。
 * 編集表示で存在しないファイルを読みに行かないようにするため。
 */
export function fixDefsUrl(value: string): string {
    return value.replace(/url\(\s*(['"]?)[^)#'"]+\.svg#([^)'"]+)\1\s*\)/g, "url(#$2)");
}

/**
 * クリックした要素（表示の複製の中の要素）から、選択する要素の ID を求める。
 * - data-eid を持つ一番近い祖先から始める
 * - 内側の要素（static の子孫など。種類が inner）は親の一部なので、親を選ぶ
 * - ロック中の要素は選ばず、親へ上がる
 * - ルートまで上がったら null（何も選ばない）
 */
export function resolvePickTarget(
    doc: SvgDocument,
    target: Element | null,
    locked: ReadonlySet<string> = new Set(),
): string | null {
    let el: Element | null = target;
    while (el && !el.hasAttribute?.(EID_ATTR)) el = el.parentElement;
    if (!el) return null;
    let id: string | null = el.getAttribute(EID_ATTR);
    while (id) {
        if (id === doc.rootId) return null;
        const kind = doc.kindOf(id);
        if (!kind) return null;
        if (kind !== "inner" && !locked.has(id) && !isLockedByAncestor(doc, id, locked)) return id;
        id = doc.parentId(id);
    }
    return null;
}

/** 祖先のどれかがロックされているか（ロックした group の中身も選ばない） */
export function isLockedByAncestor(doc: SvgDocument, id: string, locked: ReadonlySet<string>): boolean {
    if (locked.size === 0) return false;
    for (let p = doc.parentId(id); p; p = doc.parentId(p)) if (locked.has(p)) return true;
    return false;
}

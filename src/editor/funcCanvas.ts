// ============================================================
// 関数のキャンバスと関数呼び出しの補助（段階5。spec.md §7、docs/design/05-functions.md）。React に依存しない。
// - 関数名の確かめ（空・空白・重複）と、新しい関数の名前の候補
// - 関数呼び出し（<rect lcd-funcCall>）のひな形（大きさは funcArea と同じ = 倍率 1）
// - 呼び出しの倍率（エンジンの展開と同じ。survey A §3.2）
// - lcd-arg（名前:パス）の読み書きと、呼び出しが渡す引数・外から受け取る引数の一覧
// - 呼び出し側から中身の一番上の要素にコピーされる属性の一覧（spec.md §7 の説明に使う）
// ============================================================
import { findFuncDef, formatAttribute, funcAreaBox, funcAreaOf, geometry, type Box, type SvgDocument } from "@/src/model";

const fmt = geometry.fmt;

/** 新しい関数の funcArea の既定の大きさ */
export const DEFAULT_FUNC_SIZE = { width: 400, height: 200 } as const;

/** 呼び出しの目印の色（エンジンは読まない。編集表示で枠が見えるように） */
export const FUNC_CALL_GUIDE_FILL = "#99999930";

/**
 * 関数名を確かめる。問題があれば理由の文、無ければ null。
 * - 空・空白を含む名前は不可（呼び出し側の lcd-funcCall と一致させにくいため）
 * - 同じ名前の関数がある（exceptDefId の定義は除く）なら不可
 */
export function validateFuncName(doc: SvgDocument, name: string, exceptDefId?: string): string | null {
    if (name === "") return "関数名を入れてください";
    if (/\s/.test(name)) return "関数名に空白は使えません";
    const found = findFuncDef(doc, name);
    if (found && found.id !== exceptDefId) return `同じ名前の関数があります: ${name}`;
    return null;
}

/** 新しい関数の名前の候補（func1, func2, … のうち使われていないもの） */
export function suggestFuncName(doc: SvgDocument, base = "func"): string {
    for (let i = 1; ; i++) {
        const n = `${base}${i}`;
        if (!findFuncDef(doc, n)) return n;
    }
}

/** 大きさの入力（文字）を正の数にする。読めない・0 以下は null */
export function parseSize(text: string): number | null {
    const v = Number(text.trim());
    return Number.isFinite(v) && v > 0 ? v : null;
}

/**
 * 関数呼び出しのひな形（spec.md §7「呼び出し」）。大きさは funcArea と同じ（倍率 1）、位置は pos（既定 (0, 0)）。
 * funcArea が無い・大きさ 0 の関数は既定の大きさ。
 */
export function funcCallXml(doc: SvgDocument, name: string, pos: { x: number; y: number } = { x: 0, y: 0 }): string {
    const def = findFuncDef(doc, name);
    const area = def?.area;
    const w = area && area.width > 0 ? area.width : DEFAULT_FUNC_SIZE.width;
    const h = area && area.height > 0 ? area.height : DEFAULT_FUNC_SIZE.height;
    return `<rect${formatAttribute("lcd-funcCall", name)} x="${fmt(pos.x)}" y="${fmt(pos.y)}" width="${fmt(w)}" height="${fmt(h)}" fill="${FUNC_CALL_GUIDE_FILL}"/>`;
}

/** 呼び出しの倍率と平行移動（エンジンの展開と同じ。funcArea の幅・高さが 0 以下ならその向きは倍率 1） */
export interface CallScale {
    sx: number;
    sy: number;
    tx: number;
    ty: number;
}

/** 呼び出しの範囲と funcArea の範囲から、中身に当てる変換を求める（Drawer.js:124-134 と同じ式） */
export function funcCallScale(call: Box, area: Box): CallScale {
    const sx = area.width > 0 ? call.width / area.width : 1;
    const sy = area.height > 0 ? call.height / area.height : 1;
    return { sx, sy, tx: call.x - area.x * sx, ty: call.y - area.y * sy };
}

/** 要素の x・y・width・height（parseFloat、未指定は 0。エンジンと同じ読み方） */
export function readRectBox(el: Element): Box {
    const n = (name: string) => {
        const v = parseFloat(el.getAttribute(name) ?? "");
        return Number.isFinite(v) ? v : 0;
    };
    return { x: n("x"), y: n("y"), width: n("width"), height: n("height") };
}

/** 呼び出し要素から、呼ぶ関数の定義の要素と funcArea の範囲（無ければ null） */
export function resolveCallTarget(doc: SvgDocument, call: Element): { def: Element; area: Box } | null {
    const name = call.getAttribute("lcd-funcCall");
    if (name === null) return null;
    const info = findFuncDef(doc, name);
    if (!info) return null;
    const def = doc.getElement(info.id);
    const areaEl = def ? funcAreaOf(def) : null;
    if (!def || !areaEl) return null;
    return { def, area: funcAreaBox(areaEl) };
}

// ---------------------------------------------------------------------------
// lcd-arg（名前:パス）と引数の一覧
// ---------------------------------------------------------------------------

/** lcd-arg の値を読む（「名前:パス」。コロンが無い・名前が空なら null。エンジンと同じく最初のコロンで分ける） */
export function parseLcdArg(value: string | null | undefined): { name: string; path: string } | null {
    if (!value) return null;
    const i = value.indexOf(":");
    if (i < 0) return null;
    const name = value.slice(0, i).trim();
    const path = value.slice(i + 1).trim();
    return name ? { name, path } : null;
}

/** lcd-arg の値を作る（パスが空なら null = 属性を消す） */
export function formatLcdArg(name: string, path: string): string | null {
    const p = path.trim();
    return p === "" ? null : `${name}:${p}`;
}

/** 呼び出しの引数の1行 */
export interface CallArgRow {
    /** 引数名（$ を除く） */
    name: string;
    /**
     * どこから渡るか:
     * - this: この呼び出しの lcd-arg で渡す
     * - outer: 外側（祖先の arrange・slot の子の lcd-arg）で宣言されている
     * - missing: どこからも渡らない（関数の中では未定義になる）
     */
    via: "this" | "outer" | "missing";
    /** this のときのパス */
    path?: string;
}

/**
 * 関数が必要とする引数（required）ごとに、呼び出し側でどう渡るかの一覧。
 * lcd-arg は1つの要素に1組しか書けないので、2つ目以降の引数は外側の lcd-arg で渡す必要がある。
 * @param lcdArg この呼び出しの lcd-arg の値
 * @param outerArgs 呼び出しの位置で有効な $引数（確認の解析結果の scopeOf(id).args の名前。この呼び出し自身の lcd-arg は除く）
 */
export function callArgRows(required: readonly string[], lcdArg: string | null, outerArgs: readonly string[]): CallArgRow[] {
    const own = parseLcdArg(lcdArg);
    return required.map((name): CallArgRow => {
        if (own && own.name === name) return { name, via: "this", path: own.path };
        if (outerArgs.includes(name)) return { name, via: "outer" };
        return { name, via: "missing" };
    });
}

/** 呼び出し側から中身にコピーされない属性（Drawer.js:117。これ以外はすべて中身の一番上の要素にコピーされる） */
export const FUNC_CALL_NOT_COPIED: readonly string[] = ["lcd-funcCall", "x", "y", "width", "height", "fill"];

/** 呼び出し要素の属性のうち、中身の一番上の要素にコピーされるもの（名前の並び） */
export function copiedCallAttrs(call: Element): string[] {
    return Array.from(call.attributes)
        .map((a) => a.name)
        .filter((n) => !FUNC_CALL_NOT_COPIED.includes(n));
}

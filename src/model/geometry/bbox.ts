// 要素の範囲（バウンディングボックス）の計算。
// DOM の getBBox は使わず属性から計算する（jsdom でも試験でき、描画前でも使える）。
// 範囲はルート <svg> の座標系（viewBox の単位）で返す。祖先や自身の transform も反映する。
// 線の太さ（stroke-width）は含めない（幾何の範囲）。

import { applyPoint, IDENTITY, isIdentity, Matrix, multiply, parseTransform } from "./matrix";
import { parseNum, parseNumberList } from "./number";
import { parsePath, pathBounds, transformPath } from "./path";
import { parsePoints } from "./points";

export interface Box {
    x: number;
    y: number;
    width: number;
    height: number;
}

export interface BBoxResult {
    /** 範囲。形を持たない要素（中身が空の g、文字だけの text など）は null */
    box: Box | null;
    /** 正確に計算できたか。false のときは reasons に理由がある */
    exact: boolean;
    reasons: string[];
}

/** 範囲の計算・座標の書き換えで中に入らない要素（定義・アニメーション・説明など） */
export const NON_GEOMETRY_TAGS: ReadonlySet<string> = new Set([
    "defs",
    "linearGradient",
    "radialGradient",
    "pattern",
    "clipPath",
    "mask",
    "filter",
    "symbol",
    "marker",
    "style",
    "script",
    "title",
    "desc",
    "metadata",
    "animate",
    "animateTransform",
    "animateMotion",
    "set",
    "stop",
]);

/** 形として扱わない要素か（fe* のフィルター要素も含む） */
export function isNonGeometry(el: Element): boolean {
    return NON_GEOMETRY_TAGS.has(el.localName) || el.localName.startsWith("fe");
}

/** 祖先（ルートの直下の要素まで）の transform を合成した行列。読めない transform があれば null */
export function ancestorMatrix(el: Element): Matrix | null {
    const chain: Element[] = [];
    const root = el.ownerDocument?.documentElement;
    for (let p = el.parentElement; p && p !== root; p = p.parentElement) chain.unshift(p);
    let m = IDENTITY;
    for (const p of chain) {
        const t = parseTransform(p.getAttribute("transform"));
        if (!t) return null;
        m = multiply(m, t);
    }
    return m;
}

/** 範囲の集計（ルート座標系の最小・最大） */
class Acc {
    minX = Infinity;
    minY = Infinity;
    maxX = -Infinity;
    maxY = -Infinity;
    exact = true;
    reasons: string[] = [];
    add(x: number, y: number) {
        this.minX = Math.min(this.minX, x);
        this.minY = Math.min(this.minY, y);
        this.maxX = Math.max(this.maxX, x);
        this.maxY = Math.max(this.maxY, y);
    }
    inexact(reason: string) {
        this.exact = false;
        if (!this.reasons.includes(reason)) this.reasons.push(reason);
    }
    box(): Box | null {
        if (this.minX === Infinity) return null;
        return { x: this.minX, y: this.minY, width: this.maxX - this.minX, height: this.maxY - this.minY };
    }
}

function num(el: Element, name: string): number {
    return parseNum(el.getAttribute(name)) ?? 0;
}

/** 要素の範囲を求める（ルート座標系） */
export function getBBox(el: Element): BBoxResult {
    const acc = new Acc();
    let m = ancestorMatrix(el);
    if (!m) {
        acc.inexact("祖先の transform を読めない");
        m = IDENTITY;
    }
    const root = el.ownerDocument?.documentElement;
    if (el === root) {
        // ルートは子の合成（ルート自身の width / height は表示の大きさなので使わない）
        for (const c of Array.from(el.children)) visit(c, IDENTITY, acc);
    } else visit(el, m, acc);
    return { box: acc.box(), exact: acc.exact, reasons: acc.reasons };
}

/** 局所座標の四角形の4隅を変換して加える */
function addRect(acc: Acc, m: Matrix, x: number, y: number, w: number, h: number) {
    for (const [px, py] of [
        [x, y],
        [x + w, y],
        [x, y + h],
        [x + w, y + h],
    ]) {
        const p = applyPoint(m, px, py);
        acc.add(p.x, p.y);
    }
}

function visit(el: Element, parentM: Matrix, acc: Acc): void {
    if (isNonGeometry(el)) return;
    const tag = el.localName;
    let t = parseTransform(el.getAttribute("transform"));
    if (!t) {
        acc.inexact(`transform を読めない: ${el.getAttribute("transform")}`);
        t = IDENTITY;
    }
    const m = multiply(parentM, t);
    switch (tag) {
        case "rect":
        case "image":
        case "foreignObject":
        case "use": {
            if (tag === "use" && !el.hasAttribute("width")) acc.inexact("use の参照先の大きさは計算しない");
            addRect(acc, m, num(el, "x"), num(el, "y"), num(el, "width"), num(el, "height"));
            return;
        }
        case "svg": {
            // 入れ子の svg は x, y, width, height の四角として扱う
            addRect(acc, m, num(el, "x"), num(el, "y"), num(el, "width"), num(el, "height"));
            return;
        }
        case "line": {
            for (const [px, py] of [
                [num(el, "x1"), num(el, "y1")],
                [num(el, "x2"), num(el, "y2")],
            ]) {
                const p = applyPoint(m, px, py);
                acc.add(p.x, p.y);
            }
            return;
        }
        case "circle":
        case "ellipse": {
            const cx = num(el, "cx");
            const cy = num(el, "cy");
            const rx = tag === "circle" ? num(el, "r") : num(el, "rx");
            const ry = tag === "circle" ? num(el, "r") : num(el, "ry");
            // 変換後の楕円の x・y 方向の半幅（厳密）
            const c = applyPoint(m, cx, cy);
            const hw = Math.sqrt((m.a * rx) ** 2 + (m.c * ry) ** 2);
            const hh = Math.sqrt((m.b * rx) ** 2 + (m.d * ry) ** 2);
            acc.add(c.x - hw, c.y - hh);
            acc.add(c.x + hw, c.y + hh);
            return;
        }
        case "polygon":
        case "polyline": {
            for (const pt of parsePoints(el.getAttribute("points"))) {
                const p = applyPoint(m, pt.x, pt.y);
                acc.add(p.x, p.y);
            }
            return;
        }
        case "path": {
            const parsed = parsePath(el.getAttribute("d"));
            if (parsed.error) acc.inexact(`d を途中までしか読めない: ${parsed.error}`);
            const segs = isIdentity(m) ? parsed.segs : transformPath(parsed.segs, m);
            const b = pathBounds(segs);
            if (b) {
                acc.add(b.minX, b.minY);
                acc.add(b.maxX, b.maxY);
            }
            return;
        }
        case "text":
        case "tspan": {
            // 文字の大きさはフォントに依存するので計算しない。x, y の位置だけ加える
            acc.inexact("text 要素の文字の範囲は計算しない");
            const xs = parseNumberList(el.getAttribute("x") || "");
            const ys = parseNumberList(el.getAttribute("y") || "");
            if (xs.length && ys.length) {
                const p = applyPoint(m, xs[0], ys[0]);
                acc.add(p.x, p.y);
            }
            return;
        }
        default:
            // g / a / switch などの入れ物は子の合成
            for (const c of Array.from(el.children)) visit(c, m, acc);
    }
}

/** 2つの範囲を合わせた範囲 */
export function unionBox(a: Box | null, b: Box | null): Box | null {
    if (!a) return b;
    if (!b) return a;
    const x = Math.min(a.x, b.x);
    const y = Math.min(a.y, b.y);
    return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y };
}

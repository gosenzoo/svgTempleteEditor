// 移動・拡大縮小（spec.md §6.2）。transform は使わず、座標の属性を書き換える。
// 書き換える属性はエンジンの Drawer._scaleNode（docs/survey/A-drawer-core.md §3.3）にならう:
//   rect / image / foreignObject / use / 入れ子 svg: x, y, width, height
//   circle: cx, cy, r（r は縦横の倍率の小さい方）  ellipse: cx, cy, rx, ry  line: x1, y1, x2, y2
//   text / tspan: x, y, dx, dy   polygon / polyline: points   path: d
// 書き換えないもの: slotPoint・data-style・genfunc-params などレイアウトの値、rect の rx / ry、
//   stroke-width、defs の中（グラデーションなど）、transform 属性そのもの。
//
// 計算は「ルート座標系での変換 S」を受け取り、各要素の座標系での変換 A = CTM⁻¹·S·CTM に直して適用する。
// そのため transform を持つ要素でも、平行移動は常に正確に扱える。回転した要素を縦横別の倍率で拡大する場合など、
// 属性だけでは表せない変換は近似し、結果の exact を false にする。

import { Box, ancestorMatrix, isNonGeometry } from "./bbox";
import { IDENTITY, invert, isAxisAligned, isIdentity, Matrix, multiply, parseTransform, scaleTranslate, applyPoint } from "./matrix";
import { fmt, parseNum, parseNumberList } from "./number";
import { parsePath, serializePath, transformPath } from "./path";
import { parsePoints, serializePoints } from "./points";

/** 属性の書き換え1件（value が null なら削除） */
export interface AttrPatch {
    el: Element;
    name: string;
    value: string | null;
}

export interface GeometryPlan {
    patches: AttrPatch[];
    /** 正確に変換できたか */
    exact: boolean;
    /** 書き換えなかった要素とその理由（generate は位置が genfunc-params で決まる、など） */
    skipped: Array<{ el: Element; reason: string }>;
    /** 近似した要素とその理由 */
    approximated: Array<{ el: Element; reason: string }>;
}

/** 平行移動の書き換え内容を求める（DOM は変更しない） */
export function planTranslate(el: Element, dx: number, dy: number): GeometryPlan {
    return planAffine(el, scaleTranslate(1, 1, dx, dy));
}

/**
 * 範囲 from を範囲 to に合わせる拡大縮小（＋移動）の書き換え内容を求める。
 * from の幅・高さが 0 の方向は倍率 1 とする。
 */
export function planResize(el: Element, from: Box, to: Box): GeometryPlan {
    return planAffine(el, boxToBoxMatrix(from, to));
}

/** 範囲 from を範囲 to に写す行列 */
export function boxToBoxMatrix(from: Box, to: Box): Matrix {
    const sx = from.width !== 0 ? to.width / from.width : 1;
    const sy = from.height !== 0 ? to.height / from.height : 1;
    return scaleTranslate(sx, sy, to.x - from.x * sx, to.y - from.y * sy);
}

/** 平行移動を DOM に直接適用する（履歴に残らない。文書モデルの編集は SvgDocument.translate を使う） */
export function translate(el: Element, dx: number, dy: number): GeometryPlan {
    const plan = planTranslate(el, dx, dy);
    applyPatches(plan.patches);
    return plan;
}

/** 拡大縮小を DOM に直接適用する（履歴に残らない） */
export function resize(el: Element, from: Box, to: Box): GeometryPlan {
    const plan = planResize(el, from, to);
    applyPatches(plan.patches);
    return plan;
}

export function applyPatches(patches: readonly AttrPatch[]): void {
    for (const p of patches) {
        if (p.value === null) p.el.removeAttribute(p.name);
        else p.el.setAttribute(p.name, p.value);
    }
}

/** ルート座標系の変換 s を、要素 el（と子孫）の座標の書き換えにする */
export function planAffine(el: Element, s: Matrix): GeometryPlan {
    const plan: GeometryPlan = { patches: [], exact: true, skipped: [], approximated: [] };
    if (isIdentity(s)) return plan;
    const root = el.ownerDocument?.documentElement;
    if (el === root) {
        // ルート自身の width / height は表示の大きさなので書き換えず、子だけを変換する
        for (const c of Array.from(el.children)) visit(c, IDENTITY, s, plan);
        return plan;
    }
    const pm = ancestorMatrix(el);
    if (!pm) {
        plan.exact = false;
        plan.skipped.push({ el, reason: "祖先の transform を読めない" });
        return plan;
    }
    visit(el, pm, s, plan);
    return plan;
}

function visit(el: Element, parentM: Matrix, s: Matrix, plan: GeometryPlan): void {
    if (isNonGeometry(el)) return;
    // 生成部品は位置が genfunc-params の引数で決まるので書き換えない（spec.md §6.2）
    if (el.getAttribute("lcdParts") === "generate") {
        plan.skipped.push({ el, reason: "generate の位置は genfunc-params で指定する" });
        return;
    }
    const t = parseTransform(el.getAttribute("transform"));
    if (!t) {
        plan.exact = false;
        plan.skipped.push({ el, reason: "transform を読めない" });
        return;
    }
    const ctm = multiply(parentM, t);
    const inv = invert(ctm);
    if (!inv) {
        plan.exact = false;
        plan.skipped.push({ el, reason: "transform が特異（大きさ 0）" });
        return;
    }
    // この要素の座標系での変換
    const a = multiply(multiply(inv, s), ctm);
    const tag = el.localName;
    const w = new Writer(el, plan);
    switch (tag) {
        case "rect":
        case "image":
        case "foreignObject":
        case "use":
        case "svg":
            transformRectLike(w, a);
            // 入れ子の svg の中身は svg の座標系にあるので書き換えない
            return;
        case "circle": {
            w.point("cx", "cy", a);
            const k = Math.min(Math.abs(a.a), Math.abs(a.d));
            if (!isAxisAligned(a) || Math.abs(Math.abs(a.a) - Math.abs(a.d)) > 1e-9) {
                w.approx("circle は縦横の倍率が違う変換を表せない（半径は小さい方の倍率）");
            }
            w.scaleAttr("r", k);
            break;
        }
        case "ellipse": {
            w.point("cx", "cy", a);
            if (!isAxisAligned(a)) w.approx("回転を含む変換は ellipse の属性で表せない");
            w.scaleAttr("rx", Math.abs(a.a));
            w.scaleAttr("ry", Math.abs(a.d));
            break;
        }
        case "line":
            w.point("x1", "y1", a);
            w.point("x2", "y2", a);
            break;
        case "text":
        case "tspan":
            if (!isAxisAligned(a)) w.approx("回転を含む変換は text の属性で表せない");
            w.list("x", (v) => v * a.a + a.e);
            w.list("y", (v) => v * a.d + a.f);
            w.list("dx", (v) => v * a.a);
            w.list("dy", (v) => v * a.d);
            break;
        case "polygon":
        case "polyline": {
            const src = el.getAttribute("points");
            if (src !== null) {
                const pts = parsePoints(src).map((p) => applyPoint(a, p.x, p.y));
                w.set("points", serializePoints(pts));
            }
            break;
        }
        case "path": {
            const src = el.getAttribute("d");
            if (src !== null) {
                const parsed = parsePath(src);
                if (parsed.error) w.approx(`d を途中までしか読めない: ${parsed.error}`);
                w.set("d", serializePath(transformPath(parsed.segs, a)));
            }
            break;
        }
    }
    // 子へ（g などの入れ物。図形の子は animate などなので isNonGeometry で飛ばされる）
    for (const c of Array.from(el.children)) visit(c, ctm, s, plan);
}

/** x, y, width, height の四角を変換する（負の大きさにならないよう並べ直す） */
function transformRectLike(w: Writer, a: Matrix): void {
    const el = w.el;
    const x = parseNum(el.getAttribute("x")) ?? 0;
    const y = parseNum(el.getAttribute("y")) ?? 0;
    const width = parseNum(el.getAttribute("width"));
    const height = parseNum(el.getAttribute("height"));
    if (!isAxisAligned(a)) w.approx("回転を含む変換は四角の属性で表せない（範囲の四角で近似）");
    // 4隅を変換して範囲を取る（軸に沿った変換なら厳密）
    const ww = width ?? 0;
    const hh = height ?? 0;
    const pts = [
        applyPoint(a, x, y),
        applyPoint(a, x + ww, y),
        applyPoint(a, x, y + hh),
        applyPoint(a, x + ww, y + hh),
    ];
    const minX = Math.min(...pts.map((p) => p.x));
    const minY = Math.min(...pts.map((p) => p.y));
    const maxX = Math.max(...pts.map((p) => p.x));
    const maxY = Math.max(...pts.map((p) => p.y));
    w.setNum("x", minX, x);
    w.setNum("y", minY, y);
    if (width !== null) w.setNum("width", maxX - minX, width);
    if (height !== null) w.setNum("height", maxY - minY, height);
}

/** 1要素の属性の書き換えを集める補助 */
class Writer {
    constructor(
        readonly el: Element,
        private readonly plan: GeometryPlan,
    ) {}

    /** 値が数値として変わったときだけ書き換える（変わらない属性の表記を保つ） */
    setNum(name: string, value: number, before: number | null): void {
        if (before !== null && Math.abs(value - before) < 1e-9) return;
        if (before === null && !this.el.hasAttribute(name) && Math.abs(value) < 1e-9) return;
        this.set(name, fmt(value));
    }

    set(name: string, value: string): void {
        if (this.el.getAttribute(name) === value) return;
        this.plan.patches.push({ el: this.el, name, value });
    }

    /** 点 (xName, yName) を変換する（属性が無ければ 0 とみなし、結果が 0 なら足さない） */
    point(xName: string, yName: string, a: Matrix): void {
        const x0 = parseNum(this.el.getAttribute(xName)) ?? 0;
        const y0 = parseNum(this.el.getAttribute(yName)) ?? 0;
        const p = applyPoint(a, x0, y0);
        this.setNum(xName, p.x, this.el.hasAttribute(xName) ? x0 : null);
        this.setNum(yName, p.y, this.el.hasAttribute(yName) ? y0 : null);
    }

    /** 長さの属性に倍率をかける（属性があるときだけ） */
    scaleAttr(name: string, k: number): void {
        const v = parseNum(this.el.getAttribute(name));
        if (v === null) return;
        this.setNum(name, v * k, v);
    }

    /** 数値の並びの属性（text の x="10 20 30" など）を変換する */
    list(name: string, f: (v: number) => number): void {
        const src = this.el.getAttribute(name);
        if (src === null || src.trim() === "") return;
        const vals = parseNumberList(src);
        const out = vals.map(f);
        if (vals.every((v, i) => Math.abs(v - out[i]) < 1e-9)) return;
        this.set(name, out.map((v) => fmt(v)).join(" "));
    }

    approx(reason: string): void {
        this.plan.exact = false;
        this.plan.approximated.push({ el: this.el, reason });
    }
}

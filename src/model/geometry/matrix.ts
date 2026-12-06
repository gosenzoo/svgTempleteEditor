// 2次元のアフィン変換（SVG の matrix(a b c d e f) と同じ並び）と transform 属性の解析。
// transform 属性は書き換えない。移動・拡大縮小のときに「その要素の座標系での移動量」を求めるためだけに使う。

import { parseNumberList } from "./number";

/** x' = a*x + c*y + e, y' = b*x + d*y + f */
export interface Matrix {
    a: number;
    b: number;
    c: number;
    d: number;
    e: number;
    f: number;
}

export const IDENTITY: Matrix = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };

/** m1 × m2（m2 を先に、m1 を後に適用） */
export function multiply(m1: Matrix, m2: Matrix): Matrix {
    return {
        a: m1.a * m2.a + m1.c * m2.b,
        b: m1.b * m2.a + m1.d * m2.b,
        c: m1.a * m2.c + m1.c * m2.d,
        d: m1.b * m2.c + m1.d * m2.d,
        e: m1.a * m2.e + m1.c * m2.f + m1.e,
        f: m1.b * m2.e + m1.d * m2.f + m1.f,
    };
}

/** 逆行列（特異なら null） */
export function invert(m: Matrix): Matrix | null {
    const det = m.a * m.d - m.b * m.c;
    if (Math.abs(det) < 1e-12) return null;
    return {
        a: m.d / det,
        b: -m.b / det,
        c: -m.c / det,
        d: m.a / det,
        e: (m.c * m.f - m.d * m.e) / det,
        f: (m.b * m.e - m.a * m.f) / det,
    };
}

export function applyPoint(m: Matrix, x: number, y: number): { x: number; y: number } {
    return { x: m.a * x + m.c * y + m.e, y: m.b * x + m.d * y + m.f };
}

/** 平行移動と拡大縮小だけか（回転・傾きを含まない） */
export function isAxisAligned(m: Matrix, eps = 1e-9): boolean {
    return Math.abs(m.b) <= eps && Math.abs(m.c) <= eps;
}

export function isIdentity(m: Matrix, eps = 1e-9): boolean {
    return (
        Math.abs(m.a - 1) <= eps &&
        Math.abs(m.b) <= eps &&
        Math.abs(m.c) <= eps &&
        Math.abs(m.d - 1) <= eps &&
        Math.abs(m.e) <= eps &&
        Math.abs(m.f) <= eps
    );
}

/** 平行移動と拡大縮小の行列 */
export function scaleTranslate(sx: number, sy: number, tx: number, ty: number): Matrix {
    return { a: sx, b: 0, c: 0, d: sy, e: tx, f: ty };
}

/**
 * transform 属性を行列にする。translate / scale / rotate / skewX / skewY / matrix に対応。
 * 読めない書き方があれば null。
 */
export function parseTransform(s: string | null | undefined): Matrix | null {
    if (s === null || s === undefined) return IDENTITY;
    const src = s.trim();
    if (src === "") return IDENTITY;
    const re = /([a-zA-Z]+)\s*\(([^)]*)\)\s*,?\s*/g;
    let m = IDENTITY;
    let pos = 0;
    let match: RegExpExecArray | null;
    while ((match = re.exec(src)) !== null) {
        if (match.index !== pos) return null; // 間に読めない文字がある
        pos = re.lastIndex;
        const name = match[1];
        const v = parseNumberList(match[2]);
        let t: Matrix;
        switch (name) {
            case "translate":
                t = { a: 1, b: 0, c: 0, d: 1, e: v[0] ?? 0, f: v[1] ?? 0 };
                break;
            case "scale":
                t = { a: v[0] ?? 1, b: 0, c: 0, d: v[1] ?? v[0] ?? 1, e: 0, f: 0 };
                break;
            case "rotate": {
                const r = ((v[0] ?? 0) * Math.PI) / 180;
                const cos = Math.cos(r);
                const sin = Math.sin(r);
                const rot = { a: cos, b: sin, c: -sin, d: cos, e: 0, f: 0 };
                if (v.length >= 3) {
                    // rotate(a, cx, cy) = translate(cx,cy) rotate(a) translate(-cx,-cy)
                    t = multiply(
                        multiply({ ...IDENTITY, e: v[1], f: v[2] }, rot),
                        { ...IDENTITY, e: -v[1], f: -v[2] },
                    );
                } else t = rot;
                break;
            }
            case "skewX":
                t = { a: 1, b: 0, c: Math.tan(((v[0] ?? 0) * Math.PI) / 180), d: 1, e: 0, f: 0 };
                break;
            case "skewY":
                t = { a: 1, b: Math.tan(((v[0] ?? 0) * Math.PI) / 180), c: 0, d: 1, e: 0, f: 0 };
                break;
            case "matrix":
                if (v.length < 6) return null;
                t = { a: v[0], b: v[1], c: v[2], d: v[3], e: v[4], f: v[5] };
                break;
            default:
                return null;
        }
        m = multiply(m, t);
    }
    if (pos !== src.length) return null;
    return m;
}

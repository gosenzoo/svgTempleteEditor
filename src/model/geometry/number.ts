// 数値の書き出しと読み取り。座標は小数3桁に丸め、末尾の 0 を落とす。

/** 書き出す小数の桁数 */
export const DECIMALS = 3;

/** 数値を属性用の文字列にする（例: 1.50000 → "1.5"、-0.0001 → "0"） */
export function fmt(n: number, decimals = DECIMALS): string {
    if (!Number.isFinite(n)) return "0";
    const p = Math.pow(10, decimals);
    let r = Math.round(n * p) / p;
    if (Object.is(r, -0) || r === 0) r = 0;
    let s = r.toFixed(decimals);
    if (s.includes(".")) s = s.replace(/0+$/, "").replace(/\.$/, "");
    return s === "-0" ? "0" : s;
}

/** 属性値を数値として読む（"10px" のような単位つきは先頭の数値。読めなければ null） */
export function parseNum(v: string | null | undefined): number | null {
    if (v === null || v === undefined) return null;
    const n = parseFloat(v);
    return Number.isFinite(n) ? n : null;
}

/** SVG の数値の並び（"10,20 -3.5e2.5" など）から数値を取り出す正規表現 */
export const NUMBER_RE = /[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g;

/** 数値の並びを配列にする */
export function parseNumberList(s: string): number[] {
    return (s.match(NUMBER_RE) || []).map(Number);
}

/** ほぼ等しいか */
export function near(a: number, b: number, eps = 1e-9): boolean {
    return Math.abs(a - b) <= eps;
}

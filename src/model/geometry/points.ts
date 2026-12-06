// polygon / polyline の points の解析・書き出しと、頂点の編集（spec.md §6.2「頂点の編集」）。
// どの関数も配列を書き換えず、新しい配列を返す。

import { fmt, parseNumberList } from "./number";

export interface Point {
    x: number;
    y: number;
}

/** points 属性を点の配列にする（数が奇数なら最後の1つは捨てる） */
export function parsePoints(s: string | null | undefined): Point[] {
    const nums = parseNumberList(s || "");
    const pts: Point[] = [];
    for (let i = 0; i + 1 < nums.length; i += 2) pts.push({ x: nums[i], y: nums[i + 1] });
    return pts;
}

/** 点の配列を points 属性の文字列にする（"x,y x,y …"） */
export function serializePoints(pts: readonly Point[]): string {
    return pts.map((p) => `${fmt(p.x)},${fmt(p.y)}`).join(" ");
}

/** i 番目の頂点を (x, y) へ動かす */
export function movePoint(pts: readonly Point[], i: number, x: number, y: number): Point[] {
    return pts.map((p, k) => (k === i ? { x, y } : p));
}

/**
 * 辺 i（頂点 i → 頂点 i+1。polygon の最後の辺は最後の頂点 → 先頭）の途中に頂点を足す。
 * @param at 足す点。省略すると辺の中点
 * @returns 新しい配列と、足した頂点の番号
 */
export function insertPointOnEdge(
    pts: readonly Point[],
    i: number,
    closed: boolean,
    at?: Point,
): { points: Point[]; index: number } {
    const n = pts.length;
    if (n === 0) return { points: at ? [at] : [], index: 0 };
    const a = pts[i];
    const bIndex = i + 1 < n ? i + 1 : closed ? 0 : -1;
    const p = at ?? (bIndex >= 0 ? { x: (a.x + pts[bIndex].x) / 2, y: (a.y + pts[bIndex].y) / 2 } : { ...a });
    const out = pts.slice();
    out.splice(i + 1, 0, p);
    return { points: out, index: i + 1 };
}

/** i 番目の頂点を消す */
export function deletePoint(pts: readonly Point[], i: number): Point[] {
    return pts.filter((_, k) => k !== i);
}

/** 点の配列にアフィン変換（拡大縮小＋移動）を適用する */
export function mapPoints(pts: readonly Point[], f: (p: Point) => Point): Point[] {
    return pts.map(f);
}

// ============================================================
// 頂点の一覧の数値編集（spec.md §6.2「入力欄には頂点の一覧を表示し、数値での編集・追加・削除ができる」）。
// polygon / polyline は points、path は d を、model の geometry の関数で編集する。React に依存しない。
// キャンバス上の頂点ドラッグ（段階3）も、同じ関数（movePathHandle・movePoint）を使う想定。
// ============================================================
import { geometry } from "@/src/model";

type PathSeg = geometry.PathSeg;
type Point = geometry.Point;

/** path の頂点の一覧の1行 */
export interface PathVertexRow {
    /** 頂点の番号（0 から） */
    index: number;
    /** 区間の番号（segs の添字） */
    segIndex: number;
    /** 区間の命令（M / L / C / Q / A） */
    cmd: string;
    x: number;
    y: number;
    /** この頂点を含む部分パスの始点の区間の番号 */
    subpathStart: number;
}

/** path の d を読み、頂点の編集ができる形（正規化済み）かどうかと頂点の一覧を返す */
export function readPathForEditing(d: string | null): {
    segs: PathSeg[];
    normalized: boolean;
    error?: string;
    rows: PathVertexRow[];
    /** 部分パスごとの始点の区間の番号と、閉じているか */
    subpaths: { start: number; closed: boolean }[];
} {
    const parsed = geometry.parsePath(d);
    const segs = parsed.segs;
    const normalized = geometry.isNormalized(segs);
    const rows: PathVertexRow[] = [];
    const subpaths: { start: number; closed: boolean }[] = [];
    if (normalized) {
        let start = 0;
        segs.forEach((s, i) => {
            if (s.cmd === "M") {
                start = i;
                subpaths.push({ start: i, closed: geometry.isSubpathClosed(segs, i) });
            }
        });
        geometry.listPathVertices(segs).forEach((h, index) => {
            // 頂点の区間より前で最後の M が部分パスの始点
            for (let k = h.segIndex; k >= 0; k--) {
                if (segs[k].cmd === "M") {
                    start = k;
                    break;
                }
            }
            rows.push({ index, segIndex: h.segIndex, cmd: h.cmd, x: h.x, y: h.y, subpathStart: start });
        });
    }
    return { segs, normalized, error: parsed.error, rows, subpaths };
}

/** 頂点の座標を変える（両側の3次曲線の制御点も一緒に動かす） */
export function setPathVertex(segs: readonly PathSeg[], segIndex: number, x: number, y: number): PathSeg[] {
    return geometry.movePathHandle(segs, segIndex, "end", x, y);
}

/**
 * 頂点 segIndex の後ろに頂点を足す。
 * 次の区間（M 以外。Z を含む）があればその途中に足す（曲線は形を変えずに分割）。
 * 部分パスの最後の頂点なら、少しずらした位置に直線（L）の頂点を足す。
 */
export function addPathVertexAfter(segs: readonly PathSeg[], segIndex: number): PathSeg[] {
    const next = segs[segIndex + 1];
    if (next && next.cmd !== "M") return geometry.insertPathVertex(segs, segIndex + 1).segs;
    const a = segs[segIndex].args;
    const x = a[a.length - 2] + 10;
    const y = a[a.length - 1] + 10;
    const out = segs.map((s) => ({ cmd: s.cmd, args: s.args.slice() }));
    out.splice(segIndex + 1, 0, { cmd: "L", args: [x, y] });
    return out;
}

/** 頂点を消す */
export function deletePathVertexAt(segs: readonly PathSeg[], segIndex: number): PathSeg[] {
    return geometry.deletePathVertex(segs, segIndex);
}

/** 区間の種類を直線・3次曲線に変える（M・A 以外の区間） */
export function setPathSegmentType(segs: readonly PathSeg[], segIndex: number, type: "L" | "C"): PathSeg[] {
    return geometry.setSegmentType(segs, segIndex, type);
}

/** 部分パスを閉じる・開く */
export function setPathClosed(segs: readonly PathSeg[], subpathStart: number, closed: boolean): PathSeg[] {
    return geometry.setSubpathClosed(segs, subpathStart, closed);
}

/** 区間の配列を d の文字列にする */
export function pathToString(segs: readonly PathSeg[]): string {
    return geometry.serializePath(segs);
}

/** 区間を正規化した d（頂点の編集を始めるときに1回だけ書き戻す。見た目は変わらない） */
export function normalizedPathString(d: string | null): string {
    return geometry.serializePath(geometry.normalizePath(geometry.parsePath(d).segs));
}

// ---------------------------------------------------------------------------
// polygon / polyline
// ---------------------------------------------------------------------------

export function readPoints(value: string | null): Point[] {
    return geometry.parsePoints(value);
}

export function setPoint(pts: readonly Point[], i: number, x: number, y: number): Point[] {
    return geometry.movePoint(pts, i, x, y);
}

/** 頂点 i の後ろ（辺 i の中点）に頂点を足す。polygon は最後の辺が先頭へ戻る */
export function addPointAfter(pts: readonly Point[], i: number, closed: boolean): Point[] {
    const n = pts.length;
    // 開いた折れ線の最後の頂点なら、少しずらした位置に足す
    if (!closed && i === n - 1) return geometry.insertPointOnEdge(pts, i, closed, { x: pts[i].x + 10, y: pts[i].y + 10 }).points;
    return geometry.insertPointOnEdge(pts, i, closed).points;
}

export function deletePointAt(pts: readonly Point[], i: number): Point[] {
    return geometry.deletePoint(pts, i);
}

export function pointsToString(pts: readonly Point[]): string {
    return geometry.serializePoints(pts);
}

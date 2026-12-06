// ============================================================
// キャンバス上の頂点の編集（spec.md §6.2「頂点の編集」）の計算。React に依存しない。
// 対象: polygon / polyline（points）、path（d）、line（両端の点 x1,y1 / x2,y2）。
//
// - 頂点の座標は要素自身の座標系にあるので、祖先と自身の transform の行列 M（canvasOps.elementMatrix）で
//   文書の座標へ写して表示し、書き込むときは M の逆行列で戻す。
// - path は正規化（絶対座標の M / L / C / Q / A / Z）した区間で扱う。書き込むときは正規化後の d を書くので、
//   最初の編集で正規化も一緒に入る（取り消しの1項目に含まれる。見た目は変わらない）。
// - ドラッグ中は「開始時のモデル + 合計の移動量」で毎回計算する（丸めが積み重ならない）。
// 戻り値は書き込む属性（doc.setAttributes に渡す）。
// ============================================================
import { geometry } from "@/src/model";
import { elementMatrix } from "./canvasOps";

type Matrix = geometry.Matrix;
type PathSeg = geometry.PathSeg;
type Point = geometry.Point;
export type VertexRole = geometry.HandleRole;

export type VertexShape = "polygon" | "polyline" | "path" | "line";

/** キャンバスに出すハンドル1つ */
export interface VertexHandle {
    /** 頂点の番号（path は区間の番号 segIndex、polygon は点の番号、line は 0 / 1） */
    index: number;
    role: VertexRole;
    /** 文書の座標 */
    x: number;
    y: number;
    /** 制御点から線で結ぶ先（文書の座標。頂点と制御点を結ぶ線） */
    links: Array<{ x: number; y: number }>;
}

/** 辺の中点の印（押すと頂点を足す） */
export interface MidMarker {
    /** 辺の番号（path は区間の番号、polygon / polyline は辺 i = 頂点 i → i+1） */
    edge: number;
    x: number;
    y: number;
}

/** 頂点の編集のモデル（ある時点の形） */
export interface VertexModel {
    shape: VertexShape;
    /** 要素の座標系 → 文書の座標系 */
    matrix: Matrix;
    inverse: Matrix;
    /** path の正規化済みの区間 */
    segs: PathSeg[];
    /** polygon / polyline / line の点 */
    pts: Point[];
}

/** 頂点の編集ができるか確かめてモデルを作る */
export function readVertexModel(el: Element): { ok: true; model: VertexModel } | { ok: false; message: string } {
    const tag = el.localName;
    if (tag !== "polygon" && tag !== "polyline" && tag !== "path" && tag !== "line") {
        return { ok: false, message: "頂点の編集ができるのは polygon / polyline / path / line です" };
    }
    const matrix = elementMatrix(el);
    const inverse = matrix ? geometry.invert(matrix) : null;
    if (!matrix || !inverse) return { ok: false, message: "transform を読めないため頂点を編集できません" };
    if (tag === "path") {
        const parsed = geometry.parsePath(el.getAttribute("d"));
        if (parsed.error) return { ok: false, message: `d を読めないため頂点を編集できません: ${parsed.error}` };
        return { ok: true, model: { shape: "path", matrix, inverse, segs: geometry.normalizePath(parsed.segs), pts: [] } };
    }
    if (tag === "line") {
        const n = (name: string) => geometry.parseNum(el.getAttribute(name)) ?? 0;
        return { ok: true, model: { shape: "line", matrix, inverse, segs: [], pts: [{ x: n("x1"), y: n("y1") }, { x: n("x2"), y: n("y2") }] } };
    }
    return { ok: true, model: { shape: tag, matrix, inverse, segs: [], pts: geometry.parsePoints(el.getAttribute("points")) } };
}

/** モデルの形を属性にする */
export function modelAttrs(model: VertexModel): Record<string, string> {
    switch (model.shape) {
        case "path":
            return { d: geometry.serializePath(model.segs) };
        case "line": {
            const [a, b] = model.pts;
            return { x1: geometry.fmt(a.x), y1: geometry.fmt(a.y), x2: geometry.fmt(b.x), y2: geometry.fmt(b.y) };
        }
        default:
            return { points: geometry.serializePoints(model.pts) };
    }
}

const toDoc = (m: VertexModel, x: number, y: number) => geometry.applyPoint(m.matrix, x, y);
const toLocal = (m: VertexModel, x: number, y: number) => geometry.applyPoint(m.inverse, x, y);

/** キャンバスに出すハンドル（頂点と制御点。文書の座標） */
export function listHandles(model: VertexModel): VertexHandle[] {
    if (model.shape !== "path") {
        return model.pts.map((p, index) => ({ index, role: "end" as const, ...toDoc(model, p.x, p.y), links: [] }));
    }
    const out: VertexHandle[] = [];
    for (const h of geometry.listPathHandles(model.segs)) {
        const p = toDoc(model, h.x, h.y);
        const links: Array<{ x: number; y: number }> = [];
        if (h.role !== "end") {
            const seg = model.segs[h.segIndex];
            const start = geometry.segStart(model.segs, h.segIndex);
            const end = seg.args;
            const endPt = { x: end[end.length - 2], y: end[end.length - 1] };
            // C の1つ目の制御点は始点と、2つ目は終点と結ぶ。Q の制御点は両方と結ぶ
            if (seg.cmd === "Q") links.push(toDoc(model, start.x, start.y), toDoc(model, endPt.x, endPt.y));
            else if (h.role === "c1") links.push(toDoc(model, start.x, start.y));
            else links.push(toDoc(model, endPt.x, endPt.y));
        }
        out.push({ index: h.segIndex, role: h.role, x: p.x, y: p.y, links });
    }
    return out;
}

/** 辺の中点の印（頂点を足せる場所。文書の座標） */
export function listMidMarkers(model: VertexModel): MidMarker[] {
    const out: MidMarker[] = [];
    if (model.shape === "line") return out;
    if (model.shape !== "path") {
        const n = model.pts.length;
        const closed = model.shape === "polygon";
        const edges = closed ? n : n - 1;
        for (let i = 0; i < edges && n >= 2; i++) {
            const a = model.pts[i];
            const b = model.pts[(i + 1) % n];
            if (Math.abs(a.x - b.x) < 1e-9 && Math.abs(a.y - b.y) < 1e-9) continue;
            out.push({ edge: i, ...toDoc(model, (a.x + b.x) / 2, (a.y + b.y) / 2) });
        }
        return out;
    }
    model.segs.forEach((s, i) => {
        if (s.cmd === "M") return;
        // 長さ 0 の閉じる線（最後の頂点が始点と重なっている）には足さない
        if (s.cmd === "Z") {
            const p0 = geometry.segStart(model.segs, i);
            const sp = subpathStart(model.segs, i);
            if (Math.abs(p0.x - sp.x) < 1e-9 && Math.abs(p0.y - sp.y) < 1e-9) return;
        }
        const r = geometry.insertPathVertex(model.segs, i, 0.5);
        if (r.segIndex < 0) return;
        const a = r.segs[r.segIndex].args;
        out.push({ edge: i, ...toDoc(model, a[a.length - 2], a[a.length - 1]) });
    });
    return out;
}

function subpathStart(segs: readonly PathSeg[], i: number): { x: number; y: number } {
    for (let k = i; k >= 0; k--) if (segs[k].cmd === "M") return { x: segs[k].args[0], y: segs[k].args[1] };
    return { x: 0, y: 0 };
}

/** ハンドルの今の位置（文書の座標）。無ければ null */
export function handlePosition(model: VertexModel, index: number, role: VertexRole): { x: number; y: number } | null {
    const h = listHandles(model).find((k) => k.index === index && k.role === role);
    return h ? { x: h.x, y: h.y } : null;
}

/**
 * ハンドルを文書の座標 (x, y) へ動かした形。
 * path の頂点を動かすと両側の3次曲線の制御点も一緒に動く（geometry.movePathHandle）。
 */
export function moveHandleTo(model: VertexModel, index: number, role: VertexRole, x: number, y: number): VertexModel {
    const l = toLocal(model, x, y);
    if (model.shape === "path") return { ...model, segs: geometry.movePathHandle(model.segs, index, role, l.x, l.y) };
    if (index < 0 || index >= model.pts.length) return model;
    return { ...model, pts: geometry.movePoint(model.pts, index, l.x, l.y) };
}

/**
 * 辺 edge の中点に頂点を足した形と、足した頂点の番号。
 * path の直線は L を挿入し、曲線・円弧は形を変えずに分割する。
 */
export function insertAtEdge(model: VertexModel, edge: number): { model: VertexModel; index: number } | null {
    if (model.shape === "line") return null;
    if (model.shape === "path") {
        const r = geometry.insertPathVertex(model.segs, edge, 0.5);
        if (r.segIndex < 0) return null;
        return { model: { ...model, segs: r.segs }, index: r.segIndex };
    }
    const r = geometry.insertPointOnEdge(model.pts, edge, model.shape === "polygon");
    return { model: { ...model, pts: r.points }, index: r.index };
}

/** 頂点の最小の数（これより減らす削除はしない） */
function minVertices(shape: VertexShape): number {
    return shape === "polygon" ? 3 : 2;
}

/** 頂点 index を消した形。消せないときは理由 */
export function deleteVertex(model: VertexModel, index: number): { ok: true; model: VertexModel } | { ok: false; message: string } {
    if (model.shape === "line") return { ok: false, message: "line の端の点は消せません" };
    if (model.shape === "path") {
        if (geometry.listPathVertices(model.segs).length <= 2) return { ok: false, message: "頂点が2つ以下の path からは消せません" };
        const segs = geometry.deletePathVertex(model.segs, index);
        if (geometry.listPathVertices(segs).length === 0) return { ok: false, message: "頂点が無くなるため消せません" };
        return { ok: true, model: { ...model, segs } };
    }
    if (model.pts.length <= minVertices(model.shape)) {
        return { ok: false, message: `${model.shape} の頂点は ${minVertices(model.shape)} 個より減らせません` };
    }
    return { ok: true, model: { ...model, pts: geometry.deletePoint(model.pts, index) } };
}

/** ハンドルを文書の座標で (dx, dy) ずらした形（矢印キー） */
export function nudgeHandle(model: VertexModel, index: number, role: VertexRole, dx: number, dy: number): VertexModel {
    const p = handlePosition(model, index, role);
    if (!p) return model;
    return moveHandleTo(model, index, role, p.x + dx, p.y + dy);
}

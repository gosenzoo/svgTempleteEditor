"use client";
// ============================================================
// キャンバスの操作（段階3。spec.md §6.2・docs/design/03-canvas-ops.md）。
// CanvasArea から使い、CanvasView の onPointerDownContent と HandlesLayer のハンドルに繋ぐ。
//   - 要素のクリックで選択、ドラッグで移動（複数選択はまとめて。しきい値未満はクリック）
//   - 8方向のハンドルで拡大縮小（Shift・circle・data-keep-ratio の固定画像は縦横比を固定）
//   - 頂点の編集（ダブルクリック・ボタンで開始、頂点・制御点のドラッグ、中点の印で追加）
//   - 重ね表示では範囲（getBBox）で当たり判定し、選択中の要素の再クリックで下の要素へ順送り
// 計算は src/editor（canvasOps / geometryDrag / vertexModel）の React に依存しない関数で行う。
// ============================================================
import { useCallback, useRef, useState, type MutableRefObject, type PointerEvent as ReactPointerEvent } from "react";
import {
    collectPickCandidates,
    cyclePick,
    filterMovable,
    GeometryDragSession,
    geometryNotice,
    handlePosition,
    immovableReason,
    insertAtEdge,
    modelAttrs,
    moveHandleTo,
    pickAt,
    ratioLock,
    readVertexModel,
    resizeBox,
    resolvePickTarget,
    selectionHitAt,
    snapMoveDelta,
    snapPoint,
    unionBoxes,
    type EditorStore,
    type HandleDir,
    type VertexModel,
    type VertexRole,
} from "@/src/editor";
import { geometry } from "@/src/model";
import type { CanvasApi } from "./CanvasView";
import type { DragInfo } from "./HandlesLayer";
import { beginPointerDrag } from "./pointerDrag";

/** 数値の表示（小数は1桁まで） */
const n1 = (v: number) => String(Math.round(v * 10) / 10);

let vertexSeq = 0;

export interface CanvasInteractions {
    onPointerDownContent: (e: ReactPointerEvent, info: { docPoint: { x: number; y: number }; target: Element }) => boolean;
    onBoxHandleDown: (e: ReactPointerEvent, dir: HandleDir) => void;
    onVertexDown: (e: ReactPointerEvent, elementId: string, index: number, role: VertexRole) => void;
    onMidDown: (e: ReactPointerEvent, elementId: string, edge: number) => void;
    /** 頂点の編集を始める（できなければ知らせを出して false） */
    enterVertexEdit: (elementId: string) => boolean;
    dragInfo: DragInfo | null;
}

/** 頂点の編集ができる要素か（polygon / polyline / path） */
export function isVertexEditable(el: Element | null): boolean {
    return !!el && (el.localName === "polygon" || el.localName === "polyline" || el.localName === "path");
}

export function useCanvasInteractions(store: EditorStore, apiRef: MutableRefObject<CanvasApi | null>, snap: boolean): CanvasInteractions {
    const [dragInfo, setDragInfo] = useState<DragInfo | null>(null);
    const snapRef = useRef(snap);
    snapRef.current = snap;
    const getApi = useCallback(() => apiRef.current, [apiRef]);

    /** 選択中の動かせる要素を移動するドラッグ（clickUp は動かさずに離したときの処理） */
    const startMoveDrag = useCallback(
        (e: ReactPointerEvent, clickUp: (() => void) | null) => {
            let session: GeometryDragSession | null = null;
            let startBox: geometry.Box | null = null;
            let refused = false;
            beginPointerDrag(e, getApi, {
                onMove: (_p, total) => {
                    if (refused) return;
                    if (!session) {
                        // しきい値を超えた時点の選択で、動かせる要素を決める
                        const s = store.getState();
                        const { ids, excluded } = filterMovable(s.doc, s.selection, s.locked, s.hidden);
                        if (ids.length === 0) {
                            refused = true;
                            if (excluded.length > 0) store.notify("info", `動かせません（${excluded[0].reason}）`);
                            return;
                        }
                        startBox = unionBoxes(ids.map((id) => s.doc.getBBox(id)?.box));
                        session = new GeometryDragSession(s.doc, ids, "移動");
                    }
                    const d = snapMoveDelta(startBox, total.dx, total.dy, snapRef.current);
                    session.apply(geometry.scaleTranslate(1, 1, d.dx, d.dy));
                    if (startBox) setDragInfo({ x: startBox.x + d.dx, y: startBox.y + d.dy, text: `x ${n1(startBox.x + d.dx)}, y ${n1(startBox.y + d.dy)}` });
                },
                onEnd: (moved) => {
                    setDragInfo(null);
                    if (session) {
                        session.end();
                        const msg = geometryNotice(session.lastReport);
                        if (msg) store.notify("warning", msg);
                    }
                    if (!moved) clickUp?.();
                },
                // 段階6: Esc で中止（開始時の状態へ戻す）
                onCancel: () => {
                    setDragInfo(null);
                    refused = true;
                    if (session?.cancel()) store.notify("info", "移動を中止しました");
                },
            });
        },
        [getApi, store],
    );

    const onPointerDownContent = useCallback(
        (e: ReactPointerEvent, info: { docPoint: { x: number; y: number }; target: Element }): boolean => {
            const s = store.getState();
            if (s.canvasMode === "preview") return false;
            const { doc, selection } = s;
            const primary = selection.length > 0 ? selection[selection.length - 1] : null;
            const overlay = s.canvasMode === "overlay";
            // 押した所の要素（編集表示は DOM の当たり判定、重ね表示は範囲の当たり判定）
            let ordered: string[] = [];
            let id: string | null = null;
            if (overlay) {
                const tol = apiRef.current ? apiRef.current.screenLengthToDoc(4) : 0;
                // 段階5: 関数のタブではその関数定義の中身だけを候補にする（03 §10）
                const scopeDefId = s.activeTab.kind === "func" ? s.activeTab.defId : null;
                ordered = pickAt(collectPickCandidates(doc, { hidden: s.hidden, locked: s.locked, scopeDefId }), info.docPoint.x, info.docPoint.y, tol);
                id = ordered[0] ?? null;
            } else {
                id = resolvePickTarget(doc, info.target, s.locked);
            }
            // 頂点の編集中: 要素の上なら頂点の選択を外すだけ、外なら編集を終える
            const ve = s.vertexEdit;
            if (ve) {
                const onIt = overlay ? ordered.includes(ve.elementId) : id === ve.elementId;
                if (onIt) {
                    store.setVertexEdit({ elementId: ve.elementId, selected: null });
                    return true;
                }
                store.setVertexEdit(null);
            }
            const mod = e.ctrlKey || e.metaKey;
            // 編集表示: 押した位置が選択中の動かせる要素の範囲（getBBox）の中なら、上に別の要素が重なっていても
            // 選択中の要素をそのままドラッグする（受入試験の不具合1。重ね表示の動きと揃える）。
            // 動かさずに離したら、今までどおり押した位置の要素を選ぶ（何も無い所なら選択を外す）。
            if (!overlay && !mod && !e.shiftKey && selection.length > 0) {
                const tol = apiRef.current ? apiRef.current.screenLengthToDoc(4) : 0;
                if (selectionHitAt(doc, selection, s.locked, s.hidden, info.docPoint.x, info.docPoint.y, tol)) {
                    const target = id;
                    startMoveDrag(e, () => {
                        if (target) {
                            store.select([target]);
                            store.reveal(target);
                        } else {
                            store.clearSelection();
                        }
                    });
                    return true;
                }
            }
            if (!id) return false;
            if (mod) {
                store.toggleSelect(id);
                store.reveal(id);
                return true;
            }
            // 重ね表示: 選択中の要素の上なら、そのままドラッグ。動かさずに離したら下の要素へ順送り
            if (overlay && !e.shiftKey) {
                const onSelected = ordered.some((c) => selection.includes(c));
                if (onSelected) {
                    startMoveDrag(e, () => {
                        const next = cyclePick(ordered, primary);
                        if (next) {
                            store.select([next]);
                            store.reveal(next);
                        }
                    });
                    return true;
                }
            }
            if (e.shiftKey) {
                store.select([...selection.filter((x) => x !== id), id]);
                store.reveal(id);
                startMoveDrag(e, null);
                return true;
            }
            // 選択中の要素（またはその子孫。選択した group の中身など）の上: 選択をそのままドラッグする
            let onSelection = false;
            for (let p: string | null = id; p; p = doc.parentId(p)) if (selection.includes(p)) onSelection = true;
            if (onSelection) {
                // 複数選択のまま動かせるよう、選択は離したとき（動かさなかったとき）に押した要素へ絞る
                const target = id;
                startMoveDrag(e, () => {
                    store.select([target]);
                    store.reveal(target);
                });
                return true;
            }
            store.select([id]);
            store.reveal(id);
            startMoveDrag(e, null);
            return true;
        },
        [apiRef, startMoveDrag, store],
    );

    const onBoxHandleDown = useCallback(
        (e: ReactPointerEvent, dir: HandleDir) => {
            const s = store.getState();
            const { ids } = filterMovable(s.doc, s.selection, s.locked, s.hidden);
            const startBox = unionBoxes(ids.map((id) => s.doc.getBBox(id)?.box));
            if (ids.length === 0 || !startBox) return;
            const session = new GeometryDragSession(s.doc, ids, "拡大縮小");
            beginPointerDrag(e, getApi, {
                onMove: (_p, total, ev) => {
                    const lock = ratioLock(s.doc, ids, ev.shiftKey);
                    const nb = resizeBox(startBox, dir, total.dx, total.dy, { keepRatio: lock.keepRatio, ratio: lock.ratio, snap: snapRef.current });
                    session.apply(geometry.boxToBoxMatrix(startBox, nb));
                    setDragInfo({ x: nb.x + nb.width, y: nb.y + nb.height, text: `${n1(nb.width)} × ${n1(nb.height)}（x ${n1(nb.x)}, y ${n1(nb.y)}）` });
                },
                onEnd: () => {
                    setDragInfo(null);
                    session.end();
                    if (session.hasChanged) {
                        const msg = geometryNotice(session.lastReport);
                        if (msg) store.notify("warning", msg);
                    }
                },
                // 段階6: Esc で中止（開始時の大きさへ戻す）
                onCancel: () => {
                    setDragInfo(null);
                    if (session.cancel()) store.notify("info", "拡大縮小を中止しました");
                },
            });
        },
        [getApi, store],
    );

    /** 頂点（または挿入した頂点）を model から動かすドラッグ */
    const dragVertex = useCallback(
        (e: ReactPointerEvent, elementId: string, model: VertexModel, index: number, role: VertexRole, mergeKey: string) => {
            const start = handlePosition(model, index, role);
            if (!start) return;
            const doc = store.getState().doc;
            beginPointerDrag(e, getApi, {
                onMove: (_p, total) => {
                    const p = snapPoint({ x: start.x + total.dx, y: start.y + total.dy }, snapRef.current);
                    const next = moveHandleTo(model, index, role, p.x, p.y);
                    doc.setAttributes(elementId, modelAttrs(next), { mergeKey });
                    setDragInfo({ x: p.x, y: p.y, text: `x ${n1(p.x)}, y ${n1(p.y)}` });
                },
                onEnd: () => {
                    setDragInfo(null);
                    doc.seal();
                },
                // 段階6: Esc で中止（頂点を足したドラッグなら、足したのも含めて戻す）
                onCancel: () => {
                    setDragInfo(null);
                    if (doc.abandon(mergeKey)) {
                        store.notify("info", "頂点の移動を中止しました");
                        const ve = store.getState().vertexEdit;
                        if (ve?.elementId === elementId) store.setVertexEdit({ elementId, selected: null });
                    }
                },
            });
        },
        [getApi, store],
    );

    const onVertexDown = useCallback(
        (e: ReactPointerEvent, elementId: string, index: number, role: VertexRole) => {
            const s = store.getState();
            const el = s.doc.getElement(elementId);
            const r = el ? readVertexModel(el) : null;
            if (!r || !r.ok) return;
            if (s.vertexEdit?.elementId === elementId) store.setVertexEdit({ elementId, selected: { index, role } });
            dragVertex(e, elementId, r.model, index, role, `vertex:${++vertexSeq}`);
        },
        [dragVertex, store],
    );

    const onMidDown = useCallback(
        (e: ReactPointerEvent, elementId: string, edge: number) => {
            const s = store.getState();
            const el = s.doc.getElement(elementId);
            const r = el ? readVertexModel(el) : null;
            if (!r || !r.ok) return;
            const ins = insertAtEdge(r.model, edge);
            if (!ins) return;
            // 頂点を足し、続けてドラッグで動かす（足すのと動かすのは取り消しの1項目）
            const mergeKey = `vertex:${++vertexSeq}`;
            s.doc.setAttributes(elementId, modelAttrs(ins.model), { mergeKey });
            store.setVertexEdit({ elementId, selected: { index: ins.index, role: "end" } });
            dragVertex(e, elementId, ins.model, ins.index, "end", mergeKey);
        },
        [dragVertex, store],
    );

    const enterVertexEdit = useCallback(
        (elementId: string): boolean => {
            const s = store.getState();
            const el = s.doc.getElement(elementId);
            if (!isVertexEditable(el)) {
                store.notify("info", "頂点の編集ができるのは polygon / polyline / path です");
                return false;
            }
            const why = immovableReason(s.doc, elementId, s.locked, s.hidden);
            if (why) {
                store.notify("info", `頂点を編集できません（${why}）`);
                return false;
            }
            const r = readVertexModel(el!);
            if (!r.ok) {
                store.notify("warning", r.message);
                return false;
            }
            if (s.selection.length !== 1 || s.selection[0] !== elementId) store.select([elementId]);
            store.setVertexEdit({ elementId, selected: null });
            return true;
        },
        [store],
    );

    return { onPointerDownContent, onBoxHandleDown, onVertexDown, onMidDown, enterVertexEdit, dragInfo };
}

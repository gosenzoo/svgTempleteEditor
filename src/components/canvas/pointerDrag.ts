"use client";
// ============================================================
// キャンバスのドラッグの共通処理（段階3）。
// - 押した位置からの移動がしきい値（canvasOps.DRAG_THRESHOLD_PX。画面のピクセル）を超えるまではクリック扱い
// - 動きは requestAnimationFrame で1フレームに1回へまとめ、文書の座標の合計の移動量（押した位置から）を渡す
// - window でポインターを追う（キャンバスの外へ出ても続く）
// ============================================================
import type { PointerEvent as ReactPointerEvent } from "react";
import { exceedsThreshold } from "@/src/editor";
import type { CanvasApi } from "./CanvasView";

export interface DragHandlers {
    /** しきい値を超えた後の動き。p は今の位置、total は押した位置からの合計（どちらも文書の座標） */
    onMove: (p: { x: number; y: number }, total: { dx: number; dy: number }, ev: PointerEvent) => void;
    /** 離した（moved = しきい値を超えて動かしたか） */
    onEnd: (moved: boolean, ev: PointerEvent) => void;
    /** Esc で中止した（段階6。呼び出し側が開始時の状態へ戻す。onEnd は呼ばない） */
    onCancel?: () => void;
}

/** ドラッグを始める。getApi は座標変換（ドラッグ中に拡大縮小しても今の表示で変換する） */
export function beginPointerDrag(e: ReactPointerEvent | PointerEvent, getApi: () => CanvasApi | null, h: DragHandlers): void {
    const api0 = getApi();
    if (!api0) return;
    const sx = e.clientX;
    const sy = e.clientY;
    const start = api0.screenToDoc(sx, sy);
    const pointerId = e.pointerId;
    let moved = false;
    let raf = 0;
    let pending: PointerEvent | null = null;

    const flush = () => {
        raf = 0;
        const ev = pending;
        pending = null;
        const api = getApi();
        if (!ev || !api) return;
        const p = api.screenToDoc(ev.clientX, ev.clientY);
        h.onMove(p, { dx: p.x - start.x, dy: p.y - start.y }, ev);
    };
    const onMove = (ev: PointerEvent) => {
        if (ev.pointerId !== pointerId) return;
        if (!moved && !exceedsThreshold(ev.clientX - sx, ev.clientY - sy)) return;
        moved = true;
        pending = ev;
        if (!raf) raf = requestAnimationFrame(flush);
    };
    const detach = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", finish);
        window.removeEventListener("pointercancel", finish);
        window.removeEventListener("keydown", onKey, true);
        if (raf) cancelAnimationFrame(raf);
    };
    const finish = (ev: PointerEvent) => {
        if (ev.pointerId !== pointerId) return;
        detach();
        // 最後の動きを取りこぼさない
        if (pending) flush();
        h.onEnd(moved, ev);
    };
    // 段階6: Esc で中止（ほかのキー操作 = 選択の解除などには渡さない）
    const onKey = (ev: KeyboardEvent) => {
        if (ev.key !== "Escape") return;
        ev.preventDefault();
        ev.stopPropagation();
        detach();
        pending = null;
        h.onCancel?.();
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", finish);
    window.addEventListener("keydown", onKey, true);
}

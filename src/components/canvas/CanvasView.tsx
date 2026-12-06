"use client";
// ============================================================
// キャンバスの枠（spec.md §6.2）。拡大縮小（ホイール）と表示位置の移動（ドラッグ）を受け持つ。
//
// 層の構成（下から）:
//   1. 中身の層（children）: 編集表示・プレビュー。ステージ（viewBox の大きさの div）いっぱいに置く
//   2. 重ね描きの層（overlay）: 文書座標の <svg>（viewBox 同じ）。選択枠、次の段階の操作ハンドル
// ステージは CSS の transform（translate + scale）で拡大縮小・移動する。
//
// 次の段階（ドラッグ操作）への受け口:
//   - useCanvas() で { view, viewBox, screenToDoc, docToScreen, screenLengthToDoc } を得る
//   - overlay に置いた要素は pointer-events を付ければ操作できる（層自体は pointer-events: none）
//   - onPointerDownContent が true を返すと、表示位置の移動を始めない（要素のドラッグを始めるときに使う）
// 表示位置の移動: 中ボタンのドラッグ、Space を押しながらのドラッグ、何もない所からのドラッグ。
// ============================================================
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import {
    docToScreen as vDocToScreen,
    fitView,
    formatViewBox,
    panBy,
    screenLengthToDoc as vScreenLengthToDoc,
    screenToDoc as vScreenToDoc,
    wheelFactor,
    zoomAt,
    type ViewBox,
    type ViewState,
} from "@/src/editor";

/** キャンバスの座標変換（重ね描きの層・次の段階のドラッグ操作が使う） */
export interface CanvasApi {
    view: ViewState;
    viewBox: ViewBox;
    /** 画面座標 → 文書座標 */
    screenToDoc: (clientX: number, clientY: number) => { x: number; y: number };
    /** 文書座標 → 画面座標 */
    docToScreen: (x: number, y: number) => { x: number; y: number };
    /** 画面の長さ（ピクセル）→ 文書の長さ */
    screenLengthToDoc: (px: number) => number;
}

const CanvasContext = createContext<CanvasApi | null>(null);

/** キャンバスの座標変換を得る（CanvasView の中でだけ使える） */
export function useCanvas(): CanvasApi {
    const c = useContext(CanvasContext);
    if (!c) throw new Error("CanvasView の外で useCanvas が呼ばれました");
    return c;
}

export interface CanvasViewProps {
    viewBox: ViewBox;
    /** 中身の層（下から順に重ねる） */
    children: ReactNode;
    /** 文書座標の重ね描きの層の中身（<svg> の子として描く） */
    overlay?: ReactNode;
    /** 中身を押した。true を返すと表示位置の移動を始めない */
    onPointerDownContent?: (e: ReactPointerEvent, info: { docPoint: { x: number; y: number }; target: Element }) => boolean;
    /** 何もない所をクリックした（ドラッグしなかった） */
    onBackgroundClick?: (e: ReactPointerEvent) => void;
    /** 変わったら全体表示し直す（別の文書を開いたときなど） */
    fitKey?: string;
    /** ステージの背景の種類 */
    background?: "checker" | "black";
}

export default function CanvasView({ viewBox, children, overlay, onPointerDownContent, onBackgroundClick, fitKey, background = "checker" }: CanvasViewProps) {
    const frameRef = useRef<HTMLDivElement>(null);
    const [view, setView] = useState<ViewState>({ zoom: 0.5, panX: 0, panY: 0 });
    const vbRef = useRef(viewBox);
    vbRef.current = viewBox;
    // ドラッグでの表示位置の移動の状態
    const drag = useRef<{ x: number; y: number; moved: boolean; pointerId: number } | null>(null);
    const spaceDown = useRef(false);

    const fit = useCallback(() => {
        const f = frameRef.current;
        if (!f) return;
        const r = f.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) setView(fitView(vbRef.current, r.width, r.height));
    }, []);

    // 最初に大きさが決まったとき・fitKey や viewBox が変わったときに全体表示
    const vbKey = formatViewBox(viewBox);
    useEffect(() => {
        const f = frameRef.current;
        if (!f) return;
        let done = false;
        const ro = new ResizeObserver(() => {
            if (done) return;
            const r = f.getBoundingClientRect();
            if (r.width > 0 && r.height > 0) {
                done = true;
                fit();
            }
        });
        ro.observe(f);
        return () => ro.disconnect();
    }, [fit, fitKey, vbKey]);

    // ホイールで拡大縮小（React の onWheel は passive で preventDefault できないので直接登録する）
    useEffect(() => {
        const f = frameRef.current;
        if (!f) return;
        const onWheel = (e: WheelEvent) => {
            e.preventDefault();
            const r = f.getBoundingClientRect();
            setView((v) => zoomAt(v, wheelFactor(e.deltaY, e.deltaMode), e.clientX - r.left, e.clientY - r.top));
        };
        f.addEventListener("wheel", onWheel, { passive: false });
        return () => f.removeEventListener("wheel", onWheel);
    }, []);

    // Space を押している間は、どこからでもドラッグで表示位置を動かせる
    useEffect(() => {
        const isTyping = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
        const down = (e: KeyboardEvent) => {
            if (e.code === "Space" && !isTyping(e.target)) spaceDown.current = true;
        };
        const up = (e: KeyboardEvent) => {
            if (e.code === "Space") spaceDown.current = false;
        };
        window.addEventListener("keydown", down);
        window.addEventListener("keyup", up);
        return () => {
            window.removeEventListener("keydown", down);
            window.removeEventListener("keyup", up);
        };
    }, []);

    const api = useMemo<CanvasApi>(() => {
        const origin = () => {
            const r = frameRef.current?.getBoundingClientRect();
            return { left: r?.left ?? 0, top: r?.top ?? 0 };
        };
        return {
            view,
            viewBox,
            screenToDoc: (cx, cy) => vScreenToDoc(view, viewBox, origin(), cx, cy),
            docToScreen: (x, y) => vDocToScreen(view, viewBox, origin(), x, y),
            screenLengthToDoc: (px) => vScreenLengthToDoc(view, px),
        };
    }, [view, viewBox]);

    const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
        // ツールバーなどの操作は対象外
        if ((e.target as HTMLElement).closest(".canvas-toolbar")) return;
        const forcePan = e.button === 1 || (e.button === 0 && spaceDown.current);
        if (!forcePan && e.button !== 0) return;
        if (!forcePan && onPointerDownContent) {
            const handled = onPointerDownContent(e, { docPoint: api.screenToDoc(e.clientX, e.clientY), target: e.target as Element });
            if (handled) return;
        }
        // ここから表示位置の移動（動かさずに離したら「何もない所のクリック」）
        drag.current = { x: e.clientX, y: e.clientY, moved: false, pointerId: e.pointerId };
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        if (e.button === 1) e.preventDefault();
    };
    const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
        const d = drag.current;
        if (!d || d.pointerId !== e.pointerId) return;
        const dx = e.clientX - d.x;
        const dy = e.clientY - d.y;
        if (!d.moved && Math.abs(dx) + Math.abs(dy) < 3) return;
        d.moved = true;
        d.x = e.clientX;
        d.y = e.clientY;
        setView((v) => panBy(v, dx, dy));
    };
    const onPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
        const d = drag.current;
        if (!d || d.pointerId !== e.pointerId) return;
        drag.current = null;
        if (!d.moved && e.button === 0 && !spaceDown.current) onBackgroundClick?.(e);
    };

    const zoomBy = (factor: number) => {
        const r = frameRef.current?.getBoundingClientRect();
        if (r) setView((v) => zoomAt(v, factor, r.width / 2, r.height / 2));
    };

    const stageStyle = {
        width: viewBox.width,
        height: viewBox.height,
        transform: `translate(${view.panX}px, ${view.panY}px) scale(${view.zoom})`,
    };

    return (
        <CanvasContext.Provider value={api}>
            <div
                ref={frameRef}
                className="canvas-viewport"
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={() => (drag.current = null)}
                data-testid="canvas-viewport"
                data-zoom={view.zoom.toFixed(4)}
            >
                <div className={`canvas-stage bg-${background}`} style={stageStyle}>
                    {children}
                    <svg className="canvas-overlay" viewBox={formatViewBox(viewBox)} preserveAspectRatio="none" data-testid="canvas-overlay">
                        {overlay}
                    </svg>
                </div>
                <div className="canvas-toolbar">
                    <button type="button" className="mini" onClick={() => zoomBy(1 / 1.25)} aria-label="縮小">
                        −
                    </button>
                    <span className="zoom-label">{Math.round(view.zoom * 100)}%</span>
                    <button type="button" className="mini" onClick={() => zoomBy(1.25)} aria-label="拡大">
                        ＋
                    </button>
                    <button type="button" className="mini" onClick={fit} title="全体を表示">
                        全体
                    </button>
                    <button
                        type="button"
                        className="mini"
                        title="100%"
                        onClick={() => {
                            const r = frameRef.current?.getBoundingClientRect();
                            if (r) setView((v) => zoomAt(v, 1 / v.zoom, r.width / 2, r.height / 2));
                        }}
                    >
                        1:1
                    </button>
                </div>
            </div>
        </CanvasContext.Provider>
    );
}

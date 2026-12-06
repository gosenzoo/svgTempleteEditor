"use client";
// ============================================================
// 操作ハンドルの重ね描き（段階3。CanvasView の overlay の中。文書座標）。
// - 通常: 動かせる選択（canvasOps.filterMovable）の合成の範囲に8方向のハンドル。line 1本だけなら両端の点
// - 頂点の編集中: 頂点（白い四角）・制御点（黄色い丸）と結ぶ線・辺の中点の印（押すと頂点を足す）
// - ドラッグ中の座標・大きさの小さな表示
// ハンドルの大きさ・線の太さは画面で一定になるよう、倍率で割って文書の単位に直す。
// ハンドルは pointer-events="all"（層は pointer-events: none）。押したら親へ伝えずに各操作を始める。
// ============================================================
import { useEffect, type MutableRefObject, type PointerEvent as ReactPointerEvent } from "react";
import type { SvgDocument } from "@/src/model";
import {
    allowedHandleDirs,
    filterMovable,
    HANDLE_CURSORS,
    HANDLE_DIRS,
    handlePositions,
    listHandles,
    listMidMarkers,
    readVertexModel,
    unionBoxes,
    type HandleDir,
    type VertexEditState,
    type VertexRole,
} from "@/src/editor";
import { useCanvas, type CanvasApi } from "./CanvasView";

/** ドラッグ中の数値の表示 */
export interface DragInfo {
    x: number;
    y: number;
    text: string;
}

export interface HandlesLayerProps {
    doc: SvgDocument;
    docVersion: number;
    selection: readonly string[];
    locked: ReadonlySet<string>;
    hidden: ReadonlySet<string>;
    vertexEdit: VertexEditState | null;
    /** 座標変換をキャンバスの外（CanvasArea のドラッグ処理）へ渡す */
    apiRef: MutableRefObject<CanvasApi | null>;
    dragInfo: DragInfo | null;
    onBoxHandleDown: (e: ReactPointerEvent, dir: HandleDir) => void;
    /** 頂点・制御点・line の端の点を押した */
    onVertexDown: (e: ReactPointerEvent, elementId: string, index: number, role: VertexRole) => void;
    /** 辺の中点の印を押した */
    onMidDown: (e: ReactPointerEvent, elementId: string, edge: number) => void;
}

export default function HandlesLayer(props: HandlesLayerProps) {
    const api = useCanvas();
    // 今の座標変換を渡す（ドラッグ中の拡大縮小にも追従する）
    const { apiRef } = props;
    useEffect(() => {
        apiRef.current = api;
    }, [api, apiRef]);
    const { doc, selection, locked, hidden, vertexEdit, dragInfo } = props;
    const px = api.screenLengthToDoc(1);
    const hs = px * 9; // ハンドルの一辺
    const items: JSX.Element[] = [];

    const vEl = vertexEdit ? doc.getElement(vertexEdit.elementId) : null;
    if (vertexEdit && vEl) {
        items.push(...renderVertexHandles(props, vertexEdit.elementId, vEl, px, true));
    } else {
        const { ids } = filterMovable(doc, selection, locked, hidden);
        const single = ids.length === 1 ? doc.getElement(ids[0]) : null;
        if (single && single.localName === "line") {
            // line は両端の点を個別に動かす
            items.push(...renderVertexHandles(props, ids[0], single, px, false));
        } else if (ids.length > 0) {
            const box = unionBoxes(ids.map((id) => doc.getBBox(id)?.box));
            if (box) {
                const pos = handlePositions(box);
                // 段階5: funcArea 1つだけなら左上を動かさない右・下・右下だけ
                const dirs = allowedHandleDirs(doc, ids);
                for (const dir of HANDLE_DIRS) {
                    if (!dirs.includes(dir)) continue;
                    // 幅・高さが 0 の方向のハンドルは出さない（倍率が決まらない）
                    if ((box.width === 0 && dir !== "n" && dir !== "s") || (box.height === 0 && dir !== "e" && dir !== "w")) continue;
                    const p = pos[dir];
                    items.push(
                        <rect
                            key={`h-${dir}`}
                            x={p.x - hs / 2}
                            y={p.y - hs / 2}
                            width={hs}
                            height={hs}
                            fill="#fff"
                            stroke="#1f9bff"
                            strokeWidth={px * 1.5}
                            pointerEvents="all"
                            style={{ cursor: HANDLE_CURSORS[dir] }}
                            data-handle="box"
                            data-testid={`handle-${dir}`}
                            onPointerDown={(e) => {
                                if (e.button !== 0) return;
                                e.stopPropagation();
                                props.onBoxHandleDown(e, dir);
                            }}
                        />,
                    );
                }
            }
        }
    }

    if (dragInfo) {
        const fs = px * 11;
        const w = fs * 0.62 * dragInfo.text.length + fs * 0.8;
        const x = dragInfo.x + px * 12;
        const y = dragInfo.y + px * 12;
        items.push(
            <g key="drag-info" data-testid="drag-info" pointerEvents="none">
                <rect x={x} y={y} width={w} height={fs * 1.6} rx={px * 3} fill="rgba(20,20,24,0.8)" />
                <text x={x + fs * 0.4} y={y + fs * 1.15} fontSize={fs} fill="#fff" fontFamily="monospace">
                    {dragInfo.text}
                </text>
            </g>,
        );
    }
    return (
        <g className="handles-layer" data-version={props.docVersion}>
            {items}
        </g>
    );
}

/** 頂点・制御点・中点の印（vertexMode = 頂点の編集中。false なら line の端の点だけ） */
function renderVertexHandles(props: HandlesLayerProps, elementId: string, el: Element, px: number, vertexMode: boolean): JSX.Element[] {
    const r = readVertexModel(el);
    if (!r.ok) return [];
    const model = r.model;
    const sel = vertexMode ? props.vertexEdit?.selected : null;
    const hs = px * 9;
    const out: JSX.Element[] = [];
    const handles = listHandles(model);
    // 制御点と頂点を結ぶ線（下に描く）
    handles.forEach((h) => {
        h.links.forEach((l, k) => {
            out.push(<line key={`l-${h.index}-${h.role}-${k}`} x1={l.x} y1={l.y} x2={h.x} y2={h.y} stroke="#ff9800" strokeWidth={px} strokeDasharray={`${px * 3} ${px * 2}`} pointerEvents="none" />);
        });
    });
    if (vertexMode) {
        for (const m of listMidMarkers(model)) {
            out.push(
                <circle
                    key={`m-${m.edge}`}
                    cx={m.x}
                    cy={m.y}
                    r={px * 4}
                    fill="rgba(233,30,99,0.35)"
                    stroke="#e91e63"
                    strokeWidth={px}
                    pointerEvents="all"
                    style={{ cursor: "copy" }}
                    data-handle="mid"
                    data-testid="mid-marker"
                    data-edge={m.edge}
                    onPointerDown={(e) => {
                        if (e.button !== 0) return;
                        e.stopPropagation();
                        props.onMidDown(e, elementId, m.edge);
                    }}
                >
                    <title>クリック・ドラッグで頂点を足す</title>
                </circle>,
            );
        }
    }
    for (const h of handles) {
        const selected = sel && sel.index === h.index && sel.role === h.role;
        const common = {
            pointerEvents: "all" as const,
            style: { cursor: "move" },
            "data-handle": "vertex",
            "data-testid": model.shape === "line" ? "line-end" : "vertex-handle",
            "data-index": h.index,
            "data-role": h.role,
            "data-selected": selected ? "1" : undefined,
            onPointerDown: (e: ReactPointerEvent) => {
                if (e.button !== 0) return;
                e.stopPropagation();
                props.onVertexDown(e, elementId, h.index, h.role);
            },
        };
        if (h.role === "end") {
            out.push(
                <rect
                    key={`v-${h.index}`}
                    x={h.x - hs / 2}
                    y={h.y - hs / 2}
                    width={hs}
                    height={hs}
                    fill={selected ? "#e91e63" : "#fff"}
                    stroke="#e91e63"
                    strokeWidth={px * 1.5}
                    {...common}
                />,
            );
        } else {
            out.push(<circle key={`c-${h.index}-${h.role}`} cx={h.x} cy={h.y} r={hs * 0.45} fill={selected ? "#ff9800" : "#ffe082"} stroke="#ff9800" strokeWidth={px * 1.5} {...common} />);
        }
    }
    return out;
}

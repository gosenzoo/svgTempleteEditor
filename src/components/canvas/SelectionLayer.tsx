"use client";
// ============================================================
// 選択枠の重ね描き（CanvasView の overlay の中に置く。文書座標）。
// 選択中の要素の範囲（doc.getBBox。ルートの座標系）を枠で示す。主の選択は濃い色。
// 線の太さは画面で一定になるよう、倍率で割って文書の単位に直す。
// 次の段階: ここに8方向のハンドルや頂点のハンドルを足す（pointer-events を付ける）。
// ============================================================
import type { SvgDocument } from "@/src/model";
import { useCanvas } from "./CanvasView";

export interface SelectionLayerProps {
    doc: SvgDocument;
    /** 文書の版（範囲を計算し直す合図） */
    docVersion: number;
    selection: readonly string[];
}

export default function SelectionLayer({ doc, docVersion, selection }: SelectionLayerProps) {
    const { screenLengthToDoc } = useCanvas();
    const sw = screenLengthToDoc(1.5);
    const primary = selection[selection.length - 1];
    return (
        <g className="selection-layer" data-version={docVersion}>
            {selection.map((id) => {
                if (id === doc.rootId) return null;
                const r = doc.getBBox(id);
                const box = r?.box;
                if (!box) return null;
                const isPrimary = id === primary;
                return (
                    <rect
                        key={id}
                        x={box.x}
                        y={box.y}
                        width={Math.max(box.width, sw)}
                        height={Math.max(box.height, sw)}
                        fill="none"
                        stroke={isPrimary ? "#1f9bff" : "#7cc4ff"}
                        strokeWidth={sw}
                        strokeDasharray={r.exact ? undefined : `${sw * 4} ${sw * 3}`}
                        data-testid="selection-box"
                        data-eid={id}
                    >
                        {!r.exact && <title>範囲は近似です: {r.reasons.join(" / ")}</title>}
                    </rect>
                );
            })}
        </g>
    );
}

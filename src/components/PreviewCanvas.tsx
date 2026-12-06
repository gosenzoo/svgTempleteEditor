"use client";
// ============================================================
// プレビューの表示先 <svg>。engineAdapter が返した断片をそのまま入れる。
// 言語切替のアニメーションは、入れた要素そのものに掛かるので、複製せずに入れること。
// ============================================================
import { useEffect, useRef } from "react";

export interface PreviewCanvasProps {
    /** 描画結果（null なら空にする） */
    fragment: DocumentFragment | null;
    /** 表示先の viewBox */
    viewBox: string;
}

export default function PreviewCanvas({ fragment, viewBox }: PreviewCanvasProps) {
    const svgRef = useRef<SVGSVGElement>(null);
    // 入れ済みの断片。断片は入れると中身が空になるので、同じ断片で2回目の実行
    // （開発時の StrictMode による effect の二重実行など）が来ても表示を消さないようにする
    const insertedRef = useRef<DocumentFragment | null>(null);

    useEffect(() => {
        const svg = svgRef.current;
        if (!svg) return;
        if (fragment && insertedRef.current === fragment) return;
        insertedRef.current = fragment;
        // React が管理しない子要素として差し替える（エンジンの出力は DOM のまま扱う）
        if (fragment) svg.replaceChildren(fragment);
        else svg.replaceChildren();
    }, [fragment]);

    return (
        <svg
            ref={svgRef}
            id="preview"
            className="preview-svg"
            xmlns="http://www.w3.org/2000/svg"
            viewBox={viewBox}
            preserveAspectRatio="xMidYMid meet"
            data-testid="preview-svg"
        />
    );
}

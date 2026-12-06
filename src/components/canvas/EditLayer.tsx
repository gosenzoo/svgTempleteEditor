"use client";
// ============================================================
// 編集表示の層（spec.md §6.2「編集: テンプレートをそのまま表示」）。
// 文書の複製（editDisplay.buildEditDisplay。各要素に data-eid 付き）を React の管理外の子として入れる。
// 文書・非表示の要素・タブが変わるたびに作り直す（サンプル最大で数百要素なので十分速い）。
// 「重ね」の表示では invisible にして、プレビューの上で要素のクリックの当たり判定だけに使う。
// ============================================================
import { useEffect, useRef } from "react";
import type { SvgDocument } from "@/src/model";
import { buildEditDisplay, formatViewBox, watchBrokenImages, type ViewBox } from "@/src/editor";

export interface EditLayerProps {
    doc: SvgDocument;
    docVersion: number;
    hidden: ReadonlySet<string>;
    viewBox: ViewBox;
    /** 関数定義を表示するか（本体のタブでは表示しない。段階5の関数のタブで使う） */
    showFuncDefs?: boolean;
    /** 関数のタブ（段階5）: この関数定義の中身だけを表示する */
    scopeDefId?: string | null;
    /** 見えなくする（当たり判定だけ残す） */
    invisible?: boolean;
    /** 見やすさの飾り（textBox の文字・Area の色の破線の枠。段階3。editDisplay の decorate） */
    decorate?: boolean;
    /** 下絵を表示するか・不透明度（段階3。エディタ上だけ） */
    underlayVisible?: boolean;
    underlayOpacity?: number;
}

export default function EditLayer({ doc, docVersion, hidden, viewBox, showFuncDefs, scopeDefId, invisible, decorate, underlayVisible = true, underlayOpacity = 1 }: EditLayerProps) {
    const hostRef = useRef<HTMLDivElement>(null);
    const vb = formatViewBox(viewBox);

    useEffect(() => {
        const host = hostRef.current;
        if (!host) return;
        const clone = buildEditDisplay(doc, { hidden, showFuncDefs, scopeDefId, decorate, underlay: { visible: underlayVisible, opacity: underlayOpacity } });
        const svg = host.ownerDocument.importNode(clone, true) as SVGSVGElement;
        // ステージいっぱいに表示する（ステージの大きさ = viewBox の大きさ）
        svg.setAttribute("width", "100%");
        svg.setAttribute("height", "100%");
        svg.setAttribute("viewBox", vb);
        svg.setAttribute("preserveAspectRatio", "none");
        svg.removeAttribute("x");
        svg.removeAttribute("y");
        svg.setAttribute("class", "edit-svg");
        // 読み込めない画像は壊れた画像の印の代わりに破線の枠と文字にする（ページに入れる前に見張りを付ける）
        const unwatch = watchBrokenImages(svg, host.ownerDocument.baseURI);
        host.replaceChildren(svg);
        return unwatch;
    }, [doc, docVersion, hidden, showFuncDefs, scopeDefId, vb, decorate, underlayVisible, underlayOpacity]);

    return <div ref={hostRef} className={`canvas-layer edit-layer${invisible ? " invisible" : ""}`} data-testid="edit-layer" />;
}

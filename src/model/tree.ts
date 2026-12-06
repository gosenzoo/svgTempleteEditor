// 要素ツリーの表示用の情報（spec.md §6.1）。
// 表示名そのものは UI が決めるが、その元になる要約（lcdText・id・関数名・直前のコメントなど）をここで集める。

import { classifyWithParent } from "./classify";
import { ElementKind } from "./kinds";

/** 要素の要約（ツリーの名前・印の元） */
export interface ElementSummary {
    /** 要素名（接頭辞つきの修飾名） */
    tagName: string;
    kind: ElementKind;
    lcdParts?: string;
    /** id 属性 */
    idAttr?: string;
    lcdText?: string;
    funcDef?: string;
    funcCall?: string;
    genfunc?: string;
    shadowId?: string;
    /** isDraw / visible の条件を持つか（ツリーの印） */
    hasIsDraw: boolean;
    hasVisible: boolean;
    /** transform を持つか（移動・拡大縮小が近似になる可能性の印） */
    hasTransform: boolean;
    /** 直前の兄弟のコメント（空白だけを挟む場合）。テンプレートでは部品の説明に使われている */
    comment?: string;
}

/** ツリーの1ノード */
export interface TreeNode {
    /** エディタ内の ID（SVG には書き出さない） */
    id: string;
    summary: ElementSummary;
    children: TreeNode[];
}

/** 要素の要約を作る（種類は呼び出し側で判定済みのものを渡す） */
export function summarize(el: Element, kind: ElementKind): ElementSummary {
    const s: ElementSummary = {
        tagName: el.tagName,
        kind,
        hasIsDraw: el.hasAttribute("isDraw"),
        hasVisible: el.hasAttribute("visible"),
        hasTransform: el.hasAttribute("transform"),
    };
    // 属性があるときだけ要約に入れる
    const pick = (key: "lcdParts" | "idAttr" | "lcdText" | "funcDef" | "funcCall" | "genfunc" | "shadowId", attr: string) => {
        const v = el.getAttribute(attr);
        if (v !== null) s[key] = v;
    };
    pick("lcdParts", "lcdParts");
    pick("idAttr", "id");
    pick("lcdText", "lcdText");
    pick("funcDef", "lcd-funcDef");
    pick("funcCall", "lcd-funcCall");
    pick("genfunc", "genfunc");
    pick("shadowId", "shadowId");
    // 直前のコメントを探す（空白テキストは飛ばす）
    let p = el.previousSibling;
    while (p && p.nodeType === 3 && /^\s*$/.test((p as Text).data)) p = p.previousSibling;
    if (p && p.nodeType === 8) s.comment = (p as Comment).data.trim();
    return s;
}

/** 要約から表示名の候補を作る（UI が独自に決めてもよい） */
export function suggestLabel(s: ElementSummary): string {
    if (s.kind === "funcDef" && s.funcDef) return `関数 ${s.funcDef}`;
    if (s.kind === "funcCall" && s.funcCall) return `→ ${s.funcCall}`;
    if (s.lcdText) return s.lcdText;
    if (s.genfunc) return `${s.genfunc}`;
    if (s.shadowId) return `影 ${s.shadowId}`;
    if (s.idAttr) return `#${s.idAttr}`;
    if (s.comment) return s.comment;
    return s.tagName;
}

/**
 * ルートからツリーを作る。
 * @param idOf 要素の ID を返す関数（文書モデルが割り当てる）
 */
export function buildTree(root: Element, idOf: (el: Element) => string): TreeNode {
    const walk = (el: Element, parentKind: ElementKind | null): TreeNode => {
        const kind = classifyWithParent(el, parentKind);
        return {
            id: idOf(el),
            summary: summarize(el, kind),
            children: Array.from(el.children).map((c) => walk(c, kind)),
        };
    };
    return walk(root, null);
}

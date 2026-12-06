// 要素の種類の判定（spec.md §4、docs/survey/A-drawer-core.md §2.3・§3.1）。
// 判定は要素自身と祖先だけで決まる（属性を書き換えたら判定し直せばよい）。

import { CONTAINER_KINDS, ElementKind, LCD_PARTS_TO_KIND } from "./kinds";

/** 要素の種類を判定する（祖先を辿るので、ツリー全体を判定するときは classifyWithParent を使う） */
export function classify(el: Element): ElementKind {
    const doc = el.ownerDocument;
    if (doc && el === doc.documentElement) return "root";
    const parent = el.parentElement;
    return classifyWithParent(el, parent ? classify(parent) : null);
}

/**
 * 親の種類が分かっているときの判定（ツリーを上から順に判定する場合に速い）。
 * @param parentKind 親要素の種類。親が無い（ルートか、文書から外れた要素）なら null
 */
export function classifyWithParent(el: Element, parentKind: ElementKind | null): ElementKind {
    const doc = el.ownerDocument;
    if (doc && el === doc.documentElement) return "root";
    const parent = el.parentElement;
    const tag = el.localName;

    // defs の直下は定義（グラデーション・フィルターなど）
    if (parentKind === "defs") return "defsItem";
    // 親の一部として扱う場所の中（static の中身、定義の中身、下絵の中身など）
    if (parentKind !== null && isPartOfParent(parentKind)) return "inner";
    if (tag === "defs") return "defs";

    // 関数定義は「ルート直下の lcd-funcDef を持つ g」だけ（Drawer.js:66-95）
    if (el.hasAttribute("lcd-funcDef") && tag === "g" && parent && doc && parent === doc.documentElement) {
        return "funcDef";
    }

    // 関数呼び出しは任意の要素・任意の深さで有効（Drawer.js:119-122）
    if (el.hasAttribute("lcd-funcCall")) return "funcCall";

    const parts = el.getAttribute("lcdParts");
    if (parts !== null) {
        if (parts === "static") return tag === "image" ? "image" : "static";
        const k = LCD_PARTS_TO_KIND[parts];
        if (k) return k;
        // 未知の lcdParts の値はエンジンが描かない（Drawer.js:513-514）
        return parentKind !== null && CONTAINER_KINDS.has(parentKind) ? "underlay" : "inner";
    }

    // 入れ子の <svg> はエンジンが GroupObj として扱う（Drawer.js:397）
    if (tag === "svg" && parentKind !== null && CONTAINER_KINDS.has(parentKind)) return "group";

    // lcdParts なし: 入れ物の直下なら下絵（描画されない）、それ以外は親の一部
    if (parentKind !== null && CONTAINER_KINDS.has(parentKind)) return "underlay";
    return "inner";
}

/** その種類の子孫が丸ごと「親の一部」になるか（static の中身、defs の定義の中身、下絵の中身など） */
function isPartOfParent(parentKind: ElementKind): boolean {
    return (
        parentKind === "static" ||
        parentKind === "image" ||
        parentKind === "defsItem" ||
        parentKind === "inner" ||
        parentKind === "underlay" ||
        parentKind === "mulShadow"
    );
}

/** 祖先に arrange / slot があるか（text・generate がその中では描かれない判定などに使う） */
export function isInsideArrangeOrSlot(el: Element): boolean {
    for (let p = el.parentElement; p; p = p.parentElement) {
        const parts = p.getAttribute("lcdParts");
        if (parts === "arrange" || parts === "slot") return true;
    }
    return false;
}

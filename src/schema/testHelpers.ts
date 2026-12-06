// ============================================================
// 試験専用の補助: SVG の DOM を歩いて、各要素の種類と文脈（親・祖先）を求める。
// 種類の判定の本体は src/model/ が持つ（ここは定義表の試験のための最小限の写し。
// 規則は src/model/kinds.ts のコメントと同じ: 入れ物の直下の lcdParts なしは underlay、それ以外の中は inner）。
// ============================================================
import { LCD_PARTS_TO_KIND } from "./kinds";
import type { KindId } from "./types";

/** 子を種類ごとに解釈する入れ物の種類 */
const CONTAINERS: ReadonlySet<KindId> = new Set<KindId>(["root", "group", "arrange", "slot", "funcDef", "text"]);

/** 要素の種類を判定する（試験用） */
export function classifyForTest(el: Element, parentKind: KindId | null): KindId {
    const tag = el.localName;
    if (parentKind === null) return "root";
    if (parentKind === "defs") return "defsItem";
    if (!CONTAINERS.has(parentKind)) return "inner";
    if (el.hasAttribute("lcd-funcDef")) return "funcDef";
    if (el.hasAttribute("lcd-funcCall")) return "funcCall";
    if (tag === "defs") return "defs";
    const parts = el.getAttribute("lcdParts");
    if (parts && LCD_PARTS_TO_KIND[parts]) {
        const kind = LCD_PARTS_TO_KIND[parts];
        return kind === "static" && tag === "image" ? "image" : kind;
    }
    if (tag === "svg") return "group"; // 入れ子の svg は group として扱われる（A §2.3）
    return "underlay";
}

/** 歩いた要素の情報 */
export interface WalkedElement {
    el: Element;
    kind: KindId;
    parentKind: KindId | null;
    /** 祖先の種類（近い順） */
    ancestorKinds: KindId[];
}

/** ルートから全要素を歩く（試験用） */
export function walkSvg(root: Element): WalkedElement[] {
    const out: WalkedElement[] = [];
    const visit = (el: Element, parentKind: KindId | null, ancestors: KindId[]) => {
        const kind = classifyForTest(el, parentKind);
        out.push({ el, kind, parentKind, ancestorKinds: ancestors });
        for (const child of Array.from(el.children)) visit(child, kind, [kind, ...ancestors]);
    };
    visit(root, null, []);
    return out;
}

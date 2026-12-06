// ============================================================
// 要素ツリー（spec.md §6.1）の表示と操作の判定。React に依存しない純粋な関数（単体試験の対象）。
// - ツリーを開閉の状態に合わせて1列に並べる（表示・Shift での範囲選択・ドラッグ&ドロップの位置に使う）
// - 種類のアイコン（文字の印）・表示名・条件の印
// - 追加先（選択中の要素の中か、その後ろか）と、追加できる種類
// - ドラッグ&ドロップの落とし先の判定（置けない場所は不可、描かれない場所は警告つき）
// ============================================================
import { getAllowedChildKinds, getKindInfo, getPlacement, type KindId, type Placement } from "@/src/schema";
import { suggestLabel, type SvgDocument, type TreeNode } from "@/src/model";
import type { CanvasTab } from "./tabs";

/** 1列に並べたツリーの1行 */
export interface FlatRow {
    node: TreeNode;
    depth: number;
    /** 子要素があるか */
    hasChildren: boolean;
    /** 開いているか */
    expanded: boolean;
    /** 親の ID（ルートは null） */
    parentId: string | null;
}

/**
 * ツリーを表示順の1列にする。閉じた要素の子孫は含めない。
 * @param collapsed 閉じている要素の ID
 */
export function flattenTree(root: TreeNode, collapsed: ReadonlySet<string>): FlatRow[] {
    const rows: FlatRow[] = [];
    const walk = (node: TreeNode, depth: number, parentId: string | null) => {
        const expanded = !collapsed.has(node.id);
        rows.push({ node, depth, hasChildren: node.children.length > 0, expanded, parentId });
        if (expanded) for (const c of node.children) walk(c, depth + 1, node.id);
    };
    walk(root, 0, null);
    return rows;
}

/**
 * タブに合わせたツリー（段階5）。
 * - 本体のタブ: ルートの子から関数定義（svg 直下の lcd-funcDef）を除いたもの
 * - 関数のタブ: その関数定義を根にしたもの（定義が見つからなければルートのまま）
 */
export function scopeTreeForTab(root: TreeNode, tab: CanvasTab): TreeNode {
    if (tab.kind === "func") return root.children.find((c) => c.id === tab.defId) ?? root;
    const children = root.children.filter((c) => c.summary.kind !== "funcDef");
    return children.length === root.children.length ? root : { ...root, children };
}

/** ツリーの全ノードを ID で引ける表にする */
export function indexTree(root: TreeNode): Map<string, { node: TreeNode; parentId: string | null; index: number }> {
    const map = new Map<string, { node: TreeNode; parentId: string | null; index: number }>();
    const walk = (node: TreeNode, parentId: string | null, index: number) => {
        map.set(node.id, { node, parentId, index });
        node.children.forEach((c, i) => walk(c, node.id, i));
    };
    walk(root, null, 0);
    return map;
}

/** 種類のアイコン（短い文字の印。CSS で色分けする） */
export const KIND_ICONS: Readonly<Record<KindId, string>> = {
    root: "SVG",
    static: "図",
    image: "画",
    textBox: "T",
    text: "TT",
    textArea: "▭",
    textLine: "─",
    numbering: "№",
    group: "G",
    groupArea: "▭",
    arrange: "≡",
    arrangeArea: "▭",
    slot: "⋮",
    slotArea: "▭",
    generate: "⚙",
    funcCall: "ƒ→",
    funcDef: "ƒ",
    funcArea: "▭",
    mulShadow: "影",
    defs: "D",
    defsItem: "◆",
    underlay: "下",
    inner: "·",
};

/** ツリーに出す表示名（要約から。長い文字は切り詰める） */
export function treeLabel(node: TreeNode, max = 40): string {
    const s = node.summary;
    let label = suggestLabel(s);
    // 要素名だけになるときは種類の表示名を添える
    if (label === s.tagName && s.kind !== "inner" && s.kind !== "underlay" && s.kind !== "defsItem") {
        label = `${getKindInfo(s.kind).label}`;
    }
    label = label.replace(/\s+/g, " ").trim();
    return label.length > max ? label.slice(0, max - 1) + "…" : label;
}

/** 条件の印（isDraw / visible / lcd-arg の有無） */
export interface ConditionMarks {
    isDraw: boolean;
    visible: boolean;
    arg: boolean;
}

/** 要素の条件の印を求める（lcd-arg は要約に無いので要素から読む） */
export function conditionMarks(doc: SvgDocument, node: TreeNode): ConditionMarks {
    return {
        isDraw: node.summary.hasIsDraw,
        visible: node.summary.hasVisible,
        arg: doc.getAttribute(node.id, "lcd-arg") !== null,
    };
}

/** 子を持てる（追加先にできる）種類か。置き場所の規則で置ける子が1つでもあるもの */
export function canHaveChildren(kind: KindId): boolean {
    return getAllowedChildKinds(kind).length > 0 && kind !== "inner" && kind !== "static" && kind !== "image" && kind !== "underlay";
}

/** 追加先（新しい要素を入れる親と位置） */
export interface AddTarget {
    parentId: string;
    parentKind: KindId;
    /** この要素の直後に入れる（null なら親の末尾） */
    afterId: string | null;
    /** 親より上に arrange / slot があるか（親自身は含まない。getAllowedChildKinds の insideContainer） */
    insideContainer: boolean;
}

/**
 * 選択中の要素から追加先を決める。
 * 選択中の要素が子を持てる種類（group・arrange など）ならその末尾、そうでなければその直後（同じ親）。
 * 何も選ばれていなければルートの末尾。
 */
export function resolveAddTarget(doc: SvgDocument, selectedId: string | null, defaultParentId?: string | null): AddTarget {
    // 何も選ばれていないときの追加先（段階5: 関数のタブではその関数定義の末尾）
    const rootTarget = (): AddTarget => {
        if (defaultParentId && defaultParentId !== doc.rootId && doc.getElement(defaultParentId)) {
            return { parentId: defaultParentId, parentKind: doc.kindOf(defaultParentId)!, afterId: null, insideContainer: doc.isInsideContainer(defaultParentId) };
        }
        return { parentId: doc.rootId, parentKind: "root", afterId: null, insideContainer: false };
    };
    if (!selectedId || !doc.getElement(selectedId)) return rootTarget();
    const kind = doc.kindOf(selectedId)!;
    if (kind === "root" || canHaveChildren(kind)) {
        return { parentId: selectedId, parentKind: kind, afterId: null, insideContainer: doc.isInsideContainer(selectedId) };
    }
    const parentId = doc.parentId(selectedId);
    if (!parentId) return rootTarget();
    return {
        parentId,
        parentKind: doc.kindOf(parentId)!,
        afterId: selectedId,
        insideContainer: doc.isInsideContainer(parentId),
    };
}

/** 追加できる種類（置き場所の規則の「追加で選べる子」。描かれない場所の種類は出さない） */
export function addableKinds(target: AddTarget): KindId[] {
    return getAllowedChildKinds(target.parentKind, { insideContainer: target.insideContainer });
}

/** ドラッグ&ドロップの落とし方 */
export type DropMode = "before" | "after" | "inside";

/**
 * 行の中のポインターの位置（0〜1。上端が 0）から落とし方を決める。
 * 上の 1/4 は前、下の 1/4 は後ろ、真ん中は中（子を持てない要素なら近い方の前後）。
 */
export function dropModeAt(ratio: number, canContain: boolean): DropMode {
    if (canContain) {
        if (ratio < 0.25) return "before";
        if (ratio > 0.75) return "after";
        return "inside";
    }
    return ratio < 0.5 ? "before" : "after";
}

/** 落とし先の判定の結果 */
export interface DropCheck {
    /** 移動できるか（置き場所が no、自分の中、ルートの前後は不可） */
    allowed: boolean;
    /** 置き場所の判定（warn なら警告つきで移動する） */
    placement: Placement;
    /** doc.move に渡す位置 */
    position: { parentId: string; index?: number } | { beforeId: string } | { afterId: string } | null;
}

/**
 * 要素 dragId を、要素 targetId の mode の位置へ動かせるか。
 * 置けない場所（no）は不可、描かれない場所（warn）は可（警告を出す）。
 */
export function checkDrop(doc: SvgDocument, dragId: string, targetId: string, mode: DropMode): DropCheck {
    const deny = (reason: string): DropCheck => ({ allowed: false, placement: { level: "no", reason }, position: null });
    const dragEl = doc.getElement(dragId);
    const targetEl = doc.getElement(targetId);
    if (!dragEl || !targetEl) return deny("要素が見つかりません");
    if (dragId === doc.rootId) return deny("ルートは動かせません");
    if (dragEl === targetEl || dragEl.contains(targetEl)) return deny("要素を自分の中へは動かせません");
    const newParentId = mode === "inside" ? targetId : doc.parentId(targetId);
    if (!newParentId) return deny("ルートの前後には置けません");
    const parentKind = doc.kindOf(newParentId)!;
    const childKind = doc.kindOf(dragId)!;
    // 親より上に arrange / slot があるか（親が arrange / slot の中の group など）
    const insideContainer = doc.isInsideContainer(newParentId);
    const placement = getPlacement(parentKind, movedKind(childKind, parentKind), { insideContainer });
    if (placement.level === "no") return { allowed: false, placement, position: null };
    const position = mode === "inside" ? { parentId: targetId } : mode === "before" ? { beforeId: targetId } : { afterId: targetId };
    return { allowed: true, placement, position };
}

/**
 * 動かした後の種類。lcdParts の無い要素は、入れ物の直下なら下絵（underlay）、それ以外の中なら内側（inner）になる。
 * （classify の規則 9 と同じ考え方。ほかの種類は置き場所によらない）
 */
function movedKind(kind: KindId, newParentKind: KindId): KindId {
    if (kind !== "underlay" && kind !== "inner") return kind;
    const containers: KindId[] = ["root", "group", "arrange", "slot", "funcDef", "text"];
    if (newParentKind === "defs") return "defsItem";
    return containers.includes(newParentKind) ? "underlay" : "inner";
}

/**
 * Shift での範囲選択: 表示中の行の並びで、anchor から target までの ID。
 * anchor が表示されていなければ target だけ。
 */
export function rangeSelect(rows: readonly FlatRow[], anchorId: string | null, targetId: string): string[] {
    const ids = rows.map((r) => r.node.id);
    const b = ids.indexOf(targetId);
    const a = anchorId ? ids.indexOf(anchorId) : -1;
    if (a < 0 || b < 0) return [targetId];
    const [from, to] = a <= b ? [a, b] : [b, a];
    return ids.slice(from, to + 1);
}

/** 要素の兄弟の中の番号と兄弟の数（上下ボタンの可否に使う） */
export function siblingPosition(doc: SvgDocument, id: string): { index: number; count: number } | null {
    const p = doc.parentId(id);
    if (!p) return null;
    const sibs = doc.childIds(p);
    return { index: sibs.indexOf(id), count: sibs.length };
}

/**
 * ひな形の XML に、追加先の位置へ置くための調整を加える（今は位置を変えずにそのまま返す）。
 * 次の段階で「表示中の範囲の中央に置く」などを足すための入口。
 */
export function prepareTemplateXml(kind: KindId): string {
    return getKindInfo(kind).template;
}

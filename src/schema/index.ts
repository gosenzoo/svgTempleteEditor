// ============================================================
// パラメータ定義表の入口。定義データと参照用の関数を公開する。
// 入力欄（段階2）・確認（段階4）・マニュアル生成（scripts/generateManual.mjs）がここを使う。
// React / Next.js に依存しない（spec.md §2 移植性の決まり 3）。
// ============================================================
import { COMMON_ATTRS } from "./attrs/common";
import { CONTAINER_ATTRS } from "./attrs/containers";
import { GLOBAL_DEAD_ATTRS, MISC_ATTRS } from "./attrs/misc";
import { STANDARD_PASSTHROUGH_ATTRS, SVG_ATTRS } from "./attrs/svg";
import { TEXT_ATTRS } from "./attrs/text";
import { STYLE_KEY_DEFS } from "./dataStyle";
import { CATEGORY_INFO } from "./formats";
import { GENFUNC_DEFS } from "./genfunc";
import type { AttrContext, AttrDef, AttrStatus, GenfuncDef, JsonKeyDef, KindId } from "./types";

export * from "./types";
export { KIND_IDS, KIND_INFO, LCD_PARTS_TO_KIND, LCD_PARTS_TYPOS, getKindInfo } from "./kinds";
export {
    PLACEMENT_RULES,
    ROOT_ONLY_KINDS,
    getAllowedChildKinds,
    getPlacement,
    getPlacementRule,
    getRequiredChildren,
} from "./placement";
export { CATEGORY_INFO, EXPRESSION_GRAMMAR_MD, VALUE_FORMAT_INFO } from "./formats";
export { ENGINE_NOTES } from "./notes";
export { STANDARD_PASSTHROUGH_ATTRS, SHAPE_TAGS } from "./attrs/svg";
export { styleKeyToCss } from "./dataStyle";
// マニュアルの見出しのアンカー（段階7。入力欄のヒントからマニュアルの種類の節へ飛ぶリンクに使う）
export { MANUAL_PAGE_PATH, createSlugger, githubSlug, headingPlainText, kindHeading, manualKindAnchor, manualKindHref } from "./manualSlug";

/** 種類に結び付いた属性定義のすべて（効かない属性・エディタ専用を含む。GLOBAL_DEAD_ATTRS は含まない） */
export const ALL_ATTR_DEFS: readonly AttrDef[] = [
    ...COMMON_ATTRS,
    ...CONTAINER_ATTRS,
    ...TEXT_ATTRS,
    ...MISC_ATTRS,
    ...SVG_ATTRS,
];

/** 種類によらず読まれない属性（表記ゆれなど） */
export { GLOBAL_DEAD_ATTRS };

// 分類の並び順（入力欄・マニュアルの表示順）
const CATEGORY_ORDER = new Map(CATEGORY_INFO.map((c, i) => [c.id, i]));
// 同じ名前の定義が複数当てはまったときの優先順（文脈が足りないとき。有効なものを優先する）
const STATUS_PRIORITY: Record<AttrStatus, number> = { active: 0, editorOnly: 1, dead: 2 };

/**
 * 定義が種類と文脈に当てはまるか。
 * 文脈に無い情報（要素名・親・祖先）の条件は満たしているものとみなす。
 * 親が funcDef のとき・祖先に funcDef があるときは、呼び出した場所が分からないので親・祖先の条件で絞らない。
 */
export function matchesContext(def: AttrDef, kind: KindId, ctx: AttrContext = {}): boolean {
    if (!def.kinds.includes(kind)) return false;
    if (def.tagNames && ctx.tagName !== undefined && !def.tagNames.includes(ctx.tagName)) return false;

    // 親の条件
    const parent = ctx.parentKind;
    if (parent !== undefined && parent !== "funcDef") {
        if (def.parentKinds && (parent === null || !def.parentKinds.includes(parent))) return false;
        if (def.notParentKinds && parent !== null && def.notParentKinds.includes(parent)) return false;
    }

    // 祖先の条件（funcDef より外は分からない）
    if (ctx.ancestorKinds) {
        const cut = ctx.ancestorKinds.indexOf("funcDef");
        const known = cut >= 0 ? ctx.ancestorKinds.slice(0, cut) : ctx.ancestorKinds;
        const complete = cut < 0;
        if (def.ancestorKinds && complete && !known.some((k) => def.ancestorKinds!.includes(k))) return false;
        if (def.notAncestorKinds && known.some((k) => def.notAncestorKinds!.includes(k))) return false;
    }
    return true;
}

/** 種類と文脈に当てはまる定義を、重複を除かずに返す（試験用） */
export function matchAttrDefsRaw(kind: KindId, ctx: AttrContext = {}): AttrDef[] {
    return ALL_ATTR_DEFS.filter((d) => matchesContext(d, kind, ctx));
}

/**
 * 種類と文脈に当てはまる属性定義の一覧（分類の順）。
 * 同じ名前が複数当てはまる場合（文脈が足りないとき）は、有効なものを1つだけ返す。
 * @param options.includeDead false にすると効かない属性を除く（既定は含める。入力欄で警告つきで出すため）
 */
export function getAttrDefs(kind: KindId, ctx: AttrContext = {}, options: { includeDead?: boolean } = {}): AttrDef[] {
    const includeDead = options.includeDead ?? true;
    const byName = new Map<string, AttrDef>();
    for (const def of matchAttrDefsRaw(kind, ctx)) {
        if (!includeDead && def.status === "dead") continue;
        const prev = byName.get(def.name);
        if (!prev || STATUS_PRIORITY[def.status] < STATUS_PRIORITY[prev.status]) byName.set(def.name, def);
    }
    const list = [...byName.values()];
    // 分類の順に並べる（同じ分類の中は定義の順のまま）
    const index = new Map(ALL_ATTR_DEFS.map((d, i) => [d, i]));
    return list.sort(
        (a, b) => CATEGORY_ORDER.get(a.category)! - CATEGORY_ORDER.get(b.category)! || index.get(a)! - index.get(b)!,
    );
}

/** 種類と文脈で、名前の属性定義を1つ返す（無ければ undefined。種類によらない効かない属性は findDeadAttr で引く） */
export function getAttrDef(kind: KindId, name: string, ctx: AttrContext = {}): AttrDef | undefined {
    return getAttrDefs(kind, ctx).find((d) => d.name === name);
}

/** 種類に結び付いた定義をすべて返す（文脈で絞らない。同じ名前の条件違いもすべて。マニュアル用） */
export function getAllAttrDefsForKind(kind: KindId): AttrDef[] {
    const index = new Map(ALL_ATTR_DEFS.map((d, i) => [d, i]));
    return ALL_ATTR_DEFS.filter((d) => d.kinds.includes(kind)).sort(
        (a, b) => CATEGORY_ORDER.get(a.category)! - CATEGORY_ORDER.get(b.category)! || index.get(a)! - index.get(b)!,
    );
}

/**
 * 効かない属性（status = dead）の定義を名前で探す。
 * 種類によらないもの（argDirection・data-textHeightRatio など）と、種類ごとのもの（textBox の shadowId など）の両方。
 * @param kind 指定すると、その種類（と文脈）に当てはまるものだけ返す
 */
export function findDeadAttr(name: string, kind?: KindId, ctx: AttrContext = {}): AttrDef[] {
    const global = GLOBAL_DEAD_ATTRS.filter((d) => d.name === name);
    const perKind = ALL_ATTR_DEFS.filter(
        (d) => d.status === "dead" && d.name === name && (kind === undefined || matchesContext(d, kind, ctx)),
    );
    return [...global, ...perKind];
}

/** 標準SVGとして素通しする属性か（定義表に個別の定義が無くても保持され、未知の属性としては扱わない） */
export function isStandardPassthrough(name: string): boolean {
    return STANDARD_PASSTHROUGH_ATTRS.has(name) || name.startsWith("xmlns:") || name.startsWith("aria-");
}

/** 属性の分類の結果 */
export type AttrClass =
    | { class: "defined"; def: AttrDef } // 定義表にある（有効・エディタ専用）
    | { class: "dead"; def: AttrDef } // 効かない属性として登録済み
    | { class: "standard" } // 標準SVGとして素通し
    | { class: "unknown" }; // どれでもない（確認で「未知の属性」）

/** 要素の属性を、定義表にある / 効かない / 標準SVG / 未知 に分類する */
export function classifyAttr(kind: KindId, name: string, ctx: AttrContext = {}): AttrClass {
    const def = getAttrDef(kind, name, ctx);
    if (def) return def.status === "dead" ? { class: "dead", def } : { class: "defined", def };
    // 種類ごとの効かない属性は getAttrDef で引けるので、ここでは種類によらないものだけを見る
    const dead = GLOBAL_DEAD_ATTRS.find((d) => d.name === name);
    if (dead) return { class: "dead", def: dead };
    if (isStandardPassthrough(name)) return { class: "standard" };
    return { class: "unknown" };
}

/** genfunc（生成関数）の定義の一覧 */
export function getGenfuncDefs(): readonly GenfuncDef[] {
    return GENFUNC_DEFS;
}

/** genfunc の名前で定義を返す */
export function getGenfuncDef(name: string): GenfuncDef | undefined {
    return GENFUNC_DEFS.find((g) => g.name === name);
}

/** data-style のキーの定義の一覧 */
export function getStyleKeyDefs(): readonly JsonKeyDef[] {
    return STYLE_KEY_DEFS;
}

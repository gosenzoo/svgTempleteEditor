// ============================================================
// 置き場所の規則（親の種類ごとに置ける子の種類・必須の子要素・svg 直下のみ など）。
// 根拠: A §2.3・§2.4・§3.1、B §1.4・§3.4・§3.5、C §3.1・§5.1、D §1.1・§2.2
// ============================================================
import type { KindId, Placement, PlacementRule, RequiredChildRule } from "./types";

/** svg 直下・group の中に置いて描かれる種類 */
const DRAWABLE: readonly KindId[] = [
    "static",
    "image",
    "textBox",
    "text",
    "numbering",
    "group",
    "arrange",
    "slot",
    "generate",
    "funcCall",
    "mulShadow",
];

/** arrange・slot の直下で生成される種類（B §1.4。funcCall は展開後の中身次第。mulShadow は影の定義として集められる） */
const CONTAINER_CHILDREN: readonly KindId[] = [
    "arrange",
    "slot",
    "textBox",
    "numbering",
    "static",
    "image",
    "group",
    "funcCall",
    "mulShadow",
];

/** 子を持たない（中身を読まない）種類 */
const LEAF_KINDS: readonly KindId[] = [
    "textBox",
    "numbering",
    "groupArea",
    "arrangeArea",
    "slotArea",
    "funcArea",
    "textArea",
    "textLine",
    "funcCall",
    "mulShadow",
    "generate",
];

const notDrawnInContainer = (kind: KindId) => ({
    kind,
    reason: `${kind} は arrange・slot の中では作られない（描かれない）`,
});
const notDrawnUnderlay = { kind: "underlay" as KindId, reason: "lcdParts のない要素は描かれない（下絵は svg 直下に置く）" };

/** 親の種類ごとの規則 */
export const PLACEMENT_RULES: readonly PlacementRule[] = [
    {
        parent: "root",
        allowed: [...DRAWABLE, "funcDef", "defs", "underlay"],
        ignored: [],
        required: [],
        note: "直下の要素を順に描く。defs は最初の1つだけが読まれる。",
    },
    {
        parent: "group",
        allowed: [...DRAWABLE, "groupArea"],
        ignored: [notDrawnUnderlay],
        required: [
            {
                kind: "groupArea",
                severity: "warning",
                whenParentKinds: ["arrange", "slot"],
                message:
                    "arrange・slot の中の group に groupArea が無いと大きさ 0 になる（arrange では整列されず、slot では描かれない）",
                multiple: "first",
            },
        ],
        note: "group が arrange・slot の中にあるときは、text・generate は描かれない（arrange の中と同じ規則で子を作るため）。",
    },
    {
        parent: "arrange",
        allowed: [...CONTAINER_CHILDREN, "arrangeArea"],
        ignored: [notDrawnInContainer("text"), notDrawnInContainer("generate"), notDrawnUnderlay],
        required: [
            {
                kind: "arrangeArea",
                severity: "error",
                message: "arrangeArea が無いと範囲が 0 になり、中身が描かれない",
                multiple: "first",
            },
        ],
    },
    {
        parent: "slot",
        allowed: [...CONTAINER_CHILDREN.filter((k) => k !== "static" && k !== "image"), "slotArea"],
        ignored: [
            notDrawnInContainer("text"),
            notDrawnInContainer("generate"),
            { kind: "static", reason: "static は大きさ 0 なので slot の直下では描かれない（groupArea 付きの group で包む）" },
            { kind: "image", reason: "固定画像は大きさ 0 なので slot の直下では描かれない（groupArea 付きの group で包む）" },
            notDrawnUnderlay,
        ],
        required: [
            {
                kind: "slotArea",
                severity: "error",
                message: "slotArea が無いと範囲が 0 になり、スロットの位置が決まらない",
                multiple: "first",
            },
        ],
        note: "子には slotPoint が必要（無い子は作られない）。",
    },
    {
        parent: "text",
        allowed: ["textArea", "textLine"],
        ignored: [],
        required: [
            { kind: "textArea", severity: "error", message: "textArea が無いと範囲が 0 になり、何も描かれない", multiple: "last" },
            { kind: "textLine", severity: "error", message: "textLine が無いと行の高さが 0 になり、何も描かれない", multiple: "last" },
        ],
    },
    {
        parent: "funcDef",
        allowed: [...DRAWABLE, "funcArea"],
        ignored: [notDrawnUnderlay],
        required: [
            {
                kind: "funcArea",
                severity: "error",
                message: "funcArea が無い関数定義は登録されず、呼び出しが展開されない",
                multiple: "last",
            },
        ],
        note: "中身（funcArea 以外の直下の子）は、呼び出した場所に展開される。中身の置き場所の規則は呼び出した場所で決まる。",
    },
    { parent: "defs", allowed: ["defsItem"], ignored: [], required: [] },
    { parent: "static", allowed: ["inner"], ignored: [], required: [], note: "中身はそのまま出力される。" },
    { parent: "image", allowed: ["inner"], ignored: [], required: [] },
    { parent: "defsItem", allowed: ["inner"], ignored: [], required: [] },
    { parent: "underlay", allowed: ["inner"], ignored: [], required: [], note: "下絵の中身も描かれない。" },
    { parent: "inner", allowed: ["inner"], ignored: [], required: [] },
    ...LEAF_KINDS.map(
        (parent): PlacementRule => ({
            parent,
            allowed: [],
            ignored: [{ kind: "inner", reason: `${parent} の中身はエンジンに読まれない（保存では保たれる）` }],
            required: [],
        }),
    ),
];

const RULE_MAP: ReadonlyMap<KindId, PlacementRule> = new Map(PLACEMENT_RULES.map((r) => [r.parent, r]));

/** 親の種類の規則を返す */
export function getPlacementRule(parentKind: KindId): PlacementRule {
    const rule = RULE_MAP.get(parentKind);
    if (!rule) throw new Error(`置き場所の規則がない種類: ${parentKind}`);
    return rule;
}

/**
 * 親の種類の直下に置ける（エディタの「追加」で選べる）子の種類。
 * @param insideContainer 親より上に arrange・slot があるか（group の中の text・generate を除くため）
 */
export function getAllowedChildKinds(parentKind: KindId, options: { insideContainer?: boolean } = {}): KindId[] {
    const allowed = getPlacementRule(parentKind).allowed;
    if (parentKind === "group" && options.insideContainer) {
        return allowed.filter((k) => k !== "text" && k !== "generate");
    }
    return [...allowed];
}

/** 親の種類に必須の子要素の規則（whenParentKinds は親の親で絞る。grandParentKind が未指定なら条件付きのものも返す） */
export function getRequiredChildren(parentKind: KindId, grandParentKind?: KindId | null): RequiredChildRule[] {
    return getPlacementRule(parentKind).required.filter(
        (r) => !r.whenParentKinds || grandParentKind === undefined || (grandParentKind !== null && r.whenParentKinds.includes(grandParentKind)),
    );
}

/** svg 直下にだけ置ける種類 */
export const ROOT_ONLY_KINDS: readonly KindId[] = ["funcDef", "defs"];

/**
 * 親の種類 parent の直下に、種類 child を置けるか（src/model/kinds.ts の canPlace と同じ形の結果）。
 * - no: 構造として壊れる（UI は追加を許さない）
 * - warn: 置けるがエンジンが描かない・無視する（UI は警告を出す）
 * @param insideContainer 親より上に arrange・slot があるか
 */
export function getPlacement(parent: KindId, child: KindId, options: { insideContainer?: boolean } = {}): Placement {
    // 決まった場所にしか置けないもの（壊れる）
    if (child === "root") return { level: "no", reason: "ルート要素は追加できない" };
    if (ROOT_ONLY_KINDS.includes(child) && parent !== "root") {
        return { level: "no", reason: `${child === "funcDef" ? "関数定義" : "defs"} は svg 直下にだけ置ける` };
    }
    if (child === "defsItem" && parent !== "defs") return { level: "no", reason: "defs の項目は defs の直下にだけ置ける" };
    if (parent === "defs" && child !== "defsItem") return { level: "no", reason: "defs の直下には定義（グラデーションなど）だけを置く" };

    const rule = getPlacementRule(parent);
    if (rule.allowed.includes(child)) {
        if (parent === "group" && options.insideContainer && (child === "text" || child === "generate")) {
            return { level: "warn", reason: `${child} は arrange・slot の中（その中の group を含む）では描かれない` };
        }
        return { level: "ok" };
    }
    const ignored = rule.ignored.find((i) => i.kind === child);
    if (ignored) return { level: "warn", reason: ignored.reason };

    // 範囲（Area）を対応する親の外に置いた
    const areaParent: Partial<Record<KindId, KindId>> = {
        groupArea: "group",
        arrangeArea: "arrange",
        slotArea: "slot",
        funcArea: "funcDef",
        textArea: "text",
        textLine: "text",
    };
    const expected = areaParent[child];
    if (expected) return { level: "warn", reason: `${child} は ${expected} の直下でだけ使われる` };
    if (rule.allowed.length === 0) return { level: "warn", reason: `${parent} の中の要素はエンジンに読まれない` };
    return { level: "warn", reason: `${child} は ${parent} の直下では描かれない` };
}

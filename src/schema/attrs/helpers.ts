// ============================================================
// 属性定義を書くための補助（種類の組と、定義を短く書くための関数）。
// ============================================================
import type { AttrDef, EnumOption, KindId, ValueType } from "../types";

/** LcdPartsObj を基底に持つ（isDraw・visible・アニメーションが効く）種類 */
export const OBJ_KINDS: readonly KindId[] = [
    "static",
    "image",
    "textBox",
    "text",
    "numbering",
    "group",
    "arrange",
    "slot",
    "generate",
];

/** 上の種類＋関数呼び出し（呼び出し側の属性は展開した中身にコピーされるので、同じ属性が書ける） */
export const OBJ_CALL_KINDS: readonly KindId[] = [...OBJ_KINDS, "funcCall"];

/** arrange / slot の直下で生成される種類（B §1.4）＋関数呼び出し */
export const CONTAINER_CHILD_KINDS: readonly KindId[] = [
    "arrange",
    "slot",
    "textBox",
    "numbering",
    "static",
    "image",
    "group",
    "funcCall",
];

/** filter の分割描画をする g 系（GObj） */
export const GOBJ_KINDS: readonly KindId[] = ["group", "arrange", "slot"];

/** 標準SVGの図形として扱う種類（要素名ごとの形状属性を持つ） */
export const SHAPE_KINDS: readonly KindId[] = ["static", "image", "underlay", "inner"];

/** 範囲（Area）の種類 */
export const AREA_KINDS: readonly KindId[] = ["groupArea", "arrangeArea", "slotArea", "funcArea", "textArea"];

/** 属性定義を短く書くための入力（省略時: status=active, format=fixed, default=null） */
export type AttrInput = Omit<AttrDef, "status" | "format" | "default"> &
    Partial<Pick<AttrDef, "status" | "format" | "default">>;

/** 属性定義を作る */
export function attr(input: AttrInput): AttrDef {
    return { status: "active", format: "fixed", default: null, ...input };
}

/** 選択肢の型を作る（[値, 表示名, 補足?] の並び） */
export function enumType(options: readonly (readonly [string, string, string?])[], otherwise?: string): ValueType {
    const opts: EnumOption[] = options.map(([value, label, description]) =>
        description ? { value, label, description } : { value, label },
    );
    return otherwise ? { kind: "enum", options: opts, otherwise } : { kind: "enum", options: opts };
}

/** 数値の型 */
export function num(extra: Omit<Extract<ValueType, { kind: "number" }>, "kind"> = {}): ValueType {
    return { kind: "number", ...extra };
}

/** 真偽の型（"true" のみ真） */
export const BOOL: ValueType = { kind: "boolean" };
/** 色の型 */
export const COLOR: ValueType = { kind: "color" };
/** 文字列の型 */
export const STR: ValueType = { kind: "string" };

/**
 * 「親が特定の種類のときだけ効く」属性を、効く定義と効かない定義の組にする。
 * 効かない側は、同じ名前を親が違う場所に書いたとき（実テンプレートにもある）に
 * 「効かない属性」として分類するために登録する。
 * @param active 効く定義（parentKinds 必須）
 * @param deadNote 効かない側の説明
 * @param alwaysDeadKinds 親によらず効かない種類（static など、配置の対象にならないもの）
 */
export function childRoleAttr(active: AttrDef, deadNote: string, alwaysDeadKinds: readonly KindId[] = []): AttrDef[] {
    if (!active.parentKinds) throw new Error(`childRoleAttr: ${active.name} に parentKinds がない`);
    const defs: AttrDef[] = [
        active,
        {
            ...active,
            label: `${active.label}（効かない場所）`,
            parentKinds: undefined,
            notParentKinds: active.parentKinds,
            ancestorKinds: undefined,
            conditionNote: deadNote,
            required: undefined,
            status: "dead",
            deadReason: "noEffect",
            caution: undefined,
        },
    ];
    if (alwaysDeadKinds.length > 0) {
        defs.push({
            ...active,
            label: `${active.label}（この種類では効かない）`,
            kinds: alwaysDeadKinds,
            parentKinds: undefined,
            ancestorKinds: undefined,
            conditionNote: "この種類では効かない（配置の対象にならない）",
            required: undefined,
            status: "dead",
            deadReason: "noEffect",
            caution: undefined,
        });
    }
    return defs;
}

/** 種類の組から指定した種類を除く */
export function without(kinds: readonly KindId[], ...remove: KindId[]): KindId[] {
    return kinds.filter((k) => !remove.includes(k));
}

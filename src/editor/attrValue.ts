// ============================================================
// パラメータの入力欄（spec.md §6.3）の値の扱い。React に依存しない純粋な関数（単体試験の対象）。
// - 定義表（src/schema の AttrDef）と要素の今の属性値から、欄の状態（初期値のままか・必須か・効かないか）を作る
// - 入力された文字列 → 書き込む属性値（空なら削除。真偽は初期値に合わせて "true" / "false" / 削除）
// - 定義表にない属性（「その他の属性」）の一覧
// - 色の値 → <input type="color"> 用の #rrggbb
// ============================================================
import {
    CATEGORY_INFO,
    classifyAttr,
    type AttrCategory,
    type AttrContext,
    type AttrDef,
    type KindId,
} from "@/src/schema";
import type { SvgDocument } from "@/src/model";

/** 要素の種類と、定義表を引くときの文脈（tagName・parentKind・ancestorKinds） */
export interface ElementContext {
    kind: KindId;
    ctx: AttrContext;
}

/**
 * 要素の種類と文脈を求める。定義表の getAttrDefs には必ずこの文脈を渡す
 * （親・祖先を渡さないと、効かない場所の属性も有効として出てしまう。02a §9）。
 */
export function getElementContext(doc: SvgDocument, id: string): ElementContext | null {
    const el = doc.getElement(id);
    const kind = doc.kindOf(id);
    if (!el || !kind) return null;
    const ancestorKinds: KindId[] = [];
    let p = doc.parentId(id);
    const parentKind = p ? doc.kindOf(p) : null;
    while (p) {
        const k = doc.kindOf(p);
        if (k) ancestorKinds.push(k);
        p = doc.parentId(p);
    }
    return { kind, ctx: { tagName: el.localName, parentKind, ancestorKinds } };
}

/** 入力欄1つの状態 */
export interface FieldState {
    def: AttrDef;
    /** 書かれている値（無ければ null） */
    value: string | null;
    /** 実際に使われる値（書かれていなければ初期値） */
    effective: string | null;
    /** 初期値のまま（未記入、または初期値と同じ値）。薄く表示する */
    isDefault: boolean;
    /** 必須（条件付きの必須は条件を評価済み） */
    required: boolean;
    /** 必須なのに書かれていない */
    missingRequired: boolean;
    /** 効かない属性 */
    dead: boolean;
    /** エディタ専用の属性 */
    editorOnly: boolean;
    /** エディタが管理する属性（入力欄では変えない） */
    managed: boolean;
}

/** 属性値を読む関数（href は xlink:href も見るなど、呼び出し側で吸収する） */
export type AttrReader = (name: string) => string | null;

/** 定義1件の欄の状態を作る */
export function buildFieldState(def: AttrDef, read: AttrReader): FieldState {
    const value = read(def.name);
    const required =
        def.required === true ||
        (typeof def.required === "object" && read(def.required.whenAttr) === def.required.equals);
    return {
        def,
        value,
        effective: value ?? def.default,
        isDefault: value === null || (def.default !== null && value === def.default),
        required,
        missingRequired: required && (value === null || value === ""),
        dead: def.status === "dead",
        editorOnly: def.status === "editorOnly",
        managed: def.managed === true,
    };
}

/**
 * 欄を出すか。効かない属性は値が書かれているときだけ（警告つきで）出す（02a §9）。
 */
export function isFieldVisible(f: FieldState): boolean {
    if (f.dead) return f.value !== null;
    return true;
}

/** 分類ごとにまとめた欄（分類の順は CATEGORY_INFO の順） */
export interface FieldGroup {
    category: AttrCategory;
    label: string;
    fields: FieldState[];
}

/** 欄を分類ごとにまとめる（空の分類は除く） */
export function groupFields(fields: readonly FieldState[]): FieldGroup[] {
    return CATEGORY_INFO.map((c) => ({
        category: c.id,
        label: c.label,
        fields: fields.filter((f) => f.def.category === c.id),
    })).filter((g) => g.fields.length > 0);
}

/** 真偽の欄がチェックされた状態か（"true" のときだけ真。未記入なら初期値で決まる） */
export function isChecked(f: Pick<FieldState, "value" | "def">): boolean {
    if (f.value === null) return f.def.default === "true";
    return f.value === "true";
}

/**
 * 真偽の欄のチェックを変えたときに書く値（null は属性の削除）。
 * 初期値と同じ状態になるなら属性を消す。初期値が "true" のもの（textBox の lcd-flex など）は、
 * チェックを外したら "false" を書く（属性を消すと真に戻ってしまうため。02a §9）。
 */
export function booleanAttrValue(checked: boolean, def: Pick<AttrDef, "default">): string | null {
    const defaultTrue = def.default === "true";
    if (checked) return defaultTrue ? null : "true";
    return defaultTrue ? "false" : null;
}

/**
 * 文字の欄に入力された文字列 → 書く属性値（null は削除）。
 * 空（空白だけを含む）なら属性を削除する（spec.md §6.3「消すと属性ごと削除」）。
 * 複数行の文字（text）は空白も意味を持つので前後を削らない。それ以外は前後の空白を削る。
 */
export function textInputToAttr(def: Pick<AttrDef, "type">, text: string): string | null {
    if (text.trim() === "") return null;
    if (def.type.kind === "text") return text;
    return text.trim();
}

/** 入力欄に表示する文字列（未記入なら空。初期値は placeholder で薄く出す） */
export function attrToInputText(value: string | null): string {
    return value ?? "";
}

/** 欄の placeholder（初期値。値で書けないものは defaultNote） */
export function placeholderOf(def: Pick<AttrDef, "default" | "defaultNote">): string {
    if (def.default !== null && def.default !== "") return `初期値: ${def.default}`;
    if (def.defaultNote) return `初期値: ${def.defaultNote}`;
    return "";
}

// ---------------------------------------------------------------------------
// その他の属性（定義表にない属性）
// ---------------------------------------------------------------------------

/** 「その他の属性」の1行 */
export interface OtherAttr {
    name: string;
    value: string;
    /** 分類（dead = 種類によらない効かない属性、standard = 標準SVG、unknown = 未知） */
    cls: "dead" | "standard" | "unknown";
    /** 効かない属性の説明（表記ゆれなら正しい名前） */
    note?: string;
}

/**
 * 定義表の欄に出ない属性の一覧（文書の順）。
 * @param shownNames 入力欄に出している属性名（href の欄があるときは xlink:href もここに入れる）
 */
export function listOtherAttrs(
    attrs: readonly { name: string; value: string }[],
    shownNames: ReadonlySet<string>,
    kind: KindId,
    ctx: AttrContext,
): OtherAttr[] {
    const out: OtherAttr[] = [];
    for (const a of attrs) {
        if (shownNames.has(a.name)) continue;
        const c = classifyAttr(kind, a.name, ctx);
        if (c.class === "defined") continue; // 定義はあるが欄に出していないもの（通常は起きない）
        if (c.class === "dead") {
            const note = c.def.correctName ? `効かない（${c.def.correctName} の表記ゆれ）` : "効かない属性";
            out.push({ name: a.name, value: a.value, cls: "dead", note });
        } else {
            out.push({ name: a.name, value: a.value, cls: c.class });
        }
    }
    return out;
}

/** 属性名として書けるか（XML の名前。接頭辞1つまで） */
export function isValidAttrName(name: string): boolean {
    return /^[A-Za-z_][\w.-]*(:[A-Za-z_][\w.-]*)?$/.test(name);
}

// ---------------------------------------------------------------------------
// 色
// ---------------------------------------------------------------------------

const hex2 = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0");

/**
 * 色の値を <input type="color"> 用の #rrggbb にする（読めなければ null）。
 * #rgb・#rgba・#rrggbb・#rrggbbaa・rgb()・rgba() に対応（透明度は捨てる）。変数パスや url() は null。
 */
export function colorToHex(value: string | null | undefined): string | null {
    if (!value) return null;
    const v = value.trim();
    let m = /^#([0-9a-f]{3,4})$/i.exec(v);
    if (m) return "#" + m[1].slice(0, 3).split("").map((c) => c + c).join("").toLowerCase();
    m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(v);
    if (m) return "#" + m[1].toLowerCase();
    m = /^rgba?\(\s*([\d.]+)\s*[, ]\s*([\d.]+)\s*[, ]\s*([\d.]+)\s*(?:[,/]\s*[\d.%]+\s*)?\)$/i.exec(v);
    if (m) return "#" + hex2(+m[1]) + hex2(+m[2]) + hex2(+m[3]);
    const named: Record<string, string> = { white: "#ffffff", black: "#000000" };
    return named[v.toLowerCase()] ?? null;
}

/**
 * 色の選択（#rrggbb）を、元の値の書き方に合わせて書く。
 * 元が #rrggbbaa なら透明度を保ち、rgb()/rgba() なら同じ形で書く。それ以外は #rrggbb。
 */
export function applyPickedColor(original: string | null, picked: string): string {
    const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(picked);
    if (!m || !original) return picked;
    const o = original.trim();
    const aHex = /^#[0-9a-f]{6}([0-9a-f]{2})$/i.exec(o);
    if (aHex) return picked + aHex[1];
    const [r, g, b] = [m[1], m[2], m[3]].map((h) => parseInt(h, 16));
    const rgba = /^rgba\(.*[,/]\s*([\d.%]+)\s*\)$/i.exec(o);
    if (rgba) return `rgba(${r}, ${g}, ${b}, ${rgba[1]})`;
    if (/^rgb\(/i.test(o)) return `rgb(${r}, ${g}, ${b})`;
    return picked;
}

// ---------------------------------------------------------------------------
// 固定画像の縦横比（spec.md §9）
// ---------------------------------------------------------------------------

/**
 * 縦横比を保つとき、幅か高さの片方を変えた結果の属性（もう片方も追従させる）。
 * @param ratio 幅 / 高さ（元画像の比率。無ければ今の範囲の比率）
 * @returns 書く属性（変える値が数値でなければ、その属性だけ）
 */
export function keepRatioAttrs(
    changed: "width" | "height",
    text: string | null,
    ratio: number | null,
    fmtNum: (n: number) => string,
): Record<string, string | null> {
    const n = text === null ? NaN : Number(text);
    if (!Number.isFinite(n) || !(ratio && ratio > 0)) return { [changed]: text };
    if (changed === "width") return { width: fmtNum(n), height: fmtNum(n / ratio) };
    return { width: fmtNum(n * ratio), height: fmtNum(n) };
}

/** バイト数を読みやすくする（1.2 MB など） */
export function formatBytes(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

/** 埋め込み画像の大きさがこれ以上なら注意を出す（spec.md §9「一定以上で注意」） */
export const LARGE_IMAGE_BYTES = 1024 * 1024;

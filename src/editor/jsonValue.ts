// ============================================================
// JSON 属性（data-style / genfunc-params）のキーごとの入力欄の値の扱い（spec.md §6.3）。
// React に依存しない純粋な関数（単体試験の対象）。
// - キーの型（JsonValueType）ごとに、欄の文字列 ⇔ JSON の値 を変換する
// - 入れ子のオブジェクトの書き換え（merge: "replace" はまとめて書き出す。02a §9）
// - 定義にないキー（任意の CSS など）の一覧
// ============================================================
import type { JsonKeyDef, JsonValueType } from "@/src/schema";
import type { JsonObject } from "@/src/model";

/** 値全体が "#{変数}" の参照か（genfunc-params は型を保って渡される。spec.md §5 の jsonRef） */
export function isJsonRef(v: unknown): boolean {
    return typeof v === "string" && /^#\{[^}]*\}$/.test(v.trim());
}

/** 欄に1行の文字で入力する型か（object の keys が空・array・record・union は JSON の文字で書く） */
export function isJsonTextType(type: JsonValueType): boolean {
    return type.kind === "array" || type.kind === "record" || type.kind === "union" || (type.kind === "object" && type.keys.length === 0);
}

/** JSON の値 → 欄に表示する文字列（未設定は空） */
export function formatJsonInput(type: JsonValueType, value: unknown): string {
    if (value === undefined) return "";
    if (value === null) return "null";
    if (typeof value === "string") {
        // 文字列か辞書の union（letterSpacing）は、文字列ならそのまま書く
        return value;
    }
    if (typeof value === "number" || typeof value === "boolean") return String(value);
    void type;
    return JSON.stringify(value);
}

/** 変換の結果（value が undefined ならキーを消す） */
export type JsonInputResult = { ok: true; value: unknown } | { ok: false; message: string };

/**
 * 欄の文字列 → JSON の値。空ならキーを消す（undefined）。
 * - number: 数値。"#{変数}" も書ける（そのまま文字列で渡る）
 * - boolean: true / false（"#{変数}" も可）
 * - color: 文字列。nullable なら "null" で null
 * - string / enum: 文字列
 * - object（キー定義なし）/ array / record: JSON として読む。array が nullable なら "null" で null
 * - union: "{" か "[" で始まれば JSON、そうでなければ文字列
 */
export function parseJsonInput(type: JsonValueType, text: string): JsonInputResult {
    const t = text.trim();
    if (t === "") return { ok: true, value: undefined };
    if (isJsonRef(t)) return { ok: true, value: t };
    switch (type.kind) {
        case "number": {
            const n = Number(t);
            if (!Number.isFinite(n)) return { ok: false, message: "数値か #{変数} を書いてください" };
            if (type.integer && !Number.isInteger(n)) return { ok: false, message: "整数を書いてください" };
            return { ok: true, value: n };
        }
        case "boolean":
            if (t === "true") return { ok: true, value: true };
            if (t === "false") return { ok: true, value: false };
            return { ok: false, message: "true か false を書いてください" };
        case "color":
            if (type.nullable && t === "null") return { ok: true, value: null };
            return { ok: true, value: t };
        case "string":
        case "enum":
            return { ok: true, value: text };
        case "union":
            if (t.startsWith("{") || t.startsWith("[")) return parseJsonText(t);
            return { ok: true, value: text };
        case "array":
            if (type.nullable && t === "null") return { ok: true, value: null };
            return parseJsonText(t);
        case "object":
        case "record":
            return parseJsonText(t);
    }
}

function parseJsonText(t: string): JsonInputResult {
    try {
        return { ok: true, value: JSON.parse(t) };
    } catch (e) {
        return { ok: false, message: `JSON として読めません: ${e instanceof Error ? e.message : String(e)}` };
    }
}

/** 値がオブジェクト（配列・null 以外）か */
export function isPlainObject(v: unknown): v is JsonObject {
    return typeof v === "object" && v !== null && !Array.isArray(v);
}

/**
 * 入れ子のオブジェクトのキー subKey を書き換えた、新しいオブジェクトを返す。
 * - merge: "replace"（platform の colors、train の lineLabel など）: 1キーだけ書くと残りが未定義になるので、
 *   今の値 → 無ければ初期値 の順で全キーを埋めてから書き換える（02a §9「まとめて書き出す」）。
 * - それ以外（oneLevel・指定なし）: そのキーだけ書き換える。
 * @returns キーが1つも無くなれば undefined（親のキーごと消す）
 */
export function updateNestedObject(def: JsonKeyDef, current: unknown, subKey: string, subValue: unknown): JsonObject | undefined {
    if (def.type.kind !== "object") throw new Error(`${def.key} はオブジェクトの型ではない`);
    const base: JsonObject = isPlainObject(current) ? { ...current } : {};
    if (def.type.merge === "replace") {
        for (const k of def.type.keys) {
            if (base[k.key] === undefined && k.default !== undefined) base[k.key] = k.default;
        }
    }
    if (subValue === undefined) delete base[subKey];
    else base[subKey] = subValue;
    return Object.keys(base).length > 0 ? base : undefined;
}

/** オブジェクトのキーのうち、定義に無いもの（任意の CSS・知らない引数など） */
export function extraKeys(obj: JsonObject, defs: readonly JsonKeyDef[]): string[] {
    const known = new Set(defs.map((d) => d.key));
    return Object.keys(obj).filter((k) => !known.has(k));
}

/** JSON の直接編集の欄に出す文字列（読みやすいように字下げする） */
export function formatJsonForEditing(obj: JsonObject): string {
    return Object.keys(obj).length === 0 ? "{}" : JSON.stringify(obj, null, 2);
}

/** 型の短い説明（欄のヒント） */
export function describeJsonType(type: JsonValueType): string {
    switch (type.kind) {
        case "number":
            return type.integer ? "整数" : "数値";
        case "string":
            return "文字列";
        case "boolean":
            return "真偽";
        case "enum":
            return "選択肢";
        case "color":
            return type.nullable ? "色（null 可）" : "色";
        case "object":
            return "オブジェクト";
        case "array":
            return "配列（JSON）";
        case "record":
            return `辞書（${type.keyLabel} → 値。JSON）`;
        case "union":
            return type.options.map(describeJsonType).join(" か ");
    }
}

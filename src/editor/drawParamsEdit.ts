// ============================================================
// 変数リストのパネル（spec.md §8.1）の計算（段階4b）。React に依存しない。
// - ツリー表示の子の一覧・型と値の要約
// - パス（a.b[0].c の形。エンジンのパスの書き方）
// - 値の一時的な書き換え（元の値を変えずに、書き換えた所だけ新しいオブジェクトにする）
// ============================================================
import { kindOfValue, summarizeValue, type ValueKind } from "@/src/validate";

/** パスの1段（オブジェクトのキーか配列の番号） */
export type JsonPathKey = string | number;

/** パスを文字にする（配列は [番号]、キーは . でつなぐ） */
export function formatJsonPath(keys: readonly JsonPathKey[]): string {
    let s = "";
    for (const k of keys) {
        if (typeof k === "number") s += `[${k}]`;
        else s += s === "" ? k : `.${k}`;
    }
    return s;
}

/** パスの値（無ければ undefined） */
export function getAtPath(root: unknown, keys: readonly JsonPathKey[]): unknown {
    let v = root;
    for (const k of keys) {
        if (v === null || typeof v !== "object") return undefined;
        v = (v as Record<string | number, unknown>)[k];
    }
    return v;
}

/** パスの値を書き換えた新しい値（途中のオブジェクト・配列だけ複製する。元の値は変えない） */
export function setAtPath(root: unknown, keys: readonly JsonPathKey[], value: unknown): unknown {
    if (keys.length === 0) return value;
    const [k, ...rest] = keys;
    if (Array.isArray(root)) {
        const copy = root.slice();
        copy[k as number] = setAtPath(copy[k as number], rest, value);
        return copy;
    }
    const obj = root !== null && typeof root === "object" ? (root as Record<string, unknown>) : {};
    return { ...obj, [k]: setAtPath(obj[k as string], rest, value) };
}

/** ツリーの1行分の子 */
export interface JsonChild {
    key: JsonPathKey;
    value: unknown;
    kind: ValueKind;
    /** 子を持つか（オブジェクト・配列で空でない） */
    expandable: boolean;
    summary: string;
}

/** 子の一覧（オブジェクトはキーの順、配列は番号の順。多いときは max 件まで） */
export function jsonChildren(value: unknown, max = 500): { items: JsonChild[]; total: number } {
    const entries: Array<[JsonPathKey, unknown]> = Array.isArray(value)
        ? value.map((v, i) => [i, v] as [JsonPathKey, unknown])
        : value !== null && typeof value === "object"
          ? Object.entries(value as Record<string, unknown>)
          : [];
    return {
        total: entries.length,
        items: entries.slice(0, max).map(([key, v]) => {
            const kind = kindOfValue(v);
            const size = kind === "array" ? (v as unknown[]).length : kind === "object" ? Object.keys(v as object).length : 0;
            return { key, value: v, kind, expandable: size > 0, summary: summarizeValue(v, 48) };
        }),
    };
}

/** 型の表示名 */
export const VALUE_KIND_LABELS: Readonly<Record<ValueKind, string>> = {
    string: "文字",
    number: "数値",
    boolean: "真偽",
    null: "null",
    array: "配列",
    object: "オブジェクト",
    undefined: "未定義",
    other: "その他",
};

/** 書き換えの入力欄に出す文字（文字列はそのまま、それ以外は JSON） */
export function formatEditValue(v: unknown): string {
    return typeof v === "string" ? v : JSON.stringify(v);
}

/**
 * 書き換えの入力を値にする。
 * - 元が文字列: 入力をそのまま文字列にする（"…" で囲んで JSON として書いたときだけ JSON として読む）
 * - 元が数値・真偽・null: JSON として読む。読めなければ文字列にする（型が変わる）
 */
export function parseEditValue(text: string, prev: unknown): unknown {
    const t = text.trim();
    if (typeof prev === "string") {
        if (/^"[\s\S]*"$/.test(t)) {
            try {
                return JSON.parse(t);
            } catch {
                return text;
            }
        }
        return text;
    }
    try {
        return JSON.parse(t);
    } catch {
        return text;
    }
}

/** 書き換えた所のパスの一覧（元の値と比べる。表示の印に使う） */
export function isEditedAt(original: unknown, current: unknown, keys: readonly JsonPathKey[]): boolean {
    return getAtPath(original, keys) !== getAtPath(current, keys);
}

// ---------------------------------------------------------------------------
// 段階6: 配列の要素・オブジェクトのキーの追加と削除（エディタ上だけの一時的な書き換え）
// ---------------------------------------------------------------------------

/** JSON の値の複製（配列の要素を足すとき、最後の要素を手本にする） */
function cloneJsonValue(v: unknown): unknown {
    return v === undefined ? null : JSON.parse(JSON.stringify(v));
}

/** パスの値を消した新しい値（配列はその要素を詰め、オブジェクトはキーを消す。元の値は変えない） */
export function removeAtPath(root: unknown, keys: readonly JsonPathKey[]): unknown {
    if (keys.length === 0) return root;
    const [k, ...rest] = keys;
    if (Array.isArray(root)) {
        const copy = root.slice();
        if (rest.length === 0) copy.splice(k as number, 1);
        else copy[k as number] = removeAtPath(copy[k as number], rest);
        return copy;
    }
    if (root === null || typeof root !== "object") return root;
    const obj = { ...(root as Record<string, unknown>) };
    if (rest.length === 0) delete obj[k as string];
    else obj[k as string] = removeAtPath(obj[k as string], rest);
    return obj;
}

/**
 * 配列（keys の値）の末尾に要素を足した新しい値。足す値は最後の要素の複製（空の配列なら null）。
 * keys の値が配列でなければ null（足せない）
 */
export function appendArrayItem(root: unknown, keys: readonly JsonPathKey[]): unknown | null {
    const arr = getAtPath(root, keys);
    if (!Array.isArray(arr)) return null;
    const item = arr.length > 0 ? cloneJsonValue(arr[arr.length - 1]) : null;
    return setAtPath(root, keys, [...arr, item]);
}

/**
 * オブジェクト（keys の値）にキーを足した新しい値。値の既定は空の文字列。
 * 失敗（オブジェクトでない・名前が空・同じキーがある）は理由の文
 */
export function addObjectKey(root: unknown, keys: readonly JsonPathKey[], name: string, value: unknown = ""): { ok: true; value: unknown } | { ok: false; message: string } {
    const obj = keys.length === 0 ? root : getAtPath(root, keys);
    if (obj === null || typeof obj !== "object" || Array.isArray(obj)) return { ok: false, message: "オブジェクトではないのでキーを足せません" };
    const n = name.trim();
    if (n === "") return { ok: false, message: "キーの名前が空です" };
    if (Object.prototype.hasOwnProperty.call(obj, n)) return { ok: false, message: `同じキーがあります: ${n}` };
    return { ok: true, value: setAtPath(root, [...keys, n], value) };
}

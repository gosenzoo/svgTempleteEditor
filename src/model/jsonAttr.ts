// JSON を値に持つ属性（data-style / genfunc-params）の読み書き。
// 1キーだけを書き換えるときも、他のキーの順序と値は保つ。

export type JsonObject = Record<string, unknown>;

export type JsonParseResult = { ok: true; value: JsonObject } | { ok: false; message: string };

/** 属性値を JSON のオブジェクトとして読む。空・未設定なら空のオブジェクト */
export function parseJsonAttr(value: string | null | undefined): JsonParseResult {
    if (value === null || value === undefined || value.trim() === "") return { ok: true, value: {} };
    try {
        const v: unknown = JSON.parse(value);
        if (v === null || typeof v !== "object" || Array.isArray(v)) {
            return { ok: false, message: "JSON のオブジェクト（{ … }）ではありません" };
        }
        return { ok: true, value: v as JsonObject };
    } catch (e) {
        return { ok: false, message: e instanceof Error ? e.message : String(e) };
    }
}

/**
 * オブジェクトを属性値の文字列にする。
 * テンプレートの書き方に合わせ、1段目は `{"key": value, "key2": value2}` の形（区切りの後に空白）にする。
 * 2段目以降は詰めた JSON。キーが無ければ null（属性ごと消す合図）。
 */
export function formatJsonAttr(obj: JsonObject): string | null {
    const keys = Object.keys(obj).filter((k) => obj[k] !== undefined);
    if (keys.length === 0) return null;
    return "{" + keys.map((k) => `${JSON.stringify(k)}: ${JSON.stringify(obj[k])}`).join(", ") + "}";
}

/**
 * 属性値の JSON の1キーを書き換えた結果の文字列を返す。
 * @param value undefined ならキーを消す
 * @returns 新しい属性値（キーが無くなれば null）。元の値が JSON として読めなければエラー
 */
export function updateJsonKey(
    current: string | null,
    key: string,
    value: unknown,
): { ok: true; value: string | null } | { ok: false; message: string } {
    const parsed = parseJsonAttr(current);
    if (!parsed.ok) return parsed;
    const obj: JsonObject = { ...parsed.value };
    if (value === undefined) delete obj[key];
    else obj[key] = value;
    return { ok: true, value: formatJsonAttr(obj) };
}

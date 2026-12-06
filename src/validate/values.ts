// ============================================================
// 値の補助（色のリテラル、色名、JSON の読み取りと誤りの位置、genfunc-params の展開）。
// ============================================================
import { resolveDrawParam } from "./path";
import { expandTemplate } from "./template";

/** lcd-color でリテラルとして扱われる書き方（StaticObj._resolveLcdColor と同じ） */
export const COLOR_LITERAL_RE = /^#|^rgb\(|^rgba\(|^hsl\(|^hsla\(|^url\(/i;

/** 16進の色の正しい書き方（#RGB / #RGBA / #RRGGBB / #RRGGBBAA） */
export const HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

/** CSS の色名（lcd-color に書くと変数のパスとして扱われ、色が付かない。C §0） */
export const CSS_COLOR_NAMES: ReadonlySet<string> = new Set(
    (
        "aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood " +
        "cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray " +
        "darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen " +
        "darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue " +
        "firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew " +
        "hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan " +
        "lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray " +
        "lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue " +
        "mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred " +
        "midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid " +
        "palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple " +
        "rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue " +
        "slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white " +
        "whitesmoke yellow yellowgreen transparent currentcolor none"
    ).split(" "),
);

/** JSON の読み取りの結果 */
export type JsonParseResult = { ok: true; value: unknown } | { ok: false; message: string; position: number | null };

/** JSON を読む（誤りの位置をエラーメッセージから取り出す） */
export function parseJsonWithPosition(text: string): JsonParseResult {
    try {
        return { ok: true, value: JSON.parse(text) };
    } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        const m = /position (\d+)/.exec(msg);
        let position: number | null = m ? Number(m[1]) : null;
        // 「Unexpected end of JSON input」などは末尾
        if (position === null && /end of (JSON )?input|Unterminated/i.test(msg)) position = text.length;
        return { ok: false, message: msg, position };
    }
}

/** オブジェクト（配列でも null でもない）か */
export function isPlainObject(v: unknown): v is Record<string, unknown> {
    return v !== null && typeof v === "object" && !Array.isArray(v);
}

/** genfunc-params の展開で「省く」印（GenerateObj.OMIT と同じ役目） */
export const OMIT: unique symbol = Symbol("OMIT");

/** genfunc-params の値を変数リストで展開する（GenerateObj.expandParams と同じ規則） */
export function expandGenfuncParams(value: unknown, drawParams: unknown): unknown {
    if (typeof value === "string") {
        const whole = /^#\{([^}]+)\}$/.exec(value);
        if (whole) {
            const resolved = resolveDrawParam(whole[1].trim(), drawParams);
            return resolved === undefined ? OMIT : resolved;
        }
        return value.includes("#{") ? expandTemplate(value, drawParams, {}) : value;
    }
    if (Array.isArray(value)) {
        return value.map((v) => expandGenfuncParams(v, drawParams)).filter((v) => v !== OMIT);
    }
    if (isPlainObject(value)) {
        const out: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(value)) {
            const expanded = expandGenfuncParams(v, drawParams);
            if (expanded !== OMIT) out[k] = expanded;
        }
        return out;
    }
    return value;
}

/** 文字列の中から `"key"` の位置を探す（JSON のキーの範囲を示すため。見つからなければ null） */
export function findJsonKeyRange(text: string, key: string): [number, number] | null {
    const needle = JSON.stringify(key);
    const idx = text.indexOf(needle);
    return idx >= 0 ? [idx, idx + needle.length] : null;
}

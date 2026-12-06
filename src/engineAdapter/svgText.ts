// ============================================================
// SVG 文字列の解析。Drawer.load() は渡した SVG 要素を書き換える
// （funcDef の削除、funcCall の展開、url(./defs.svg#id) の置換）ので、
// 描くたびに文字列から解析し直した新しい要素を渡す。
// ============================================================

/** 解析の結果 */
export type ParseResult = { ok: true; svg: Element } | { ok: false; message: string };

/**
 * SVG 文字列を解析してルートの <svg> 要素を返す。
 * DOMParser は例外を投げず <parsererror> を含む文書を返すので、それを検出してエラーにする。
 */
export function parseSvgText(text: string): ParseResult {
    if (typeof text !== "string" || text.trim() === "") {
        return { ok: false, message: "SVG が空です" };
    }
    const doc = new DOMParser().parseFromString(text, "image/svg+xml");
    const parserError = doc.getElementsByTagName("parsererror")[0];
    if (parserError) {
        return { ok: false, message: `SVG を解析できません: ${(parserError.textContent ?? "").trim()}` };
    }
    const root = doc.documentElement;
    if (!root || root.localName !== "svg") {
        return { ok: false, message: `ルート要素が <svg> ではありません（<${root?.localName ?? "?"}>）` };
    }
    return { ok: true, svg: root };
}

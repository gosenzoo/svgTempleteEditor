// SVG 文字列の解析と書き出し（spec.md §10）。
// - 解析は DOMParser（ブラウザでも jsdom でも同じ API）。
// - 書き出しは自前の直列化。XMLSerializer は実装によって引用符や名前空間宣言の出し方が違うため使わない。
//   JSON を値に持つ属性（data-style など）は、値に " を含み ' を含まなければ ' で囲む（元のテンプレートの書き方に近づける）。
// - XML 宣言・DOCTYPE・ルートの前後のコメントは DOM に完全には残らないので、元の文字列のまま保持する。

export const SVG_NS = "http://www.w3.org/2000/svg";
export const XLINK_NS = "http://www.w3.org/1999/xlink";
export const XML_NS = "http://www.w3.org/XML/1998/namespace";
export const XMLNS_NS = "http://www.w3.org/2000/xmlns/";

/** 解析結果 */
export type XmlParseResult =
    | { ok: true; doc: Document; prolog: string; epilog: string; startTags: string[] }
    | { ok: false; message: string };

/** DOMParser を得る（ブラウザ・jsdom のどちらでもグローバルにある） */
function newParser(): DOMParser {
    if (typeof DOMParser === "undefined") {
        throw new Error("DOMParser が使えない環境です（ブラウザか jsdom で動かしてください）");
    }
    return new DOMParser();
}

/** 解析エラーの要素を探す（Firefox / jsdom は文書全体が parsererror、Chrome はルートの中に入れる） */
function findParserError(doc: Document): Element | null {
    const list = doc.getElementsByTagNameNS("*", "parsererror");
    return list.length > 0 ? list[0] : null;
}

/** XML 文字列を解析する。ルートが SVG 名前空間の svg であることも確かめる */
export function parseSvgXml(text: string): XmlParseResult {
    const doc = newParser().parseFromString(text, "image/svg+xml");
    const err = findParserError(doc);
    // 元の文字列に parsererror という要素名が含まれる場合だけは誤検出を避ける
    if (err && !/<\s*parsererror[\s>/]/.test(text)) {
        return { ok: false, message: (err.textContent || "XML の解析に失敗しました").trim() };
    }
    const root = doc.documentElement;
    if (!root || root.localName !== "svg" || root.namespaceURI !== SVG_NS) {
        return { ok: false, message: "ルート要素が SVG（xmlns=\"http://www.w3.org/2000/svg\" の svg）ではありません" };
    }
    const range = scanRoot(text);
    return {
        ok: true,
        doc,
        prolog: range ? text.slice(0, range.start) : "",
        epilog: range ? text.slice(range.end) : "",
        startTags: range ? range.startTags : [],
    };
}

/**
 * 整形式の XML 文字列から、ルート要素の開始位置と終了位置（終了タグの直後）を求める。
 * XML 宣言・DOCTYPE・コメント・処理命令を読み飛ばし、タグの深さを数える簡易な走査。
 * 解析が成功した文字列に対してだけ使うので、不正な入力の扱いは考えない。
 */
export function findRootRange(text: string): { start: number; end: number } | null {
    const r = scanRoot(text);
    return r ? { start: r.start, end: r.end } : null;
}

/**
 * findRootRange と同じ走査で、ルートの範囲と、要素の開始タグの文字列（文書順）を求める。
 * 開始タグの列は DOM の要素を文書順（先行順）に並べたものと1対1に対応する。
 * 編集していない要素を元の書き方（属性の改行・引用符・`/>` の前の空白など）のまま書き出すために使う。
 */
export function scanRoot(text: string): { start: number; end: number; startTags: string[] } | null {
    const startTags: string[] = [];
    let i = 0;
    let depth = 0;
    let start = -1;
    const n = text.length;
    while (i < n) {
        const lt = text.indexOf("<", i);
        if (lt < 0) break;
        if (text.startsWith("<!--", lt)) {
            const e = text.indexOf("-->", lt + 4);
            i = e < 0 ? n : e + 3;
        } else if (text.startsWith("<![CDATA[", lt)) {
            const e = text.indexOf("]]>", lt + 9);
            i = e < 0 ? n : e + 3;
        } else if (text.startsWith("<?", lt)) {
            const e = text.indexOf("?>", lt + 2);
            i = e < 0 ? n : e + 2;
        } else if (text.startsWith("<!", lt)) {
            // DOCTYPE（内部サブセット [ ... ] と引用符を考慮）
            let j = lt + 2;
            let bracket = 0;
            let quote = "";
            for (; j < n; j++) {
                const c = text[j];
                if (quote) {
                    if (c === quote) quote = "";
                } else if (c === '"' || c === "'") quote = c;
                else if (c === "[") bracket++;
                else if (c === "]") bracket--;
                else if (c === ">" && bracket <= 0) break;
            }
            i = j + 1;
        } else if (text[lt + 1] === "/") {
            const e = text.indexOf(">", lt);
            i = e < 0 ? n : e + 1;
            depth--;
            if (depth === 0 && start >= 0) return { start, end: i, startTags };
        } else {
            // 開始タグ: 引用符の中の > を飛ばして終わりを探す
            let j = lt + 1;
            let quote = "";
            for (; j < n; j++) {
                const c = text[j];
                if (quote) {
                    if (c === quote) quote = "";
                } else if (c === '"' || c === "'") quote = c;
                else if (c === ">") break;
            }
            const selfClose = text[j - 1] === "/";
            if (depth === 0 && start < 0) start = lt;
            startTags.push(text.slice(lt, j + 1));
            i = j + 1;
            if (selfClose) {
                if (depth === 0) return { start, end: i, startTags };
            } else depth++;
        }
    }
    return null;
}

// ---------------------------------------------------------------------------
// 直列化
// ---------------------------------------------------------------------------

/** 属性値の書き出し。改行・タブは文字参照にして、再解析で空白に正規化されないようにする */
function escapeAttr(value: string, quote: '"' | "'"): string {
    let s = value.replace(/&/g, "&amp;").replace(/</g, "&lt;");
    s = quote === '"' ? s.replace(/"/g, "&quot;") : s.replace(/'/g, "&apos;");
    return s.replace(/\t/g, "&#9;").replace(/\n/g, "&#10;").replace(/\r/g, "&#13;");
}

/** 属性値を囲む引用符を選ぶ（" を含み ' を含まなければ '） */
function chooseQuote(value: string): '"' | "'" {
    return value.includes('"') && !value.includes("'") ? "'" : '"';
}

/** 1つの属性を ` name="value"` の形にする */
export function formatAttribute(name: string, value: string): string {
    const q = chooseQuote(value);
    return ` ${name}=${q}${escapeAttr(value, q)}${q}`;
}

function escapeText(value: string): string {
    return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** 直列化の指定 */
export interface SerializeOptions {
    /**
     * 要素の開始タグを元の文字列のまま使う場合に、その文字列を返す（使わないなら null）。
     * 返す文字列は `<tag ...>` または `<tag .../>`。子の有無に合わせて閉じ方は直す。
     */
    rawStartTag?: (el: Element) => string | null;
}

/** ノード（とその子孫）を XML 文字列にする */
export function serializeNode(node: Node, opts: SerializeOptions = {}): string {
    const out: string[] = [];
    writeNode(node, out, opts);
    return out.join("");
}

function writeNode(node: Node, out: string[], opts: SerializeOptions): void {
    switch (node.nodeType) {
        case 1: {
            // 要素: 属性は DOM の順序のまま、修飾名（prefix:local）で出す
            const el = node as Element;
            const raw = opts.rawStartTag ? opts.rawStartTag(el) : null;
            if (raw !== null) {
                // 元の開始タグをそのまま使う（空要素の書き方が変わる場合だけ閉じ方を直す）
                const selfClosing = /\/>$/.test(raw);
                if (el.childNodes.length === 0) {
                    out.push(raw);
                    if (!selfClosing) out.push("</", el.tagName, ">");
                } else {
                    out.push(selfClosing ? raw.replace(/\s*\/>$/, ">") : raw);
                    for (const c of Array.from(el.childNodes)) writeNode(c, out, opts);
                    out.push("</", el.tagName, ">");
                }
                return;
            }
            out.push("<", el.tagName);
            for (const a of Array.from(el.attributes)) out.push(formatAttribute(a.name, a.value));
            if (el.childNodes.length === 0) {
                out.push(el.attributes.length > 0 ? " />" : "/>");
            } else {
                out.push(">");
                for (const c of Array.from(el.childNodes)) writeNode(c, out, opts);
                out.push("</", el.tagName, ">");
            }
            return;
        }
        case 3:
            out.push(escapeText((node as Text).data));
            return;
        case 4:
            out.push("<![CDATA[", (node as CDATASection).data, "]]>");
            return;
        case 7: {
            const pi = node as ProcessingInstruction;
            out.push("<?", pi.target, pi.data ? " " + pi.data : "", "?>");
            return;
        }
        case 8:
            out.push("<!--", (node as Comment).data, "-->");
            return;
        case 9:
            // 文書: 子を順に（XML 宣言は DOM に残らない）
            for (const c of Array.from(node.childNodes)) writeNode(c, out, opts);
            return;
        case 10: {
            const dt = node as DocumentType;
            let s = "<!DOCTYPE " + dt.name;
            if (dt.publicId) s += ` PUBLIC "${dt.publicId}"`;
            if (dt.systemId) s += (dt.publicId ? "" : " SYSTEM") + ` "${dt.systemId}"`;
            out.push(s, ">");
            return;
        }
        case 11:
            for (const c of Array.from(node.childNodes)) writeNode(c, out, opts);
            return;
        default:
            return;
    }
}

// ---------------------------------------------------------------------------
// 断片の解析（要素の追加・ソースの置き換え）
// ---------------------------------------------------------------------------

/** ルートの名前空間宣言（xmlns / xmlns:*）を集める。断片の解析で同じ接頭辞を使えるようにする */
function collectNsDecls(root: Element): string {
    let s = "";
    let hasDefault = false;
    for (const a of Array.from(root.attributes)) {
        if (a.name === "xmlns") hasDefault = true;
        if (a.name === "xmlns" || a.name.startsWith("xmlns:")) s += formatAttribute(a.name, a.value);
    }
    if (!hasDefault) s = formatAttribute("xmlns", SVG_NS) + s;
    if (!/\sxmlns:xlink=/.test(s)) s += formatAttribute("xmlns:xlink", XLINK_NS);
    return s;
}

export type FragmentParseResult = { ok: true; nodes: Node[] } | { ok: false; message: string };

/**
 * XML 断片（要素が複数でもよい）を、文書 doc に取り込んだノードの配列にする。
 * 断片はルートと同じ名前空間宣言を持つ仮の <svg> で包んで解析する。
 * 前後の空白だけのテキストは捨てる（整形は挿入側で行う）。
 */
export function parseFragment(doc: Document, xml: string): FragmentParseResult {
    const decls = collectNsDecls(doc.documentElement);
    const wrapped = `<svg${decls}>${xml}</svg>`;
    const tmp = newParser().parseFromString(wrapped, "image/svg+xml");
    const err = findParserError(tmp);
    if (err && !/<\s*parsererror[\s>/]/.test(xml)) {
        return { ok: false, message: (err.textContent || "XML の解析に失敗しました").trim() };
    }
    const children = Array.from(tmp.documentElement.childNodes);
    // 先頭・末尾の空白テキストを除く
    while (children.length > 0 && isWhitespaceText(children[0])) children.shift();
    while (children.length > 0 && isWhitespaceText(children[children.length - 1])) children.pop();
    if (children.some((c) => c.nodeType === 3 && !isWhitespaceText(c))) {
        return { ok: false, message: "要素の外に文字があります" };
    }
    return { ok: true, nodes: children.map((c) => doc.importNode(c, true)) };
}

/** 空白だけのテキストノードか */
export function isWhitespaceText(node: Node | null | undefined): boolean {
    return !!node && node.nodeType === 3 && /^\s*$/.test((node as Text).data);
}

/**
 * 要素1つのソース（outerXML）を返す。
 * 祖先で宣言済みの名前空間と同じ宣言は書かれない（DOM の属性として持っている宣言だけが出る）。
 */
export function elementSource(el: Element): string {
    return serializeNode(el);
}

// ---------------------------------------------------------------------------
// 属性名と名前空間
// ---------------------------------------------------------------------------

/** 修飾名の属性の名前空間を求める（xlink: / xml: / xmlns / 祖先で宣言された接頭辞） */
export function attrNamespace(el: Element, qname: string): string | null {
    if (qname === "xmlns" || qname.startsWith("xmlns:")) return XMLNS_NS;
    const colon = qname.indexOf(":");
    if (colon < 0) return null;
    const prefix = qname.slice(0, colon);
    if (prefix === "xlink") return XLINK_NS;
    if (prefix === "xml") return XML_NS;
    return el.lookupNamespaceURI(prefix);
}

/** 修飾名で属性ノードを探す（getAttributeNode は XML 文書では修飾名で一致する） */
export function findAttr(el: Element, qname: string): Attr | null {
    for (const a of Array.from(el.attributes)) if (a.name === qname) return a;
    return null;
}

/** 修飾名で属性を設定する（名前空間つきの属性は setAttributeNS） */
export function setAttrRaw(el: Element, qname: string, value: string): void {
    const existing = findAttr(el, qname);
    if (existing) {
        existing.value = value;
        return;
    }
    const ns = attrNamespace(el, qname);
    if (ns) el.setAttributeNS(ns, qname, value);
    else el.setAttribute(qname, value);
}

/** 修飾名で属性を削除する */
export function removeAttrRaw(el: Element, qname: string): void {
    const a = findAttr(el, qname);
    if (a) el.removeAttributeNode(a);
}

/** 属性の一覧（順序つき）の写し。取り消しで順序ごと戻すために使う */
export type AttrSnapshot = Array<{ ns: string | null; name: string; value: string }>;

export function snapshotAttrs(el: Element): AttrSnapshot {
    return Array.from(el.attributes).map((a) => ({ ns: a.namespaceURI, name: a.name, value: a.value }));
}

export function restoreAttrs(el: Element, snap: AttrSnapshot): void {
    for (const a of Array.from(el.attributes)) el.removeAttributeNode(a);
    for (const a of snap) {
        if (a.ns) el.setAttributeNS(a.ns, a.name, a.value);
        else el.setAttribute(a.name, a.value);
    }
}

/** href の値（SVG2 の href を優先し、無ければ xlink:href） */
export function getHref(el: Element): string | null {
    const h = findAttr(el, "href");
    if (h) return h.value;
    const x = el.getAttributeNS(XLINK_NS, "href");
    return x;
}

/** href を書き換えるときの属性名（既にある方。どちらも無ければ href） */
export function hrefAttrName(el: Element): string {
    if (findAttr(el, "href")) return "href";
    const x = el.getAttributeNodeNS(XLINK_NS, "href");
    return x ? x.name : "href";
}

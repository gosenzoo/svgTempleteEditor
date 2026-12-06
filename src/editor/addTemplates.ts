// ============================================================
// 追加のひな形（段階6。docs/design/06-finishing.md §2）。React に依存しない。
// 種類のひな形（schema の KindInfo.template）で足りないものを補う:
//   - defs の項目: linearGradient / radialGradient / filter（id は文書の中で重ならない名前）
//   - 乗算影（mulShadow）: 影の名前と、参照するグラデーション（defs に一緒に足す）
//   - 下絵の画像（lcdParts の無い <image>。spec.md §4「下絵」）
//   - 固定画像 ⇔ 下絵の切り替え（lcdParts="static" の付け外し）
// ============================================================
import { formatAttribute, geometry, type SvgDocument } from "@/src/model";

const fmt = geometry.fmt;

/** 文書の中で使われていない id（base1, base2, …）。avoid にある名前も避ける */
export function uniqueId(doc: SvgDocument, base: string, avoid: readonly string[] = []): string {
    const used = new Set<string>(avoid);
    for (const el of Array.from(doc.root.querySelectorAll("[id]"))) used.add(el.getAttribute("id") ?? "");
    for (let i = 1; ; i++) {
        const id = `${base}${i}`;
        if (!used.has(id)) return id;
    }
}

/** 使われていない乗算影の名前（shadow1, shadow2, …） */
export function uniqueShadowName(doc: SvgDocument): string {
    const used = new Set<string>();
    for (const el of Array.from(doc.root.querySelectorAll('[lcdParts="mulShadow"]'))) used.add(el.getAttribute("shadowId") ?? "");
    for (let i = 1; ; i++) {
        const n = `shadow${i}`;
        if (!used.has(n)) return n;
    }
}

/** defs の項目のひな形の種類 */
export type DefsItemTemplate = "linearGradient" | "radialGradient" | "filter";

/** defs の項目のひな形の一覧（追加のメニューに出す） */
export const DEFS_ITEM_TEMPLATES: ReadonlyArray<{ id: DefsItemTemplate; label: string; note: string }> = [
    { id: "linearGradient", label: "線形グラデーション（linearGradient）", note: "入力欄で stop を編集できます" },
    { id: "radialGradient", label: "円形グラデーション（radialGradient）", note: "入力欄で stop を編集できます" },
    { id: "filter", label: "フィルター（filter）", note: "中身はソース編集で書きます" },
];

/** 2色の stop（白 → 灰色。乗算影の例と同じ） */
const TWO_STOPS = '<stop offset="0%" stop-color="rgb(255, 255, 255)"/><stop offset="100%" stop-color="rgb(158, 158, 158)"/>';

/** defs の項目のひな形の XML（id は文書の中で重ならないもの） */
export function defsItemXml(doc: SvgDocument, kind: DefsItemTemplate): { xml: string; id: string } {
    if (kind === "linearGradient") {
        const id = uniqueId(doc, "gradient");
        return { id, xml: `<linearGradient${formatAttribute("id", id)} x1="0" y1="0" x2="0" y2="1">${TWO_STOPS}</linearGradient>` };
    }
    if (kind === "radialGradient") {
        const id = uniqueId(doc, "gradient");
        return { id, xml: `<radialGradient${formatAttribute("id", id)} cx="0.5" cy="0.5" r="0.5">${TWO_STOPS}</radialGradient>` };
    }
    const id = uniqueId(doc, "filter");
    return {
        id,
        xml: `<filter${formatAttribute("id", id)} x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="4" stdDeviation="4" flood-color="black" flood-opacity="0.5"/></filter>`,
    };
}

/** svg 直下の最初の defs の ID（無ければ null。エンジンも最初の defs だけを読む） */
export function findRootDefs(doc: SvgDocument): string | null {
    for (const c of Array.from(doc.root.children)) if (c.localName === "defs") return doc.idOf(c);
    return null;
}

/** 乗算影の定義のひな形（影の名前・グラデーションの id と、それぞれの XML） */
export function mulShadowXml(doc: SvgDocument, box = { x: 0, y: 0, width: 400, height: 100 }): { shadowXml: string; gradientXml: string; name: string; gradientId: string } {
    const name = uniqueShadowName(doc);
    const gradientId = uniqueId(doc, "shadowGradient");
    return {
        name,
        gradientId,
        // 影のグラデーションは linearGradient（mulShadow は x1・y1・x2・y2 と stop だけを読む。survey C §5.1）
        gradientXml: `<linearGradient${formatAttribute("id", gradientId)} x1="0" y1="0" x2="0" y2="1">${TWO_STOPS}</linearGradient>`,
        shadowXml:
            `<rect lcdParts="mulShadow"${formatAttribute("shadowId", name)} x="${fmt(box.x)}" y="${fmt(box.y)}" width="${fmt(box.width)}" height="${fmt(box.height)}"` +
            `${formatAttribute("fill", `url(#${gradientId})`)} style="mix-blend-mode: multiply;"/>`,
    };
}

/** 下絵の画像の XML（lcdParts なし。描画されない参考画像。位置 (0,0)・元の大きさ・不透明度 0.5） */
export function underlayImageXml(img: { dataUrl: string; naturalWidth: number; naturalHeight: number }): string {
    return (
        `<image${formatAttribute("href", img.dataUrl)} x="0" y="0" width="${fmt(img.naturalWidth)}" height="${fmt(img.naturalHeight)}"` +
        ` opacity="0.5" preserveAspectRatio="none" data-natural-width="${fmt(img.naturalWidth)}" data-natural-height="${fmt(img.naturalHeight)}"/>`
    );
}

/**
 * 固定画像 ⇔ 下絵の切り替えの可否と、書く属性（段階6）。
 * - 固定画像（<image lcdParts="static">）→ 下絵: lcdParts を外す。下絵は svg 直下にだけ置けるので、svg 直下のときだけ
 * - 下絵（lcdParts の無い <image>）→ 固定画像: lcdParts="static" を付ける（preserveAspectRatio が無ければ none を足す）
 */
export function imageRoleToggle(doc: SvgDocument, id: string): { to: "underlay" | "image"; attrs: Record<string, string | null> } | { to: null; reason: string } {
    const el = doc.getElement(id);
    if (!el || el.localName !== "image") return { to: null, reason: "画像ではありません" };
    const kind = doc.kindOf(id);
    if (kind === "image") {
        if (el.parentElement !== doc.root) return { to: null, reason: "下絵は svg 直下にだけ置けます（先に svg 直下へ移してください）" };
        return { to: "underlay", attrs: { lcdParts: null } };
    }
    if (kind === "underlay") {
        const attrs: Record<string, string | null> = { lcdParts: "static" };
        if (!el.hasAttribute("preserveAspectRatio")) attrs.preserveAspectRatio = "none";
        return { to: "image", attrs };
    }
    return { to: null, reason: "固定画像か下絵の画像だけ切り替えられます" };
}

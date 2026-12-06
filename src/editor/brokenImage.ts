// ============================================================
// 読み込めない画像の表示（受入試験の不具合3）。React に依存しない DOM の関数だけを置く。
// 編集表示（EditLayer が入れた複製の <svg>）の <image> が読み込みに失敗したら、ブラウザの「壊れた画像」の印の代わりに、
// 範囲を示す薄い破線の枠と「画像を読み込めません」の小さな文字を出す。エディタ上だけで、文書（SVG）は変えない。
//   - 画像そのものは opacity="0" にして残す（当たり判定は残るので、クリックで選べる）
//   - 枠と文字は data-editor-label・pointer-events="none" の <g> として画像の直後に入れる（当たり判定は画像のまま）
//   - 失敗した URL を覚えておき、作り直した複製では読み込みを待たずに最初から枠にする（印がちらつかない）
// 入力欄（ImageSection）は probeImage で同じ URL を試し、読み込めなければ注意を出す。
// ============================================================

const SVG_NS = "http://www.w3.org/2000/svg";

/** 枠と文字の <g> に付ける印（値は無し） */
export const BROKEN_IMAGE_ATTR = "data-editor-broken-image";

/** 枠の中に出す文字 */
export const BROKEN_IMAGE_TEXT = "画像を読み込めません";

/** 枠の色 */
const BROKEN_IMAGE_COLOR = "#888";

/** 読み込みに失敗した URL（解決後の絶対 URL）。ページを開いている間だけ覚える */
const failedUrls = new Set<string>();

/** <image> の href（href・xlink:href の順） */
export function imageHref(img: Element): string {
    return img.getAttribute("href") ?? img.getAttributeNS("http://www.w3.org/1999/xlink", "href") ?? img.getAttribute("xlink:href") ?? "";
}

/** href をページの URL を基準に絶対 URL にする（解決できなければそのまま） */
function resolveUrl(href: string, base: string): string {
    try {
        return new URL(href, base).href;
    } catch {
        return href;
    }
}

/** 数値の属性（無い・読めない・% は null） */
function num(el: Element, name: string): number | null {
    const v = el.getAttribute(name);
    if (v === null || /%/.test(v)) return null;
    const n = parseFloat(v);
    return Number.isFinite(n) ? n : null;
}

/**
 * 画像の代わりの枠と文字を出す（すでに出ていれば何もしない）。
 * 範囲は画像の x / y / width / height。transform は画像と同じものを付ける。
 */
export function applyBrokenImagePlaceholder(img: Element): void {
    const next = img.nextElementSibling;
    if (next && next.hasAttribute(BROKEN_IMAGE_ATTR)) return;
    const doc = img.ownerDocument;
    const x = num(img, "x") ?? 0;
    const y = num(img, "y") ?? 0;
    const w = num(img, "width") ?? 0;
    const h = num(img, "height") ?? 0;
    // 壊れた画像の印を消す（当たり判定は残る）
    img.setAttribute("opacity", "0");
    const g = doc.createElementNS(SVG_NS, "g");
    g.setAttribute(BROKEN_IMAGE_ATTR, "");
    g.setAttribute("data-editor-label", "");
    g.setAttribute("pointer-events", "none");
    const tf = img.getAttribute("transform");
    if (tf) g.setAttribute("transform", tf);
    // 非表示（下絵を隠す・非表示の要素）は枠も隠す
    const display = img.getAttribute("display");
    if (display) g.setAttribute("display", display);
    if (w > 0 && h > 0) {
        const rect = doc.createElementNS(SVG_NS, "rect");
        rect.setAttribute("x", String(x));
        rect.setAttribute("y", String(y));
        rect.setAttribute("width", String(w));
        rect.setAttribute("height", String(h));
        rect.setAttribute("fill", "none");
        rect.setAttribute("stroke", BROKEN_IMAGE_COLOR);
        rect.setAttribute("stroke-opacity", "0.6");
        rect.setAttribute("stroke-width", "1");
        rect.setAttribute("stroke-dasharray", "6 4");
        // 拡大縮小しても線の太さは画面で一定
        rect.setAttribute("vector-effect", "non-scaling-stroke");
        g.appendChild(rect);
    }
    // 文字は枠の左上の内側に小さく（枠が無い・小さいときも読める大きさの下限 8）
    const size = Math.max(8, Math.min(24, (w > 0 && h > 0 ? Math.min(w, h) : 100) * 0.08));
    const text = doc.createElementNS(SVG_NS, "text");
    text.setAttribute("x", String(x + size * 0.5));
    text.setAttribute("y", String(y + size * 1.3));
    text.setAttribute("font-size", String(size));
    text.setAttribute("font-family", "sans-serif");
    text.setAttribute("fill", BROKEN_IMAGE_COLOR);
    text.textContent = BROKEN_IMAGE_TEXT;
    g.appendChild(text);
    img.after(g);
}

/** 枠と文字を外し、画像を元の見た目に戻す（後から読み込めた場合） */
export function clearBrokenImagePlaceholder(img: Element): void {
    const next = img.nextElementSibling;
    if (next && next.hasAttribute(BROKEN_IMAGE_ATTR)) {
        next.remove();
        img.removeAttribute("opacity");
    }
}

/**
 * 複製の <svg> の中の <image> を見張る。失敗したら枠にし、読み込めたら戻す。
 * 前に失敗した URL は読み込みを待たずに最初から枠にする。ページに入れる前に呼ぶ（error を取り逃がさない）。
 * 戻り値は見張りの解除。
 * @param base 相対パスの基準（ページの URL）
 */
export function watchBrokenImages(root: Element, base: string): () => void {
    const offs: Array<() => void> = [];
    for (const img of Array.from(root.getElementsByTagNameNS(SVG_NS, "image"))) {
        const href = imageHref(img);
        if (!href) continue;
        const url = resolveUrl(href, base);
        // 下絵の不透明度などで opacity 属性が付いていれば、読み込めて戻すときのために覚えておく
        const origOpacity = img.getAttribute("opacity");
        if (failedUrls.has(url)) applyBrokenImagePlaceholder(img);
        const onError = () => {
            failedUrls.add(url);
            applyBrokenImagePlaceholder(img);
        };
        const onLoad = () => {
            failedUrls.delete(url);
            clearBrokenImagePlaceholder(img);
            if (origOpacity !== null) img.setAttribute("opacity", origOpacity);
        };
        img.addEventListener("error", onError);
        img.addEventListener("load", onLoad);
        offs.push(() => {
            img.removeEventListener("error", onError);
            img.removeEventListener("load", onLoad);
        });
    }
    return () => offs.forEach((f) => f());
}

/** 試験用: 覚えている失敗した URL を消す */
export function resetBrokenImageCache(): void {
    failedUrls.clear();
}

/**
 * 画像を読み込めるか試す（入力欄の注意に使う）。相対パスはページの URL が基準。
 * 読み込めたら true、失敗したら false。空の href は true（「画像なし」は別に表示する）。
 */
export function probeImage(href: string, base: string): Promise<boolean> {
    if (!href) return Promise.resolve(true);
    const url = resolveUrl(href, base);
    if (typeof Image === "undefined") return Promise.resolve(!failedUrls.has(url));
    return new Promise((resolve) => {
        const im = new Image();
        im.onload = () => {
            failedUrls.delete(url);
            resolve(true);
        };
        im.onerror = () => {
            failedUrls.add(url);
            resolve(false);
        };
        im.src = url;
    });
}

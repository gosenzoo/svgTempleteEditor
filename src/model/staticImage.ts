// 固定画像の補助（spec.md §9）。ファイルの読み込み（データ URL への変換）は UI 側の仕事。

import { fmt, parseNum } from "./geometry/number";
import { Box } from "./geometry/bbox";
import { formatAttribute } from "./xml";

export interface StaticImageInput {
    /** data:image/png;base64,… など */
    dataUrl: string;
    /** 元画像の幅・高さ（ピクセル） */
    naturalWidth: number;
    naturalHeight: number;
    /** 置く位置（既定 0, 0） */
    x?: number;
    y?: number;
    /** 縦横比を保つ（既定 true。data-keep-ratio として保存。エンジンは読まない） */
    keepRatio?: boolean;
}

/**
 * 固定画像の要素の XML を作る。
 * `<image lcdParts="static" href=… x y width height preserveAspectRatio="none" data-keep-ratio data-natural-width data-natural-height />`
 * 範囲の初期値は位置 (0, 0)、大きさは元画像の大きさ。
 */
export function createStaticImageXml(input: StaticImageInput): string {
    const attrs: Array<[string, string]> = [
        ["lcdParts", "static"],
        ["href", input.dataUrl],
        ["x", fmt(input.x ?? 0)],
        ["y", fmt(input.y ?? 0)],
        ["width", fmt(input.naturalWidth)],
        ["height", fmt(input.naturalHeight)],
        ["preserveAspectRatio", "none"],
        ["data-keep-ratio", input.keepRatio === false ? "false" : "true"],
        ["data-natural-width", fmt(input.naturalWidth)],
        ["data-natural-height", fmt(input.naturalHeight)],
    ];
    return "<image" + attrs.map(([k, v]) => formatAttribute(k, v)).join("") + " />";
}

/** 元画像の大きさ（data-natural-width / height。無ければ null） */
export function getNaturalSize(el: Element): { width: number; height: number } | null {
    const w = parseNum(el.getAttribute("data-natural-width"));
    const h = parseNum(el.getAttribute("data-natural-height"));
    return w !== null && h !== null && w > 0 && h > 0 ? { width: w, height: h } : null;
}

/** 縦横比を保つ設定か（data-keep-ratio="true"） */
export function isKeepRatio(el: Element): boolean {
    return el.getAttribute("data-keep-ratio") === "true";
}

/**
 * 「元の大きさに戻す」ときの属性（位置は保ち、幅・高さを元の大きさにする）。
 * 元の大きさが分からなければ null。
 */
export function naturalSizeAttrs(el: Element): Record<string, string> | null {
    const n = getNaturalSize(el);
    if (!n) return null;
    return { width: fmt(n.width), height: fmt(n.height) };
}

/**
 * 縦横比を保った範囲に直す（ドラッグや入力欄で幅・高さの片方を変えたとき）。
 * @param changed 利用者が変えた方。"width" なら高さを、"height" なら幅を合わせる
 */
export function fitRatio(box: Box, ratio: number, changed: "width" | "height"): Box {
    if (!(ratio > 0)) return box;
    return changed === "width" ? { ...box, height: box.width / ratio } : { ...box, width: box.height * ratio };
}

/** データ URL の中身のおよその大きさ（バイト。base64 なら復号後の大きさ）。大きすぎる画像の注意に使う */
export function estimateDataUrlBytes(dataUrl: string): number {
    const comma = dataUrl.indexOf(",");
    const body = comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl;
    if (/;base64,/i.test(dataUrl.slice(0, comma + 1))) {
        const pad = body.endsWith("==") ? 2 : body.endsWith("=") ? 1 : 0;
        return Math.floor((body.length * 3) / 4) - pad;
    }
    return body.length;
}

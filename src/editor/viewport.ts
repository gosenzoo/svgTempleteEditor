// ============================================================
// キャンバスの表示範囲（拡大縮小・表示位置）と座標変換（spec.md §6.2）。
// 座標は3種類ある:
//   - 画面座標: ブラウザのクライアント座標（PointerEvent.clientX / clientY）
//   - ステージ座標: キャンバス枠の左上を原点にした CSS ピクセル
//   - 文書座標: テンプレートのルート <svg> の座標系（viewBox の単位。getBBox・translate と同じ）
// 次の段階（ドラッグ操作）は screenToDoc / docToScreen / docLengthToScreen を使って、
// ポインターの移動量を文書の単位に直してから doc.translate などへ渡す。
// React に依存しない純粋な関数だけを置く（単体試験の対象）。
// ============================================================

/** viewBox の値（文書座標の表示範囲） */
export interface ViewBox {
    x: number;
    y: number;
    width: number;
    height: number;
}

/** 表示の状態。文書座標 (x, y) はステージ座標 (x - viewBox.x) * zoom + panX に描かれる */
export interface ViewState {
    /** 倍率（文書の1単位が何 CSS ピクセルか） */
    zoom: number;
    /** 文書の viewBox の左上が来るステージ座標 */
    panX: number;
    panY: number;
}

/** 既定の viewBox（spec.md §6.2。1920×1080） */
export const DEFAULT_VIEW_BOX: ViewBox = { x: 0, y: 0, width: 1920, height: 1080 };

/** 倍率の下限・上限 */
export const MIN_ZOOM = 0.02;
export const MAX_ZOOM = 64;

/** viewBox 属性の文字列を読む（読めなければ既定値） */
export function parseViewBox(value: string | null | undefined, fallback: ViewBox = DEFAULT_VIEW_BOX): ViewBox {
    if (!value) return fallback;
    const n = value
        .trim()
        .split(/[\s,]+/)
        .map(Number);
    if (n.length !== 4 || n.some((v) => !Number.isFinite(v)) || n[2] <= 0 || n[3] <= 0) return fallback;
    return { x: n[0], y: n[1], width: n[2], height: n[3] };
}

/** viewBox を文字列にする */
export function formatViewBox(vb: ViewBox): string {
    return `${vb.x} ${vb.y} ${vb.width} ${vb.height}`;
}

/** 倍率を範囲内に収める */
export function clampZoom(zoom: number): number {
    return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
}

/**
 * 枠いっぱいに文書全体が入る表示（余白 margin ピクセル）。
 * @param frameWidth / frameHeight キャンバス枠の大きさ（CSS ピクセル）
 */
export function fitView(vb: ViewBox, frameWidth: number, frameHeight: number, margin = 16): ViewState {
    const w = Math.max(1, frameWidth - margin * 2);
    const h = Math.max(1, frameHeight - margin * 2);
    const zoom = clampZoom(Math.min(w / vb.width, h / vb.height));
    return {
        zoom,
        panX: (frameWidth - vb.width * zoom) / 2,
        panY: (frameHeight - vb.height * zoom) / 2,
    };
}

/** ステージ座標 → 文書座標 */
export function stageToDoc(view: ViewState, vb: ViewBox, sx: number, sy: number): { x: number; y: number } {
    return { x: (sx - view.panX) / view.zoom + vb.x, y: (sy - view.panY) / view.zoom + vb.y };
}

/** 文書座標 → ステージ座標 */
export function docToStage(view: ViewState, vb: ViewBox, x: number, y: number): { x: number; y: number } {
    return { x: (x - vb.x) * view.zoom + view.panX, y: (y - vb.y) * view.zoom + view.panY };
}

/** 枠の位置（getBoundingClientRect の left / top） */
export interface FrameOrigin {
    left: number;
    top: number;
}

/** 画面座標 → 文書座標 */
export function screenToDoc(
    view: ViewState,
    vb: ViewBox,
    frame: FrameOrigin,
    clientX: number,
    clientY: number,
): { x: number; y: number } {
    return stageToDoc(view, vb, clientX - frame.left, clientY - frame.top);
}

/** 文書座標 → 画面座標 */
export function docToScreen(view: ViewState, vb: ViewBox, frame: FrameOrigin, x: number, y: number): { x: number; y: number } {
    const s = docToStage(view, vb, x, y);
    return { x: s.x + frame.left, y: s.y + frame.top };
}

/** 文書の長さ → 画面の長さ（選択枠の線の太さを画面で一定にするときなど） */
export function docLengthToScreen(view: ViewState, length: number): number {
    return length * view.zoom;
}

/** 画面の長さ → 文書の長さ（ドラッグの移動量を文書の単位に直す） */
export function screenLengthToDoc(view: ViewState, length: number): number {
    return length / view.zoom;
}

/**
 * ステージ座標 (sx, sy) を中心に倍率を factor 倍する（ホイールでの拡大縮小）。
 * 中心の点の文書座標が画面上で動かないように表示位置を直す。
 */
export function zoomAt(view: ViewState, factor: number, sx: number, sy: number): ViewState {
    const zoom = clampZoom(view.zoom * factor);
    const k = zoom / view.zoom;
    return { zoom, panX: sx - (sx - view.panX) * k, panY: sy - (sy - view.panY) * k };
}

/** 表示位置を (dx, dy) ピクセル動かす（ドラッグでの表示位置の移動） */
export function panBy(view: ViewState, dx: number, dy: number): ViewState {
    return { ...view, panX: view.panX + dx, panY: view.panY + dy };
}

/** ホイールの量から倍率を求める（deltaY が負なら拡大。1 目盛り ≒ 100 で約 1.2 倍） */
export function wheelFactor(deltaY: number, deltaMode = 0): number {
    // deltaMode 1 は行単位、2 はページ単位
    const px = deltaMode === 1 ? deltaY * 16 : deltaMode === 2 ? deltaY * 400 : deltaY;
    return Math.pow(1.2, -px / 100);
}

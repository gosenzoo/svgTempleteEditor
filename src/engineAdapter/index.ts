// ============================================================
// engineAdapter の入口。ページ全体で1つのアダプター（ブラウザ用）を共有する。
// エンジン（public/engine）を呼ぶのはこのフォルダだけにする（spec.md §2 移植性の決まり 2）。
// ============================================================
import { createEngineAdapter, type EngineAdapter } from "./adapter";
import { createBrowserEnv, type BrowserEnvOptions } from "./browserEnv";
import type { ChangeLangOptions, EngineResult, PresetKeys, RenderPreviewInput, RenderPreviewOutput } from "./types";

export type * from "./types";
export type { EngineAdapter } from "./adapter";
export type { BrowserEnvOptions } from "./browserEnv";
export { createEngineAdapter, DEFAULT_BODY_PAGE_NAME } from "./adapter";
export { createBrowserEnv } from "./browserEnv";
export { parseSvgText } from "./svgText";
export { ENGINE_SCRIPTS, DEFAULT_VIEWBOX } from "./engineScripts";

let shared: EngineAdapter | null = null;

/** 共有のアダプターを返す（最初の呼び出しのときだけ options が使われる） */
function getShared(options?: BrowserEnvOptions): EngineAdapter {
    if (!shared) shared = createEngineAdapter(createBrowserEnv(options));
    return shared;
}

/** エンジン・フォント・プリセットを読み込む。ブラウザ専用（サーバー側で呼ばない） */
export function initEngine(options?: BrowserEnvOptions): Promise<EngineResult<object>> {
    return getShared(options).initEngine();
}

/** initEngine が成功済みか */
export function isEngineReady(): boolean {
    return shared?.isEngineReady() ?? false;
}

/** テンプレートを描く（未初期化なら先に initEngine を行う） */
export function renderPreview(
    input: RenderPreviewInput,
): Promise<EngineResult<RenderPreviewOutput>> {
    return getShared().renderPreview(input);
}

/** 直前に描いた結果の言語を切り替える */
export function changeLang(langId: number, options?: ChangeLangOptions): EngineResult<object> {
    return getShared().changeLang(langId, options);
}

/** 読み込んだプリセットのキー（未初期化なら null） */
export function getPresetKeys(): PresetKeys | null {
    return shared?.getPresetKeys() ?? null;
}

/**
 * 初期化の後に新しいフォントが読み込まれたら listener を呼ぶ（プレビューの描き直しに使う）。戻り値は購読の解除。
 * ブラウザ専用（サーバー側で呼ばない）。
 */
export function onFontsChanged(listener: () => void): () => void {
    return getShared().onFontsChanged(listener);
}

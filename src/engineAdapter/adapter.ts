// ============================================================
// engineAdapter の本体。環境（EngineEnv）を受け取って、プレビュー描画の手順をまとめる。
// 手順は流用元の public/display.html と LcdSimulator.js に合わせる（spec.md §3）:
//   スクリプト読み込み → window.lcdAnimator 生成 → フォント待ち → プリセット読み込み
//   → new Drawer() → load(6引数) → draw() → langChange()
// エンジンの例外はここで捕まえ、EngineResult の形で返す（呼び出し側は例外を気にしなくてよい）。
// ============================================================
import { DEFAULT_VIEWBOX } from "./engineScripts";
import { parseSvgText } from "./svgText";
import type {
    ChangeLangOptions,
    DrawerInstance,
    DrawParams,
    EngineEnv,
    EngineError,
    EngineErrorStage,
    EngineGlobals,
    EngineResult,
    LoadedPresets,
    PresetKeys,
    RenderPreviewInput,
    RenderPreviewOutput,
} from "./types";

/** ボディ枠に渡すときの既定のページ名（drawParams.page に設定する） */
export const DEFAULT_BODY_PAGE_NAME = "previewBody.svg";

/** 言語切替の既定値（流用元 Drawer/index.html:268-269 と同じ） */
const DEFAULT_TRANS_TIME = 500;
const DEFAULT_GAP_TIME = 0;

/** engineAdapter の操作一式 */
export interface EngineAdapter {
    /** エンジン・フォント・プリセットを読み込む（何度呼んでも1回だけ実行される） */
    initEngine(): Promise<EngineResult<object>>;
    /** initEngine が成功済みか */
    isEngineReady(): boolean;
    /** テンプレートを描いて、表示先の <svg> に入れる断片と viewBox を返す */
    renderPreview(input: RenderPreviewInput): Promise<EngineResult<RenderPreviewOutput>>;
    /** 直前に描いた結果の言語を切り替える（visible の再評価とアニメーション） */
    changeLang(langId: number, options?: ChangeLangOptions): EngineResult<object>;
    /** 読み込んだプリセットのキー（未初期化なら null） */
    getPresetKeys(): PresetKeys | null;
    /**
     * 初期化の後に新しいフォントが読み込まれた（文字の測定が変わる）ことを知らせる。戻り値は購読の解除。
     * 呼び出し側（usePreview）はこれを受けてプレビューを描き直す。1つのフォントで知らせるのは1回だけなので、
     * 描き直しが続くことはない。TextDrawer の測定のキャッシュは load() のたびに作り直される（Drawer.js の load）ので古い値は残らない。
     */
    onFontsChanged(listener: () => void): () => void;
}

/** 例外から EngineError を作る */
function toError(stage: EngineErrorStage, e: unknown): EngineError {
    const message = e instanceof Error ? e.message : String(e);
    return { stage, message, cause: e };
}

/** 失敗の戻り値を作る */
function fail(stage: EngineErrorStage, message: string, cause?: unknown): { ok: false; error: EngineError } {
    return { ok: false, error: { stage, message, cause } };
}

/** drawParams を複製する（langChange が drawParams.langId を書き換えるため、呼び出し側の値を守る） */
function cloneDrawParams(drawParams: DrawParams): DrawParams {
    if (typeof structuredClone === "function") return structuredClone(drawParams);
    return JSON.parse(JSON.stringify(drawParams)) as DrawParams;
}

/** 環境を受け取って EngineAdapter を作る */
export function createEngineAdapter(env: EngineEnv): EngineAdapter {
    let initPromise: Promise<EngineResult<object>> | null = null;
    let engine: EngineGlobals | null = null;
    let presets: LoadedPresets | null = null;
    // Drawer は使い回す（draw() が前回の生成部品のタイマーを後始末するため）
    let drawer: DrawerInstance | null = null;
    // 直前の描画が成功したか（言語切替はその結果に対して行う）
    let hasRendered = false;
    // フォントの読み込みの知らせ（初めて購読したときに環境へ1回だけ登録する）
    const fontListeners = new Set<() => void>();
    let fontsSubscribed = false;

    function onFontsChanged(listener: () => void): () => void {
        fontListeners.add(listener);
        if (!fontsSubscribed && env.onFontsLoaded) {
            fontsSubscribed = true;
            env.onFontsLoaded(() => {
                // 初期化の前（フォント待ちの最中）の読み込みは知らせない（その後の最初の描画で使われる）
                if (presets === null) return;
                for (const l of [...fontListeners]) l();
            });
        }
        return () => {
            fontListeners.delete(listener);
        };
    }

    async function doInit(): Promise<EngineResult<object>> {
        try {
            engine = await env.loadEngine();
            // langChange で window.lcdAnimator が必要（流用元 display.html:329）
            env.installAnimator(new engine.LcdAnimator());
            // TextDrawer は canvas で文字幅を測るので、描く前にフォントを読み込んでおく
            const [, loadedPresets] = await Promise.all([env.waitFonts(), env.loadPresets()]);
            presets = loadedPresets;
            return { ok: true };
        } catch (e) {
            return { ok: false, error: toError("init", e) };
        }
    }

    function initEngine(): Promise<EngineResult<object>> {
        if (!initPromise) {
            initPromise = doInit().then((result) => {
                // 失敗したら次の呼び出しでやり直せるようにする
                if (!result.ok) initPromise = null;
                return result;
            });
        }
        return initPromise;
    }

    async function renderPreview(
        input: RenderPreviewInput,
    ): Promise<EngineResult<RenderPreviewOutput>> {
        const init = await initEngine();
        if (!init.ok) return init;
        if (!engine || !presets) return fail("state", "エンジンが初期化されていません");
        hasRendered = false;

        // 毎回文字列から解析し直す（load() が要素を書き換えるため。spec.md §3）
        const template = parseSvgText(input.templateSvgText);
        if (!template.ok) return fail("parse", `編集中のSVG: ${template.message}`);
        let overlay: Element | null = null;
        if (input.overlaySvgText !== undefined && input.overlaySvgText !== "") {
            const parsed = parseSvgText(input.overlaySvgText);
            if (!parsed.ok) return fail("parse", `重ねるSVG: ${parsed.message}`);
            overlay = parsed.svg;
        }

        // ヘッダー枠・ボディ枠への割り当て。出力はボディ → ヘッダーの順に重なる（ヘッダーが上）
        let headerSVG: Element;
        let bodySVG: Element | null = null;
        if (!overlay) {
            headerSVG = template.svg; // 単独で描くときはヘッダー枠に渡し、ボディなし
        } else if (input.templateRole === "body") {
            headerSVG = overlay;
            bodySVG = template.svg;
        } else {
            headerSVG = template.svg;
            bodySVG = overlay;
        }

        const drawParams = cloneDrawParams(input.drawParams);
        const bodyPageName = input.bodyPageName ?? DEFAULT_BODY_PAGE_NAME;
        const bodySVGMap = new Map<string, Element>();
        if (bodySVG) {
            bodySVGMap.set(bodyPageName, bodySVG);
            // Drawer は drawParams.page でボディを選ぶ（Drawer.js:40-44）
            drawParams.page = bodyPageName;
        }
        if (input.langId !== undefined) drawParams.langId = input.langId;

        if (!drawer) drawer = new engine.Drawer();
        try {
            drawer.setDebug(Boolean(input.debug));
            drawer.load(
                drawParams,
                input.iconList,
                presets.numIconPresets,
                presets.iconPresets,
                headerSVG,
                bodySVGMap,
            );
        } catch (e) {
            return { ok: false, error: toError("load", e) };
        }

        let fragment: DocumentFragment;
        try {
            fragment = drawer.draw(drawParams);
        } catch (e) {
            return { ok: false, error: toError("draw", e) };
        }

        hasRendered = true;
        // 出力に viewBox は含まれないので、ヘッダー枠に渡したSVGの値を返す（流用元 display.html:332-338）
        const viewBox = headerSVG.getAttribute("viewBox") || DEFAULT_VIEWBOX;
        return { ok: true, fragment, viewBox };
    }

    function changeLang(langId: number, options: ChangeLangOptions = {}): EngineResult<object> {
        if (!drawer || !hasRendered) return fail("state", "描画済みの結果がありません");
        try {
            drawer.langChange(langId, options.transTime ?? DEFAULT_TRANS_TIME, options.gapTime ?? DEFAULT_GAP_TIME);
            return { ok: true };
        } catch (e) {
            return { ok: false, error: toError("langChange", e) };
        }
    }

    function getPresetKeys(): PresetKeys | null {
        if (!presets) return null;
        return {
            numIconPresetKeys: Object.keys(presets.numIconPresets).sort(),
            iconPresetKeys: Object.keys(presets.iconPresets).sort(),
        };
    }

    return {
        initEngine,
        isEngineReady: () => presets !== null,
        renderPreview,
        changeLang,
        getPresetKeys,
        onFontsChanged,
    };
}

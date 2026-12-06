// ============================================================
// ブラウザでの EngineEnv の実装（スクリプト・フォント・プリセットの読み込み）。
// React / Next.js には依存しない。
// ============================================================
import {
    ENGINE_GLOBAL_KEY,
    ENGINE_SCRIPTS,
    GOOGLE_FONTS_URL,
    LOCAL_FONT_FACES,
    PRELOAD_FONTS,
    PRELOAD_TEXT,
} from "./engineScripts";
import { parseSvgText } from "./svgText";
import type { EngineEnv, EngineGlobals, LoadedPresets, PresetMap } from "./types";

/** 配信先の設定 */
export interface BrowserEnvOptions {
    /** public/engine の URL（既定 "/engine"） */
    engineBaseUrl?: string;
    /** public/iconPresets の URL（既定 "/iconPresets"） */
    presetBaseUrl?: string;
    /** public/fonts の URL（既定 "/fonts"） */
    fontBaseUrl?: string;
    /** フォント待ちの上限（ミリ秒。既定 8000）。オフラインで Google Fonts が来なくても描画は進める */
    fontTimeoutMs?: number;
}

/** 読み込み中の Promise を window に置くためのキー（開発時のホットリロードでモジュールが作り直されても二重に読み込まない） */
const LOADING_PROMISE_KEY = "__svgteEngineLoading";

type EngineWindow = Window & {
    [ENGINE_GLOBAL_KEY]?: EngineGlobals;
    [LOADING_PROMISE_KEY]?: Promise<EngineGlobals>;
    lcdAnimator?: unknown;
};

/** 末尾の "/" を取り除く */
function trimSlash(url: string): string {
    return url.replace(/\/+$/, "");
}

/** 指定時間で打ち切る（打ち切ったら false） */
function withTimeout(promise: Promise<unknown>, ms: number): Promise<boolean> {
    return new Promise((resolve) => {
        const timer = setTimeout(() => resolve(false), ms);
        promise.then(
            () => {
                clearTimeout(timer);
                resolve(true);
            },
            () => {
                clearTimeout(timer);
                resolve(true);
            },
        );
    });
}

/**
 * エンジンのスクリプトを読み込む。
 * - <script async=false> をまとめて挿入する。動的に挿入したスクリプトは既定では読み込み順に関係なく
 *   実行されるが、async=false にすると挿入順に実行される（ダウンロードは並行）。
 * - エンジンは classic script の class 宣言なので、2回実行すると「既に宣言済み」で失敗する。
 *   そのため1つのページで1回だけ読み込む（window に結果と読み込み中の Promise を置く）。
 */
function loadEngineScripts(engineBaseUrl: string): Promise<EngineGlobals> {
    const w = window as EngineWindow;
    const loaded = w[ENGINE_GLOBAL_KEY];
    if (loaded) return Promise.resolve(loaded);
    const loading = w[LOADING_PROMISE_KEY];
    if (loading) return loading;

    const promise = (async () => {
        const base = trimSlash(engineBaseUrl);
        const results = await Promise.allSettled(
            ENGINE_SCRIPTS.map(
                (path) =>
                    new Promise<void>((resolve, reject) => {
                        const script = document.createElement("script");
                        script.src = `${base}/${path}`;
                        script.async = false;
                        script.dataset.svgteEngine = path;
                        script.onload = () => resolve();
                        script.onerror = () => reject(new Error(`スクリプトを読み込めません: ${script.src}`));
                        document.head.appendChild(script);
                    }),
            ),
        );
        const failed = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
        if (failed.length > 0) {
            throw new Error(failed.map((r) => String((r.reason as Error)?.message ?? r.reason)).join("\n"));
        }

        // class 宣言はグローバルの字句スコープにあるので、classic script から参照して window へ移す
        const bridge = document.createElement("script");
        bridge.textContent = `window.${ENGINE_GLOBAL_KEY} = { Drawer: Drawer, LcdAnimator: LcdAnimator };`;
        document.head.appendChild(bridge);
        const engine = w[ENGINE_GLOBAL_KEY];
        if (!engine) {
            throw new Error("エンジンのクラス（Drawer / LcdAnimator）が見つかりません");
        }
        return engine;
    })();

    w[LOADING_PROMISE_KEY] = promise;
    // 失敗したときは読み込み中の印を消す（スクリプトの一部が実行済みなら、やり直しにはページの再読み込みが必要）
    promise.catch(() => {
        if (w[LOADING_PROMISE_KEY] === promise) delete w[LOADING_PROMISE_KEY];
    });
    return promise;
}

/** フォントの CSS をページに入れ、読み込み完了を待つ */
async function loadFonts(fontBaseUrl: string, timeoutMs: number): Promise<void> {
    // Google Fonts の <link>（流用元 display.html と同じ）
    let link = document.getElementById("svgte-google-fonts") as HTMLLinkElement | null;
    if (!link) {
        link = document.createElement("link");
        link.id = "svgte-google-fonts";
        link.rel = "stylesheet";
        link.href = GOOGLE_FONTS_URL;
        const linkLoaded = new Promise<void>((resolve, reject) => {
            link!.onload = () => resolve();
            link!.onerror = () => reject(new Error("Google Fonts を読み込めません"));
        });
        document.head.appendChild(link);
        // CSS が届いてから document.fonts.load を呼ばないと、フォントの宣言が見つからない
        await withTimeout(linkLoaded, timeoutMs);
    }

    // ローカルのフォント（@font-face）
    if (!document.getElementById("svgte-local-fonts")) {
        const style = document.createElement("style");
        style.id = "svgte-local-fonts";
        const base = trimSlash(fontBaseUrl);
        style.textContent = LOCAL_FONT_FACES.map(
            (f) =>
                `@font-face { font-family: "${f.family}"; src: url("${base}/${f.file}") format("woff2"); font-weight: ${f.weight}; }`,
        ).join("\n");
        document.head.appendChild(style);
    }

    // 使うフォントを明示的に読み込み、最後に document.fonts.ready を待つ（流用元 display.html:379 と同じ）
    const done = await withTimeout(
        // 文字を渡さないと日本語のサブセット（unicode-range）が読み込まれないので、エンジンが測る「寺」「H」などを渡す（受入試験の不具合2）
        Promise.allSettled(PRELOAD_FONTS.map((spec) => document.fonts.load(spec, PRELOAD_TEXT))).then(() => document.fonts.ready),
        timeoutMs,
    );
    if (!done) console.warn("[engineAdapter] フォントの読み込みが時間内に終わりませんでした。代わりのフォントで描画します");
}

/** loadingdone で知らせ済みのフォント（同じフォントで2度知らせない = 描き直しが続かない） */
const notifiedFaces = new WeakSet<FontFace>();

/**
 * 新しいフォント（サブセットを含む）が読み込まれたら listener を呼ぶ。document.fonts の loadingdone を見る。
 * 1つのフォントで知らせるのは1回だけ。戻り値は購読の解除。
 */
function subscribeFontsLoaded(listener: () => void): () => void {
    const fonts = typeof document !== "undefined" ? document.fonts : undefined;
    if (!fonts || typeof fonts.addEventListener !== "function") return () => {};
    const handler = (e: Event) => {
        const faces = (e as Event & { fontfaces?: readonly FontFace[] }).fontfaces ?? [];
        let fresh = false;
        for (const f of faces) {
            if (f.status === "loaded" && !notifiedFaces.has(f)) {
                notifiedFaces.add(f);
                fresh = true;
            }
        }
        if (fresh) listener();
    };
    fonts.addEventListener("loadingdone", handler);
    return () => fonts.removeEventListener("loadingdone", handler);
}

/** SVG を1つフェッチして解析する */
async function fetchSvg(url: string): Promise<Element> {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`fetch failed: ${res.status} ${url}`);
    const parsed = parseSvgText(await res.text());
    if (!parsed.ok) throw new Error(`${parsed.message} (${url})`);
    return parsed.svg;
}

/** マニフェストの一覧に従ってプリセットを全件読み込む（読めないものは警告して飛ばす。流用元の loadIconPresets と同じ扱い） */
async function loadPresetsFromManifest(presetBaseUrl: string): Promise<LoadedPresets> {
    const base = trimSlash(presetBaseUrl);
    const res = await fetch(`${base}/manifest.json`);
    if (!res.ok) throw new Error(`プリセットの一覧を読み込めません: ${res.status} ${base}/manifest.json`);
    const manifest = (await res.json()) as { numIconPresets?: string[]; iconPresets?: string[] };

    const loadAll = async (keys: string[] = []): Promise<PresetMap> => {
        const map: PresetMap = {};
        await Promise.all(
            keys.map(async (key) => {
                try {
                    map[key] = await fetchSvg(`${base}/${encodeURIComponent(key)}.svg`);
                } catch (e) {
                    console.warn(`[engineAdapter] プリセットを読み込めません: ${key}`, e);
                }
            }),
        );
        return map;
    };
    const [numIconPresets, iconPresets] = await Promise.all([
        loadAll(manifest.numIconPresets),
        loadAll(manifest.iconPresets),
    ]);
    return { numIconPresets, iconPresets };
}

/** ブラウザ用の EngineEnv を作る */
export function createBrowserEnv(options: BrowserEnvOptions = {}): EngineEnv {
    const engineBaseUrl = options.engineBaseUrl ?? "/engine";
    const presetBaseUrl = options.presetBaseUrl ?? "/iconPresets";
    const fontBaseUrl = options.fontBaseUrl ?? "/fonts";
    const fontTimeoutMs = options.fontTimeoutMs ?? 8000;
    return {
        loadEngine: () => loadEngineScripts(engineBaseUrl),
        waitFonts: () => loadFonts(fontBaseUrl, fontTimeoutMs),
        loadPresets: () => loadPresetsFromManifest(presetBaseUrl),
        onFontsLoaded: (listener) => subscribeFontsLoaded(listener),
        installAnimator: (animator) => {
            // LcdPartsObj が window.lcdAnimator を直接参照する（LcdPartsObj.js:96-98）
            (window as EngineWindow).lcdAnimator = animator;
        },
    };
}

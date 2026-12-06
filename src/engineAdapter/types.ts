// ============================================================
// engineAdapter の公開型と、描画機構（public/engine）の最小限の型宣言。
// エンジンのクラスに触れるのは src/engineAdapter/ だけ（spec.md §2 移植性の決まり 2）。
// ============================================================

/** 変数リスト（drawParams.json と同じ形式。中身は任意） */
export type DrawParams = Record<string, unknown>;

/** アイコン辞書（iconList.json 形式。文中アイコン用） */
export type IconList = Record<string, unknown>;

/** 編集中のテンプレートがヘッダー用かボディ用か（重ねるSVGの前後関係を決める） */
export type TemplateRole = "header" | "body";

/** エラーが起きた段階 */
export type EngineErrorStage =
    | "init" // スクリプト・フォント・プリセットの読み込み
    | "parse" // SVG 文字列の解析
    | "load" // Drawer.load()
    | "draw" // Drawer.draw()
    | "langChange" // Drawer.langChange()
    | "state"; // 呼び出し順の誤り（未描画で言語切替など）

/** engineAdapter が返すエラー（例外は投げずにこの形で返す） */
export interface EngineError {
    stage: EngineErrorStage;
    message: string;
    /** 元の例外（あれば） */
    cause?: unknown;
}

/** 成否を表す戻り値 */
export type EngineResult<T> = ({ ok: true } & T) | { ok: false; error: EngineError };

/** renderPreview の入力 */
export interface RenderPreviewInput {
    /** 編集中のテンプレートSVG（文字列）。毎回ここから解析し直すので元は書き換えられない */
    templateSvgText: string;
    /** 重ねるSVG（任意。編集しない側） */
    overlaySvgText?: string;
    /**
     * 編集中のテンプレートの役割（既定 "header"）。重ねるSVGがあるときだけ意味を持つ。
     * - "body":   重ねるSVGをヘッダー枠（上）、編集中をボディ枠（下）に渡す
     * - "header": 編集中をヘッダー枠（上）、重ねるSVGをボディ枠（下）に渡す
     * 重ねるSVGが無いときは、役割に関係なく編集中のSVGをヘッダー枠に渡し、ボディなしで描く（spec.md §3）。
     */
    templateRole?: TemplateRole;
    /** 変数リスト。内部で複製してから渡すので、呼び出し側のオブジェクトは書き換えられない */
    drawParams: DrawParams;
    /** アイコン辞書 */
    iconList: IconList;
    /** デバッグ枠（arrange 境界など）を表示するか */
    debug?: boolean;
    /** 言語番号の上書き（指定すると drawParams.langId の代わりに使う） */
    langId?: number;
    /** ボディ枠に渡すときのページ名（drawParams.page に設定する。既定 "previewBody.svg"） */
    bodyPageName?: string;
}

/** renderPreview の成功時の中身 */
export interface RenderPreviewOutput {
    /** <defs> と内容の <g> を含む断片。表示先の <svg> にそのまま入れる（言語切替のアニメーションはこの要素に掛かる） */
    fragment: DocumentFragment;
    /** 表示先の <svg> に設定する viewBox（ヘッダー枠に渡したSVGの値。無ければ既定値） */
    viewBox: string;
}

/** changeLang の入力 */
export interface ChangeLangOptions {
    /** アニメーションの時間（ミリ秒。既定 500） */
    transTime?: number;
    /** 消失から出現までの間（ミリ秒。既定 0） */
    gapTime?: number;
}

/** 読み込んだプリセットのキー一覧 */
export interface PresetKeys {
    numIconPresetKeys: string[];
    iconPresetKeys: string[];
}

// ------------------------------------------------------------
// 描画機構の最小限の型（public/engine/main/Drawer.js, utility/Animator.js）
// ------------------------------------------------------------

/** プリセット: キー（拡張子なしのファイル名）→ SVG 要素 */
export type PresetMap = Record<string, Element>;

/** Drawer のインスタンスのうち、エディタが使う部分 */
export interface DrawerInstance {
    load(
        drawParams: DrawParams,
        iconList: IconList,
        numIconPresets: PresetMap,
        iconPresets: PresetMap,
        headerSVG: Element,
        bodySVGMap: Map<string, Element>,
    ): void;
    draw(drawParams: DrawParams): DocumentFragment;
    langChange(newLangId: number, transTime: number, gapTime: number): void;
    setDebug(value: boolean): void;
}

/** エンジンのグローバルなクラス（classic script の class 宣言なので window のプロパティにはならない） */
export interface EngineGlobals {
    Drawer: new () => DrawerInstance;
    LcdAnimator: new () => unknown;
}

/** 読み込んだプリセット一式 */
export interface LoadedPresets {
    numIconPresets: PresetMap;
    iconPresets: PresetMap;
}

/**
 * 環境に依存する処理（ブラウザでの実装は browserEnv.ts。試験では偽物に差し替える）
 */
export interface EngineEnv {
    /** エンジンのスクリプトを読み込み、クラスを返す */
    loadEngine(): Promise<EngineGlobals>;
    /** フォントの読み込み完了を待つ */
    waitFonts(): Promise<void>;
    /** プリセットを全件読み込む */
    loadPresets(): Promise<LoadedPresets>;
    /**
     * 新しいフォントが読み込まれたら listener を呼ぶ（戻り値は購読の解除）。
     * 初期化の後に日本語のサブセットなどが読み込まれると文字の測定が変わるので、プレビューを描き直すのに使う。
     * 無い環境（試験の偽物など）では知らせない。
     */
    onFontsLoaded?(listener: () => void): () => void;
    /** window.lcdAnimator を設定する（langChange のアニメーションで必須） */
    installAnimator(animator: unknown): void;
}

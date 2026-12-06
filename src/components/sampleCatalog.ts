// ============================================================
// サンプル（public/samples/）の一覧。メニューの「サンプルから開く」「重ねるSVG」と、URL の ?sample= で使う。
// ============================================================

/** サンプルのテンプレート1件 */
export interface SampleTemplate {
    /** 選択肢の値（一意） */
    id: string;
    /** 表示タイプ（public/samples/ の下のフォルダ名） */
    displayType: string;
    /** ヘッダー用かボディ用か */
    role: "header" | "body";
    /** ファイル名（ボディのときは drawParams.page の値にもなる） */
    fileName: string;
    /** public からの URL */
    url: string;
}

/** 表示タイプ（流用元 public/Drawer/pageInput/ のフォルダ） */
export const SAMPLE_DISPLAY_TYPES = ["tokyu", "JR_central"] as const;

/** ボディのファイル名（流用元の pageNameList.json の5件 + infoMessage・trainTypeChange） */
export const SAMPLE_BODY_FILES = [
    "defaultLineSVG.svg",
    "overLineSVG.svg",
    "transfers.svg",
    "platform.svg",
    "doorAnim.svg",
    "infoMessage.svg",
    "trainTypeChange.svg",
] as const;

/** 全サンプル（表示タイプごとにヘッダー1 + ボディ7） */
export const SAMPLE_TEMPLATES: SampleTemplate[] = SAMPLE_DISPLAY_TYPES.flatMap((displayType) => [
    {
        id: `${displayType}/header/headerSVG.svg`,
        displayType,
        role: "header" as const,
        fileName: "headerSVG.svg",
        url: `/samples/${displayType}/header/headerSVG.svg`,
    },
    ...SAMPLE_BODY_FILES.map((fileName) => ({
        id: `${displayType}/body/${fileName}`,
        displayType,
        role: "body" as const,
        fileName,
        url: `/samples/${displayType}/body/${fileName}`,
    })),
]);

/** サンプルの変数リストとアイコン辞書 */
export const SAMPLE_DRAW_PARAMS_URL = "/samples/drawParams.json";
export const SAMPLE_ICON_LIST_URL = "/samples/iconList.json";

/** 言語番号の選択肢（テンプレートの式で使われている langId は 0〜4） */
export const LANG_IDS = [0, 1, 2, 3, 4] as const;

/** 選んだテンプレートに既定で重ねる相手（ボディならヘッダー、ヘッダーなら defaultLineSVG） */
export function defaultOverlayFor(template: SampleTemplate): SampleTemplate | undefined {
    const counterpartId =
        template.role === "body"
            ? `${template.displayType}/header/headerSVG.svg`
            : `${template.displayType}/body/defaultLineSVG.svg`;
    return SAMPLE_TEMPLATES.find((t) => t.id === counterpartId);
}

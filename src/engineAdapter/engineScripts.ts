// ============================================================
// 描画機構のスクリプトの読み込み順とフォントの設定。
// 手本は流用元の public/display.html:37-60（docs/survey/A-drawer-core.md §10.1、
// D-generators-templates.md §3.4）。Drawer/index.html と manuals/API.md は古いので使わない。
// ============================================================

/** public/engine/ からの相対パス。この順に実行する必要がある（後のファイルが前のクラスを参照する） */
export const ENGINE_SCRIPTS: readonly string[] = [
    "utility/Animator.js",
    "utility/TextDrawer.js",
    "utility/NumIconDrawer.js",
    "utility/IconDrawer.js", // Drawer/index.html には無いが Drawer.load が new IconDrawer するので必須
    "utility/ExprParser.js",
    "utility/MulShadowUtil.js",
    "objects/LcdPartsObj.js",
    "objects/GObj.js",
    "objects/StaticObj.js",
    "objects/GroupObj.js",
    "objects/TextBoxObj.js",
    "objects/TextBlockObj.js",
    "objects/ArrangeObj.js",
    "objects/SlotObj.js",
    "objects/GenerateObj.js",
    // 生成部品の生成関数
    "generators/colorChanger.js",
    "generators/createRail.js",
    "generators/createPlatform.js",
    "generators/createTrain.js",
    "generators/TransferWidget.js",
    "generators/generators.js",
    "objects/NumIconObj.js",
    "main/Drawer.js",
];

/**
 * 読み込み後にエンジンのクラスを受け取るグローバル変数名。
 * class 宣言は window のプロパティにならないため、最後に小さな classic script を実行して
 * ここへ参照を移す（エンジンのファイルは書き換えない）。
 */
export const ENGINE_GLOBAL_KEY = "__svgteEngine";

/** Google Fonts（流用元 display.html:9 と同じ指定） */
export const GOOGLE_FONTS_URL =
    "https://fonts.googleapis.com/css2?family=BIZ+UDGothic:wght@400;700&family=M+PLUS+1:wght@100;200;300;400;500;600;700;800;900&display=swap";

/** ローカルのフォント（public/fonts/。流用元 display.html:10-14 と同じ） */
export const LOCAL_FONT_FACES: readonly { family: string; file: string; weight: string }[] = [
    { family: "Overused Grotesk", file: "OverusedGrotesk-SemiBold.woff2", weight: "600" },
];

/**
 * 描画前に読み込みを済ませておくフォント（document.fonts.load に渡す指定）。
 * CSS で宣言しただけのフォントは使われるまで読み込まれず、document.fonts.ready だけでは
 * 待てないため、明示的に読み込む。TextDrawer は canvas で文字幅を測るので、未読み込みだと位置がずれる。
 */
export const PRELOAD_FONTS: readonly string[] = [
    '400 16px "BIZ UDGothic"',
    '700 16px "BIZ UDGothic"',
    '400 16px "M PLUS 1"',
    '700 16px "M PLUS 1"',
    '600 16px "Overused Grotesk"',
];

/**
 * PRELOAD_FONTS を読み込むときに一緒に渡す文字（document.fonts.load の第2引数）。
 * Google Fonts の日本語フォントは unicode-range で細かいサブセットに分かれており、文字を指定しない
 * document.fonts.load は日本語の部分を読み込まない。エンジンの TextDrawer.measureCapHeightRatio は
 * 日本語なら「寺」、英語などは「H」を canvas に描いて高さを測る（文字の大きさの基準）ので、この2文字は必ず入れる。
 * あとは文字幅の測定（getTextWidth）でよく使う英数字・かな・駅名に多い漢字。ここに無い文字のサブセットが
 * 後から読み込まれた場合は、engineAdapter の onFontsChanged でプレビューを描き直す。
 */
export const PRELOAD_TEXT =
    "寺H" +
    "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz.,:-/()&'" +
    "あいうえおかきくけこさしすせそたちつてとなにぬねのはひふへほまみむめもやゆよらりるれろわをんがぎぐげござじずぜぞだぢづでどばびぶべぼぱぴぷぺぽゃゅょっー" +
    "アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロワヲンガギグゲゴザジズゼゾダヂヅデドバビブベボパピプペポャュョッ" +
    "漢字駅行各停急快速特通勤準直線方面番号車両次終着発東西南北京都横浜新宿渋谷品川上野大中小田町目黒川崎山手乗換出口";

/** 出力に viewBox が無いときの既定値（spec.md §6.2 既定 1920×1080） */
export const DEFAULT_VIEWBOX = "0 0 1920 1080";

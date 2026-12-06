// ============================================================
// 生成部品（lcdParts="generate"）の genfunc ごとの引数（genfunc-params の中身）の定義。
// 既定値は generators.js の RAIL_DEFAULTS / PLATFORM_DEFAULTS / TRAIN_DEFAULTS / APPROACH_DEFAULTS。
// 根拠: D §1.4〜§1.6、public/engine/generators/*.js
// ============================================================
import type { GenfuncDef, JsonKeyDef, JsonValueType } from "./types";

const N: JsonValueType = { kind: "number" };
const C: JsonValueType = { kind: "color" };
const B: JsonValueType = { kind: "boolean" };

/** 引数を短く書く */
function p(
    key: string,
    label: string,
    type: JsonValueType,
    def: unknown,
    description: string,
    source: string,
    extra: Partial<JsonKeyDef> = {},
): JsonKeyDef {
    return { key, label, type, default: def, description, status: "active", source: [source], ...extra };
}

/** 線路（rail） */
const RAIL_PARAMS: readonly JsonKeyDef[] = [
    p("railWidth", "レールの間隔", N, 20, "2本のレールの代表点の間隔。", "D §1.4"),
    p("railThickness", "レールの高さ", N, 6, "レールの矩形の高さ。", "D §1.4"),
    p("numSleepers", "枕木の本数", { kind: "number", integer: true, min: 2 }, 64, "枕木の本数。", "D §1.4", {
        caution: "2 未満だと例外になり何も描かれない。",
    }),
    p("sleeperWidth", "枕木の幅", N, 10, "枕木の幅。", "D §1.4"),
    p("sleeperDepth", "枕木の奥行", N, 45, "枕木の奥行（上面の縦の長さ）。", "D §1.4"),
    p("sleeperHeight", "枕木の前面の高さ", N, 4, "枕木の前面の高さ。", "D §1.4", { caution: "0 以下だと例外になる。" }),
    p("vanishY", "消失点 Y", N, -3000, "消失点の Y（anchorY からの相対。上が負）。", "D §1.4"),
    p("railHeight", "レールの前面の高さ", N, 4, "レールの前面の高さ。", "D §1.4"),
    p("drawWidth", "描く幅", N, 1920, "描く幅。消失点の X は drawWidth / 2。", "D §1.4", { caution: "0 以下だと例外になる。" }),
    p("anchorX", "基準 X", N, 0, "配置の X。", "D §1.4", { innerDefault: 0 }),
    p("anchorY", "基準 Y", N, 837, "配置の Y（枕木の前面の上端がここに来る）。", "D §1.4", { innerDefault: 0 }),
    p("railMidOffset", "レールの中間線のずれ", N, 3, "レールの中間線を枕木の中央から下へずらす量。", "D §1.4", { innerDefault: 0 }),
    p("railOutlineWidth", "レールの輪郭線の太さ", N, 1, "レールの上端の輪郭線の太さ（0 以下で描かない）。", "D §1.4", { innerDefault: 1 }),
    p("colorSleeper", "枕木の上面の色", C, "#cfcfcfff", "枕木の上面の色。", "D §1.4", { innerDefault: "#d9d9d9" }),
    p("colorSleeperSide", "枕木の前面・側面の色", { kind: "color", nullable: true }, "#9e9e9eff", "枕木の前面・側面の色。null なら colorSleeper を 0.85 倍に暗くした色。", "D §1.4", {
        innerDefault: null,
        caution: "null のときの暗くする計算は6桁の16進の色だけに対応。",
    }),
    p("colorRail", "レールの色", C, "#cfcfcfff", "レール本体の色。", "D §1.4", { innerDefault: "#d9d9d9" }),
    p("colorRailFront", "レールの前面の色", C, "#505050ff", "レールの前面の色。", "D §1.4", { innerDefault: "#8c8c8c" }),
    p("colorRailOutline", "レールの輪郭線の色", C, "#6e6e6eff", "レールの上端の輪郭線の色。", "D §1.4", { innerDefault: "#000000" }),
    p("sleepersBaseY", "枕木の底面の Y", N, undefined, "枕木の底面のローカルの Y。", "D §1.4", {
        defaultNote: "なし（数値でなければ max(anchorY + vanishY + 200, railThickness × 2)）",
    }),
];

/** ホーム（platform） */
const PLATFORM_COLOR_KEYS: readonly JsonKeyDef[] = [
    p("topFill", "上面の色", C, "#e6e6e6ff", "上面の色。", "D §1.5"),
    p("frontFill", "前面の色", C, "#a9a9a9ff", "足場の前面の色。", "D §1.5"),
    p("outline", "外枠の色", C, "#333333", "外枠の色。", "D §1.5"),
    p("baseBody", "台座の色", C, "#858585ff", "台座（グラデーション）の色。", "D §1.5"),
    p("baseShadow", "台座の影の色", C, "#6f6f6fff", "台座の上部の影の色。", "D §1.5"),
    p("yellow", "黄色い線の色（効かない）", C, "#ffdd00", "読まれるが描かれない（黄色い線は未実装）。", "D §1.5", { status: "dead" }),
];

const PLATFORM_PARAMS: readonly JsonKeyDef[] = [
    p("width", "幅", N, 1828, "ホームの幅。", "D §1.5"),
    p("depth", "奥行", N, 260, "上面の奥行（Y 方向の長さ）。", "D §1.5"),
    p("vanishX", "消失点 X", N, 960, "消失点の X（ホームのローカル座標）。", "D §1.5"),
    p("vanishY", "消失点 Y", N, -2800, "消失点の Y（ホームのローカル座標）。", "D §1.5"),
    p("foothHeight", "足場の前面の高さ", N, 15, "足場の前面の高さ（綴りは footh）。", "D §1.5"),
    p("outlineWidth", "外枠の太さ", N, 2, "外枠の線の太さ。", "D §1.5"),
    p("yellowWidth", "黄色い線の幅（効かない）", N, 6, "読まれるが描かれない。", "D §1.5", { status: "dead" }),
    p("yellowOffset", "黄色い線の位置（効かない）", N, 14, "読まれるが描かれない。", "D §1.5", { status: "dead" }),
    p("yellowDashLength", "黄色い線の破線の長さ（効かない）", N, 20, "読まれるが描かれない。", "D §1.5", { status: "dead" }),
    p("baseShadowHeight", "台座の影の高さ", N, 10, "台座の上部の影の高さ。", "D §1.5"),
    p("baseBodyHeight", "台座の高さ", N, 33, "台座の高さ。", "D §1.5"),
    p("baseBlurLength", "台座のフェードの長さ", N, 10, "台座の下端のフェードの長さ。", "D §1.5"),
    p("baseOffset", "台座の内側のずれ", N, 4, "台座の左右の内側へのずれ。", "D §1.5"),
    p("anchorX", "基準 X", N, 46, "基準点の X。", "D §1.5"),
    p("anchorY", "基準 Y", N, 737, "基準点の Y。", "D §1.5"),
    p(
        "referencePos",
        "基準点の位置",
        {
            kind: "enum",
            options: [
                { value: "front", label: "前", description: "足場の前面の下底の左端" },
                { value: "back", label: "奥", description: "上面の奥側の左端" },
            ],
        },
        "front",
        "基準点（anchorX・anchorY）をどこにするか。台形の作り方も変わる。",
        "D §1.5",
    ),
    p("colors", "色", { kind: "object", keys: PLATFORM_COLOR_KEYS, merge: "replace" }, undefined, "色の一式。", "D §1.5", {
        defaultNote: "各キーの既定値",
        caution: "丸ごと置き換わる（浅いマージ）ので、一部だけ書くと残りの色が未定義になる。書くときは全キーを書く。",
    }),
    p("hideTop", "上面の奥を隠す", B, true, "上面の奥側の辺を描かず、フェードさせる。", "D §1.5", { innerDefault: false }),
    p("hideBottom", "下側を隠す", B, false, "足場の前面・台座・前面の枠を描かない。", "D §1.5", { innerDefault: false }),
    p("platformEdgeFadeLen", "上面のフェードの長さ", N, 20, "上面の塗りのフェードの長さ（0 以下でフェードなし）。", "D §1.5", { innerDefault: 0 }),
    p("platformEdgeFadeStart", "上面のフェードの開始", N, 10, "上面のフェードの開始位置のずれ。", "D §1.5", { innerDefault: 0 }),
    p("outlineFadeLen", "外枠のフェードの長さ", N, 20, "外枠のフェードの長さ。", "D §1.5", { innerDefault: 0 }),
    p("outlineFadeStart", "外枠のフェードの開始", N, 5, "外枠のフェードの開始位置のずれ。", "D §1.5", { innerDefault: 0 }),
];

/** 列車（train） */
const LINE_LABEL_KEYS: readonly JsonKeyDef[] = [
    p("lineIcon", "アイコン", { kind: "string" }, "", "路線のアイコン（文中アイコンの書き方。例 \":M:\"）。", "D §1.6"),
    p("name", "路線名", { kind: "string" }, "", "上段（日本語）の路線名。", "D §1.6"),
    p("eng", "路線名（英語）", { kind: "string" }, "", "下段（英語）の路線名。", "D §1.6"),
];

const HIGHLIGHT_KEYS: readonly JsonKeyDef[] = [
    p("height", "高さ", N, 90, "強調号車の高さ。", "D §1.6"),
    p("depth", "奥行", N, 30, "強調号車の奥行。", "D §1.6"),
    p("colorSideFace", "妻面の色", C, "#313131ff", "強調号車の妻面（車端）の色。", "D §1.6"),
    p("colorMainFace", "側面の色", C, "#4e4e4eff", "強調号車の側面の色。", "D §1.6"),
    p("colorTopFace", "上面の色", C, "#7d7d7dff", "強調号車の上面の色。", "D §1.6"),
    p("colorEdges", "境界線の色", C, "#a4a4a4ff", "強調号車の側面と上面の境界線の色。", "D §1.6"),
];

const LABEL_STYLE_DEFAULT = { fill: "#000000", fontFamily: "sans-serif", fontWeight: "bold", textAnchor: "middle" };

const TRAIN_PARAMS: readonly JsonKeyDef[] = [
    // train だけの引数（generators.js が取り出してから残りを createTrain に渡す）
    p("approach", "入線のアニメーション", B, false, "true で入線のアニメーション（画面外から滑り込んで停車する）。", "D §1.6"),
    p("highlightMixColor", "強調号車に混ぜる色", { kind: "string" }, "", "空でなければ、強調号車の4色の色相・彩度をこの色にする（明るさは元の色）。", "D §1.6"),
    p(
        "lineLabel",
        "路線名の表示",
        { kind: "object", keys: LINE_LABEL_KEYS, merge: "replace" },
        null,
        "{lineIcon, name, eng} を書くと、列車の上に路線名を描く（向かいの列車など）。",
        "D §1.6",
        { caution: "使うときは wholeLength も書く（無いと位置が NaN になる）。" },
    ),
    p("stopDuration", "停車の秒数", N, 10, "入線のアニメーションで停車を表示する秒数。", "D §1.6", { caution: "approach が true のときだけ効く。" }),
    p("slideOffset", "画面外からの距離", N, 1920, "入線を始める画面外からの距離（px）。", "D §1.6", { caution: "approach が true のときだけ効く。" }),
    p("slideSpeed", "入線の速度", N, 1200, "入線の速度（px/秒）。入線の時間 = max(0.05, slideOffset / max(1, slideSpeed))。", "D §1.6", {
        caution: "approach が true のときだけ効く。",
    }),
    p("easing", "入線の加減速", { kind: "string", suggestions: ["cubic-bezier(0.3, 0.5, 0.7, 1)", "linear", "ease-out"] }, "cubic-bezier(0.3, 0.5, 0.7, 1)", "入線の CSS イージング。", "D §1.6", {
        caution: "approach が true のときだけ効く。",
    }),
    // createTrain の引数
    p("carLength", "1両の長さ", N, 154, "1両の長さ。", "D §1.6"),
    p("height", "側面の高さ", N, 66, "側面の高さ。", "D §1.6"),
    p("depth", "上面の奥行", N, 30, "上面の奥行。", "D §1.6"),
    p("cars", "両数", { kind: "number", integer: true, min: 0 }, 10, "両数。", "D §1.6"),
    p("vanishY", "消失点 Y", N, -2000, "消失点の Y（X は編成の中央）。", "D §1.6"),
    p("gap", "車両の間隔", N, 5, "車両どうしの間隔。", "D §1.6"),
    p("margin", "内部の余白", N, 40, "内部の座標の余白（最終位置は baseX・baseY で合わせるので見た目は変わらない）。", "D §1.6", { innerDefault: 40 }),
    p("strokeWidth", "境界線の太さ", N, 2.5, "側面・上面の境界線の太さ（外形線は max(1.5, strokeWidth)）。", "D §1.6", { innerDefault: 1.5 }),
    p("colorSideFace", "妻面の色", C, "#a9a9a9ff", "妻面（車端）の色。", "D §1.6", { innerDefault: "#666666" }),
    p("colorMainFace", "側面の色", C, "#d7d7d7ff", "側面の色。", "D §1.6", { innerDefault: "#999999" }),
    p("colorTopFace", "上面の色", C, "#efefefff", "上面の色。", "D §1.6", { innerDefault: "#c9c9c9" }),
    p("colorEdges", "境界線の色", C, "#ffffffff", "側面と上面の境界線の色。", "D §1.6", { innerDefault: "#e2e2e2" }),
    p("shadowPos", "影の位置", N, 10, "影の下端の位置（底辺から下へ）。", "D §1.6", { innerDefault: 10 }),
    p("shadowDepth", "影の奥行", N, 30, "影の奥行。", "D §1.6", { innerDefault: 24 }),
    p("shadowColor", "影の色", C, "rgba(0,0,0,1)", "影の色。", "D §1.6", { innerDefault: "rgba(0,0,0,0.18)" }),
    p("baseX", "基準 X", N, 1750, "基準点の X。", "D §1.6", { innerDefault: 0 }),
    p("baseY", "基準 Y", N, 818, "基準点の Y（側面の底辺）。", "D §1.6", { innerDefault: 0 }),
    p(
        "baseMode",
        "基準点の位置",
        {
            kind: "enum",
            options: [
                { value: "left", label: "左端", description: "入線は右から" },
                { value: "right", label: "右端", description: "入線は左から" },
            ],
        },
        "right",
        "基準点を編成の左端・右端のどちらにするか。入線の向きにも使う。",
        "D §1.6",
        { innerDefault: "left" },
    ),
    p("highlightCarId", "強調する号車", { kind: "number", integer: true, min: 0 }, 0, "強調する号車の添字（0 から）。範囲外・数値でなければ強調しない。", "D §1.6", {
        innerDefault: null,
    }),
    p("highlight", "強調号車の形と色", { kind: "object", keys: HIGHLIGHT_KEYS, merge: "oneLevel" }, undefined, "強調号車の形と色。", "D §1.6", {
        defaultNote: "各キーの既定値",
        caution: "既定値と1段だけ混ぜるので、一部のキーだけ書いてよい。",
    }),
    p("highlightBlinkMs", "強調の点滅の間隔", N, 500, "強調の点滅の半周期（ミリ秒。SMIL の dur はこの2倍）。", "D §1.6", { innerDefault: 800 }),
    p("animate", "animate（効かない）", B, false, "常に false に上書きされるので効かない（入線は approach を使う）。", "D §1.6", { status: "dead" }),
    p("animStartX", "animStartX（効かない）", N, 300, "animate 専用なので効かない。", "D §1.6", { status: "dead", innerDefault: null }),
    p("animInitialSpeed", "animInitialSpeed（効かない）", N, 1200, "animate 専用なので効かない。", "D §1.6", { status: "dead", innerDefault: 800 }),
    p(
        "carLabels",
        "号車番号",
        { kind: "array", item: { kind: "string" }, nullable: true },
        ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10"],
        "号車番号の並び。null で号車番号を描かない。",
        "D §1.6",
        // createTrain: carLabels.length === cars のときだけ号車番号を描く
        {
            innerDefault: null,
            caution: "長さが cars と一致しないと描かれない。cars を 10 以外にするときは、同じ数の carLabels も書く。",
        },
    ),
    p("textDrawer", "textDrawer（指定不要）", { kind: "object", keys: [] }, undefined, "文字の描画に使う内部の部品。エンジンが入れるので JSON で書く意味はない。", "D §1.6", {
        status: "dead",
        defaultNote: "エンジンが入れる",
    }),
    p("labelHeightNormal", "号車番号の高さ", N, 76, "号車番号の高さ。", "D §1.6", { innerDefault: 20 }),
    p("labelHeightHighlight", "強調号車の番号の高さ", N, 105, "強調号車の番号の高さ。", "D §1.6", { innerDefault: 24 }),
    p("labelBottomOffset", "号車番号の下端", N, -10, "号車番号の下端 = 底辺 + この値。", "D §1.6", { innerDefault: -10 }),
    p("labelWidth", "号車番号の幅", N, 120, "号車番号の幅（車両の中央に置く）。", "D §1.6", { innerDefault: 80 }),
    p(
        "labelStyleNormal",
        "号車番号の書式",
        { kind: "object", keys: [], merge: "replace" },
        LABEL_STYLE_DEFAULT,
        "号車番号の書式（data-style と同じ書き方）。",
        "D §1.6",
        { innerDefault: {}, caution: "丸ごと置き換わるので、書くときは fontFamily などもすべて書く。" },
    ),
    p("highlightLabelFill", "強調号車の番号の点滅色", C, "#ffffffff", "強調号車の番号の点滅の色。", "D §1.6", { innerDefault: "#ffffffff" }),
    p("drawLine", "帯を描く", B, true, "側面の帯を描く。", "D §1.6", { innerDefault: false }),
    p("lineThickness", "帯の太さ", N, 12, "帯の太さ（0 以下で描かない）。", "D §1.6", { innerDefault: 10 }),
    p("lineOffset", "帯の位置", N, 0, "帯の下辺 = 底辺 − この値。", "D §1.6", { innerDefault: 0 }),
    p("highlightLineThickness", "強調号車の帯の太さ", N, 12, "強調号車の帯の太さ。", "D §1.6", { innerDefault: 10 }),
    p("highlightLineOffset", "強調号車の帯の位置", N, 0, "強調号車の帯の位置。", "D §1.6", { innerDefault: 0 }),
    p("lineColor", "帯の色", C, "#ff4d4dff", "帯の色。", "D §1.6", { innerDefault: "#ff4d4dff" }),
    p("wholeLength", "編成の全長", N, undefined, "lineLabel の中央寄せにだけ使う編成の全長。", "D §1.6", {
        defaultNote: "なし（自動では計算されない）",
        caution: "lineLabel を使うときは必ず書く。",
    }),
];

/** genfunc の定義 */
export const GENFUNC_DEFS: readonly GenfuncDef[] = [
    {
        name: "rail",
        label: "線路",
        description: "遠近法で描いた線路1本（枕木とレール）。",
        params: RAIL_PARAMS,
        // generators.js: {...RAIL_DEFAULTS, ...params}（浅いマージ）。読者向けに平易に言い換える
        mergeNote: "書いた引数だけが初期値と置き換わる（書かなかった引数は初期値のまま）。",
        example: '{"anchorY": 837, "numSleepers": 64}',
        cautions: ["numSleepers が 2 未満、sleeperHeight・drawWidth が 0 以下だと例外になり何も描かれない。"],
        source: ["D §1.4"],
    },
    {
        name: "platform",
        label: "ホーム",
        description: "遠近法で描いたホーム（上面・足場の前面・台座）。",
        params: PLATFORM_PARAMS,
        // generators.js: {...PLATFORM_DEFAULTS, ...params}（浅いマージ。colors は中まで混ぜない）
        mergeNote: "書いた引数だけが初期値と置き換わる。colors は中のキーごとではなく丸ごと置き換わる。",
        example: '{"anchorX": 46, "anchorY": 737, "width": 1828}',
        cautions: [
            "colors は一部だけ書くと残りの色が未定義になる。",
            "黄色い線の引数（yellowWidth・yellowOffset・yellowDashLength・colors.yellow）は描かれない。",
        ],
        source: ["D §1.5"],
    },
    {
        name: "train",
        label: "列車",
        description:
            "車両の編成。approach で入線のアニメーション、highlightCarId で強調号車、lineLabel で列車の上の路線名を描く。",
        params: TRAIN_PARAMS,
        // generators.js: {...TRAIN_DEFAULTS, ...rest, highlight}。highlight だけ {...既定値.highlight, ...引数.highlight}
        mergeNote:
            "書いた引数だけが初期値と置き換わる。オブジェクトの引数（labelStyleNormal など）は丸ごと置き換わるが、highlight だけは中のキーごとに初期値と混ぜる。",
        // cars を変数にするときは carLabels も同じ長さで渡す（長さが違うと号車番号が描かれない）
        example:
            '{"cars": "#{platform.train.cars}", "carLabels": "#{platform.train.carLabels}", "highlightCarId": "#{platform.train.highlightCarId}", "baseX": 1750, "baseY": 818}',
        cautions: [
            "animate・animStartX・animInitialSpeed は効かない（常に animate=false）。",
            "lineLabel を使うときは wholeLength も書く。",
            "carLabels の長さが cars と一致しないと号車番号は描かれない。",
            "labelStyleNormal は丸ごと置き換わる。",
            "highlightMixColor の色の合成はブラウザの DOM（document.body）が必要。",
        ],
        source: ["D §1.6"],
    },
];

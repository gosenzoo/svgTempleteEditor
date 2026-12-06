// ============================================================
// 固定画像・生成部品・関数・乗算影の属性と、どこからも読まれない属性（効かない属性）の登録。
// 根拠: A §3（関数）、A §7（static / generate）、C §5（mulShadow）、D §1（generate）、D §2.4（死んだ属性）
// ============================================================
import type { AttrDef } from "../types";
import { KIND_IDS } from "../kinds";
import { BOOL, attr, enumType, num } from "./helpers";

/** 固定画像 */
const image: AttrDef[] = [
    attr({
        name: "data-keep-ratio",
        label: "縦横比を保つ",
        category: "geometry",
        kinds: ["image"],
        type: BOOL,
        default: "false",
        description: "エディタで大きさを変えるとき、元画像の縦横比を保つか（spec.md §9）。エンジンは読まない。",
        status: "editorOnly",
        source: ["spec.md §9"],
    }),
];

/** 生成部品 */
const generate: AttrDef[] = [
    attr({
        name: "genfunc",
        label: "生成関数",
        category: "kindSpecific",
        kinds: ["generate"],
        type: enumType([
            ["rail", "線路", "遠近法の枕木とレール1本"],
            ["platform", "ホーム", "上面・前面・台座"],
            ["train", "列車", "車両の編成（入線のアニメーション・強調号車・路線名つき）"],
        ]),
        required: true,
        description: "使う生成関数の名前。",
        caution: "無い名前だと警告を出して何も描かない。",
        source: ["A §7.2", "D §1.2"],
    }),
    attr({
        name: "genfunc-params",
        label: "引数（JSON）",
        category: "kindSpecific",
        kinds: ["generate"],
        format: "jsonRef",
        type: { kind: "json", schema: "genfuncParams" },
        default: "{}",
        description:
            "生成関数の引数を JSON で書く。書かなかった引数は関数の既定値になる。文字列の値の全体が \"#{パス}\" なら変数の値を型を保ったまま渡し（配列・数値も可。未定義ならその引数を省く）、文中に #{…} を含む文字列は文字列として埋め込む。",
        caution: "$引数 は使えない。JSON として読めないと何も描かない。null は既定値を上書きする（例: \"carLabels\": null で号車番号を描かない）。",
        args: "notAllowed",
        source: ["A §7.3", "D §1.3"],
    }),
];

/** 関数定義・呼び出し */
const func: AttrDef[] = [
    attr({
        name: "lcd-funcDef",
        label: "関数の名前",
        category: "kindSpecific",
        kinds: ["funcDef"],
        type: { kind: "string" },
        required: true,
        description: "関数の名前。呼び出し側の lcd-funcCall に書く。",
        caution: "svg 直下に置いたものだけが定義になる。同じ名前があると後の定義が使われる。",
        managed: true,
        source: ["A §3.1"],
    }),
    attr({
        name: "lcd-funcCall",
        label: "呼び出す関数",
        category: "kindSpecific",
        kinds: ["funcCall"],
        type: { kind: "string" },
        required: true,
        description: "呼び出す関数の名前（同じSVGファイルの lcd-funcDef）。",
        caution: "未定義の名前はそのまま残り、描かれない。",
        ref: "funcName",
        source: ["A §3.1"],
    }),
    ...(["x", "y", "width", "height"] as const).map((name) =>
        attr({
            name,
            label: { x: "左端 X", y: "上端 Y", width: "幅", height: "高さ" }[name],
            category: "geometry",
            kinds: ["funcCall"],
            type: num(),
            default: "0",
            required: name === "width" || name === "height" ? true : undefined,
            description: "関数の中身を展開する範囲。funcArea との比で中身を拡大縮小・移動する。中身にはコピーされない。",
            standard: true,
            source: ["A §3.2"],
        }),
    ),
    attr({
        name: "fill",
        label: "目印の色",
        category: "color",
        kinds: ["funcCall"],
        type: { kind: "color" },
        description: "中身にはコピーされない。エディタやブラウザで見たときの目印にだけ使われる。",
        status: "editorOnly",
        standard: true,
        source: ["A §3.2", "D §2.4"],
    }),
];

/** 乗算影の定義 */
const mulShadow: AttrDef[] = [
    attr({
        name: "shadowId",
        label: "影の名前",
        category: "kindSpecific",
        kinds: ["mulShadow"],
        type: { kind: "string" },
        required: true,
        description: "影の名前。図形側の shadowId に書く。",
        caution: "無いと登録されない。同じ階層で重複すると後の定義が使われる。",
        source: ["C §5.1"],
    }),
    attr({
        name: "fill",
        label: "影のグラデーション",
        category: "kindSpecific",
        kinds: ["mulShadow"],
        type: { kind: "svg", syntax: "url" },
        required: true,
        description: "影の濃淡を表す linearGradient の参照（url(#id)）。",
        caution: "url 以外の値は登録はされるが、影は付かない。",
        ref: "defsUrl",
        standard: true,
        source: ["C §5.1"],
    }),
    ...(["x", "y", "width", "height"] as const).map((name) =>
        attr({
            name,
            label: { x: "左端 X", y: "上端 Y", width: "幅", height: "高さ" }[name],
            category: "geometry",
            kinds: ["mulShadow"],
            type: num(),
            default: "0",
            description: "グラデーションを当てる範囲（グラデーションの x1・y1・x2・y2 はこの範囲に対する比率）。",
            standard: true,
            source: ["C §5.1"],
        }),
    ),
    attr({
        name: "style",
        label: "見た目（目印）",
        category: "svg",
        kinds: ["mulShadow"],
        type: { kind: "svg", syntax: "css" },
        description: "mulShadow は出力されないので読まれない。style=\"mix-blend-mode: multiply;\" はブラウザで素のSVGを見たときの見た目用。",
        status: "editorOnly",
        standard: true,
        source: ["C §5.1", "D §2.4"],
    }),
];

/** 種類・属性によらず読まれない属性（表記ゆれを含む）。findDeadAttr で引く */
export const GLOBAL_DEAD_ATTRS: readonly AttrDef[] = [
    attr({
        name: "argDirection",
        label: "argDirection（効かない）",
        category: "layout",
        kinds: KIND_IDS,
        type: { kind: "string" },
        description: "エンジンのどこからも読まれない。似た名前の arrangeDirection（arrange の配置順の反転）とは別物。",
        caution: "複製の順序を逆にしたいときは argOrder=\"1\"、arrange の配置順を逆にしたいときは arrangeDirection=\"1\" を使う。",
        status: "dead",
        deadReason: "unread",
        source: ["B §6-7", "D §2.4"],
    }),
    attr({
        name: "data-basePoint",
        label: "data-basePoint（効かない）",
        category: "svg",
        kinds: KIND_IDS,
        type: { kind: "string" },
        description: "エンジンのどこからも読まれない（古い描画モジュールの名残）。",
        status: "dead",
        deadReason: "unread",
        source: ["A §4.1", "C §1.2", "D §2.4"],
    }),
    attr({
        name: "data-textHeightRatio",
        label: "data-textHeightRatio（表記ゆれ）",
        category: "text",
        kinds: KIND_IDS,
        type: num(),
        description: "表記ゆれ。エンジンが読むのは data-text-height-ratio（属性名は大文字小文字を区別する）。",
        status: "dead",
        deadReason: "typo",
        correctName: "data-text-height-ratio",
        source: ["C 不明点1", "D §2.4"],
    }),
    attr({
        name: "keyTime",
        label: "keyTime（表記ゆれ）",
        category: "svg",
        kinds: KIND_IDS,
        type: { kind: "string" },
        description: "SVG の正しい名前は keyTimes。ブラウザも無視する。",
        status: "dead",
        deadReason: "typo",
        correctName: "keyTimes",
        standard: true,
        source: ["D §2.4", "D §2.9"],
    }),
];

/** 固定画像・生成部品・関数・乗算影の属性 */
export const MISC_ATTRS: readonly AttrDef[] = [...image, ...generate, ...func, ...mulShadow];

// ============================================================
// 文字の種類（textBox / text / textLine）とナンバリング（numbering）の属性。
// 根拠: C §1（textBox）、C §2（lcdText の文法）、C §3（text）、C §4（numbering）
// ============================================================
import type { AttrDef, KindId } from "../types";
import { BOOL, attr, enumType, num } from "./helpers";

/** 文字枠などの x・y・width・height */
function boxGeometry(kind: KindId, what: string, source: readonly string[], extra: { y?: string } = {}): AttrDef[] {
    return [
        attr({
            name: "x",
            label: "左端 X",
            category: "geometry",
            kinds: [kind],
            type: num(),
            default: "0",
            description: `${what}の左端。`,
            standard: true,
            source,
        }),
        attr({
            name: "y",
            label: "上端 Y",
            category: "geometry",
            kinds: [kind],
            type: num(),
            default: "0",
            description: extra.y ?? `${what}の上端。`,
            standard: true,
            source,
        }),
        attr({
            name: "width",
            label: "幅",
            category: "geometry",
            kinds: [kind],
            type: num({ min: 0 }),
            default: "0",
            required: true,
            description: `${what}の幅。`,
            standard: true,
            source,
        }),
        attr({
            name: "height",
            label: "高さ",
            category: "geometry",
            kinds: [kind],
            type: num({ min: 0 }),
            default: "0",
            required: true,
            description: `${what}の高さ。`,
            standard: true,
            source,
        }),
    ];
}

/** 文字の言語（字の高さの測り方） */
function langAttr(kind: KindId): AttrDef {
    return attr({
        name: "lang",
        label: "言語（字の高さの測り方）",
        category: "text",
        kinds: [kind],
        type: enumType(
            [
                ["ja", "日本語", "「寺」の高さを字の高さにし、下端を少し上げる"],
                ["en", "英語など", "「H」の高さを字の高さにする"],
            ],
            "ja 以外の値は en と同じ",
        ),
        default: "ja",
        description: "字の高さを測る文字（ja = 「寺」、それ以外 = 「H」）と、ja のときだけ下端を 0.08 × フォントの大きさ だけ上げる補正を決める。",
        caution: "SVG2 の lang と同じ名前だが、エンジン独自の意味で使う。縦書きでは無視される。",
        source: ["C §1.2", "C §3.2", "D §2.4"],
    });
}

/** data-style（JSON） */
function dataStyleAttr(kind: KindId, extraCaution?: string): AttrDef {
    return attr({
        name: "data-style",
        label: "文字の書式（JSON）",
        category: "text",
        kinds: [kind],
        type: { kind: "json", schema: "dataStyle" },
        default: "{}",
        description:
            "文字の書式を JSON で書く。textAnchor・letterSpacing・stroke・isComIcon は特別扱いされ、それ以外のキーは CSS としてそのまま出力される（キーは fontFamily のようにキャメルケース）。",
        caution: `JSON として読めないと {} として扱われる。中で変数は使えない（文字の色だけ lcd-color で変数から変えられる）。${extraCaution ?? ""}`,
        source: ["C §1.3"],
    });
}

/** 文中アイコンの文字の高さの比率 */
function textHeightRatioAttr(kind: KindId): AttrDef {
    return attr({
        name: "data-text-height-ratio",
        label: "文中アイコンのときの文字の高さ",
        category: "text",
        kinds: [kind],
        type: num({ min: 0 }),
        default: "1",
        description: "文中アイコンがあるときだけ効く。文字の高さ = 枠の高さ × この比率 とし、縦は中央に寄せる（アイコンは常に枠の高さ）。",
        caution: "0・数値でない値は 1 になる。data-textHeightRatio（表記ゆれ）は読まれない。",
        source: ["C §1.2", "C §2"],
    });
}

/** 目印の fill（エンジンは読まない） */
function guideFill(kinds: readonly KindId[], what: string, source: readonly string[]): AttrDef {
    return attr({
        name: "fill",
        label: "目印の色",
        category: "color",
        kinds,
        type: { kind: "color" },
        description: `${what}は出力されないので、fill はエディタやブラウザで見たときの目印にだけ使われる。`,
        status: "editorOnly",
        standard: true,
        source,
    });
}

/** textBox */
const textBox: AttrDef[] = [
    ...boxGeometry("textBox", "文字の枠", ["C §1.2", "C §1.5"], {
        y: "文字の枠の上端。枠の高さ = 字の高さ、文字の下端 ≒ 枠の下端（y + height）として描く。",
    }),
    attr({
        name: "lcdText",
        label: "文字",
        category: "text",
        kinds: ["textBox"],
        format: "template",
        type: { kind: "text" },
        default: "",
        description:
            "描く文字。#{変数}・#{$引数} を埋め込める。「:」で区切ると文中アイコンになる（偶数番目＝文字、奇数番目＝アイコンのキー。例 \":M:京浜東北線\"）。",
        caution:
            "「:」が1つでもあると文中アイコンの書き方になり、「:」が奇数個だと何も描かれない（12:30 のような普通のコロンも描けない。エスケープはない）。改行はできない（複数行は text を使う）。展開後が空なら何も描かない。",
        args: "allowed",
        source: ["C §1.2", "C §2"],
    }),
    // TextBoxObj は data-style が無いと JSON.parse(null) で null になり、lcd-color の適用（_style.fill = …）で例外になる
    dataStyleAttr(
        "textBox",
        "lcd-color を書いた textBox で data-style を書かないと、エンジンが例外を出して描画が止まる（少なくとも {} を書く）。",
    ),
    langAttr("textBox"),
    attr({
        name: "axis",
        label: "縦書き",
        category: "text",
        kinds: ["textBox"],
        type: enumType([["vertical", "縦書き"]], "vertical 以外は横書き"),
        defaultNote: "なし（横書き）",
        description: "\"vertical\" で縦書き。1文字ずつ幅 × 幅 の正方形に描き、最後の文字を枠の下端に置いて上へ積む。高さを超えたら縦に縮める。",
        caution: "縦書きでは文中アイコンと lang は使えない。spacing を必ず書く。slot の axis（並べる方向）とは別物。",
        source: ["C §1.2", "C §1.6"],
    }),
    attr({
        name: "spacing",
        label: "縦書きの文字の間隔",
        category: "text",
        kinds: ["textBox"],
        type: num({ unit: "px", acceptsUnit: true }),
        defaultNote: "なし（縦書きで省略すると位置が NaN になり崩れる）",
        required: { whenAttr: "axis", equals: "vertical" },
        description: "縦書きの文字どうしの間隔。\"5px\" のように単位を付けても数値として読まれる。",
        source: ["C §1.2", "C 不明点9"],
    }),
    attr({
        name: "base",
        label: "縦書きの揃え（効かない）",
        category: "text",
        kinds: ["textBox"],
        type: { kind: "string" },
        default: "bottom",
        description: "読まれるが描画に使われない。縦書きは常に下揃え。",
        status: "dead",
        deadReason: "noEffect",
        source: ["C §1.2", "C 不明点2"],
    }),
    textHeightRatioAttr("textBox"),
    attr({
        name: "lcd-flex",
        label: "幅を変えて描き直す",
        category: "kindSpecific",
        kinds: ["textBox"],
        type: BOOL,
        default: "true",
        description:
            "arrange の中で縮めるとき、true（既定）なら枠の幅を変えて描き直す（横に圧縮）。\"false\" なら本来の大きさのまま縦横同じ比率で縮小する。",
        // TextBoxObj: 属性が無いときだけ true。書いた場合は LcdPartsObj の判定（"true" のときだけ真）になる
        caution:
            "書かなければ true。書く場合は \"true\" か \"false\" にする（それ以外の値は \"false\" と同じになる）。arrange の中で \"false\" にすると位置が更新されない可能性がある（B §6 注意4）。",
        source: ["C §1.2", "B §1.5", "B §6"],
    }),
    guideFill(["textBox"], "文字の枠", ["C §1.2"]),
];

/** text（複数行） */
const text: AttrDef[] = [
    attr({
        name: "lcdText",
        label: "文字（複数行）",
        category: "text",
        kinds: ["text"],
        format: "template",
        type: { kind: "text", multiline: true },
        default: "",
        description:
            "描く文字。#{変数}・#{$引数} を埋め込める。展開した後、「\\n」（バックスラッシュと n の2文字）と実際の改行で行に分ける。各行の「:」は文中アイコンとして扱われる。",
        caution: "空の行は位置だけ取って描かない。",
        args: "allowed",
        source: ["C §3.2", "C §3.3"],
    }),
    attr({
        name: "interval",
        label: "行間",
        category: "text",
        kinds: ["text"],
        type: num({ unit: "px" }),
        default: "0",
        description: "行と行の間隔。",
        caution: "slot の interval（セルの間隔）とは別物。",
        source: ["C §3.2"],
    }),
    attr({
        name: "lcd-holAlign",
        label: "行の横の揃え",
        category: "text",
        kinds: ["text"],
        type: enumType(
            [
                ["left", "左"],
                ["center", "中央"],
                ["right", "右"],
            ],
            "選択肢にない値は左",
        ),
        default: "left",
        description: "各行の横の揃え（textLine の data-style の textAnchor を上書きする）。",
        source: ["C §3.2"],
    }),
    attr({
        name: "lcd-verAlign",
        label: "ブロックの縦の位置",
        category: "text",
        kinds: ["text"],
        type: enumType(
            [
                ["top", "上"],
                ["center", "中央"],
                ["bottom", "下"],
            ],
            "選択肢にない値は top と同じ（middle も top 扱い）",
        ),
        default: "top",
        description: "行のまとまり全体を textArea の上・中央・下のどこに置くか。",
        caution: "中央は middle ではなく center と書く。",
        source: ["C §3.2", "C 不明点5"],
    }),
    attr({
        name: "breakType",
        label: "自動の折り返し",
        category: "text",
        kinds: ["text"],
        type: enumType(
            [
                ["0", "折り返さない", "幅を超える行は横に圧縮する"],
                ["1", "折り返す", "幅を超える行を文字単位で折り返す"],
            ],
            "1 以外は折り返さない",
        ),
        default: "0",
        description: "\"1\" で、textArea の幅を超える行を、圧縮なしで収まる文字数で折り返す。",
        caution: "文字単位で折り返すので、英単語の途中や :M: のようなアイコンの書き方の途中でも切れる。",
        source: ["C §3.2", "C 不明点19"],
    }),
];

/** textLine（1行の書式） */
const textLine: AttrDef[] = [
    attr({
        name: "height",
        label: "行の高さ",
        category: "geometry",
        kinds: ["textLine"],
        type: num({ min: 0 }),
        default: "0",
        required: true,
        description: "1行の高さ（＝字の高さ。textBox の枠の高さと同じ考え方）。",
        caution: "0（未記入）だと何も描かれない。",
        standard: true,
        source: ["C §3.2"],
    }),
    ...(["x", "y", "width"] as const).map((name) =>
        attr({
            name,
            label: name === "width" ? "幅（目印）" : `${name.toUpperCase()}（目印）`,
            category: "geometry",
            kinds: ["textLine"],
            type: num(),
            description: "読まれない（位置と幅は textArea を使う）。エディタで行の高さの目印を表示するために使う。",
            status: "editorOnly",
            standard: true,
            source: ["C §3.2"],
        }),
    ),
    dataStyleAttr("textLine", "textAnchor は text の lcd-holAlign で上書きされる。"),
    langAttr("textLine"),
    textHeightRatioAttr("textLine"),
    attr({
        name: "spacing",
        label: "spacing（効かない）",
        category: "text",
        kinds: ["textLine"],
        type: num(),
        description: "読まれるが、text は常に横書きなので使われない。",
        status: "dead",
        deadReason: "noEffect",
        source: ["C §3.2"],
    }),
    attr({
        name: "base",
        label: "base（効かない）",
        category: "text",
        kinds: ["textLine"],
        type: { kind: "string" },
        description: "読まれるが、text は常に横書きなので使われない。",
        status: "dead",
        deadReason: "noEffect",
        source: ["C §3.2"],
    }),
    guideFill(["textLine"], "行の書式", ["C §3.1"]),
];

/** numbering */
const numbering: AttrDef[] = [
    ...boxGeometry("numbering", "ナンバリングの枠", ["C §4.1"]),
    attr({
        name: "lcd-numKey",
        label: "プリセット",
        category: "kindSpecific",
        kinds: ["numbering"],
        format: "template",
        type: { kind: "text" },
        default: "",
        required: true,
        description: "使うナンバリングのプリセットのキー（public/iconPresets/N_*.svg のファイル名。例 N_tokyu）。#{変数} で変数から指定できる。",
        caution: "空なら何も描かない（エラーにならない）。読み込まれていないキーは描かれない。",
        args: "allowed",
        ref: "numPreset",
        source: ["C §4.1", "C §4.2"],
    }),
    attr({
        name: "symbolText",
        label: "路線記号",
        category: "kindSpecific",
        kinds: ["numbering"],
        format: "template",
        type: { kind: "text" },
        default: "",
        description: "プリセットの symbolArea に描く路線記号（例 TY）。",
        caution: "「:」を含めるとエンジンが例外を出す。",
        args: "allowed",
        source: ["C §4.1", "C 不明点14"],
    }),
    attr({
        name: "numberText",
        label: "駅番号",
        category: "kindSpecific",
        kinds: ["numbering"],
        format: "template",
        type: { kind: "text" },
        default: "",
        description: "プリセットの numberArea に描く駅番号（例 01）。",
        caution: "「:」を含めるとエンジンが例外を出す。",
        args: "allowed",
        source: ["C §4.1", "C 不明点14"],
    }),
    attr({
        name: "lineColor",
        label: "路線の色",
        category: "color",
        kinds: ["numbering"],
        format: "template",
        type: { kind: "text" },
        default: "",
        description: "プリセットの id=\"lineColor\" の要素の fill に入れる色。#{変数} で変数から指定できる。",
        caution: "空でも fill=\"\" が設定される。",
        args: "allowed",
        source: ["C §4.1", "C 不明点20"],
    }),
    attr({
        name: "outlineWidth",
        label: "縁取りの太さ",
        category: "kindSpecific",
        kinds: ["numbering"],
        format: "template",
        type: { kind: "text" },
        default: "0",
        description: "展開した後に数値として読む。0 以下ならプリセットの id=\"outline\" を描かない。正なら外側にこの px だけ見える太さで描く。",
        args: "allowed",
        source: ["C §4.1"],
    }),
    attr({
        name: "lcd-flex",
        label: "lcd-flex（効かない）",
        category: "kindSpecific",
        kinds: ["numbering"],
        type: BOOL,
        description: "numbering は常に正方形を保って縮むだけなので効かない。",
        status: "dead",
        deadReason: "noEffect",
        source: ["C §4.1"],
    }),
    attr({
        name: "data-style",
        label: "data-style（効かない）",
        category: "text",
        kinds: ["numbering"],
        type: { kind: "json", schema: "dataStyle" },
        description: "numbering では読まれない（書式はプリセットが持つ）。",
        status: "dead",
        deadReason: "unread",
        source: ["C §4.1"],
    }),
    guideFill(["numbering"], "ナンバリングの枠", ["C §4.1"]),
];

/** 文字とナンバリングの属性（すべて） */
export const TEXT_ATTRS: readonly AttrDef[] = [...textBox, ...text, ...textLine, ...numbering];

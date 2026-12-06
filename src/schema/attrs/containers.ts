// ============================================================
// group / arrange / slot と、その範囲（groupArea / arrangeArea / slotArea / funcArea / textArea）の属性。
// 根拠: A §6（group）、B §1（arrange）、B §3（slot）
// ============================================================
import type { AttrDef, KindId } from "../types";
import { AREA_KINDS, BOOL, attr, enumType, num } from "./helpers";

/** 範囲（Area）の x・y・width・height と目印の fill */
function areaAttrs(kinds: readonly KindId[], what: string, source: readonly string[], caution?: string): AttrDef[] {
    const geo = (name: string, label: string, required: boolean): AttrDef =>
        attr({
            name,
            label,
            category: "geometry",
            kinds,
            type: num(),
            default: "0",
            required: required ? true : undefined,
            description: `${what}の${label}。`,
            caution,
            standard: true,
            source,
        });
    return [geo("x", "左端 X", false), geo("y", "上端 Y", false), geo("width", "幅", true), geo("height", "高さ", true)];
}

/** group・arrange・slot・text の範囲 */
const areas: AttrDef[] = [
    ...areaAttrs(["groupArea"], "グループの範囲", ["A §6.1"], "arrange・slot の中でだけ大きさとして使われる。"),
    ...areaAttrs(
        ["arrangeArea"],
        "整列の範囲",
        ["B §1.3"],
        "arrange を別の arrange に入れた場合、x・y は親が上書きし、width・height は縮める前の上限になる。",
    ),
    ...areaAttrs(["slotArea"], "スロットの範囲", ["B §3.3"], "slot を arrange に入れた場合、x・y は親が上書きする。"),
    ...areaAttrs(["funcArea"], "関数の基準の範囲", ["A §3.1", "A §3.2"], "幅・高さが 0 以下なら倍率は 1 になる。"),
    ...areaAttrs(["textArea"], "文字のブロックの範囲", ["C §3.2"], "下端を超える行は描かれない（縦には縮めない）。"),
    attr({
        name: "fill",
        label: "目印の色",
        category: "color",
        kinds: AREA_KINDS,
        type: { kind: "color" },
        description: "範囲は出力されないので、fill はエディタやブラウザで見たときの目印にだけ使われる。",
        status: "editorOnly",
        standard: true,
        source: ["D §2.4"],
    }),
];

/** group 自身の属性（共通の属性は common.ts） */
const group: AttrDef[] = [
    attr({
        name: "y",
        label: "くるっとの基準 Y",
        category: "geometry",
        kinds: ["group"],
        type: num(),
        default: "0",
        description: "groupArea が無いとき、lcd-animType=\"kuru\" の基準（lcd-kuruTop の既定値）の計算にだけ使う。",
        source: ["A §4.1", "A §6.1"],
    }),
    attr({
        name: "height",
        label: "くるっとの基準の高さ",
        category: "geometry",
        kinds: ["group"],
        type: num(),
        default: "0",
        description: "groupArea が無いとき、lcd-kuruBottom の既定値（y + height）の計算にだけ使う。",
        source: ["A §4.1", "A §6.1"],
    }),
    attr({
        name: "arrangeDirection",
        label: "配置順の反転（効かない）",
        category: "layout",
        kinds: ["group", "slot"],
        type: enumType([
            ["0", "記述順"],
            ["1", "逆順"],
        ]),
        default: "0",
        description: "読み込まれるが、使うのは arrange だけ。",
        status: "dead",
        deadReason: "noEffect",
        source: ["B §6-10"],
    }),
    attr({
        name: "visibility",
        label: "visibility（効かない）",
        category: "svg",
        kinds: ["group", "arrange", "slot"],
        type: { kind: "string" },
        description:
            "group・arrange・slot は新しい g を作って出力し、元の属性を写さないので効かない。表示の条件には visible（言語の切り替えでも評価し直す）か isDraw（描くかどうか）を使う。",
        status: "dead",
        deadReason: "notOutput",
        standard: true,
        source: ["A §6.4", "B §1.2", "D §2.4"],
    }),
];

/** arrange 自身の属性 */
const arrange: AttrDef[] = [
    attr({
        name: "arrange-axis",
        label: "並べる方向",
        category: "kindSpecific",
        kinds: ["arrange"],
        type: enumType(
            [
                ["x", "横"],
                ["y", "縦"],
            ],
            "x 以外はすべて縦",
        ),
        default: "x",
        description: "子を並べる方向。",
        source: ["B §1.2"],
    }),
    attr({
        name: "arrange-interval",
        label: "間隔",
        category: "kindSpecific",
        kinds: ["arrange"],
        type: num({ unit: "px" }),
        default: "0",
        description: "子どうしの間隔。負の値も書ける。",
        caution:
            "大きさ 0 の子（static、groupArea の無い group）がいると、間隔の数え方がずれて right / center の揃えが間隔ぶんずれる（B §6 バグ1）。",
        source: ["B §1.2", "B §6"],
    }),
    attr({
        name: "arrange-alignDepth",
        label: "列の左端揃えの深さ",
        category: "kindSpecific",
        kinds: ["arrange"],
        type: num({ integer: true, min: 0 }),
        default: "0",
        description:
            "縦に並べた行（横並びの arrange）の列の左端を、列数が同じ行どうしで表のように揃える。2 以上で、列の中の横並びの arrange にも再帰的に揃えをかける。0 なら揃えない。",
        caution: "縦並び（arrange-axis が x 以外）のときだけ効く。",
        source: ["B §1.2", "B §1.7"],
    }),
    attr({
        name: "arrange-lineAlign",
        label: "列数の違う行の揃え",
        category: "kindSpecific",
        kinds: ["arrange"],
        type: enumType(
            [
                ["center", "中央"],
                ["left", "左端を揃える"],
            ],
            "left 以外はすべて center",
        ),
        default: "center",
        description: "arrange-alignDepth が有効なとき、列数の違う行のグループの開始位置。left なら全グループの左端を最も左に揃える。",
        source: ["B §1.2", "B §1.7"],
    }),
    attr({
        name: "arrangeDirection",
        label: "配置順の反転",
        category: "kindSpecific",
        kinds: ["arrange"],
        type: enumType(
            [
                ["0", "記述順"],
                ["1", "逆順"],
            ],
            "1 以外は記述順",
        ),
        default: "0",
        description: "\"1\" のとき、描画時の並び順だけを逆にする（大きさの計算は記述順のまま）。",
        source: ["B §1.2"],
    }),
    attr({
        name: "lcd-arg",
        label: "配列の宣言 / 複製",
        category: "layout",
        kinds: ["arrange"],
        format: "varPath",
        type: { kind: "string" },
        description:
            "2つの書き方がある。(1) 親が arrange・slot（またはその中の group）のとき「引数名:配列のパス」で、この arrange を配列の要素の数だけ複製する。(2)「名前, 名前」（コロンなし）で配列を宣言する（子の lcd-arg が名前で参照できるが、宣言しなくても変数から解決されるので実質的な効果はない）。",
        caution: "複製の書き方は arrange・slot の外では効かない。コロンが必須。",
        args: "allowed",
        source: ["B §1.2", "B §2.1", "B §2.4"],
    }),
    attr({
        name: "lcd-holAlign",
        label: "横の揃え",
        category: "layout",
        kinds: ["arrange"],
        type: enumType(
            [
                ["left", "左"],
                ["center", "中央"],
                ["right", "右"],
            ],
            "選択肢にない値は left と同じ",
        ),
        default: "left",
        description:
            "(1) 横並びのとき、子全体を左詰め・中央・右詰めにする（並べる方向の揃え）。(2) 自分が縦並びの arrange の子のとき、交差方向の揃え。arrange-alignDepth の揃えでは center だけ中央、ほかは左。",
        source: ["B §1.2"],
    }),
    attr({
        name: "lcd-verAlign",
        label: "縦の揃え",
        category: "layout",
        kinds: ["arrange"],
        type: enumType(
            [
                ["top", "上"],
                ["center", "中央"],
                ["bottom", "下"],
            ],
            "選択肢にない値は top と同じ（middle も top 扱い）",
        ),
        default: "top",
        description: "(1) 縦並びのとき、子全体を上詰め・中央・下詰めにする。(2) 自分が横並びの arrange の子のとき、交差方向の揃え。",
        caution: "中央は middle ではなく center と書く。",
        source: ["B §1.2", "B §6-3"],
    }),
    attr({
        name: "lcd-flex",
        label: "はみ出しを許す",
        category: "kindSpecific",
        kinds: ["arrange"],
        type: BOOL,
        default: "false",
        description:
            "false（既定）のとき、縮めてもまだ arrangeArea を超えたら全体を縦横同じ比率で縮小する。\"true\" なら全体の縮小をしない（はみ出す）。",
        source: ["B §1.2", "B §1.6"],
    }),
];

/** slot 自身の属性 */
const slot: AttrDef[] = [
    attr({
        name: "slotNum",
        label: "スロットの数",
        category: "kindSpecific",
        kinds: ["slot"],
        format: "numExpr",
        type: { kind: "expr" },
        default: "1",
        description: "スロットの数。数式で書け、結果は四捨五入される。描画ごとに1回だけ評価する。",
        caution: "結果が NaN・0 以下のときは 1 になる。",
        args: "allowed",
        source: ["B §3.2"],
    }),
    attr({
        name: "axis",
        label: "並べる方向",
        category: "kindSpecific",
        kinds: ["slot"],
        type: enumType(
            [
                ["x", "横"],
                ["y", "縦"],
            ],
            "x 以外はすべて縦",
        ),
        default: "x",
        description: "スロットを並べる方向。",
        caution: "arrange の arrange-axis と名前が違う（接頭辞なし）。textBox の axis（縦書き）とは別物。",
        source: ["B §3.2"],
    }),
    attr({
        name: "setPoint",
        label: "スロットの決め方",
        category: "kindSpecific",
        kinds: ["slot"],
        type: enumType(
            [
                ["edge", "両端を含む等分", "スロット 0 が左端、最後が右端（1個なら中央）"],
                ["center", "セルの中心", "間隔 interval を空けて等分したセルの中心"],
            ],
            "center 以外はすべて edge",
        ),
        default: "edge",
        description: "slotArea をどう分けてスロットの点を決めるか。",
        source: ["B §3.2", "B §3.5"],
    }),
    attr({
        name: "interval",
        label: "セルの間隔",
        category: "kindSpecific",
        kinds: ["slot"],
        type: num({ unit: "px" }),
        default: "0",
        description: "スロット（セル）どうしの間隔。",
        caution: "setPoint=\"center\" のときだけ効く（edge では無視される）。",
        source: ["B §3.2"],
    }),
    attr({
        name: "slotStart",
        label: "auto の割り当ての向き",
        category: "kindSpecific",
        kinds: ["slot"],
        type: enumType(
            [
                ["start", "先頭から"],
                ["end", "最後から"],
            ],
            "end 以外はすべて start",
        ),
        default: "start",
        description: "slotPoint=\"auto\" の子に、空いているスロットを先頭（0）から割り当てるか、最後から割り当てるか。",
        source: ["B §3.2", "B §3.4"],
    }),
];

/** group・arrange・slot と範囲の属性（すべて） */
export const CONTAINER_ATTRS: readonly AttrDef[] = [...areas, ...group, ...arrange, ...slot];

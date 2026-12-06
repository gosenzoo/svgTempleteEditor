// ============================================================
// 複数の種類に共通の属性（LcdPartsObj が読む属性、配置の子側の属性、色と影）。
// 根拠: A §4（共通属性）、A §5（式）、A §8（アニメーション）、B §1.5（子の側の属性）、
//       B §2（lcd-arg）、B §3.4（slotPoint）、C §5・§6（shadowId・lcd-color）
// ============================================================
import type { AttrDef } from "../types";
import {
    BOOL,
    COLOR,
    CONTAINER_CHILD_KINDS,
    GOBJ_KINDS,
    OBJ_CALL_KINDS,
    attr,
    childRoleAttr,
    enumType,
    num,
    without,
} from "./helpers";

/** lcdParts を持つ種類 */
const LCDPARTS_KINDS = [
    "static",
    "image",
    "textBox",
    "text",
    "textArea",
    "textLine",
    "numbering",
    "group",
    "groupArea",
    "arrange",
    "arrangeArea",
    "slot",
    "slotArea",
    "generate",
    "funcArea",
    "mulShadow",
] as const;

// 配置の子側の属性が効く種類（arrange の子として大きさを持つもの。static・image は大きさ 0 なので除く）
const LAYOUT_CHILD_KINDS = without(CONTAINER_CHILD_KINDS, "static", "image");

/** 種類そのものと表示条件 */
const identityAndCondition: AttrDef[] = [
    attr({
        name: "lcdParts",
        label: "部品の種類",
        category: "kindSpecific",
        kinds: LCDPARTS_KINDS,
        type: { kind: "string" },
        description: "部品の種類。値で種類が決まる（エディタが管理し、入力欄では変えない）。",
        caution: "未知の値（古い文書の numberingIcon など）は描画されない。",
        managed: true,
        source: ["A §2.3", "D §2.2"],
    }),
    attr({
        name: "isDraw",
        label: "描く条件",
        category: "condition",
        kinds: OBJ_CALL_KINDS,
        format: "boolExpr",
        type: { kind: "expr" },
        defaultNote: "なし（常に描く）",
        description:
            "描画ごとのツリー作成時に評価する論理式。偽なら要素と子孫を作らない（arrange の中では場所も取らない）。",
        caution:
            "言語の切り替え（langChange）では評価し直されない。$引数 は arrange・slot の中でだけ解決できる（外では常に未定義）。static の子孫の isDraw は無視される。",
        args: "containerOnly",
        source: ["A §4.1", "A §4.2", "B §1.2", "B §1.5"],
    }),
    attr({
        name: "visible",
        label: "表示の条件",
        category: "condition",
        kinds: OBJ_CALL_KINDS,
        format: "boolExpr",
        type: { kind: "expr" },
        defaultNote: "なし（常に表示）",
        description:
            "描画時と言語の切り替え時に評価する論理式。偽なら visibility:hidden にする（要素は作られ、arrange の中では場所を取る）。言語の切り替えでは lcd-animType のアニメーションで切り替わる。",
        caution:
            "arrange・slot の外では、ブラケット記法（a[0]）と $引数 が解決できない（同じ式でも isDraw では解決できる）。",
        args: "containerOnly",
        source: ["A §4.1", "A §4.2", "A §5.3", "A §9.1-8"],
    }),
    attr({
        name: "visible",
        label: "表示の条件（static の子孫）",
        category: "condition",
        kinds: ["inner"],
        ancestorKinds: ["static"],
        conditionNote: "static（g）の子孫のとき",
        format: "boolExpr",
        type: { kind: "expr" },
        defaultNote: "なし（常に表示）",
        description: "static が g のとき、子孫の visible も評価され、偽なら非表示になる（アニメーションなしで即時に切り替わる）。",
        args: "containerOnly",
        source: ["A §4.1", "A §7.1"],
    }),
    attr({
        name: "lcd-animType",
        label: "切り替えのアニメーション",
        category: "condition",
        kinds: OBJ_CALL_KINDS,
        type: enumType(
            [
                ["nothing", "なし", "時間がたったら切り替える"],
                ["kuru", "くるっと", "縦に縮んで消え、縦に伸びて現れる"],
                ["fade", "フェード", "透明度で切り替える"],
            ],
            "選択肢にない値は fade と同じ動きになる",
        ),
        default: "nothing",
        description: "言語の切り替えで visible が変わったときのアニメーション。",
        caution:
            "kuru は CSS の transform を使うので、transform を持つ要素（groupArea で縮んだ group、transform 付きの static）ではアニメーション中に位置・倍率が崩れる可能性がある（A §9.1-3）。",
        source: ["A §8.2"],
    }),
    attr({
        name: "lcd-kuruTop",
        label: "くるっとの上端（出現）",
        category: "condition",
        kinds: OBJ_CALL_KINDS,
        type: num(),
        defaultNote: "要素の y（group は groupArea の y、static は自身の y 属性、無ければ 0）",
        description: "lcd-animType=\"kuru\" で現れるときの変形の基準の Y 座標。",
        source: ["A §4.1"],
    }),
    attr({
        name: "lcd-kuruBottom",
        label: "くるっとの下端（消失）",
        category: "condition",
        kinds: OBJ_CALL_KINDS,
        type: num(),
        defaultNote: "y + height",
        description: "lcd-animType=\"kuru\" で消えるときの変形の基準の Y 座標。",
        source: ["A §4.1"],
    }),
];

/** 出力の変形（transform）。種類によって注意が違う */
const transformAttrs: AttrDef[] = [
    attr({
        name: "transform",
        label: "変形",
        category: "svg",
        kinds: ["textBox", "text", "numbering", "group", "arrange", "slot", "generate"],
        type: { kind: "svg", syntax: "transform" },
        description:
            "出力を <g transform> で包む。arrange・slot のレイアウトの計算には影響しない。group の子の lcd-fitDir は rotate(角度, cx, cy)（3引数）をここから読む。",
        standard: true,
        source: ["A §4.1", "B §1.2"],
    }),
    attr({
        name: "transform",
        label: "変形",
        category: "svg",
        kinds: ["static", "image"],
        type: { kind: "svg", syntax: "transform" },
        description: "出力を <g transform> で包む。",
        caution:
            "static 自身の transform は、複製した要素にも残ったまま同じ transform のラッパーで包まれるため、二重にかかる疑いがある（A §9.1-2）。位置と大きさは属性で持ち、transform は使わない方がよい。",
        standard: true,
        source: ["A §4.1", "A §9.1-2"],
    }),
    attr({
        name: "transform",
        label: "変形（中身にコピー）",
        category: "svg",
        kinds: ["funcCall"],
        type: { kind: "svg", syntax: "transform" },
        description: "展開した中身の一番上の要素にコピーされる。",
        caution: "中身側で組み立てた transform を上書きする（A §9.1-10）。",
        standard: true,
        source: ["A §3.2", "A §9.1-10"],
    }),
];

/** フィルターと、フィルターの外に出す指定 */
const filterAttrs: AttrDef[] = [
    attr({
        name: "filter",
        label: "フィルター",
        category: "color",
        kinds: GOBJ_KINDS,
        type: { kind: "svg", syntax: "url" },
        description:
            "子をまとめた内側の <g filter> に付ける（出力の g そのものには付けない）。lcd-noFilter=\"true\" の子はこのフィルターの外に置かれる。",
        standard: true,
        ref: "defsUrl",
        source: ["A §6.3", "B §1.2"],
    }),
    attr({
        name: "filter",
        label: "フィルター（中身にコピー）",
        category: "color",
        kinds: ["funcCall"],
        type: { kind: "svg", syntax: "url" },
        description: "展開した中身の一番上の要素にコピーされる（例: グレー表示の filter=\"url(#grayscale)\"）。",
        standard: true,
        ref: "defsUrl",
        source: ["A §3.2", "D §2.6"],
    }),
    ...childRoleAttr(
        attr({
            name: "lcd-noFilter",
            label: "フィルターの外に置く",
            category: "color",
            kinds: OBJ_CALL_KINDS,
            parentKinds: GOBJ_KINDS,
            conditionNote: "親が group・arrange・slot のとき",
            type: BOOL,
            default: "false",
            // GObj._placeChild: 祖先に filter 付きの arrange・slot があればその外（sink）へ、無ければ親の filter の外へ
            description:
                "\"true\" のとき、親の filter の外に置く。祖先に filter 付きの arrange・slot があれば、その filter の外まで出る。",
            source: ["A §4.1", "A §6.3", "B §1.5"],
        }),
        "親が group・arrange・slot でないので効かない",
    ),
    ...childRoleAttr(
        attr({
            name: "noFilterZ",
            label: "フィルターの外での重なり",
            category: "color",
            kinds: OBJ_CALL_KINDS,
            parentKinds: GOBJ_KINDS,
            conditionNote: "親が group・arrange・slot で lcd-noFilter=\"true\" のとき",
            type: enumType([
                ["up", "前面"],
                ["down", "背面"],
            ]),
            default: "up",
            description: "フィルターの外に出した要素を、filter 付きの g の前面（up）か背面（down）に置く。",
            caution: "祖先の arrange・slot を経由したときだけ効く。group だけの filter では常に前面になる。",
            source: ["A §4.1", "A §6.3"],
        }),
        "親が group・arrange・slot でないので効かない",
    ),
];

/** 配置（arrange の子として読まれる属性。arrange 自身の揃えは containers.ts） */
const layoutChildAttrs: AttrDef[] = [
    ...childRoleAttr(
        attr({
            name: "lcd-holAlign",
            label: "横の揃え（arrange の子）",
            category: "layout",
            kinds: without(LAYOUT_CHILD_KINDS, "arrange"),
            parentKinds: ["arrange"],
            conditionNote: "親が arrange のとき（親が縦並び＝y軸のときの交差方向の揃え）",
            type: enumType(
                [
                    ["left", "左"],
                    ["center", "中央"],
                    ["right", "右"],
                ],
                "選択肢にない値は left と同じ",
            ),
            default: "left",
            description: "縦に並べる arrange の中で、この子を横方向のどこに揃えるか。",
            source: ["B §1.5", "B §1.6"],
        }),
        "arrange の子でないので効かない（slot の子では交差方向は常に中央）",
        ["static", "image"],
    ),
    ...childRoleAttr(
        attr({
            name: "lcd-verAlign",
            label: "縦の揃え（arrange の子）",
            category: "layout",
            kinds: without(LAYOUT_CHILD_KINDS, "arrange"),
            parentKinds: ["arrange"],
            conditionNote: "親が arrange のとき（親が横並び＝x軸のときの交差方向の揃え）",
            type: enumType(
                [
                    ["top", "上"],
                    ["center", "中央"],
                    ["bottom", "下"],
                ],
                "選択肢にない値は top と同じ（middle も top 扱い）",
            ),
            default: "top",
            description: "横に並べる arrange の中で、この子を縦方向のどこに揃えるか。",
            caution: "中央は middle ではなく center と書く。",
            source: ["B §1.5", "B §6-3"],
        }),
        "arrange の子でないので効かない（slot の子では交差方向は常に中央）",
        ["static", "image"],
    ),
    ...childRoleAttr(
        attr({
            name: "lcd-margin",
            label: "端からの余白",
            category: "layout",
            kinds: LAYOUT_CHILD_KINDS,
            parentKinds: ["arrange"],
            conditionNote: "親が arrange のとき",
            type: num({ unit: "px" }),
            default: "0",
            description: "交差方向の揃えが top / bottom / left / right のときの、端からの距離。center のときは無視される。",
            source: ["B §1.5"],
        }),
        "arrange の子でないので効かない",
        ["static", "image"],
    ),
    ...childRoleAttr(
        attr({
            name: "lcd-minComRatio",
            label: "縮める下限の比率",
            category: "layout",
            kinds: LAYOUT_CHILD_KINDS,
            parentKinds: ["arrange"],
            conditionNote: "親が arrange のとき",
            type: num({ min: 0, max: 1 }),
            default: "0",
            description:
                "縮めるときの下限。本来の大きさ × この比率 よりは（通常は）縮めない。1 なら縮めない、0 なら際限なく縮む。",
            // エンジンが値の範囲を確かめない、という意味（B §6-12）
            caution: "エンジンは値の範囲を確かめない。1 を超えると意図しない大きさになりうる（未検証）。",
            source: ["B §1.5", "B §1.6", "B §6-12"],
        }),
        "arrange の子でないので効かない",
        ["static", "image"],
    ),
    ...childRoleAttr(
        attr({
            name: "lcd-fitX",
            label: "横は本来の大きさで測る",
            category: "layout",
            kinds: without(LAYOUT_CHILD_KINDS, "slot"),
            parentKinds: ["arrange"],
            conditionNote: "親が arrange のとき",
            type: BOOL,
            default: "false",
            // B §1.6 パス1・パス3: fit 付きの子は上限なしで測り直し、交差方向では親の幅いっぱいを割り当てる
            description:
                "\"true\" のとき、テンプレートの rect の幅に関係なく中身の本来の幅を基準にする。横に並べる arrange では、rect より長い文字も本来の幅として扱い、はみ出す分はほかの子と同じ率で縮める。縦に並べる arrange では、親の幅いっぱいを使う。",
            source: ["B §1.5", "B §1.6", "B §5"],
        }),
        "arrange の子でないので効かない",
        ["static", "image", "slot"],
    ),
    ...childRoleAttr(
        attr({
            name: "lcd-fitY",
            label: "縦は本来の大きさで測る",
            category: "layout",
            kinds: without(LAYOUT_CHILD_KINDS, "slot"),
            parentKinds: ["arrange"],
            conditionNote: "親が arrange のとき",
            type: BOOL,
            default: "false",
            description:
                "\"true\" のとき、縦方向で lcd-fitX と同じことをする。縦に並べた textBox に付けると、残りの高さを埋める部品になる。",
            source: ["B §1.5", "B §1.6"],
        }),
        "arrange の子でないので効かない",
        ["static", "image", "slot"],
    ),
    ...childRoleAttr(
        attr({
            name: "lcd-fitDir",
            label: "group の圧縮の向き",
            category: "layout",
            kinds: ["textBox", "numbering", "static", "image", "group", "arrange", "slot", "funcCall"],
            parentKinds: ["group"],
            conditionNote: "親が groupArea 付きの group のとき",
            type: enumType([
                ["screenY", "画面の縦", "従来どおり（回転した要素では歪む）"],
                ["localY", "要素の縦", "回転前の座標系の縦方向に縮める"],
                ["localX", "要素の横", "回転前の座標系の横方向に縮める"],
            ]),
            default: "screenY",
            // 親 group の縦横の倍率が違う（sx ≠ sy）のは arrange・slot の中で setSize されたときだけ（A §6.1）
            description:
                "親の group が arrange・slot の中で縦横の比率を変えて伸び縮みするとき、transform の rotate(角度, cx, cy) を持つ子の歪みを防ぐ。",
            caution: "static に localX / localY を付けると、static は大きさを変えられないためはみ出す可能性がある。",
            source: ["A §6.1", "A §9.1-9"],
        }),
        "親が group でないので効かない",
    ),
];

/** 複製（lcd-arg）とスロットの位置 */
const duplicateAttrs: AttrDef[] = [
    attr({
        name: "lcd-arg",
        label: "複製（引数名:配列のパス）",
        category: "layout",
        kinds: without(CONTAINER_CHILD_KINDS, "arrange"),
        parentKinds: ["arrange", "slot", "group"],
        ancestorKinds: ["arrange", "slot"],
        conditionNote: "親が arrange・slot、または arrange・slot の中の group のとき",
        format: "varPath",
        type: { kind: "string" },
        description:
            "「引数名:配列のパス」。配列の要素の数だけこの要素を複製し、各複製では $引数名 が要素1個を指す。パスは 親 arrange の宣言 → $引数 → 変数 の順に探す。外側の引数は引き継がれる。",
        caution:
            "コロンが必須（古い書き方の lcd-arg=\"$a\" は無視される）。配列でなければ複製せず1個だけ作る。空配列なら0個。#{} や式は書けない。",
        args: "allowed",
        source: ["B §1.5", "B §2.1", "B §2.3", "B §6-1"],
    }),
    attr({
        name: "lcd-arg",
        label: "複製（効かない場所）",
        category: "layout",
        kinds: without(CONTAINER_CHILD_KINDS, "arrange"),
        notAncestorKinds: ["arrange", "slot"],
        conditionNote: "arrange・slot の外（svg 直下・その外の group の中）では読まれない",
        format: "varPath",
        type: { kind: "string" },
        description: "arrange・slot の外では lcd-arg は処理されない。複製したいときは arrange か slot の中に置く。",
        status: "dead",
        deadReason: "noEffect",
        source: ["B §2.5", "A §3.5"],
    }),
    attr({
        name: "argOrder",
        label: "複製の順序",
        category: "layout",
        kinds: CONTAINER_CHILD_KINDS,
        parentKinds: ["arrange", "slot", "group"],
        ancestorKinds: ["arrange", "slot"],
        conditionNote: "lcd-arg で複製するとき",
        type: enumType(
            [
                ["0", "記述順"],
                ["1", "逆順"],
            ],
            "1 以外は記述順",
        ),
        default: "0",
        description: "\"1\" のとき、配列を逆順にしてから複製する。",
        source: ["B §1.5", "B §2.1"],
    }),
    attr({
        name: "argOrder",
        label: "複製の順序（効かない場所）",
        category: "layout",
        kinds: CONTAINER_CHILD_KINDS,
        notAncestorKinds: ["arrange", "slot"],
        conditionNote: "arrange・slot の外では読まれない",
        type: enumType([
            ["0", "記述順"],
            ["1", "逆順"],
        ]),
        default: "0",
        description: "arrange・slot の外では複製しないので効かない。",
        status: "dead",
        deadReason: "noEffect",
        source: ["B §2.5"],
    }),
    ...childRoleAttr(
        attr({
            name: "slotPoint",
            label: "スロットの番号",
            category: "layout",
            kinds: CONTAINER_CHILD_KINDS,
            parentKinds: ["slot"],
            conditionNote: "親が slot のとき",
            format: "numExpr",
            type: { kind: "expr" },
            required: true,
            description:
                "置くスロットの番号（0 から）。数式で書け、結果は四捨五入される。\"auto\" なら空いている番号を slotStart の向きから順に割り当てる。",
            caution:
                "無い子は作られない。NaN の子は捨てられ、範囲外（0 未満・slotNum 以上）は描かれない。同じ番号に複数置くと重なる。",
            args: "allowed",
            source: ["B §3.4"],
        }),
        "slot の子でないので無視される",
    ),
];

/** 色と影 */
const colorAttrs: AttrDef[] = [
    attr({
        name: "lcd-color",
        label: "色",
        category: "color",
        kinds: ["static", "group", "textBox", "funcCall"],
        format: "varPath",
        type: COLOR,
        description:
            "色のリテラル（#… / rgb( / rgba( / hsl( / hsla( / url( で始まる）か、変数のパス（$引数 も可）。配列なら先頭の色。static は fill を、group は中の図形の fill を、textBox は文字の色（data-style の fill）を上書きする。",
        caution:
            "red・white などの色名は変数のパスとして扱われ、色が付かない。stroke・stop-color・<text> には効かない。group の lcd-color は中の textBox の文字の色には効かない（textBox に直接書く）。group では内側の lcd-color が優先されるが、static の g では中の lcd-color は無視される。arrange・slot の中の group で値が配列かつ groupArea があると、色ごとに group が複製される。",
        args: "allowed",
        source: ["A §4.1", "A §6.2", "B §2.6", "C §6"],
    }),
    attr({
        name: "lcd-color",
        label: "色（効かない）",
        category: "color",
        kinds: ["image"],
        format: "varPath",
        type: COLOR,
        description: "<image> に fill が付くだけで見た目は変わらない。",
        status: "dead",
        deadReason: "noEffect",
        source: ["A §7.1"],
    }),
    attr({
        name: "lcd-color",
        label: "色（効かない）",
        category: "color",
        kinds: ["numbering", "text", "generate"],
        format: "varPath",
        type: COLOR,
        description: "この種類では lcd-color は読まれない。",
        status: "dead",
        deadReason: "unread",
        source: ["C §4.1", "C §3.2", "D §1.1"],
    }),
    attr({
        name: "shadowId",
        label: "乗算影",
        category: "color",
        kinds: ["static", "group", "arrange", "slot", "funcCall"],
        type: { kind: "idList" },
        description:
            "使う乗算影（mulShadow）の名前をカンマ区切りで書く。group・arrange・slot に書くと中の static に伝わる。複数書くと順に掛け合わせる。arrange・slot の中で shadowId=\"\"（空）と書くと、その子孫では影を無効にする。",
        caution:
            "影が付くのは fill 属性が #RRGGBB・#RGB・rgb()・rgba() の図形（rect / circle / ellipse / polygon / polyline / line / path）だけ。svg 直下・group の中では shadowId=\"\" は無効化にならず、親の影がそのまま付く（A §9.1-5）。",
        ref: "shadowId",
        source: ["A §4.1", "B §1.5", "C §5.2", "C 不明点11"],
    }),
    attr({
        name: "shadowId",
        label: "乗算影（効かない）",
        category: "color",
        kinds: ["textBox", "image"],
        type: { kind: "idList" },
        description: "影の処理は図形の要素にだけ働くので、文字や画像には付かない。",
        status: "dead",
        deadReason: "noEffect",
        source: ["C §1.2", "C 不明点10", "C §5.3"],
    }),
    attr({
        name: "shadowId",
        label: "乗算影（効かない）",
        category: "color",
        kinds: ["numbering", "text", "generate"],
        type: { kind: "idList" },
        description: "この種類では shadowId は読まれない。",
        status: "dead",
        deadReason: "unread",
        source: ["C §4.1", "C §5.2", "D §1.1"],
    }),
];

/** 共通の属性（すべて） */
export const COMMON_ATTRS: readonly AttrDef[] = [
    ...identityAndCondition,
    ...transformAttrs,
    ...filterAttrs,
    ...layoutChildAttrs,
    ...duplicateAttrs,
    ...colorAttrs,
];

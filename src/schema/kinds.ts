// ============================================================
// 要素の種類の一覧と、種類ごとの情報（表示名・説明・記述例・新規追加時のひな形）。
// 種類IDの文字列は src/model/ と共有する契約（types.ts の KindId）。
// 根拠: docs/survey/A §2.3、B §1・§3、C §1・§3・§4・§5、D §1・§2
// ============================================================
import type { KindId, KindInfo } from "./types";

/** 全種類（表示順を兼ねる。src/model/kinds.ts の ELEMENT_KINDS と同じ並び） */
export const KIND_IDS: readonly KindId[] = [
    "root",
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
    "funcCall",
    "funcDef",
    "funcArea",
    "mulShadow",
    "defs",
    "defsItem",
    "underlay",
    "inner",
];

/** lcdParts の値 → 種類（static は要素名が image なら image になる） */
export const LCD_PARTS_TO_KIND: Readonly<Record<string, KindId>> = {
    static: "static",
    textBox: "textBox",
    text: "text",
    textArea: "textArea",
    textLine: "textLine",
    numbering: "numbering",
    group: "group",
    groupArea: "groupArea",
    arrange: "arrange",
    arrangeArea: "arrangeArea",
    slot: "slot",
    slotArea: "slotArea",
    generate: "generate",
    funcArea: "funcArea",
    mulShadow: "mulShadow",
};

/** lcdParts の値の表記ゆれ（古い文書の名前 → 正しい名前）。エンジンはこれらを知らない */
export const LCD_PARTS_TYPOS: Readonly<Record<string, string>> = {
    numberingIcon: "numbering", // doc/lcdParts.md の古い名前（C 不明点3、B §6-6）
};

// ひな形で使う目印の色（エディタの編集表示で枠が見えるように。エンジンは読まない）
const GUIDE_FILL = "#99999950";

/** 種類ごとの情報 */
export const KIND_INFO: Readonly<Record<KindId, KindInfo>> = {
    root: {
        id: "root",
        label: "ルート（svg）",
        tagNames: ["svg"],
        drawn: true,
        description:
            "テンプレートSVGのルート要素。直下の要素を順に描く。ルートの属性（viewBox など）はエンジンの出力には含まれず、表示側がヘッダーの viewBox を表示用の svg に写す。",
        example: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080">\n  <defs></defs>\n  …\n</svg>',
        template: '<svg viewBox="0 0 1920 1080"><defs/></svg>',
        notes: [
            "ボディSVGの viewBox は使われない（ヘッダーの viewBox だけが表示に使われる）。",
            "関数定義はSVGファイルごとに独立している（ヘッダーの関数はボディから呼べない）。",
        ],
        source: ["A §2.1", "A §2.2", "D §2.1"],
    },
    static: {
        id: "static",
        label: "図形（static）",
        lcdParts: "static",
        tagNames: ["rect", "line", "circle", "ellipse", "polygon", "polyline", "path", "g", "text"],
        drawn: true,
        description:
            "要素を中身ごと複製してそのまま出力する。中の要素（子孫）は種類として解釈されず、子孫の isDraw も無視される（子孫の visible だけは、static が g のとき評価される）。animate などのアニメーション要素もそのまま動く。",
        example: '<rect lcdParts="static" x="0" y="0" width="1920" height="120" fill="#00a0e9" />',
        template: '<rect lcdParts="static" x="0" y="0" width="200" height="100" fill="#ffffff"/>',
        notes: [
            "arrange・slot の中では大きさ 0 として扱われ、整列の対象にならない（slot の直下では描かれない）。整列させたいときは groupArea 付きの group で包む。",
            "static 自身に transform を書くと二重にかかる疑いがある（A §9.1-2）。",
            "lcd-color は自身（g なら配下の rect / circle / ellipse / polygon / polyline / line / path）の fill を上書きする。",
        ],
        source: ["A §7.1", "B §1.4", "B §3.5"],
    },
    image: {
        id: "image",
        label: "固定画像",
        lcdParts: "static",
        tagNames: ["image"],
        drawn: true,
        description:
            "<image lcdParts=\"static\"> で置く画像。static と同じく複製してそのまま出力される。画像は base64 で埋め込み、preserveAspectRatio=\"none\" で範囲の四角に合わせる（spec.md §9）。",
        example:
            '<image lcdParts="static" href="data:image/png;base64,…" x="0" y="0" width="320" height="240" preserveAspectRatio="none" data-keep-ratio="true" />',
        template:
            '<image lcdParts="static" href="" x="0" y="0" width="200" height="100" preserveAspectRatio="none" data-keep-ratio="true"/>',
        notes: [
            "相対パスの href は、テンプレートSVGの場所ではなく表示しているHTMLページのURLを基準に解決される。埋め込み（data:）を使う。",
            "画像の読み込み完了は待たれない（draw は同期で返る）。",
            "lcd-color は fill が付くだけで見た目は変わらない。",
        ],
        source: ["A §7.1"],
    },
    textBox: {
        id: "textBox",
        label: "文字枠（textBox）",
        lcdParts: "textBox",
        tagNames: ["rect"],
        drawn: true,
        description:
            "rect の範囲に lcdText の文字を1行で描く。rect 自体は出力されない。枠の高さが字の高さ（「寺」または「H」の高さ）になり、文字の下端がほぼ枠の下端に来る。枠の幅を超えると横に圧縮する。axis=\"vertical\" で縦書き。",
        example:
            '<rect lcdParts="textBox" lcdText="次は #{whole.nowStation.name}" x="100" y="200" width="800" height="80" fill="#99999950"\n      data-style=\'{"fontFamily": "BIZ UDGothic", "fontWeight": "600", "textAnchor": "middle", "fill": "rgb(255, 255, 255)"}\' lang="ja" />',
        template: `<rect lcdParts="textBox" lcdText="テキスト" x="0" y="0" width="400" height="60" fill="${GUIDE_FILL}" data-style='{"fontFamily": "BIZ UDGothic", "fontWeight": "600", "fill": "rgb(255, 255, 255)"}' lang="ja"/>`,
        notes: [
            "lcdText に「:」が1つでもあると文中アイコンの書き方として扱われる（「:」が奇数個だと何も描かれない）。",
            "縦書き（axis=\"vertical\"）では spacing を必ず書く（省略すると位置が NaN になり崩れる）。",
            "文字の展開は描画ごとに1回だけ。言語の切り替えでは visible の再評価だけが行われる。",
        ],
        source: ["C §1", "C §2"],
    },
    text: {
        id: "text",
        label: "複数行の文字（text）",
        lcdParts: "text",
        tagNames: ["g"],
        drawn: true,
        description:
            "lcdText を改行（「\\n」の2文字、または実際の改行）で行に分けて描く。textArea がブロック全体の範囲、textLine が1行の高さと書式になる。breakType=\"1\" で幅を超える行を自動で折り返す。",
        example:
            '<g lcdParts="text" lcdText="#{message.text}" lcd-holAlign="left" lcd-verAlign="top" interval="25" breakType="1">\n  <rect lcdParts="textArea" x="60" y="500" width="1800" height="460" fill="#bbbbbb80" />\n  <rect lcdParts="textLine" x="60" y="500" width="1800" height="50" fill="#bbbbbb80"\n        data-style=\'{"fontFamily": "BIZ UDGothic", "fontWeight": "600"}\' />\n</g>',
        template: `<g lcdParts="text" lcdText="1行目\\n2行目" interval="10"><rect lcdParts="textArea" x="0" y="0" width="800" height="200" fill="${GUIDE_FILL}"/><rect lcdParts="textLine" x="0" y="0" width="800" height="50" fill="${GUIDE_FILL}" data-style='{"fontFamily": "BIZ UDGothic", "fontWeight": "600", "fill": "rgb(255, 255, 255)"}'/></g>`,
        notes: [
            "svg 直下か group の中にだけ置ける。arrange・slot の中（その中の group を含む）では描かれない。",
            "大きさは 0 として扱われ、配置の計算には参加しない。lcd-color・shadowId は使えない。",
        ],
        source: ["C §3"],
    },
    textArea: {
        id: "textArea",
        label: "文字の範囲（textArea）",
        lcdParts: "textArea",
        tagNames: ["rect"],
        drawn: false,
        description: "text の直下に置き、複数行の文字を描く範囲を表す。出力はされない。下端を超える行は描かれない。",
        example: '<rect lcdParts="textArea" x="60" y="500" width="1800" height="460" fill="#bbbbbb80" />',
        template: `<rect lcdParts="textArea" x="0" y="0" width="800" height="200" fill="${GUIDE_FILL}"/>`,
        notes: ["複数あるときは最後のものが使われる。"],
        source: ["C §3.1", "C §3.2"],
    },
    textLine: {
        id: "textLine",
        label: "行の書式（textLine）",
        lcdParts: "textLine",
        tagNames: ["rect"],
        drawn: false,
        description:
            "text の直下に置き、1行の高さ（height）と書式（data-style）を表す。出力はされない。x・y・width は読まれない（位置と幅は textArea を使う）。",
        example:
            '<rect lcdParts="textLine" x="60" y="500" width="1800" height="50" data-style=\'{"fontFamily": "BIZ UDGothic"}\' />',
        template: `<rect lcdParts="textLine" x="0" y="0" width="800" height="50" fill="${GUIDE_FILL}" data-style='{"fontFamily": "BIZ UDGothic", "fontWeight": "600", "fill": "rgb(255, 255, 255)"}'/>`,
        notes: ["複数あるときは最後のものが使われる。", "height が 0（未記入）だと何も描かれない。"],
        source: ["C §3.1", "C §3.2"],
    },
    numbering: {
        id: "numbering",
        label: "ナンバリング（numbering）",
        lcdParts: "numbering",
        tagNames: ["rect"],
        drawn: true,
        description:
            "ナンバリングのプリセット（public/iconPresets/N_*.svg）で駅番号の印を描く。一辺が min(width, height) の正方形を、枠の左上に置く（中央寄せしない）。",
        example:
            '<rect lcdParts="numbering" lcd-numKey="#{whole.nowStation.numIcon.presetKey}"\n      symbolText="#{whole.nowStation.numIcon.symbol}" numberText="#{whole.nowStation.numIcon.number}"\n      lineColor="#{whole.nowStation.numIcon.color}" outlineWidth="5"\n      x="482" y="152" width="163" height="162" fill="#99999930" />',
        template: `<rect lcdParts="numbering" lcd-numKey="N_tokyu" symbolText="TY" numberText="01" lineColor="#da0442" outlineWidth="0" x="0" y="0" width="100" height="100" fill="${GUIDE_FILL}"/>`,
        notes: [
            "LCD本体では、テンプレートに直接書いたプリセットのキーは読み込み対象に集められない（設定から集めたキーだけが読み込まれる）。",
            "symbolText・numberText に「:」を含めるとエンジンが例外を出す（C 不明点14）。",
        ],
        source: ["C §4"],
    },
    group: {
        id: "group",
        label: "グループ（group）",
        lcdParts: "group",
        tagNames: ["g"],
        drawn: true,
        description:
            "中の要素をまとめる。lcd-color は中の図形の塗り（fill）に、shadowId は中の static に伝わる（中の textBox の文字の色・影には効かない）。groupArea を置くと、arrange・slot の中で groupArea の大きさとして扱われ、与えられた大きさに合わせて中身ごと拡大縮小される（svg 直下や group の中では groupArea は効果がない）。",
        // 記述例は svg 直下でも働くように変数（drawParams）だけを使う（$引数 は arrange・slot の中でしか解決されない）
        example:
            '<g lcdParts="group" isDraw="defaultLine.rootSection.type == 0" lcd-color="defaultLine.rootSection.color">\n  <rect lcdParts="groupArea" x="172" y="721" width="108" height="87" fill="#99999950" />\n  <polygon lcdParts="static" points="172,719 232,719 276,764.5 233,809 173,809 216,764.5" />\n</g>',
        template: `<g lcdParts="group"><rect lcdParts="groupArea" x="0" y="0" width="200" height="100" fill="${GUIDE_FILL}"/></g>`,
        notes: [
            "元の g の id・class・style・opacity・visibility などは出力に引き継がれない。",
            "arrange・slot の中で lcd-color が配列になり groupArea があると、色ごとに group が複製される。",
        ],
        source: ["A §6", "B §1.4", "B §2.6"],
    },
    groupArea: {
        id: "groupArea",
        label: "グループの範囲（groupArea）",
        lcdParts: "groupArea",
        tagNames: ["rect"],
        drawn: false,
        description: "group の直下に置き、グループの基準の範囲を表す。出力はされない。arrange・slot の中でだけ大きさとして使われる。",
        example: '<rect lcdParts="groupArea" x="172" y="721" width="108" height="87" fill="#99999950" />',
        template: `<rect lcdParts="groupArea" x="0" y="0" width="200" height="100" fill="${GUIDE_FILL}"/>`,
        notes: ["複数あるときは最初のものが使われる。", "group が g 要素のときだけ読まれる。"],
        source: ["A §6.1"],
    },
    arrange: {
        id: "arrange",
        label: "整列（arrange）",
        lcdParts: "arrange",
        tagNames: ["g"],
        drawn: true,
        description:
            "直下の子を記述順に横（arrange-axis=\"x\"）または縦に詰めて並べる。合計が arrangeArea を超えたら縮める（広げることはしない）。子に書いた x・y は配置に効かない（width・height は子の本来の大きさとして効く）。",
        // 記述例は実テンプレート（trainTypeChange.svg）の形を簡略化したもの。変数はサンプルの変数リストにあるものを使い、data-style も省略せずに書く
        example:
            '<g lcdParts="arrange" arrange-axis="x" arrange-interval="10" lcd-holAlign="center">\n  <rect lcdParts="arrangeArea" x="100" y="400" width="1720" height="85" fill="#99999950" />\n  <rect lcdParts="textBox" lcdText="#{whole.nowStation.name}から" lcd-fitX="true" x="100" y="400" width="1720" height="85"\n        data-style=\'{"fontFamily": "BIZ UDGothic", "fontWeight": "bold", "fill": "rgb(0, 0, 0)"}\' />\n  <rect lcdParts="textBox" lcdText="となります" x="100" y="400" width="1720" height="85"\n        data-style=\'{"fontFamily": "BIZ UDGothic", "fontWeight": "bold", "fill": "rgb(0, 0, 0)"}\' />\n</g>',
        template: `<g lcdParts="arrange" arrange-axis="x" arrange-interval="10"><rect lcdParts="arrangeArea" x="0" y="0" width="600" height="100" fill="${GUIDE_FILL}"/></g>`,
        notes: [
            "直下に置けて描かれるのは arrange・slot・textBox・numbering・static・group だけ（text・generate は描かれない）。",
            "static は大きさ 0 で、テンプレートの位置にそのまま描かれる（整列されない）。",
            "arrange の g に書いた fill・visibility・class・style などは出力に引き継がれない。",
        ],
        source: ["B §1"],
    },
    arrangeArea: {
        id: "arrangeArea",
        label: "整列の範囲（arrangeArea）",
        lcdParts: "arrangeArea",
        tagNames: ["rect"],
        drawn: false,
        description:
            "arrange の直下に置き、並べる範囲を表す。出力はされない。arrange を別の arrange に入れた場合、x・y は親が上書きし、width・height は縮める前の上限になる。",
        example: '<rect lcdParts="arrangeArea" x="100" y="400" width="1720" height="85" fill="#99999950" />',
        template: `<rect lcdParts="arrangeArea" x="0" y="0" width="600" height="100" fill="${GUIDE_FILL}"/>`,
        notes: ["複数あるときは最初のものが使われる。", "デバッグ枠の表示では青い破線で描かれる。"],
        source: ["B §1.3"],
    },
    slot: {
        id: "slot",
        label: "スロット（slot）",
        lcdParts: "slot",
        tagNames: ["g"],
        drawn: true,
        description:
            "slotArea を slotNum 個の点に分け、子の中心を slotPoint 番目の点に合わせて置く。子の大きさは変えない。交差する方向は常に slotArea の中央。",
        example:
            '<g lcdParts="slot" slotNum="defaultLine.stationFrameNum" slotStart="end" setPoint="edge">\n  <rect lcdParts="slotArea" x="226" y="359" width="1468" height="634" fill="#99999950" />\n  <rect lcd-funcCall="stationInfo" lcd-arg="dispStation:defaultLine.dispStationList" argOrder="1"\n        slotPoint="auto" x="1594" y="359" width="200" height="634" />\n</g>',
        template: `<g lcdParts="slot" slotNum="3"><rect lcdParts="slotArea" x="0" y="0" width="600" height="100" fill="${GUIDE_FILL}"/></g>`,
        notes: [
            "子には slotPoint が必要（無い子は作られない）。",
            "大きさ 0 の子（static、groupArea の無い group）は描かれない。図形は groupArea 付きの group で包む。",
            "親の arrange が縮めようとしても slot は縮まない。",
        ],
        source: ["B §3"],
    },
    slotArea: {
        id: "slotArea",
        label: "スロットの範囲（slotArea）",
        lcdParts: "slotArea",
        tagNames: ["rect"],
        drawn: false,
        description: "slot の直下に置き、スロットを並べる範囲を表す。出力はされない。",
        example: '<rect lcdParts="slotArea" x="226" y="359" width="1468" height="634" fill="#99999950" />',
        template: `<rect lcdParts="slotArea" x="0" y="0" width="600" height="100" fill="${GUIDE_FILL}"/>`,
        notes: ["複数あるときは最初のものが使われる。", "デバッグ枠の表示では緑の破線で描かれる。"],
        source: ["B §3.3"],
    },
    generate: {
        id: "generate",
        label: "生成部品（generate）",
        lcdParts: "generate",
        tagNames: ["g"],
        drawn: true,
        description:
            "genfunc に書いた生成関数（rail = 線路、platform = ホーム、train = 列車）で図形を作る。位置と形は genfunc-params の引数で決まり、出力は拡大縮小・移動されない（transform を書けば包まれる）。",
        // cars を変数にするときは carLabels も同じ長さで渡す（長さが違うと号車番号が描かれない）
        example:
            '<g lcdParts="generate" genfunc="train" genfunc-params=\'{"cars": "#{platform.train.cars}", "carLabels": "#{platform.train.carLabels}", "baseX": 1750, "baseY": 818}\' />',
        template: '<g lcdParts="generate" genfunc="rail" genfunc-params="{}"/>',
        notes: [
            "svg 直下か group の中にだけ置ける。arrange・slot の中（その中の group を含む）では描かれない。",
            "genfunc-params では $引数 が使えない（関数定義の中に置いても引数は渡せない）。",
            "shadowId・lcd-color は効かない。",
        ],
        source: ["A §7.2", "A §7.3", "D §1"],
    },
    funcCall: {
        id: "funcCall",
        label: "関数呼び出し",
        tagNames: ["rect"],
        drawn: true,
        description:
            "lcd-funcCall に書いた関数の中身を、この要素の範囲（x・y・width・height）に合わせて拡大縮小して展開する。x・y・width・height・fill・lcd-funcCall 以外の属性は、展開された中身の一番上の要素すべてにコピーされる（同名の属性は上書き）。",
        // 記述例は置き場所を問わず働く形にする（lcd-arg・slotPoint を使う例は slot の記述例にある）。
        // 関数定義の記述例（stationContent。funcArea 200×634）を等倍で呼び出し、filter を中身にコピーする
        example:
            '<rect lcd-funcCall="stationContent" filter="url(#grayscale)"\n      x="1594" y="359" width="200" height="634" fill="#99999950" />',
        template: `<rect lcd-funcCall="func1" x="0" y="0" width="400" height="100" fill="${GUIDE_FILL}"/>`,
        notes: [
            "展開は読み込み時に1回。展開で新しく入った呼び出しは再展開されないので、3段以上の入れ子は定義の順序に依存する。",
            "id もコピーされるので、中身の一番上の要素が複数あると id が重複する。",
            "transform をコピーすると、中身側の transform を上書きする。",
            "未定義の関数名はそのまま残り、描かれない。",
        ],
        source: ["A §3"],
    },
    funcDef: {
        id: "funcDef",
        label: "関数定義",
        tagNames: ["g"],
        drawn: false,
        description:
            "svg 直下の <g lcd-funcDef=\"名前\">。funcArea が基準の範囲、funcArea 以外の直下の子すべてが関数の中身になる。定義の g 自体は読み込み時に取り除かれ、描かれない。",
        example:
            '<g lcd-funcDef="stationContent">\n  <rect lcdParts="funcArea" x="0" y="0" width="200" height="634" fill="none" />\n  <g lcdParts="group"> … </g>\n</g>',
        template: '<g lcd-funcDef="func1"><rect lcdParts="funcArea" x="0" y="0" width="400" height="100" fill="none"/></g>',
        notes: [
            "svg 直下に置いたものだけが定義として集められる。",
            "funcArea の無い定義は登録されない（呼び出しは展開されない）。",
            "エディタで保存するときは funcArea の左上を (0, 0) に置く（spec.md §7）。",
        ],
        source: ["A §3.1", "D §2.6"],
    },
    funcArea: {
        id: "funcArea",
        label: "関数の範囲（funcArea）",
        lcdParts: "funcArea",
        tagNames: ["rect"],
        drawn: false,
        description:
            "関数定義の直下に置き、関数の中身の基準の範囲を表す。呼び出し側の範囲との比で中身を拡大縮小する（縦横で別の倍率も可）。",
        example: '<rect lcdParts="funcArea" x="0" y="0" width="200" height="634" fill="none" />',
        template: '<rect lcdParts="funcArea" x="0" y="0" width="400" height="100" fill="none"/>',
        notes: ["複数あるときは最後のものが使われる。", "幅・高さが 0 以下なら倍率は 1 になる。"],
        source: ["A §3.1", "A §3.2"],
    },
    mulShadow: {
        id: "mulShadow",
        label: "乗算影の定義（mulShadow）",
        lcdParts: "mulShadow",
        tagNames: ["rect"],
        drawn: false,
        description:
            "shadowId の名前で乗算影を定義する。fill の url(#…) で参照した linearGradient の濃淡を、範囲（x・y・width・height）に当てる。図形側の shadowId で使う。要素自体は出力されない。",
        example:
            '<rect lcdParts="mulShadow" shadowId="inner" x="0" y="721" width="1920" height="87"\n      fill="url(#innerGradient)" style="mix-blend-mode: multiply;" />',
        template:
            '<rect lcdParts="mulShadow" shadowId="shadow1" x="0" y="0" width="400" height="100" fill="url(#shadowGradient)" style="mix-blend-mode: multiply;"/>',
        notes: [
            "同じ階層（svg 直下・group・arrange・slot の直下）のどこに書いてもよい。内側の階層の同名の定義が優先される。",
            "グラデーションの x1・y1・x2・y2 は常に範囲に対する比率として読まれる（gradientUnits は読まれない）。stop の色は #RRGGBB・#RGB・rgb()・rgba() だけ。",
            "lcd-color 付きの group の中に置くと、fill が色で上書きされて影として働かない可能性がある（C 不明点12）。",
        ],
        source: ["C §5.1"],
    },
    defs: {
        id: "defs",
        label: "定義（defs）",
        tagNames: ["defs"],
        drawn: true,
        description:
            "グラデーション・フィルターなどの定義を入れる。ヘッダーと表示中のボディの defs の直下の子が1つの defs にまとめて出力される（同じ id は先に出た方 = ヘッダーが使われる）。",
        example:
            '<defs>\n  <linearGradient id="innerGradient" x1="0" y1="0" x2="0" y2="1">\n    <stop offset="0%" stop-color="rgb(255, 255, 255)" />\n    <stop offset="100%" stop-color="rgb(158, 158, 158)" />\n  </linearGradient>\n</defs>',
        template: "<defs/>",
        notes: ["各SVGで最初の defs だけが読まれる。2つ目以降の defs や、g の中の defs は出力されない。"],
        source: ["A §2.1", "A §9.1-14", "D §2.5"],
    },
    defsItem: {
        id: "defsItem",
        label: "定義の項目",
        tagNames: ["linearGradient", "radialGradient", "filter", "clipPath", "mask", "pattern", "symbol"],
        drawn: true,
        description:
            "defs の直下の要素（グラデーション・フィルターなど）。url(#id) で参照される。グラデーションは入力欄で、フィルターなどはソース編集で編集する。",
        example:
            '<filter id="dropShadow" x="-50%" y="-50%" width="200%" height="200%">\n  <feDropShadow dx="0" dy="4" stdDeviation="4" flood-color="black" flood-opacity="0.5" />\n</filter>',
        template:
            '<linearGradient id="gradient1" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="rgb(255, 255, 255)"/><stop offset="100%" stop-color="rgb(158, 158, 158)"/></linearGradient>',
        notes: ["url(./defs.svg#id) の古い書き方は、読み込み時に url(#id) に直される。"],
        source: ["D §2.5"],
    },
    underlay: {
        id: "underlay",
        label: "下絵",
        tagNames: [],
        drawn: false,
        description:
            "lcdParts のない要素。エンジンは描かない（static の子孫は除く）。参考画像を svg 直下に置いて、作業の目安にする使い方をする。",
        example: '<image href="data:image/png;base64,…" x="0" y="0" width="1920" height="1080" opacity="0.2" />',
        template: '<image href="" x="0" y="0" width="1920" height="1080" opacity="0.5" preserveAspectRatio="none"/>',
        notes: ["svg 直下以外（group の中など）に置いた lcdParts のない要素も描かれない。"],
        source: ["A §2.3", "D §2.2"],
    },
    inner: {
        id: "inner",
        label: "内側の要素",
        tagNames: [],
        drawn: true,
        description:
            "static の子孫や defs の項目の中身など、種類を持たない内側の要素。static の子孫はそのまま出力される（lcdParts や isDraw は無視、visible だけ評価）。",
        example:
            '<g lcdParts="static">\n  <rect x="0" y="0" width="100" height="100" fill="red">\n    <animate attributeName="fill" values="red;blue" dur="2s" repeatCount="indefinite" calcMode="discrete" />\n  </rect>\n</g>',
        template: '<rect x="0" y="0" width="100" height="100" fill="#ffffff"/>',
        notes: ["textBox など、中身を読まない種類の中に置いた要素は出力されない（保存では保たれる）。"],
        source: ["A §7.1", "D §2.2", "D §2.7"],
    },
};

/** 種類の情報を返す */
export function getKindInfo(kind: KindId): KindInfo {
    return KIND_INFO[kind];
}

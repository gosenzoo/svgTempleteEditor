// ============================================================
// 値の書式（6分類）・属性の分類・式の文法の説明（マニュアル・入力欄のヒント用）。
// 根拠: spec.md §5、A §5（式・変数の文法）、B §0、C §0
// ============================================================
import type { AttrCategory, ValueFormat, ValueFormatInfo } from "./types";

/** 属性の分類の表示名と並び順（入力欄の分け方。spec.md §6.3） */
export const CATEGORY_INFO: readonly { id: AttrCategory; label: string }[] = [
    { id: "geometry", label: "位置と大きさ" },
    { id: "condition", label: "表示条件" },
    { id: "layout", label: "配置" },
    { id: "text", label: "文字" },
    { id: "color", label: "色と影" },
    { id: "kindSpecific", label: "種類固有" },
    { id: "svg", label: "SVG標準" },
];

/** 値の書式（6分類） */
export const VALUE_FORMAT_INFO: Readonly<Record<ValueFormat, ValueFormatInfo>> = {
    fixed: {
        id: "fixed",
        label: "固定値",
        description: "数値・キーワード・JSON をそのまま書く。変数は使えない。",
        syntax: "数値（parseFloat / parseInt で読む）、選択肢のキーワード、JSON（data-style）",
        notAllowed: "変数、#{…}、式",
        examples: ['x="100"', 'arrange-axis="y"', 'lcd-holAlign="center"', "data-style='{\"fontFamily\": \"BIZ UDGothic\"}'"],
        source: ["B §0", "C §0"],
    },
    boolExpr: {
        id: "boolExpr",
        label: "論理式",
        description: "真偽を返す式（ExprParser.eval）。比較の両辺は変数か数値1個。",
        syntax:
            "変数（ドット記法・[n]・.length）、$引数、数値、true / false、比較 == != < > <= >=、否定 !、and、or、括弧 ( )",
        notAllowed: "文字列リテラル、負の数（-1）、四則演算（+ - * /）",
        examples: ["isDraw=\"whole.direction == 0\"", "visible=\"langId &lt;= 1\"", "isDraw=\"!$dispStation.isGray and $dispStation.name.length &gt;= 3\""],
        source: ["A §5.1", "A §5.3"],
    },
    numExpr: {
        id: "numExpr",
        label: "数式",
        description: "数値を返す式（ExprParser.evalNumber）。結果は四捨五入される。",
        syntax: "変数、$引数、数値、+ - * /、括弧、単項マイナス。slotPoint は \"auto\" も書ける",
        notAllowed: "比較・論理演算（書くとそこで評価が止まり、残りは黙って捨てられる）",
        examples: ['slotNum="defaultLine.stationFrameNum * 2 - 1"', 'slotPoint="auto"'],
        source: ["A §5.2", "B §0"],
    },
    template: {
        id: "template",
        label: "テンプレート",
        description: "文の中に #{パス} を埋め込む。$ で始まるパスは引数、それ以外は変数。値が無ければ空文字。",
        syntax: "任意の文字列 ＋ #{変数のパス} ＋ #{$引数のパス}（ドット記法・[n]）",
        notAllowed: "式（#{a + 1}）、} を含むパス",
        examples: ['lcdText="次は #{whole.nowStation.name}"', 'lcdText="#{$transfer.name}駅"', 'lcd-numKey="#{$station.numIcon.presetKey}"'],
        source: ["A §5.4", "C §0"],
    },
    varPath: {
        id: "varPath",
        label: "変数パス",
        description: "変数の名前（パス）をそのまま書く。#{} は付けない。",
        syntax:
            "変数のパス、$引数のパス（ドット記法・[n]）。lcd-color は色のリテラル（# / rgb( / rgba( / hsl( / hsla( / url( で始まる）も可。lcd-arg は「引数名:パス」",
        notAllowed: "#{…}、式、色名（red など。パスとして扱われる）",
        examples: ['lcd-color="$section.color1"', 'lcd-color="#ff0000"', 'lcd-arg="transfer:platform.transfers[0]"'],
        source: ["A §4.1", "B §2.1", "C §0"],
    },
    jsonRef: {
        id: "jsonRef",
        label: "JSON内の参照",
        description:
            "JSON の文字列の値に #{パス} を書ける。値全体が \"#{パス}\" なら変数の値を型を保って渡し（未定義ならその引数を省く）、文中に含むなら文字列として埋め込む。",
        syntax: "JSON ＋ 文字列の値の中の #{変数のパス}",
        notAllowed: "$引数（解決されない）",
        examples: ["genfunc-params='{\"cars\": \"#{platform.train.cars}\", \"baseX\": 1750}'"],
        source: ["A §7.3", "D §1.3"],
    },
};

/** 式と変数の文法の説明（マニュアルの1節。Markdown） */
export const EXPRESSION_GRAMMAR_MD = `### 変数のパス

- ドット記法とブラケット記法で辿る: \`whole.nowStation.name\`、\`platform.transfers[0]\`、\`$dispStation.name[0]\`
- \`.length\` など JavaScript のプロパティもそのまま辿れる: \`$dispStation.name.length == 1\`
- \`$\` で始まるものは引数（arrange・slot の \`lcd-arg\` で複製したときの要素）、それ以外は変数リスト（drawParams）
- 式の中の識別子は空白・\`( ) ! == + - * / < >\` で切れるので、名前に \`-\` を含む変数は式では参照できない

### 論理式（isDraw・visible）

\`\`\`
orExpr     = andExpr ( 'or' andExpr )*
andExpr    = notExpr ( 'and' notExpr )*
notExpr    = '!' notExpr | primary
primary    = '(' orExpr ')' | comparison
comparison = value ( ('=='|'!='|'<'|'>'|'<='|'>=') value )?
value      = 数値 | 識別子
\`\`\`

- 優先順位は \`( )\` ＞ 比較 ＞ \`!\` ＞ \`and\` ＞ \`or\`。\`!\` は比較全体にかかる（\`!a == b\` は \`!(a == b)\`）
- 比較は、両辺が数値として読めれば数値で、そうでなければ文字列で比べる（\`true == 1\` は真）
- 比較のない値は JavaScript の真偽（空配列 \`[]\` と文字列 \`"0"\` は真、\`0\`・\`""\`・未定義は偽）
- 文字列リテラルは無い（\`page == defaultLineSVG.svg\` の右辺は変数として探され、未定義になる）
- 負の数は書けない（\`x == -1\` の右辺は未定義になる）
- 四則演算は使えない（\`a + 1 == 2\` は \`!!a\` と評価され、残りは黙って無視される）
- 構文の誤りはエラーにならず、読めたところまでの結果になる（エディタの確認で見つける）
- XML の中では \`<\` を \`&lt;\`、\`>\` を \`&gt;\` と書く（例 \`visible="langId &lt;= 1"\`）
- arrange・slot の外の \`visible\` では、ブラケット記法と \`$引数\` が解決できない（\`isDraw\` ではできる）

### 数式（slotNum・slotPoint）

- \`+ - * /\`、括弧、単項マイナス、数値、識別子（数値に変換）。0 で割ると NaN
- 比較・論理演算は無い（書くとそこで評価が止まる）

### テンプレート（#{…}）

- 文の中の \`#{パス}\` を値に置き換える。値が null・未定義なら空文字、配列は \`a,b\`、オブジェクトは \`[object Object]\`
- 式は書けない（\`#{a + 1}\` は不可）。\`}\` を含むパスは書けない
- 展開は描画（draw）ごとに1回。言語の切り替えでは展開し直さない

### 文中アイコン（lcdText の「:」）

- 展開後の文字列に \`:\` が1つでもあると文中アイコンの書き方になる。\`:\` で分け、偶数番目（0 から）が文字、奇数番目がアイコンのキー（アイコン辞書 iconList のキー）
- 例: \`":M:京浜東北線"\` → 文字 \`""\`、アイコン \`M\`、文字 \`京浜東北線\`
- \`:\` が奇数個だと何も描かれない。エスケープの手段は無い（\`12:30\` のような文字も描けない）
- 辞書に無いキーは、アイコン1個分の場所だけ空けて何も描かない
`;

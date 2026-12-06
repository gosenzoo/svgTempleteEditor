// ============================================================
// パラメータ定義表の型（spec.md §5）。
// 入力欄（段階2）・確認（段階4）・マニュアル生成（docs/manual.md）の共通の元になる。
// React / Next.js に依存しない純粋な TS（spec.md §2 移植性の決まり 3）。
// 根拠は docs/survey/A〜D（コードの調査結果）。
// ============================================================

/**
 * 要素の種類ID。src/model/ と共有する契約なので、**文字列を変えないこと**。
 * 種類は lcdParts と要素名（と親の種類）から決まる（spec.md §4）。
 */
export type KindId =
    | "root" // ルートの <svg>
    | "static" // lcdParts="static"（image 以外）
    | "image" // <image lcdParts="static">（固定画像。spec.md §9）
    | "textBox"
    | "text" // <g lcdParts="text">（複数行の文字）
    | "textArea"
    | "textLine"
    | "numbering"
    | "group"
    | "groupArea"
    | "arrange"
    | "arrangeArea"
    | "slot"
    | "slotArea"
    | "generate"
    | "funcCall" // lcd-funcCall 属性を持つ要素
    | "funcDef" // svg 直下で lcd-funcDef を持つ <g>
    | "funcArea"
    | "mulShadow"
    | "defs"
    | "defsItem" // <defs> の直下
    | "underlay" // lcdParts がなく描画されない要素（下絵）
    | "inner"; // static の子孫など、種類を持たない内側の要素

/**
 * 値の書式（spec.md §5 の6分類）。
 * - fixed: 固定値（変数は使えない）
 * - boolExpr: 論理式（ExprParser.eval。isDraw / visible）
 * - numExpr: 数式（ExprParser.evalNumber。slotNum / slotPoint）
 * - template: テンプレート（文中に #{変数}・#{$引数} を埋め込む）
 * - varPath: 変数パス（変数の名前をそのまま書く。lcd-color / lcd-arg）
 * - jsonRef: JSON 内の参照（genfunc-params。値全体が "#{変数}" なら型を保って渡す）
 */
export type ValueFormat = "fixed" | "boolExpr" | "numExpr" | "template" | "varPath" | "jsonRef";

/**
 * 属性の分類（spec.md §6.3 の入力欄の分け方）。
 * 定義表にない属性は入力欄では「その他の属性」に出る（ここには含めない）。
 */
export type AttrCategory =
    | "geometry" // 位置と大きさ
    | "condition" // 表示条件（isDraw / visible / アニメーション）
    | "layout" // 配置（arrange / slot / 複製）
    | "text" // 文字
    | "color" // 色と影（lcd-color / shadowId / filter / fill など）
    | "kindSpecific" // 種類固有
    | "svg"; // SVG標準（id / transform / opacity など、エンジンが意味を持たせないもの）

/** 選択肢の1件 */
export interface EnumOption {
    /** SVG に書く値 */
    value: string;
    /** 表示名（日本語） */
    label: string;
    /** 補足（任意） */
    description?: string;
}

/**
 * 値の型。入力欄の作り分けと値の確認に使う。
 * 真偽（boolean）は "true" と書いたときだけ真になる（それ以外の値・未記入は偽。初期値が真のものは default で表す）。
 */
export type ValueType =
    | {
          kind: "number";
          /** 整数のみ（parseInt で読む、または結果を丸める） */
          integer?: boolean;
          min?: number;
          max?: number;
          /** 単位の表示（例: "px"） */
          unit?: string;
          /** "5px" のように単位付きでも parseFloat で数値として読まれる */
          acceptsUnit?: boolean;
      }
    | {
          kind: "string";
          /** 入力候補（選択肢ではない。ほかの値も書ける） */
          suggestions?: readonly string[];
      }
    | { kind: "boolean" }
    | {
          kind: "enum";
          options: readonly EnumOption[];
          /** 選択肢にない値を書いたときのエンジンの扱い（例: "x 以外はすべて縦"） */
          otherwise?: string;
      }
    | { kind: "color" }
    | {
          kind: "json";
          /** 中身の定義の種類（data-style → getStyleKeyDefs、genfunc-params → getGenfuncDefs） */
          schema: "dataStyle" | "genfuncParams";
      }
    | {
          kind: "text";
          /** 複数行の入力（lcdParts="text" の lcdText） */
          multiline?: boolean;
      }
    | { kind: "expr" } // 論理式・数式（書式は ValueFormat で区別）
    | { kind: "idList" } // カンマ区切りの名前の並び（shadowId など）
    | {
          kind: "svg";
          /** 標準SVGの文法を持つ文字列 */
          syntax: "transform" | "points" | "path" | "href" | "viewBox" | "url" | "css" | "length" | "list";
      };

/** JSON の中の値の型（data-style のキー・genfunc の引数） */
export type JsonValueType =
    | { kind: "number"; integer?: boolean; min?: number; unit?: string }
    | { kind: "string"; suggestions?: readonly string[] }
    | { kind: "boolean" }
    | { kind: "enum"; options: readonly EnumOption[]; otherwise?: string }
    | { kind: "color"; nullable?: boolean }
    | { kind: "object"; keys: readonly JsonKeyDef[]; merge?: "replace" | "oneLevel" }
    | { kind: "array"; item: JsonValueType; nullable?: boolean }
    /** キーが自由な辞書（letterSpacing の {"2": "30px"} など） */
    | { kind: "record"; keyLabel: string; value: JsonValueType }
    /** 複数の型のどれか（letterSpacing は文字列か辞書） */
    | { kind: "union"; options: readonly JsonValueType[] };

/** 属性・キーの状態 */
export type AttrStatus =
    | "active" // 有効
    | "dead" // 効かない（どこからも読まれない・読まれても描画に使われない・表記ゆれ）
    | "editorOnly"; // エンジンは読まないが、エディタの表示・操作の目印に使う（Area の fill など）

/** 効かない理由の分類 */
export type DeadReason =
    | "unread" // どこからも読まれない
    | "noEffect" // 読まれるが描画に使われない・効果がない
    | "typo" // 表記ゆれ（正しい名前は correctName）
    | "notOutput"; // 出力に引き継がれない（group の visibility など）

/** 必須の条件 */
export type RequiredRule =
    | true // 常に必須
    | {
          /** この属性の値が equals のときだけ必須（例: axis="vertical" のときの spacing） */
          whenAttr: string;
          equals: string;
      };

/** 属性定義（1件 = 1つの属性名 × 対象の種類の組） */
export interface AttrDef {
    /** SVG の属性名（大文字小文字を区別する） */
    name: string;
    /** 表示名（日本語） */
    label: string;
    /** 入力欄での分類 */
    category: AttrCategory;
    /** 対象の種類 */
    kinds: readonly KindId[];
    /** 要素名の条件（例: rx は rect / ellipse だけ）。無ければ要素名を問わない */
    tagNames?: readonly string[];
    /** 親の種類の条件（例: slotPoint は親が slot）。無ければ問わない */
    parentKinds?: readonly KindId[];
    /** 親の種類がこれらのときは対象外（効かない属性の登録に使う） */
    notParentKinds?: readonly KindId[];
    /** 祖先（親を含む）にこれらの種類のどれかがあること */
    ancestorKinds?: readonly KindId[];
    /** 祖先（親を含む）にこれらの種類があるときは対象外 */
    notAncestorKinds?: readonly KindId[];
    /** 条件の説明（マニュアルと入力欄のヒント） */
    conditionNote?: string;
    /** 値の書式（6分類） */
    format: ValueFormat;
    /** 値の型と選択肢 */
    type: ValueType;
    /**
     * 初期値: 属性を書かなかったときにエンジンが使う値（SVG に書く形の文字列）。
     * null は「初期値なし（書かなければその機能を使わない）」。
     */
    default: string | null;
    /** 初期値の補足（「要素の y」のように値で書けないもの） */
    defaultNote?: string;
    /** 必須（無いと描画されない・壊れる） */
    required?: RequiredRule;
    /** 説明 */
    description: string;
    /** 注意 */
    caution?: string;
    /** 状態 */
    status: AttrStatus;
    /** 効かない理由（status が dead のとき） */
    deadReason?: DeadReason;
    /** 正しい名前（表記ゆれのとき） */
    correctName?: string;
    /** 根拠（survey の節。例: "A §4.1"） */
    source: readonly string[];
    /** 標準SVGの属性か（エンジン独自の属性なら false） */
    standard?: boolean;
    /** エディタが管理する属性（lcdParts など。入力欄で直接は変えない） */
    managed?: boolean;
    /** $引数 が使えるか（式・テンプレート・変数パスのとき） */
    args?: "allowed" | "notAllowed" | "containerOnly";
    /** 参照先の確認の種類（spec.md §8.2「参照」） */
    ref?: "shadowId" | "funcName" | "defsUrl" | "numPreset";
}

/** JSON 属性の中のキーの定義（data-style のキー、genfunc の引数） */
export interface JsonKeyDef {
    /** キー名 */
    key: string;
    /** 表示名（日本語） */
    label: string;
    /** 型 */
    type: JsonValueType;
    /** 初期値（書かなかったときに使われる値。undefined は初期値なし） */
    default?: unknown;
    /** 生成関数自体の既定値（DEFAULTS とは別に関数の分割代入にある既定値。通常は使われない） */
    innerDefault?: unknown;
    /** 初期値の補足 */
    defaultNote?: string;
    /** 説明 */
    description: string;
    /** 注意 */
    caution?: string;
    /** 状態（dead = 効かない引数） */
    status: AttrStatus;
    /** data-style のキーの扱い: special = エンジンが特別扱いする、css = CSS としてそのまま出力 */
    role?: "special" | "css";
    /** CSS として出力されるときのプロパティ名（kebab-case） */
    cssName?: string;
    /** 根拠 */
    source: readonly string[];
}

/** genfunc（生成関数）の定義 */
export interface GenfuncDef {
    /** genfunc に書く名前 */
    name: "rail" | "platform" | "train";
    /** 表示名 */
    label: string;
    /** 説明 */
    description: string;
    /** 引数（入れ子のキーは type.kind === "object" の keys に入る） */
    params: readonly JsonKeyDef[];
    /** 既定値との合成の仕方の説明 */
    mergeNote: string;
    /** genfunc-params の記述例（JSON） */
    example: string;
    /** 注意 */
    cautions: readonly string[];
    /** 根拠 */
    source: readonly string[];
}

/** 種類の情報 */
export interface KindInfo {
    id: KindId;
    /** 表示名（日本語） */
    label: string;
    /** lcdParts の値（無い種類は undefined） */
    lcdParts?: string;
    /** 典型的な要素名（空配列は要素名を問わない） */
    tagNames: readonly string[];
    /** エンジンが描画（出力）するか */
    drawn: boolean;
    /** 説明 */
    description: string;
    /** 最小の記述例（XML） */
    example: string;
    /**
     * 新規追加時のひな形（XML。ルート要素1つ。名前空間は付けない）。
     * 位置や名前は仮の値なので、追加する側で書き換えてよい。
     */
    template: string;
    /** 注意点 */
    notes: readonly string[];
    /** 根拠 */
    source: readonly string[];
}

/** 置き場所の判定結果（src/model/kinds.ts の Placement と同じ形） */
export type Placement = { level: "ok" } | { level: "warn" | "no"; reason: string };

/** 必須の子要素の規則 */
export interface RequiredChildRule {
    /** 必要な子の種類 */
    kind: KindId;
    /** 無いときの重さ（error = 描画されない・壊れる、warning = 意図と違う可能性） */
    severity: "error" | "warning";
    /** 親の親がこれらの種類のときだけ必要（group の groupArea は arrange / slot の中でだけ必要） */
    whenParentKinds?: readonly KindId[];
    /** 無いときの説明 */
    message: string;
    /** 複数あるときにどれが使われるか */
    multiple?: "first" | "last";
}

/** 親の種類ごとの置き場所の規則 */
export interface PlacementRule {
    parent: KindId;
    /** 置ける子の種類（エディタの「追加」で選べるもの） */
    allowed: readonly KindId[];
    /** 置けるが描画されない・無視される子の種類と理由（追加の候補には出さず、あれば警告） */
    ignored: readonly { kind: KindId; reason: string }[];
    /** 必須の子要素 */
    required: readonly RequiredChildRule[];
    /** 補足 */
    note?: string;
}

/** 属性を引くときの文脈 */
export interface AttrContext {
    /** 要素名（ローカル名。例: "rect"、"linearGradient"）。無ければ要素名の条件で絞らない */
    tagName?: string;
    /**
     * 親の種類。undefined なら親の条件で絞らない。null はルート要素（親なし）。
     * "funcDef" のときは、呼び出し側の親が分からないので親の条件で絞らない。
     */
    parentKind?: KindId | null;
    /** 祖先の種類（近い順。親を含む）。無ければ祖先の条件で絞らない */
    ancestorKinds?: readonly KindId[];
}

/** 値の書式の説明（マニュアル・入力欄のヒント用） */
export interface ValueFormatInfo {
    id: ValueFormat;
    label: string;
    description: string;
    /** 書ける内容 */
    syntax: string;
    /** 書けないもの */
    notAllowed: string;
    /** 例 */
    examples: readonly string[];
    /** 根拠 */
    source: readonly string[];
}

/** エンジンの既知の注意点（マニュアル用） */
export interface EngineNote {
    /** 見出し */
    title: string;
    /** 内容 */
    body: string;
    /** 関係する種類 */
    kinds: readonly KindId[];
    /** 関係する属性 */
    attrs: readonly string[];
    /** 根拠 */
    source: readonly string[];
}

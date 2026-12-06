// ============================================================
// 確認モジュール（spec.md §8）の共通の型。
// React / Next.js に依存しない純粋な TS（spec.md §2 移植性の決まり 3）。
// ============================================================
import type { IssueCode } from "./codes";

/** 確認結果の重さ（spec.md §8.2: エラー = 描画されない・壊れる、警告 = 意図と違う可能性） */
export type IssueLevel = "error" | "warning" | "info";

/** 確認結果の1件 */
export interface Issue {
    /** 対象の要素のエディタ内 ID（SvgDocument.idOf） */
    elementId: string;
    /** 対象の属性名（要素全体の問題なら無し） */
    attr?: string;
    /** JSON 属性（data-style / genfunc-params）の中のキー（入れ子は "colors.topFill" のように . でつなぐ） */
    key?: string;
    level: IssueLevel;
    /** 問題の種類（codes.ts の ISSUE_CODES） */
    code: IssueCode;
    /** 利用者向けの説明（日本語。何が問題でどう直すか） */
    message: string;
    /** 属性の値の中の位置 [開始, 終了)（文字の位置。値全体なら無し） */
    range?: [number, number];
}

/** 関数の引数の試験値: 関数名 → 引数名 → 変数リストのパス（パスの値をそのまま $引数 の値にする） */
export type FuncArgSamples = Readonly<Record<string, Readonly<Record<string, string>>>>;

/** 確認の入力（変数リスト・アイコン辞書・プリセットのキーは任意） */
export interface ValidateOptions {
    /** 変数リスト（drawParams.json と同じ形）。無ければ変数の有無を確認しない */
    drawParams?: unknown;
    /** アイコン辞書（iconList.json と同じ形。キー → 画像）。無ければ文中アイコンのキーを確認しない */
    iconList?: Readonly<Record<string, unknown>> | null;
    /** ナンバリングのプリセットのキー（例 "N_tokyu"）。無ければ lcd-numKey の参照先を確認しない */
    presetKeys?: readonly string[] | null;
    /** 関数の引数の試験値（spec.md §7。SVG には保存しない） */
    funcArgSamples?: FuncArgSamples | null;
}

/**
 * $引数 の束縛（その場所で $名前 が何を指すか）。
 * lcd-arg で複製された要素の中では、$名前 は配列の要素1個を指す。値の例には配列の最初の要素を使う。
 */
export interface ArgBinding {
    /** 引数名（$ を除く） */
    name: string;
    /** どこで宣言されたか: lcdArg = lcd-arg の複製、sample = 関数の引数の試験値 */
    origin: "lcdArg" | "sample";
    /** 宣言した要素の ID（試験値なら null） */
    declaredBy: string | null;
    /** 宣言の右辺（配列のパス。試験値なら値のパス） */
    path: string;
    /** 値の例が分かっているか（変数リストが無い・空の配列・関数の呼び出し元が不明なら false） */
    known: boolean;
    /** 値の例（known のときだけ意味がある） */
    sample: unknown;
    /** 配列でないなどの理由で、エンジンでは $名前 が未定義になる（宣言側で警告済みなので参照側では警告しない） */
    broken?: boolean;
}

/** 要素の位置での変数の解決の仕方（入力欄の候補・その場の評価に使う） */
export interface ElementScope {
    /** 有効な $引数（外側から順。同じ名前は内側が優先） */
    args: readonly ArgBinding[];
    /**
     * 祖先に arrange / slot があるか。null は不明（呼び出し元の分からない関数の中）。
     * false の場所の visible は、ブラケット記法と $引数 が解決できない（survey A §5.3）。
     */
    inContainer: boolean | null;
    /** 関数定義の中なら関数名 */
    funcName: string | null;
}

// ============================================================
// 確認結果のコードの一覧（spec.md §8.2 の表の項目との対応）。
// level はそのコードの既定の重さ。同じコードで重さを変えることはしない
// （重さが違うものは別のコードにする。画面で絞り込みやすくするため）。
// ============================================================
import type { Issue } from "./types";

/** spec.md §8.2 の表の「対象」の項目 */
export type IssueTarget =
    | "全体"
    | "論理式"
    | "数式"
    | "テンプレート"
    | "変数パス"
    | "genfunc-params"
    | "data-style"
    | "置き場所"
    | "参照"
    | "値"
    | "関数";

/** コードの情報 */
export interface IssueCodeInfo {
    level: "error" | "warning" | "info";
    target: IssueTarget;
    /** 短い説明（設計書・一覧の表示用） */
    label: string;
}

/** コードの一覧（設計書 docs/design/04a-validate.md §5 の表と一致させる） */
export const ISSUE_CODES = {
    // ---- 全体 ----
    "vars-not-loaded": { level: "info", target: "全体", label: "変数リストが無いので変数の有無を確認していない" },

    // ---- 論理式・数式（構文。expr.ts の ExprProblemCode と同じ名前） ----
    "expr-empty": { level: "error", target: "論理式", label: "空の式" },
    "expr-value-expected": { level: "error", target: "論理式", label: "値（変数か数値）が必要な所に別のもの・式が途中で終わる" },
    "expr-negative": { level: "error", target: "論理式", label: "論理式の負の数" },
    "expr-arith": { level: "error", target: "論理式", label: "論理式の四則演算" },
    "expr-chained-compare": { level: "error", target: "論理式", label: "比較の連続（a == b == c）" },
    "expr-compare-in-num": { level: "error", target: "数式", label: "数式の比較・and・or・!" },
    "expr-trailing": { level: "error", target: "論理式", label: "演算子の抜け（読まれない残り）" },
    "expr-paren-extra": { level: "error", target: "論理式", label: "閉じ括弧が多い" },
    "expr-paren-missing": { level: "error", target: "論理式", label: "閉じ括弧が足りない" },
    "expr-string-literal": { level: "error", target: "論理式", label: "文字列リテラル" },
    "expr-single-eq": { level: "error", target: "論理式", label: "= が1つ" },
    "expr-js-op": { level: "error", target: "論理式", label: "&& / || など" },
    "expr-keyword-case": { level: "error", target: "論理式", label: "AND / OR / not など" },
    "expr-keyword-space": { level: "error", target: "論理式", label: "and / or の後に空白が無い" },
    "expr-bad-space": { level: "error", target: "論理式", label: "タブ・改行・全角の空白や記号" },
    "expr-not-precedence": { level: "info", target: "論理式", label: "! は比較全体にかかる" },
    "expr-visible-bracket": { level: "error", target: "論理式", label: "arrange・slot の外の visible のブラケット記法" },
    "num-nan": { level: "warning", target: "数式", label: "結果が数値にならない" },
    "num-slot-range": { level: "warning", target: "数式", label: "slotPoint が slotNum の範囲外・slotNum が 0 以下" },

    // ---- 変数（論理式・数式・テンプレート・変数パスに共通） ----
    "var-missing": { level: "warning", target: "変数パス", label: "変数リストに無い" },
    "var-path-syntax": { level: "warning", target: "変数パス", label: "パスの書き方が崩れている" },
    "var-type": { level: "warning", target: "変数パス", label: "値の型が合わない（lcd-color が文字列でない等）" },
    "arg-undeclared": { level: "error", target: "変数パス", label: "$引数 がその場所で宣言されていない" },
    "arg-key-missing": { level: "warning", target: "変数パス", label: "$引数 の値（配列の最初の要素）にキーが無い" },

    // ---- テンプレート ----
    "template-unclosed": { level: "error", target: "テンプレート", label: "#{ の閉じ忘れ" },
    "template-empty-ref": { level: "warning", target: "テンプレート", label: "#{} の中が空" },
    "template-bare-arg": { level: "warning", target: "テンプレート", label: "#{ } で囲まない $引数" },
    "text-icon-unpaired": { level: "error", target: "テンプレート", label: "文中アイコンの「:」が対になっていない（文字の部分だけで奇数）" },
    "text-icon-unpaired-value": { level: "warning", target: "テンプレート", label: "変数の値を入れると「:」が対にならない" },
    "text-icon-unknown": { level: "warning", target: "テンプレート", label: "アイコン辞書に無いアイコンのキー" },
    "numbering-colon": { level: "error", target: "テンプレート", label: "symbolText / numberText の「:」（エンジンが例外を出す）" },
    "numbering-colon-value": { level: "warning", target: "テンプレート", label: "変数の値に「:」が入り例外になる" },
    "value-number-template": { level: "warning", target: "テンプレート", label: "outlineWidth が数値にならない" },

    // ---- 変数パス ----
    "color-literal-name": { level: "error", target: "変数パス", label: "lcd-color に色名（red など）" },
    "color-template": { level: "error", target: "変数パス", label: "lcd-color に #{ }" },
    "color-invalid": { level: "warning", target: "変数パス", label: "色のリテラルの書き方が崩れている" },
    "lcdarg-old-format": { level: "error", target: "変数パス", label: "lcd-arg の古い書式（$a）" },
    "lcdarg-no-colon": { level: "warning", target: "変数パス", label: "lcd-arg にコロンが無い（無視される）" },
    "lcdarg-bad-name": { level: "error", target: "変数パス", label: "lcd-arg の引数名が空・書き方が崩れている" },
    "lcdarg-template": { level: "error", target: "変数パス", label: "lcd-arg の右側に #{ } や式" },
    "lcdarg-not-array": { level: "warning", target: "変数パス", label: "lcd-arg の右側が配列でない（複製されない）" },
    "lcdarg-empty-array": { level: "info", target: "変数パス", label: "lcd-arg の右側が空の配列（0個になる）" },
    "lcdarg-ignored-by-color": { level: "warning", target: "変数パス", label: "lcd-color の配列による複製が優先され lcd-arg が無視される" },

    // ---- genfunc-params ----
    "json-parse": { level: "error", target: "genfunc-params", label: "JSON として読めない" },
    "json-not-object": { level: "error", target: "genfunc-params", label: "JSON がオブジェクトでない" },
    "genfunc-unknown": { level: "error", target: "genfunc-params", label: "genfunc が rail / platform / train でない" },
    "genfunc-unknown-key": { level: "warning", target: "genfunc-params", label: "知らない引数名" },
    "genfunc-dead-key": { level: "warning", target: "genfunc-params", label: "効かない引数（animate など）" },
    "genfunc-arg": { level: "error", target: "genfunc-params", label: "$引数 の使用（genfunc-params では使えない）" },
    "genfunc-type": { level: "warning", target: "genfunc-params", label: "引数の値の型が合わない" },
    "genfunc-lineLabel-wholeLength": { level: "warning", target: "genfunc-params", label: "lineLabel を使うのに wholeLength が無い" },
    "genfunc-ref-omitted": { level: "warning", target: "genfunc-params", label: "\"#{変数}\" が変数リストに無く、引数が省かれる" },

    // ---- data-style ----
    "style-parse": { level: "error", target: "data-style", label: "JSON として読めない・オブジェクトでない" },
    "style-enum": { level: "warning", target: "data-style", label: "特別扱いのキーの値が選択肢にない" },

    // ---- 置き場所 ----
    "place-invalid": { level: "error", target: "置き場所", label: "置けない場所（構造が壊れる）" },
    "place-ignored": { level: "warning", target: "置き場所", label: "置けるが描かれない（arrange・slot の中の text / generate など）" },
    "place-area-missing": { level: "error", target: "置き場所", label: "必要な Area が無い（arrangeArea・slotArea・textArea・textLine・funcArea）" },
    "place-area-missing-warn": { level: "warning", target: "置き場所", label: "arrange・slot の中の group に groupArea が無い" },
    "place-funcdef-not-root": { level: "error", target: "置き場所", label: "svg 直下以外の lcd-funcDef" },
    "attr-required": { level: "error", target: "置き場所", label: "必須の属性が無い（slot の子の slotPoint、縦書きの spacing など）" },

    // ---- 参照 ----
    "ref-func-missing": { level: "error", target: "参照", label: "lcd-funcCall の関数が無い" },
    "ref-func-no-area": { level: "error", target: "参照", label: "呼んだ関数に funcArea が無く登録されない" },
    "ref-func-duplicate": { level: "warning", target: "参照", label: "同じ名前の関数定義（後のものが使われる）" },
    "ref-shadow-missing": { level: "warning", target: "参照", label: "shadowId の乗算影が無い" },
    "ref-url-missing": { level: "warning", target: "参照", label: "url(#id) / href=\"#id\" の参照先が無い" },
    "ref-url-syntax": { level: "error", target: "参照", label: "url( の閉じ括弧が無い" },
    "ref-num-preset": { level: "warning", target: "参照", label: "lcd-numKey のプリセットが無い" },
    "ref-id-duplicate": { level: "warning", target: "参照", label: "id の重複" },

    // ---- 関数 ----
    "func-arg-missing": { level: "error", target: "関数", label: "関数が使う $引数 が呼び出し側で渡されていない" },
    "func-cycle": { level: "warning", target: "関数", label: "関数の呼び出しが循環している" },
    "func-nested-order": { level: "warning", target: "関数", label: "3段以上の呼び出しが定義の順のせいで展開されない" },
    "func-call-override": { level: "warning", target: "関数", label: "呼び出し側の属性が中身の一番上の要素の属性を上書きする" },

    // ---- 値 ----
    "value-enum": { level: "warning", target: "値", label: "選択肢にない値" },
    "value-number": { level: "warning", target: "値", label: "数値にならない値" },
    "value-boolean": { level: "warning", target: "値", label: "true / false 以外の値（true 以外は偽）" },
    "value-lcdparts": { level: "warning", target: "値", label: "未知の lcdParts の値（描かれない）" },
    "attr-dead": { level: "warning", target: "値", label: "効かない属性" },
    "attr-typo": { level: "warning", target: "値", label: "表記ゆれ（data-textHeightRatio・keyTime など）" },
    "attr-unknown": { level: "info", target: "値", label: "定義表に無い属性" },
} as const satisfies Record<string, IssueCodeInfo>;

/** 確認結果のコード */
export type IssueCode = keyof typeof ISSUE_CODES;

/** コードの既定の重さ */
export function levelOf(code: IssueCode): IssueCodeInfo["level"] {
    return ISSUE_CODES[code].level;
}

/** 確認結果を1件作る（重さはコードの既定のもの） */
export function makeIssue(
    elementId: string,
    code: IssueCode,
    message: string,
    extra: { attr?: string; key?: string; range?: [number, number] } = {},
): Issue {
    const issue: Issue = { elementId, level: ISSUE_CODES[code].level, code, message };
    if (extra.attr !== undefined) issue.attr = extra.attr;
    if (extra.key !== undefined) issue.key = extra.key;
    if (extra.range !== undefined) issue.range = extra.range;
    return issue;
}

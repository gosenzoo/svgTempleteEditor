// ============================================================
// 論理式（isDraw / visible）と数式（slotNum / slotPoint）の解析。
// エンジンの public/engine/utility/ExprParser.js と**同じ文法・同じ結果**になるように書き写し、
// 「エンジンがどこまで読んでどう評価するか」と「利用者に伝えるべき誤り」を分けて返す。
// 根拠: survey A §5.1・§5.2、B §0。エンジンのコードは読むだけで、実行時には呼ばない。
// ============================================================

/** 字句の種類（ExprParser.tokenize と同じ名前） */
export type TokenType =
    | "AND"
    | "OR"
    | "NEQ"
    | "NOT"
    | "LPAREN"
    | "RPAREN"
    | "EQ"
    | "LTE"
    | "GTE"
    | "LT"
    | "GT"
    | "PLUS"
    | "MINUS"
    | "MUL"
    | "DIV"
    | "NUMBER"
    | "IDENT"
    | "EOF";

/** 字句（位置つき。start〜end は式の文字列の中の位置 [start, end)） */
export interface Token {
    type: TokenType;
    /** NUMBER は数値、IDENT は文字列 */
    value?: number | string;
    start: number;
    end: number;
}

/** 式の中で使われている変数（識別子） */
export interface ExprRef {
    /** 書かれたままのパス（例 "$dispStation.name.length"） */
    path: string;
    start: number;
    end: number;
    /** エンジンが読まない部分にある（構文の誤りの後ろ）。解決されない */
    ignored: boolean;
}

/** 式の誤り・注意（利用者に伝える内容） */
export interface ExprProblem {
    /** 種類（codes.ts の式に関するコードに対応） */
    code: ExprProblemCode;
    level: "error" | "warning" | "info";
    message: string;
    start: number;
    end: number;
}

export type ExprProblemCode =
    | "expr-empty" // 空の式
    | "expr-value-expected" // 値（変数か数値）が必要な所に別のもの
    | "expr-negative" // 負の数（論理式）
    | "expr-arith" // 論理式の中の四則演算
    | "expr-compare-in-num" // 数式の中の比較・論理演算
    | "expr-trailing" // 読まれない残り（演算子の抜けなど）
    | "expr-paren-extra" // 閉じ括弧が多い
    | "expr-paren-missing" // 閉じ括弧が足りない
    | "expr-string-literal" // 文字列リテラル
    | "expr-single-eq" // = を1つだけ
    | "expr-js-op" // && / || など
    | "expr-keyword-case" // AND / OR / NOT（大文字や not）
    | "expr-keyword-space" // and( のように空白が無い
    | "expr-bad-space" // タブ・改行・全角の空白や記号
    | "expr-chained-compare" // a == b == c
    | "expr-not-precedence"; // ! は比較全体にかかる（注意）

/** 式の種類: bool = ExprParser.eval（論理式）、num = ExprParser.evalNumber（数式） */
export type ExprMode = "bool" | "num";

/** 解析の結果 */
export interface ExprAnalysis {
    mode: ExprMode;
    /** 字句の列（最後は EOF） */
    tokens: Token[];
    /** エンジンが読んだ字句の数（EOF を除く）。これより後ろの字句は黙って無視される */
    consumed: number;
    /** 使われている変数（エンジンが読むものと、読まれない部分のもの） */
    refs: ExprRef[];
    /** 誤り・注意（位置の順） */
    problems: ExprProblem[];
    /** 構文の誤り（level が error のもの）があるか */
    hasError: boolean;
}

/** 評価の結果 */
export interface ExprEvaluation extends ExprAnalysis {
    /** エンジンと同じ評価結果（論理式は真偽、数式は数値。NaN もあり得る） */
    value: boolean | number;
}

/** 変数の名前 → 値（エンジンの resolveValue と同じ役目） */
export type ResolveValue = (token: string) => unknown;

// ------------------------------------------------------------
// 字句解析（ExprParser.tokenize の書き写し。位置を記録する点だけが違う）
// ------------------------------------------------------------

/** 式を字句の列にする（ExprParser.tokenize と同じ規則） */
export function tokenize(expr: string): Token[] {
    const tokens: Token[] = [];
    let i = 0;
    const len = expr.length;
    const push = (type: TokenType, start: number, end: number, value?: number | string) => {
        tokens.push(value === undefined ? { type, start, end } : { type, value, start, end });
    };
    while (i < len) {
        // 空白（半角スペースだけ）を飛ばす
        while (i < len && expr[i] === " ") i++;
        if (i >= len) break;
        // and / or は後ろが空白・閉じ括弧・式の終わりのときだけキーワード
        if (expr.startsWith("and", i) && (i + 3 >= len || expr[i + 3] === " " || expr[i + 3] === ")")) {
            push("AND", i, i + 3);
            i += 3;
            continue;
        }
        if (expr.startsWith("or", i) && (i + 2 >= len || expr[i + 2] === " " || expr[i + 2] === ")")) {
            push("OR", i, i + 2);
            i += 2;
            continue;
        }
        // != は ! より先に見る
        if (expr[i] === "!" && i + 1 < len && expr[i + 1] === "=") {
            push("NEQ", i, i + 2);
            i += 2;
            continue;
        }
        if (expr[i] === "!") {
            push("NOT", i, i + 1);
            i++;
            continue;
        }
        if (expr[i] === "(") {
            push("LPAREN", i, i + 1);
            i++;
            continue;
        }
        if (expr[i] === ")") {
            push("RPAREN", i, i + 1);
            i++;
            continue;
        }
        if (expr[i] === "=" && i + 1 < len && expr[i + 1] === "=") {
            push("EQ", i, i + 2);
            i += 2;
            continue;
        }
        // <= と >= は < と > より先に見る
        if (expr[i] === "<" && i + 1 < len && expr[i + 1] === "=") {
            push("LTE", i, i + 2);
            i += 2;
            continue;
        }
        if (expr[i] === ">" && i + 1 < len && expr[i + 1] === "=") {
            push("GTE", i, i + 2);
            i += 2;
            continue;
        }
        if (expr[i] === "<") {
            push("LT", i, i + 1);
            i++;
            continue;
        }
        if (expr[i] === ">") {
            push("GT", i, i + 1);
            i++;
            continue;
        }
        const single: Record<string, TokenType> = { "+": "PLUS", "-": "MINUS", "*": "MUL", "/": "DIV" };
        if (single[expr[i]]) {
            push(single[expr[i]], i, i + 1);
            i++;
            continue;
        }
        // 識別子か数値（空白・括弧・!・==・四則演算子・不等号で区切る）
        let j = i;
        while (
            j < len &&
            expr[j] !== " " &&
            expr[j] !== "(" &&
            expr[j] !== ")" &&
            expr[j] !== "!" &&
            !(expr[j] === "=" && j + 1 < len && expr[j + 1] === "=") &&
            expr[j] !== "+" &&
            expr[j] !== "-" &&
            expr[j] !== "*" &&
            expr[j] !== "/" &&
            expr[j] !== "<" &&
            expr[j] !== ">"
        ) {
            j++;
        }
        const word = expr.slice(i, j);
        if (word) {
            const num = Number(word);
            if (!isNaN(num) && word !== "") push("NUMBER", i, j, num);
            else push("IDENT", i, j, word);
        }
        i = j;
    }
    tokens.push({ type: "EOF", start: len, end: len });
    return tokens;
}

// ------------------------------------------------------------
// 構文解析と評価（ExprParser.eval / evalNumber の書き写し）
// ------------------------------------------------------------

const COMPARE_OPS: ReadonlySet<TokenType> = new Set(["EQ", "NEQ", "LT", "GT", "LTE", "GTE"]);
const ARITH_OPS: ReadonlySet<TokenType> = new Set(["PLUS", "MINUS", "MUL", "DIV"]);

/** 字句を利用者向けに表す */
function tokenText(expr: string, t: Token): string {
    return t.type === "EOF" ? "式の終わり" : `「${expr.slice(t.start, t.end)}」`;
}

/** 解析中の状態 */
class ParseState {
    pos = 0;
    problems: ExprProblem[] = [];
    refs: ExprRef[] = [];
    /** 問題を報告済みの字句の番号（同じ所で二重に報告しない） */
    reportedAt = new Set<number>();
    constructor(
        readonly expr: string,
        readonly tokens: Token[],
        readonly resolve: ResolveValue,
    ) {}
    peek(): Token {
        return this.tokens[this.pos];
    }
    consume(): Token {
        return this.tokens[this.pos++];
    }
    report(code: ExprProblemCode, level: ExprProblem["level"], message: string, t: Token, end?: number) {
        if (level !== "info") {
            if (this.reportedAt.has(this.pos)) return;
            this.reportedAt.add(this.pos);
        }
        // 式の終わりを指すときは最後の1文字を範囲にする（入力欄で見えるように）
        const start = t.type === "EOF" ? Math.max(0, t.start - 1) : t.start;
        this.problems.push({ code, level, message, start, end: end ?? Math.max(t.end, start + (t.type === "EOF" ? 1 : 0)) });
    }
    /** 識別子を読んで解決する */
    readIdent(t: Token): unknown {
        this.refs.push({ path: String(t.value), start: t.start, end: t.end, ignored: false });
        return this.resolve(String(t.value));
    }
}

/** 値が必要な所に値が無いときの報告（エンジンは undefined / NaN として読み進める） */
function reportValueExpected(s: ParseState, mode: ExprMode) {
    const t = s.peek();
    const next = s.tokens[s.pos + 1];
    if (t.type === "MINUS" && next && next.type === "NUMBER" && mode === "bool") {
        s.report(
            "expr-negative",
            "error",
            `論理式では負の数（${s.expr.slice(t.start, next.end)}）は書けない。エンジンは「-」を値として読まず、ここから後ろを無視する。0 との大小などで書き換える。`,
            t,
            next.end,
        );
        return;
    }
    if (t.type === "EOF") {
        if (s.tokens.length === 1) s.report("expr-empty", "error", "式が空。エンジンは空の式を偽（数式では NaN）として扱う。", t);
        else s.report("expr-value-expected", "error", "式が途中で終わっている。最後に変数か数値を書く。", t);
        return;
    }
    s.report(
        "expr-value-expected",
        "error",
        `${tokenText(s.expr, t)} の所に変数か数値が必要。エンジンはここを未定義の値として読み進める。`,
        t,
    );
}

/** 論理式を解析して評価する（ExprParser.eval と同じ流れ） */
function parseBool(s: ParseState): boolean {
    const parseOr = (): unknown => {
        let result = parseAnd();
        while (s.peek().type === "OR") {
            s.consume();
            const right = parseAnd();
            result = result || right;
        }
        return result;
    };
    const parseAnd = (): unknown => {
        let result = parseNot();
        while (s.peek().type === "AND") {
            s.consume();
            const right = parseNot();
            result = result && right;
        }
        return result;
    };
    const parseNot = (): unknown => {
        if (s.peek().type === "NOT") {
            const notTok = s.consume();
            const next = s.peek();
            const before = compareCount;
            const v = !parseNot();
            // ! の直後が括弧でなく比較式だったときは、優先順位の注意を出す
            if (next.type !== "LPAREN" && next.type !== "NOT" && compareCount > before) {
                s.report(
                    "expr-not-precedence",
                    "info",
                    "「!」は比較全体にかかる（!a == b は !(a == b) と読まれる）。意図どおりか確かめる。",
                    notTok,
                );
            }
            return v;
        }
        return parsePrimary();
    };
    const parsePrimary = (): unknown => {
        if (s.peek().type === "LPAREN") {
            const open = s.consume();
            const result = parseOr();
            if (s.peek().type === "RPAREN") s.consume();
            else if (s.peek().type === "EOF") {
                s.report("expr-paren-missing", "error", "閉じ括弧「)」が足りない。エンジンは式の終わりで閉じたものとして読む。", open);
            }
            return result;
        }
        return parseComparison();
    };
    let compareCount = 0;
    const parseComparison = (): boolean => {
        const leftVal = parseValue();
        const opType = s.peek().type;
        if (COMPARE_OPS.has(opType)) {
            s.consume();
            compareCount++;
            const rightVal = parseValue();
            const leftNum = Number(leftVal);
            const rightNum = Number(rightVal);
            // 両辺が数値にできれば数値で比べ、それ以外は文字列で比べる（エンジンと同じ）
            if (!isNaN(leftNum) && !isNaN(rightNum) && String(leftVal) !== "" && String(rightVal) !== "") {
                if (opType === "EQ") return leftNum === rightNum;
                if (opType === "NEQ") return leftNum !== rightNum;
                if (opType === "LT") return leftNum < rightNum;
                if (opType === "GT") return leftNum > rightNum;
                if (opType === "LTE") return leftNum <= rightNum;
                if (opType === "GTE") return leftNum >= rightNum;
            }
            const leftStr = String(leftVal ?? "");
            const rightStr = String(rightVal ?? "");
            if (opType === "EQ") return leftStr === rightStr;
            if (opType === "NEQ") return leftStr !== rightStr;
            if (opType === "LT") return leftStr < rightStr;
            if (opType === "GT") return leftStr > rightStr;
            if (opType === "LTE") return leftStr <= rightStr;
            if (opType === "GTE") return leftStr >= rightStr;
        }
        return !!leftVal;
    };
    const parseValue = (): unknown => {
        const tok = s.peek();
        if (tok.type === "NUMBER") {
            s.consume();
            return tok.value;
        }
        if (tok.type === "IDENT") {
            s.consume();
            return s.readIdent(tok);
        }
        reportValueExpected(s, "bool");
        return undefined;
    };
    return !!parseOr();
}

/** 数式を解析して評価する（ExprParser.evalNumber と同じ流れ） */
function parseNum(s: ParseState): number {
    const parseAdd = (): number => {
        let result = parseMul();
        while (s.peek().type === "PLUS" || s.peek().type === "MINUS") {
            const op = s.consume().type;
            const right = parseMul();
            result = op === "PLUS" ? result + right : result - right;
        }
        return result;
    };
    const parseMul = (): number => {
        let result = parseUnary();
        while (s.peek().type === "MUL" || s.peek().type === "DIV") {
            const op = s.consume().type;
            const right = parseUnary();
            result = op === "MUL" ? result * right : right !== 0 ? result / right : NaN;
        }
        return result;
    };
    const parseUnary = (): number => {
        if (s.peek().type === "MINUS") {
            s.consume();
            return -parseUnary();
        }
        return parsePrimary();
    };
    const parsePrimary = (): number => {
        const tok = s.peek();
        if (tok.type === "LPAREN") {
            s.consume();
            const result = parseAdd();
            if (s.peek().type === "RPAREN") s.consume();
            else if (s.peek().type === "EOF") {
                s.report("expr-paren-missing", "error", "閉じ括弧「)」が足りない。エンジンは式の終わりで閉じたものとして読む。", tok);
            }
            return result;
        }
        if (tok.type === "NUMBER") {
            s.consume();
            return tok.value as number;
        }
        if (tok.type === "IDENT") {
            s.consume();
            return Number(s.readIdent(tok));
        }
        reportValueExpected(s, "num");
        return NaN;
    };
    return parseAdd();
}

/** エンジンが読み終えた後に残った字句（黙って無視される）を利用者向けに説明する */
function reportTrailing(s: ParseState, mode: ExprMode) {
    const t = s.peek();
    if (t.type === "EOF") return;
    const rest = `ここから後ろ（${s.expr.slice(t.start).trim()}）はエンジンに読まれず、無視される。`;
    if (t.type === "RPAREN") {
        s.report("expr-paren-extra", "error", `閉じ括弧「)」が多い。${rest}`, t);
    } else if (mode === "bool" && ARITH_OPS.has(t.type)) {
        s.report("expr-arith", "error", `論理式では四則演算（+ - * /）は使えない。${rest}計算が必要なら変数リストの側で値を用意する。`, t);
    } else if (mode === "num" && (COMPARE_OPS.has(t.type) || t.type === "AND" || t.type === "OR" || t.type === "NOT")) {
        s.report("expr-compare-in-num", "error", `数式では比較・and・or・! は使えない。${rest}`, t);
    } else if (mode === "bool" && COMPARE_OPS.has(t.type)) {
        s.report("expr-chained-compare", "error", `比較を続けて書けない（a == b == c など）。and / or でつなぐ。${rest}`, t);
    } else {
        s.report("expr-trailing", "error", `${tokenText(s.expr, t)} の前に演算子（${mode === "bool" ? "and / or / == など" : "+ - * /"}）が抜けている。${rest}`, t);
    }
}

/** 識別子の書き方の誤り（字句を見るだけで分かるもの） */
function lintTokens(s: ParseState, mode: ExprMode) {
    const { expr, tokens } = s;
    // タブ・改行・全角の空白は区切りにならない（識別子の一部になる）
    for (let i = 0; i < expr.length; i++) {
        const c = expr[i];
        if (c === "\t" || c === "\n" || c === "\r" || c === "　") {
            s.problems.push({
                code: "expr-bad-space",
                level: "error",
                message: `${c === "　" ? "全角の空白" : "タブ・改行"}は区切りとして扱われない（前後の文字とつながって1つの変数名になる）。半角の空白にする。`,
                start: i,
                end: i + 1,
            });
            break;
        }
    }
    const fullWidth = /[！＝（）＜＞＋－＊／]/.exec(expr);
    if (fullWidth) {
        s.problems.push({
            code: "expr-bad-space",
            level: "error",
            message: `全角の記号「${fullWidth[0]}」は演算子として扱われない。半角で書く。`,
            start: fullWidth.index,
            end: fullWidth.index + 1,
        });
    }
    tokens.forEach((t, idx) => {
        if (t.type !== "IDENT") return;
        const w = String(t.value);
        const p = (code: ExprProblemCode, level: ExprProblem["level"], message: string) =>
            s.problems.push({ code, level, message, start: t.start, end: t.end });
        if (/["'`]/.test(w)) {
            p("expr-string-literal", "error", `文字列リテラル（${w}）は書けない。識別子は必ず変数として解決される。比べたい値は数値か true / false で書くか、変数リストの側で用意する。`);
        } else if (/&&|\|\||^[&|]$/.test(w)) {
            p("expr-js-op", "error", `「${w}」は使えない。論理積は and、論理和は or と書く（前後に半角の空白）。`);
        } else if (w.includes("=")) {
            p("expr-single-eq", "error", `「=」1つは比較にならない（${w} が1つの変数名として読まれる）。等しいかどうかは == と書く。`);
        } else if (mode === "bool" && (w === "and" || w === "or")) {
            // and( / or! のように後ろが空白・) でないとキーワードにならない
            const next = tokens[idx + 1];
            p("expr-keyword-space", "error", `「${w}」の直後${next && next.type !== "EOF" ? `の${tokenText(expr, next)}` : ""}との間に半角の空白が必要（空白が無いと変数名として読まれる）。`);
        } else if (mode === "bool" && /^(AND|OR|And|Or|NOT|Not|not)$/.test(w)) {
            p("expr-keyword-case", "error", /^not$/i.test(w) ? `否定は「${w}」ではなく「!」と書く。` : `「${w}」は変数名として読まれる。小文字で ${w.toLowerCase()} と書く。`);
        }
    });
}

/**
 * 式を解析し、エンジンと同じ規則で評価する。
 * @param resolve 変数の解決（省略時はすべて未定義）。値は value に入る
 */
export function evaluateExpr(expr: string, mode: ExprMode, resolve: ResolveValue = () => undefined): ExprEvaluation {
    const tokens = tokenize(expr);
    const s = new ParseState(expr, tokens, resolve);
    const value = mode === "bool" ? parseBool(s) : parseNum(s);
    reportTrailing(s, mode);
    // 読まれない部分の識別子も、一覧には入れる（ignored として）
    for (let i = s.pos; i < tokens.length; i++) {
        const t = tokens[i];
        if (t.type === "IDENT") s.refs.push({ path: String(t.value), start: t.start, end: t.end, ignored: true });
    }
    lintTokens(s, mode);
    const problems = s.problems.sort((a, b) => a.start - b.start);
    return {
        mode,
        tokens,
        consumed: s.pos,
        refs: s.refs,
        problems,
        hasError: problems.some((p) => p.level === "error"),
        value,
    };
}

/** 式を解析する（評価結果は使わない） */
export function analyzeExpr(expr: string, mode: ExprMode): ExprAnalysis {
    const r = evaluateExpr(expr, mode);
    return {
        mode: r.mode,
        tokens: r.tokens,
        consumed: r.consumed,
        refs: r.refs,
        problems: r.problems,
        hasError: r.hasError,
    };
}

/** 識別子のうち、変数として解決されないもの（true / false。数値は字句の段階で NUMBER になる） */
export function isLiteralIdent(token: string): boolean {
    const t = token.trim();
    return t === "true" || t === "false" || (t !== "" && !isNaN(Number(t)));
}

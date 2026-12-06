// ============================================================
// 変数の候補の絞り込みと、入力欄への挿入（段階4b。spec.md §6.3「変数が使える欄は、読み込んだ変数リストから候補を選べる」）。
// React に依存しない。書式（CandidateFormat）ごとに「カーソルの位置で置き換える範囲」を決める:
// - 論理式・数式: カーソルを含む語（式の区切り = 半角スペース・括弧・! = < > + - * / で区切る）
// - テンプレート（lcdText など）・genfunc-params: カーソルが #{… の中ならその参照全体（#{ から } まで）。外なら挿入するだけ
// - lcd-arg: 「:」の右側（コロンが無ければ「名前:パス」を作る）
// - lcd-color・変数パス: 値全体
// ============================================================
import type { CandidateFormat, VariableCandidate } from "@/src/validate";

/** カーソルの位置で置き換える範囲と、絞り込みに使う文字 */
export interface TokenAtCaret {
    start: number;
    end: number;
    /** 絞り込みの文字（#{ や $ を含めた、範囲の先頭からカーソルまで） */
    query: string;
}

/** 式の区切りの文字 */
const EXPR_DELIM = /[ ()!<>=+\-*/]/;

/** カーソルの位置の語（書式に合わせる） */
export function tokenAtCaret(text: string, caret: number, format: CandidateFormat): TokenAtCaret {
    const c = Math.max(0, Math.min(caret, text.length));
    switch (format) {
        case "boolExpr":
        case "numExpr": {
            let s = c;
            while (s > 0 && !EXPR_DELIM.test(text[s - 1])) s--;
            let e = c;
            while (e < text.length && !EXPR_DELIM.test(text[e])) e++;
            return { start: s, end: e, query: text.slice(s, c) };
        }
        case "template":
        case "jsonRef": {
            const open = text.lastIndexOf("#{", c);
            const close = open >= 0 ? text.indexOf("}", open) : -1;
            // カーソルが #{ の後ろで、閉じ括弧の前（か閉じ括弧が無い）なら参照の中
            const inside = open >= 0 && c >= open + 2 && (close === -1 || c <= close);
            if (inside) {
                const next = text.indexOf("#{", open + 2);
                // 閉じ括弧が次の #{ より後ろなら、この参照は閉じていない（カーソルまでを置き換える）
                const end = close !== -1 && (next === -1 || close < next) ? close + 1 : c;
                return { start: open, end, query: text.slice(open + 2, c).trim() };
            }
            return { start: c, end: c, query: "" };
        }
        case "lcdArg": {
            const colon = text.indexOf(":");
            if (colon === -1) return { start: 0, end: text.length, query: text.trim() };
            let s = colon + 1;
            while (s < text.length && text[s] === " ") s++;
            return { start: Math.min(s, Math.max(c, colon + 1)), end: text.length, query: text.slice(colon + 1).trim() };
        }
        default:
            return { start: 0, end: text.length, query: text.trim() };
    }
}

/** 候補を入れた結果 */
export interface InsertResult {
    text: string;
    /** 挿入した文字の後ろのカーソルの位置 */
    caret: number;
}

/** lcd-arg の右側だけを入れるとき、コロンが無ければ付ける名前（パスの最後のキー） */
export function argNameForPath(path: string): string {
    const keys = path.replace(/\[\d+\]/g, "").split(".").filter(Boolean);
    const last = (keys[keys.length - 1] ?? "item").replace(/^\$/, "");
    return last || "item";
}

/**
 * 候補を欄の文字に入れる。選択範囲があればそこを置き換え、無ければ tokenAtCaret の範囲を置き換える。
 * @param insertText 候補の insertText（テンプレートは "#{…}"、それ以外はパスそのもの）
 */
export function applyCandidate(text: string, selStart: number, selEnd: number, format: CandidateFormat, insertText: string): InsertResult {
    let start: number;
    let end: number;
    if (selEnd > selStart) {
        start = selStart;
        end = selEnd;
    } else {
        const t = tokenAtCaret(text, selStart, format);
        start = t.start;
        end = t.end;
    }
    let ins = insertText;
    if (format === "lcdArg" && !text.includes(":")) ins = `${argNameForPath(insertText)}:${insertText}`;
    const next = text.slice(0, start) + ins + text.slice(end);
    return { text: next, caret: start + ins.length };
}

/**
 * 候補を文字で絞り込む（大文字小文字を区別しない）。
 * 並びは「パスの先頭が一致」→「キーの先頭が一致」→「含む」の順、同じ順位の中は元の順。
 */
export function filterCandidates(cands: readonly VariableCandidate[], query: string, limit = 200): VariableCandidate[] {
    const q = query.trim().replace(/^#\{/, "").replace(/\}$/, "").trim().toLowerCase();
    if (!q) return cands.slice(0, limit);
    const ranked: Array<{ c: VariableCandidate; r: number; i: number }> = [];
    cands.forEach((c, i) => {
        const p = c.path.toLowerCase();
        let r = -1;
        if (p.startsWith(q)) r = 0;
        else if (p.split(/[.[\]]/).some((seg) => seg.replace(/^\$/, "").startsWith(q.replace(/^\$/, "")))) r = 1;
        else if (p.includes(q)) r = 2;
        if (r >= 0) ranked.push({ c, r, i });
    });
    ranked.sort((a, b) => a.r - b.r || a.i - b.i);
    return ranked.slice(0, limit).map((x) => x.c);
}

/** 変数リストのパスを、欄の書式に合わせた挿入の文字にする（変数リストのパネルから入れるとき） */
export function insertTextForPath(format: CandidateFormat, path: string): string {
    return format === "template" || format === "jsonRef" ? `#{${path}}` : path;
}

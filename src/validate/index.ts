// ============================================================
// 確認モジュールの入口（spec.md §8。詳細設計 docs/design/04a-validate.md）。
// React / Next.js に依存しない（spec.md §2 移植性の決まり 3）。エンジンは呼ばない。
// ============================================================
import type { SvgDocument } from "../model/document";
import { classifyAttr, getAttrDefs } from "../schema/index";
import { analyzeDocument, normalizeOptions, type DocumentAnalysis, type ElemInfo } from "./analyze";
import { checkAttribute, schemaCtx, type Env } from "./attrChecks";
import { makeIssue } from "./codes";
import { evaluateAttribute, type AttrEvaluation } from "./evaluate";
import type { ElementScope, Issue, ValidateOptions } from "./types";

export * from "./types";
export { ISSUE_CODES, levelOf, type IssueCode, type IssueCodeInfo, type IssueTarget } from "./codes";
export { analyzeDocument, type DocumentAnalysis } from "./analyze";
export type { AttrEvaluation } from "./evaluate";
export { listVariableCandidates, candidateFormatFor, type CandidateFormat, type CandidateOptions, type VariableCandidate } from "./candidates";
export { analyzeExpr, evaluateExpr, tokenize, type ExprAnalysis, type ExprEvaluation, type ExprMode, type ExprProblem, type ExprRef, type Token } from "./expr";
export {
    analyzeTemplate,
    expandTemplate,
    splitIconText,
    analyzeIconTemplate,
    type TemplateAnalysis,
    type TemplateRef,
    type IconTextSplit,
    type IconTextUnit,
} from "./template";
export {
    expandKeys,
    resolveDrawParam,
    resolveArgToken,
    makeResolveValue,
    drawerResolveValue,
    checkPathSyntax,
    summarizeValue,
    kindOfValue,
    type ValueKind,
} from "./path";

/** 確認の入力に、使い回す解析結果を足したもの */
export interface AttrCheckOptions extends ValidateOptions {
    /** analyzeDocument の結果（同じ文書の同じ版なら使い回す。無い・古ければ作り直す） */
    analysis?: DocumentAnalysis;
}

/**
 * 文書全体を確かめる（spec.md §8.2 の全項目）。
 * 変数リストが無いときは、変数の有無を確かめず、その旨の info（vars-not-loaded）を1件返す。
 */
export function validateDocument(doc: SvgDocument, options: ValidateOptions = {}): Issue[] {
    return analyzeDocument(doc, options).issues;
}

/** 解析結果を使い回せるか確かめて返す */
function getAnalysis(doc: SvgDocument, options: AttrCheckOptions): DocumentAnalysis {
    const a = options.analysis;
    if (a && a.internal.doc === doc && a.internal.version === doc.version) return a;
    return analyzeDocument(doc, options);
}

/** 要素の解析結果と確認の環境 */
function envFor(doc: SvgDocument, elementId: string, options: AttrCheckOptions): { env: Env; info: ElemInfo } | null {
    const analysis = getAnalysis(doc, options);
    const el = doc.getElement(elementId);
    if (!el) return null;
    const info = analysis.internal.infos.get(el);
    if (!info) return null;
    // 入力（変数リストなど）は呼び出しのものを使う（解析結果の文脈はそのまま）
    const opts = options.analysis ? analysis.internal.opts : normalizeOptions(options);
    return { env: { doc, opts, index: analysis.internal.index, infos: analysis.internal.infos }, info };
}

/**
 * 属性1件を確かめる（入力欄に出す確認結果）。文書を書き換えずに、入力途中の値を渡して確かめられる。
 * @param value 確かめる値。null は「属性を消したとき」（必須の属性なら attr-required を返す）
 * 注意: 値を変えたことによる他の要素への影響（lcd-arg を変えたときの子の $引数 など）は含まない。
 */
export function validateAttr(doc: SvgDocument, elementId: string, attrName: string, value: string | null, options: AttrCheckOptions = {}): Issue[] {
    const e = envFor(doc, elementId, options);
    if (!e) return [];
    const { env, info } = e;
    if (value === null) {
        const def = getAttrDefs(info.kind, schemaCtx(info), { includeDead: false }).find((d) => d.name === attrName);
        if (def?.required === true) {
            return [makeIssue(info.id, "attr-required", `必須の属性 ${attrName}（${def.label}）を消すと、${def.caution ?? def.description}`, { attr: attrName })];
        }
        return [];
    }
    return checkAttribute(env, info, attrName, value);
}

/**
 * 属性をその場で評価する（入力欄の下に出す「真/偽」「展開後の文字列」「配列の件数」など）。
 * 入力途中の値を渡してよい。値が分からないときは available: false と理由を返す。
 */
export function evaluateAttr(doc: SvgDocument, elementId: string, attrName: string, value: string, options: AttrCheckOptions = {}): AttrEvaluation {
    const e = envFor(doc, elementId, options);
    if (!e) return { available: false, kind: "none", display: "要素が見つからない" };
    return evaluateAttribute(e.env, e.info, attrName, value);
}

/** 要素の位置で有効な $引数 など（listVariableCandidates の scopeArgs に渡す） */
export function getElementScope(doc: SvgDocument, elementId: string, options: AttrCheckOptions = {}): ElementScope | null {
    return getAnalysis(doc, options).scopeOf(elementId);
}

/** 属性に変数が使えるか（候補を出す欄か）の判定の補助: 定義表の書式を返す */
export function attrFormatOf(doc: SvgDocument, elementId: string, attrName: string, options: AttrCheckOptions = {}) {
    const e = envFor(doc, elementId, options);
    if (!e) return null;
    const c = classifyAttr(e.info.kind, attrName, schemaCtx(e.info));
    return c.class === "defined" || c.class === "dead" ? c.def : null;
}

// ============================================================
// 確認（src/validate）を画面に繋ぐ（段階4b。詳細設計 docs/design/04b-validate-ui.md §3）。
// - 文書の版・変数リスト・アイコン辞書・プリセットのキー・関数の引数の試験値が変わるたびに、
//   短い待ち時間（VALIDATE_DELAY_MS）をはさんで analyzeDocument を作り直し、store.setAnalysis で入れる。
// - 入力欄の補助（FieldAssistProvider）を store.setFieldAssist で差し込む:
//   その場の評価（evaluateAttr）、入力途中の値の確認（validateAttr）、変数の候補（listVariableCandidates）。
// React に依存しない（試験は jsdom の上で store と組み合わせて行う）。
// ============================================================
import {
    analyzeDocument,
    candidateFormatFor,
    evaluateAttr,
    expandTemplate,
    ISSUE_CODES,
    listVariableCandidates,
    resolveDrawParam,
    summarizeValue,
    validateAttr,
    type AttrEvaluation,
    type CandidateFormat,
    type DocumentAnalysis,
    type FuncArgSamples,
    type Issue,
    type ValidateOptions,
    type VariableCandidate,
} from "@/src/validate";
import { getAttrDefs, type AttrDef } from "@/src/schema";
import type { SvgDocument } from "@/src/model";
import type { EditorIssue, FieldAssist, FieldAssistProvider, FieldAssistQuery, FieldEvaluation } from "./issues";
import { getElementContext } from "./attrValue";
import type { EditorState, EditorStore } from "./store";

/** 文書を変えてから確認し直すまでの待ち時間（ミリ秒） */
export const VALIDATE_DELAY_MS = 250;

/** 確認の結果1件を画面の形に直す */
export function toEditorIssue(i: Issue): EditorIssue {
    const e: EditorIssue = { elementId: i.elementId, level: i.level, message: i.message, code: i.code };
    if (i.attr !== undefined) e.attr = i.attr;
    if (i.key !== undefined) e.key = i.key;
    if (i.range) e.range = [i.range[0], i.range[1]];
    return e;
}

/** コードの短い説明（一覧のまとめの見出しに使う。知らないコードはそのまま） */
export function issueCodeLabel(code: string | undefined): string {
    if (!code) return "その他";
    const info = (ISSUE_CODES as Record<string, { label: string } | undefined>)[code];
    return info ? info.label : code;
}

/** その場の評価の結果を欄の下に出す形に直す（評価しない属性は null） */
export function formatEvaluation(ev: AttrEvaluation): FieldEvaluation | null {
    if (ev.kind === "none" && !ev.display) return null;
    if (!ev.available) return { text: ev.display || "評価できない", level: "unavailable" };
    let level: FieldEvaluation["level"] = "info";
    // 数値にならない（NaN）・何も描かれないなどは目立たせる
    if (ev.kind === "number" && typeof ev.value === "number" && isNaN(ev.value)) level = "error";
    const out: FieldEvaluation = { text: ev.display, level };
    if (ev.note) out.note = ev.note;
    if (ev.iconLines) out.iconLines = ev.iconLines.map((l) => l.map((u) => ({ type: u.type, content: u.content })));
    return out;
}

/** 状態から確認の入力を作る */
export function validateOptionsOf(state: Pick<EditorState, "drawParams" | "iconList" | "funcArgSamples">, presetKeys: readonly string[] | null): ValidateOptions {
    return {
        drawParams: state.drawParams ? state.drawParams.value : undefined,
        iconList: state.iconList && isRecord(state.iconList.value) ? state.iconList.value : null,
        presetKeys,
        funcArgSamples: state.funcArgSamples,
    };
}

function isRecord(v: unknown): v is Record<string, unknown> {
    return typeof v === "object" && v !== null && !Array.isArray(v);
}

// ---------------------------------------------------------------------------
// 入力欄の補助
// ---------------------------------------------------------------------------

/** JSON 属性のキーの問い合わせ（"genfunc-params.colors.topFill"）を分ける */
export function splitJsonKeyAttr(attr: string): { attr: string; key: string } | null {
    for (const a of ["data-style", "genfunc-params"]) {
        if (attr.startsWith(`${a}.`)) return { attr: a, key: attr.slice(a.length + 1) };
    }
    return null;
}

/**
 * 候補に渡す $引数（04a §7 の 3）。
 * 定義表の args が containerOnly の欄（isDraw・visible）で arrange・slot の外なら $引数 は出さない。
 * genfunc-params（jsonRef）は $引数 が使えないので出さない。
 */
export function candidateScopeArgs(analysis: DocumentAnalysis, elementId: string, def: AttrDef | null, format: CandidateFormat) {
    if (format === "jsonRef") return undefined;
    const scope = analysis.scopeOf(elementId);
    if (!scope) return undefined;
    if (def?.args === "notAllowed") return undefined;
    if (def?.args === "containerOnly" && scope.inContainer === false) return undefined;
    return scope.args;
}

/** genfunc-params のキーの値（"#{変数}" や文中の #{}）を評価する */
function evaluateJsonKeyValue(value: string, drawParams: unknown): FieldEvaluation | null {
    if (!value.includes("#{")) return null;
    if (drawParams === undefined || drawParams === null) return { text: "変数リストが読み込まれていない", level: "unavailable" };
    const whole = /^#\{([^}]+)\}$/.exec(value.trim());
    if (whole) {
        // 値全体が "#{変数}" なら変数の値そのもの（型を保つ）。未定義なら引数ごと省かれる（GenerateObj.expandParams）
        const v = resolveDrawParam(whole[1].trim(), drawParams);
        if (v === undefined) return { text: "未定義（この引数は省かれ、既定値が使われる）", level: "error" };
        return { text: summarizeValue(v, 60), level: "info" };
    }
    return { text: JSON.stringify(expandTemplate(value, drawParams, {})), level: "info" };
}

/**
 * 入力欄の補助を作る。
 * @param getAnalysis 今の文書の版に合った解析結果を返す（版が変わっていれば作り直したものを返す。描画中に呼ばれるので store は書き換えない）
 */
export function createFieldAssistProvider(getAnalysis: () => DocumentAnalysis, options: ValidateOptions): FieldAssistProvider {
    // 候補の一覧は「書式 × $引数 の組」ごとに1回だけ作る（変数リストが大きいと数千件になるため）
    const cache = new Map<string, readonly VariableCandidate[]>();
    const candidatesFor = (analysis: DocumentAnalysis, elementId: string, def: AttrDef | null, format: CandidateFormat) => {
        const args = candidateScopeArgs(analysis, elementId, def, format);
        const sig = `${format}|${(args ?? []).map((b) => `${b.name}@${b.declaredBy ?? "sample"}:${b.path}:${b.known ? 1 : 0}`).join(",")}`;
        let list = cache.get(sig);
        if (!list) {
            list = listVariableCandidates(options.drawParams, { format, scopeArgs: args });
            cache.set(sig, list);
        }
        return list;
    };

    return (q: FieldAssistQuery): FieldAssist | null => {
        const analysis = getAnalysis();
        const doc = analysis.internal.doc;
        if (!doc.getElement(q.elementId)) return null;
        const out: FieldAssist = {};

        // JSON 属性の中のキー（genfunc-params だけ変数が使える）
        const jk = splitJsonKeyAttr(q.attr);
        if (jk) {
            if (jk.attr !== "genfunc-params") return null;
            const ev = q.value !== null ? evaluateJsonKeyValue(q.value, options.drawParams) : null;
            if (ev) out.evaluation = ev;
            out.candidates = { format: "jsonRef", list: () => candidatesFor(analysis, q.elementId, null, "jsonRef") };
            return out;
        }

        const def = q.def ?? defOf(doc, q.elementId, q.attr);
        if (q.value !== null && q.value.trim() !== "") {
            const ev = formatEvaluation(evaluateAttr(doc, q.elementId, q.attr, q.value, { ...options, analysis }));
            if (ev) out.evaluation = ev;
        }
        if (q.draft) {
            out.issues = validateAttr(doc, q.elementId, q.attr, q.value, { ...options, analysis }).map(toEditorIssue);
        }
        const format = def ? candidateFormatFor(def) : null;
        if (format) out.candidates = { format, list: () => candidatesFor(analysis, q.elementId, def, format) };
        return out;
    };
}

/** 定義表から属性の定義を引く（入力欄から def が渡されなかったとき） */
function defOf(doc: SvgDocument, elementId: string, attr: string): AttrDef | null {
    const ec = getElementContext(doc, elementId);
    if (!ec) return null;
    return getAttrDefs(ec.kind, ec.ctx).find((d) => d.name === attr) ?? null;
}

// ---------------------------------------------------------------------------
// 関数の引数（spec.md §7）
// ---------------------------------------------------------------------------

/** 関数1つの引数の情報（FuncArgSamples の画面に使う） */
export interface FuncArgInfo {
    name: string;
    /** 呼び出し側から受け取る $引数（中で使う $名前 のうち中の lcd-arg で宣言していないもの。中で呼ぶ関数の分も） */
    args: string[];
    /** エンジンに登録されるか（funcArea があるか） */
    registered: boolean;
    /** 定義の要素の ID（文書順） */
    defIds: string[];
}

/** 解析結果から関数ごとの引数を一覧にする（04a §7 の 4。validate の funcIndex.externalArgs を使う） */
export function listFuncArgInfo(analysis: DocumentAnalysis): FuncArgInfo[] {
    const { doc, index } = analysis.internal;
    const out: FuncArgInfo[] = [];
    for (const [name, els] of Array.from(index.funcs.allDefs.entries())) {
        const ext = index.funcs.externalArgs.get(name);
        out.push({
            name,
            args: ext ? Array.from(ext).sort() : [],
            registered: index.funcs.registered.has(name),
            defIds: els.map((e) => doc.idOf(e)),
        });
    }
    return out;
}

/** 試験値のパスの値の要約（変数リストが無ければ null） */
export function describeSamplePath(path: string, drawParams: unknown): { ok: boolean; text: string } | null {
    if (drawParams === undefined || drawParams === null) return null;
    if (path.trim() === "") return null;
    const v = resolveDrawParam(path.trim(), drawParams);
    if (v === undefined) return { ok: false, text: "変数リストに無い" };
    return { ok: true, text: summarizeValue(v, 60) };
}

// ---------------------------------------------------------------------------
// 確認の実行（store を購読して作り直す）
// ---------------------------------------------------------------------------

export interface ValidationRunnerOptions {
    /** 待ち時間（ミリ秒。既定 VALIDATE_DELAY_MS） */
    delayMs?: number;
    /** 確認に失敗したとき（既定は store.notify） */
    onError?: (e: unknown) => void;
}

/** 確認の入力の組（同じ組なら作り直さない） */
interface Inputs {
    doc: SvgDocument;
    version: number;
    drawParams: unknown;
    iconList: unknown;
    funcArgSamples: FuncArgSamples;
    presetKeys: readonly string[] | null;
}

function sameInputs(a: Inputs | null, b: Inputs): boolean {
    return (
        !!a &&
        a.doc === b.doc &&
        a.version === b.version &&
        a.drawParams === b.drawParams &&
        a.iconList === b.iconList &&
        a.funcArgSamples === b.funcArgSamples &&
        a.presetKeys === b.presetKeys
    );
}

/**
 * 確認の実行役。store を購読し、入力が変わったら待ってから作り直す。
 * 入力欄の補助は、描画中に文書の版が進んでいたら（待ち時間の間）その場で解析し直したものを使う（store は書き換えない）。
 */
export class ValidationRunner {
    private timer: ReturnType<typeof setTimeout> | null = null;
    private applied: Inputs | null = null;
    private presetKeys: readonly string[] | null = null;
    /** 最後に作った解析結果（版・入力ごと） */
    private cached: { inputs: Inputs; analysis: DocumentAnalysis } | null = null;
    private unsubscribe: (() => void) | null = null;
    private readonly delayMs: number;
    private readonly onError: (e: unknown) => void;

    constructor(
        private readonly store: EditorStore,
        options: ValidationRunnerOptions = {},
    ) {
        this.delayMs = options.delayMs ?? VALIDATE_DELAY_MS;
        this.onError = options.onError ?? ((e) => store.notify("error", `確認に失敗しました: ${e instanceof Error ? e.message : String(e)}`));
    }

    /** 購読を始める（最初の確認はすぐ予約する）。戻り値は止める関数 */
    start(): () => void {
        this.unsubscribe = this.store.subscribe(() => this.onState());
        this.onState();
        return () => this.stop();
    }

    stop(): void {
        this.unsubscribe?.();
        this.unsubscribe = null;
        if (this.timer) clearTimeout(this.timer);
        this.timer = null;
    }

    /** ナンバリングのプリセットのキーを入れる（エンジンの初期化の後。lcd-numKey の参照先の確認に使う） */
    setPresetKeys(keys: readonly string[] | null): void {
        this.presetKeys = keys;
        this.onState();
    }

    /** 今の入力 */
    private currentInputs(): Inputs {
        const s = this.store.getState();
        return {
            doc: s.doc,
            version: s.doc.version,
            drawParams: s.drawParams?.value,
            iconList: s.iconList?.value,
            funcArgSamples: s.funcArgSamples,
            presetKeys: this.presetKeys,
        };
    }

    /** 状態が変わった: 確認の入力が変わっていれば予約する */
    private onState(): void {
        if (sameInputs(this.applied, this.currentInputs())) return;
        if (this.timer) clearTimeout(this.timer);
        this.timer = setTimeout(() => {
            this.timer = null;
            this.runNow();
        }, this.delayMs);
    }

    /** 今の入力に合った解析結果（同じ入力なら使い回す） */
    analysisFor(inputs: Inputs = this.currentInputs()): DocumentAnalysis {
        if (this.cached && sameInputs(this.cached.inputs, inputs)) return this.cached.analysis;
        const s = this.store.getState();
        const analysis = analyzeDocument(inputs.doc, validateOptionsOf(s, inputs.presetKeys));
        this.cached = { inputs, analysis };
        return analysis;
    }

    /** すぐに確認して結果を store に入れる（試験・待ち時間の後） */
    runNow(): void {
        const inputs = this.currentInputs();
        this.applied = inputs;
        let analysis: DocumentAnalysis;
        try {
            analysis = this.analysisFor(inputs);
        } catch (e) {
            this.onError(e);
            this.store.setAnalysis(null, []);
            return;
        }
        const s = this.store.getState();
        const options = validateOptionsOf(s, inputs.presetKeys);
        // 補助は描画中に呼ばれる。版が進んでいたら（待ち時間の間）その版で解析し直す（store は書き換えない）
        const getAnalysis = () => {
            const cur = this.currentInputs();
            if (cur.doc !== inputs.doc) return analysis;
            try {
                return this.analysisFor({ ...inputs, version: cur.version });
            } catch {
                return analysis;
            }
        };
        this.store.setAnalysis(analysis, analysis.issues.map(toEditorIssue));
        this.store.setFieldAssist(createFieldAssistProvider(getAnalysis, options));
    }
}

/** 確認の実行を始める（Editor から呼ぶ）。止めるときは runner.stop() */
export function startValidation(store: EditorStore, options: ValidationRunnerOptions = {}): ValidationRunner {
    const runner = new ValidationRunner(store, options);
    runner.start();
    return runner;
}

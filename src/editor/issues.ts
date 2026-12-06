// ============================================================
// 確認の結果（警告・エラー）を画面に出すための受け口（spec.md §6「警告の一覧」・§6.3「確認の結果を欄ごとに表示」・§8）。
// 確認そのもの（src/validate/）の結果を、validation.ts（段階4b）がこの形に直して
// store.setIssues(...) に渡し、警告の一覧・ツリーの印・入力欄ごとのメッセージに出す。
// 入力欄の「変数の候補」「その場の評価結果」も、validation.ts が FieldAssistProvider を store.setFieldAssist(...) で差し込む。
// ============================================================
import type { AttrDef } from "@/src/schema";
import type { CandidateFormat, VariableCandidate } from "@/src/validate";

/** 確認の結果1件 */
export interface EditorIssue {
    /** 対象の要素（エディタ内の ID。doc.idOf の値） */
    elementId: string;
    /** 対象の属性（無ければ要素全体についての指摘） */
    attr?: string;
    /**
     * エラー（描画されない・壊れる）か警告（意図と違う可能性）か情報（段階4b で追加。参考の知らせ）。
     * 情報は一覧には出すが、ツリーの印・入力欄の枠の色には使わない（控えめに表示する）。
     */
    level: "error" | "warning" | "info";
    message: string;
    /** 分類の記号（任意。src/validate の結果では ISSUE_CODES のコード。例: "var-missing"） */
    code?: string;
    /** JSON 属性（data-style / genfunc-params）の中のキー（入れ子は "colors.topFill" の形。段階4b で追加） */
    key?: string;
    /** 属性の値の中の位置 [開始, 終了)（段階4b で追加。入力欄で該当の部分を示す・選ぶのに使う） */
    range?: readonly [number, number];
}

/** 要素ごとの件数（ツリーの警告の印） */
export interface IssueCount {
    errors: number;
    warnings: number;
    /** 情報の件数（ツリーの印には出さない） */
    infos: number;
}

/** 要素ごとに件数をまとめる */
export function countIssuesByElement(issues: readonly EditorIssue[]): Map<string, IssueCount> {
    const map = new Map<string, IssueCount>();
    for (const i of issues) {
        const c = map.get(i.elementId) ?? { errors: 0, warnings: 0, infos: 0 };
        if (i.level === "error") c.errors++;
        else if (i.level === "warning") c.warnings++;
        else c.infos++;
        map.set(i.elementId, c);
    }
    return map;
}

/** 入力欄1つに出す指摘（属性名が一致するもの） */
export function issuesForField(issues: readonly EditorIssue[], elementId: string, attr: string): EditorIssue[] {
    return issues.filter((i) => i.elementId === elementId && i.attr === attr);
}

/** 入力欄1つに出す指摘のうち、JSON 属性の中のキーを指定していないもの（キーの分は issuesForKey） */
export function issuesForAttrOnly(issues: readonly EditorIssue[], elementId: string, attr: string): EditorIssue[] {
    return issues.filter((i) => i.elementId === elementId && i.attr === attr && i.key === undefined);
}

/** JSON 属性の中のキー1つに出す指摘（key が一致するもの） */
export function issuesForKey(issues: readonly EditorIssue[], elementId: string, attr: string, key: string): EditorIssue[] {
    return issues.filter((i) => i.elementId === elementId && i.attr === attr && i.key === key);
}

/** 要素全体についての指摘（属性を指定していないもの） */
export function issuesForElement(issues: readonly EditorIssue[], elementId: string): EditorIssue[] {
    return issues.filter((i) => i.elementId === elementId && i.attr === undefined);
}

/** その場の評価の結果（欄の下に出す） */
export interface FieldEvaluation {
    text: string;
    /** info = 評価できた、error = 評価の結果が問題（NaN など）、unavailable = 値が分からず評価できない（段階4b で追加） */
    level?: "info" | "error" | "unavailable";
    /** 補足（構文に誤りがあるので読める範囲で評価した、など。段階4b で追加） */
    note?: string;
    /** lcdText の文中アイコンの分割（行ごと。段階4b で追加） */
    iconLines?: ReadonlyArray<ReadonlyArray<{ type: "text" | "icon"; content: string }>>;
}

/** 変数の候補の出どころ（段階4b で追加。一覧は開いたときに作る） */
export interface CandidateSource {
    /** 候補の書式（論理式・数式・テンプレートなど。src/validate の candidateFormatFor の結果） */
    format: CandidateFormat;
    /** 候補の一覧（変数リストと、その場所で有効な $引数）。重いので候補を開いたときだけ呼ぶ */
    list(): readonly VariableCandidate[];
}

/** 入力欄の補助（変数リストの候補・その場の評価・入力途中の値の確認） */
export interface FieldAssist {
    /** 入力の候補（変数のパスなど。<datalist> に出す） */
    suggestions?: readonly string[];
    /** その場で評価した結果（真偽・展開後の文字列・配列の件数など）。欄の下に出す */
    evaluation?: FieldEvaluation;
    /** 入力途中の値（draft）を確かめた結果（段階4b で追加。確定前の欄のメッセージ） */
    issues?: readonly EditorIssue[];
    /** 変数の候補（変数が使える欄だけ。段階4b で追加） */
    candidates?: CandidateSource;
}

/** 補助を求めるときに渡す情報 */
export interface FieldAssistQuery {
    elementId: string;
    /** 属性名（data-style などのキーは "data-style.fontFamily" の形） */
    attr: string;
    def?: AttrDef;
    /** 今の値（未記入なら null） */
    value: string | null;
    /** value が確定前の入力途中の値か（true なら補助は issues に入力途中の値の確認結果を入れる。段階4b で追加） */
    draft?: boolean;
}

/** 入力欄の補助を返す関数。null なら補助なし */
export type FieldAssistProvider = (q: FieldAssistQuery) => FieldAssist | null;

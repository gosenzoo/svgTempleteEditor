// ============================================================
// 警告の一覧（spec.md §6「警告の一覧」・§8.2）の表示用の計算（段階4b）。React に依存しない。
// - 重さごとの件数、重さ・文字・要素での絞り込み
// - 同じコードの指摘をまとめる（数百件でも見やすく・軽くするため。まとめは畳んで出す）
// - 値の中の位置（range）を前後の文字と分けて示す
// ============================================================
import type { EditorIssue } from "./issues";
import { issueCodeLabel } from "./validation";

export type IssueLevel = EditorIssue["level"];

/** 重さの並び（重いものから） */
export const ISSUE_LEVELS: readonly IssueLevel[] = ["error", "warning", "info"];

/** 重さの表示名 */
export const ISSUE_LEVEL_LABELS: Readonly<Record<IssueLevel, string>> = { error: "エラー", warning: "警告", info: "情報" };

/** 重さごとの件数 */
export function countByLevel(issues: readonly EditorIssue[]): Record<IssueLevel, number> {
    const c: Record<IssueLevel, number> = { error: 0, warning: 0, info: 0 };
    for (const i of issues) c[i.level]++;
    return c;
}

/** 絞り込みの条件 */
export interface IssueFilter {
    /** 出す重さ */
    levels: ReadonlySet<IssueLevel>;
    /** 文字（メッセージ・属性名・コード・要素の名前のどれかに含む。大文字小文字を区別しない） */
    text?: string;
    /** この要素の指摘だけ（null は全部） */
    elementId?: string | null;
    /** 要素の表示名（文字の絞り込みに使う） */
    labelOf?: (elementId: string) => string;
}

/** 条件で絞り込む */
export function filterIssues(issues: readonly EditorIssue[], f: IssueFilter): EditorIssue[] {
    const q = (f.text ?? "").trim().toLowerCase();
    return issues.filter((i) => {
        if (!f.levels.has(i.level)) return false;
        if (f.elementId && i.elementId !== f.elementId) return false;
        if (!q) return true;
        const hay = [i.message, i.attr ?? "", i.key ?? "", i.code ?? "", f.labelOf ? f.labelOf(i.elementId) : ""].join("\n").toLowerCase();
        return hay.includes(q);
    });
}

/** 同じコードの指摘のまとめ */
export interface IssueGroup {
    /** まとめのキー（コード。コードの無いものは重さ＋メッセージ） */
    key: string;
    code?: string;
    level: IssueLevel;
    /** 見出し（コードの短い説明） */
    label: string;
    items: EditorIssue[];
}

/**
 * 同じコードの指摘をまとめる。並びは重さ（エラー → 警告 → 情報）、同じ重さの中は最初に出た順。
 * まとめの中の並びは元の順（要素の文書順）。
 */
export function groupIssues(issues: readonly EditorIssue[]): IssueGroup[] {
    const map = new Map<string, IssueGroup>();
    for (const i of issues) {
        const key = i.code ? `${i.level}:${i.code}` : `${i.level}:${i.message}`;
        let g = map.get(key);
        if (!g) {
            g = { key, code: i.code, level: i.level, label: i.code ? issueCodeLabel(i.code) : i.message, items: [] };
            map.set(key, g);
        }
        g.items.push(i);
    }
    const order = (l: IssueLevel) => ISSUE_LEVELS.indexOf(l);
    return Array.from(map.values()).sort((a, b) => order(a.level) - order(b.level));
}

/** 指摘の場所の表示（属性名と JSON のキー） */
export function issueLocation(i: EditorIssue): string {
    if (!i.attr) return "";
    return i.key ? `${i.attr} › ${i.key}` : i.attr;
}

/** 値の中の位置を前後に分けたもの（長い値は前後を省く） */
export interface RangeParts {
    before: string;
    mark: string;
    after: string;
    /** 前を省いた */
    cutBefore: boolean;
    /** 後ろを省いた */
    cutAfter: boolean;
}

/**
 * 値の中の位置 [開始, 終了) を前後の文字と分ける（範囲が空なら位置の印として1文字分の空白を mark にする）。
 * @param context 前後に残す文字数
 */
export function splitRange(value: string, range: readonly [number, number], context = 16): RangeParts | null {
    const start = Math.max(0, Math.min(range[0], value.length));
    const end = Math.max(start, Math.min(range[1], value.length));
    if (range[0] > value.length) return null;
    const b0 = Math.max(0, start - context);
    const a1 = Math.min(value.length, end + context);
    return {
        before: value.slice(b0, start),
        mark: end > start ? value.slice(start, end) : " ",
        after: value.slice(end, a1),
        cutBefore: b0 > 0,
        cutAfter: a1 < value.length,
    };
}

// ============================================================
// マニュアル（docs/manual.md）の「確認のコードの一覧」の表を、確認結果のコードの一覧（codes.ts）から作る（段階7）。
// docs/manual.md の目印 ISSUES_BEGIN〜ISSUES_END の間に、scripts/generateManual.mjs が差し込む。
// React / Next.js に依存しない（spec.md §2 移植性の決まり 3）。
// ============================================================
import { ISSUE_CODES, type IssueCodeInfo, type IssueTarget } from "./codes";

/** 確認のコードの表の始まりの目印 */
export const ISSUES_BEGIN = "<!-- BEGIN GENERATED: issues（src/validate/codes.ts から npm run gen:manual で生成。この目印の間は手で編集しない） -->";
/** 確認のコードの表の終わりの目印 */
export const ISSUES_END = "<!-- END GENERATED: issues -->";

/** 重さの表示（画面の警告の一覧と同じ言葉） */
const LEVEL_LABEL: Record<IssueCodeInfo["level"], string> = { error: "エラー", warning: "警告", info: "情報" };

/** 表に並べる「対象」の順（codes.ts の並びと同じ） */
const TARGET_ORDER: readonly IssueTarget[] = ["全体", "論理式", "数式", "テンプレート", "変数パス", "genfunc-params", "data-style", "置き場所", "参照", "値", "関数"];

/** 表のセルに入れる文字（| を逃がす） */
function cell(text: string): string {
    return text.replace(/\|/g, "\\|");
}

/** 確認のコードの一覧（Markdown。目印は含まない） */
export function generateIssuesChapter(): string {
    const entries = Object.entries(ISSUE_CODES) as [string, IssueCodeInfo][];
    const rows: string[] = [];
    for (const target of TARGET_ORDER) {
        for (const [code, info] of entries.filter(([, i]) => i.target === target)) {
            rows.push(`| ${target} | \`${code}\` | ${LEVEL_LABEL[info.level]} | ${cell(info.label)} |`);
        }
    }
    return [
        "警告の一覧の見出しや行に出るコードと、その意味。コードは警告の一覧の絞り込み欄にも入れられる。",
        "",
        "| 対象 | コード | 重さ | 内容 |",
        "|---|---|---|---|",
        ...rows,
    ].join("\n");
}

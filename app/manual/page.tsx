// ============================================================
// マニュアルのページ（段階7。spec.md §11「アプリの中からも参照できる」）。
// docs/manual.md の写し（src/generated/manualText.ts。npm run gen:manual が作る）を、
// ビルド時に HTML にして表示する（サーバー部品。ブラウザでは Markdown を解釈しない）。
// 左に見出しの目次、右に本文。エディタのメニューの「マニュアル」と、入力欄のヒントのリンクから開く。
// ============================================================
import type { Metadata } from "next";
import Link from "next/link";
import { MANUAL_MARKDOWN } from "@/src/generated/manualText";
import { renderManual } from "@/src/components/manual/renderManual";
import "./manual.css";

export const metadata: Metadata = {
    title: "マニュアル - svgTempleteEditor",
    description: "svgTempleteEditor の利用者向けマニュアル（docs/manual.md）",
};

// 中身はビルド時に決まる（静的なページ）
export const dynamic = "force-static";

export default function ManualPage() {
    const { html, headings } = renderManual(MANUAL_MARKDOWN);
    // 横の目次は章（h2）と節（h3）だけにする（種類ごとの h4 は本文の「種類の一覧」から辿る）
    const toc = headings.filter((h) => h.depth === 2 || h.depth === 3);
    return (
        <div className="manual-page" data-testid="manual-page">
            <nav className="manual-toc" aria-label="目次" data-testid="manual-toc">
                <div className="manual-toc-head">
                    <Link href="/" className="manual-back">
                        ← エディタへ
                    </Link>
                </div>
                <ul>
                    {toc.map((h) => (
                        <li key={h.id} className={`toc-depth-${h.depth}`}>
                            <a href={`#${h.id}`}>{h.text}</a>
                        </li>
                    ))}
                </ul>
            </nav>
            <article className="manual-body" data-testid="manual-body" dangerouslySetInnerHTML={{ __html: html }} />
        </div>
    );
}

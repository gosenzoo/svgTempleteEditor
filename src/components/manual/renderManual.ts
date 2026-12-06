// ============================================================
// マニュアル（docs/manual.md）を HTML にする（段階7。spec.md §11「アプリの中からも参照できる」）。
// - Markdown の解釈は marked（GFM の表・コード・リンク）
// - 見出しに id を付ける。id は GitHub と同じ規則（src/schema/manualSlug.ts）なので、
//   manual.md の中の目次のリンク（#…）と、入力欄のヒントの「マニュアル」のリンクがそのまま効く
// - 横の目次のために、見出し（h2・h3）の一覧も返す
// app/manual/page.tsx（サーバー部品）がビルド時に呼ぶ。ブラウザには HTML だけが送られる。
// ============================================================
import { Marked, type Tokens } from "marked";
import { createSlugger } from "@/src/schema/manualSlug";

/** 見出し1つ */
export interface ManualHeading {
    depth: number;
    /** 表示の文字 */
    text: string;
    /** アンカー（# は含まない） */
    id: string;
}

/** HTML の文字参照を戻す（見出しの表示の文字を取り出すため） */
function unescapeHtml(s: string): string {
    return s
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&amp;/g, "&");
}

/** マニュアルの Markdown を HTML にし、見出しの一覧を添えて返す */
export function renderManual(markdown: string): { html: string; headings: ManualHeading[] } {
    const slug = createSlugger();
    const headings: ManualHeading[] = [];
    const marked = new Marked({ gfm: true });
    marked.use({
        renderer: {
            heading(this: { parser: { parseInline: (t: Tokens.Heading["tokens"]) => string } }, token: Tokens.Heading) {
                const inner = this.parser.parseInline(token.tokens);
                // GitHub と同じく、タグを除いた表示の文字からアンカーを作る
                const text = unescapeHtml(inner.replace(/<[^>]*>/g, "")).trim();
                const id = slug(text);
                headings.push({ depth: token.depth, text, id });
                return `<h${token.depth} id="${id}"><a class="anchor" href="#${id}" aria-hidden="true">#</a>${inner}</h${token.depth}>\n`;
            },
        },
    });
    const html = marked.parse(markdown, { async: false }) as string;
    return { html, headings };
}

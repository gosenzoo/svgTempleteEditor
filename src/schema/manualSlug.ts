// ============================================================
// マニュアル（docs/manual.md）の見出しのアンカー（#…）の作り方。
// - GitHub で manual.md を見たときと、アプリの /manual ページで見たときに同じアンカーになるよう、
//   GitHub の見出しの id の作り方（github-slugger と同じ規則）に合わせる:
//   小文字にし、文字・数字・結合文字・連結符（_）・半角スペース・ハイフン以外を消し、半角スペースを - にする。
//   同じ見出しが2回目以降なら -1, -2 … を付ける。
// - 種類の節の見出し（kindHeading）もここで決め、マニュアルの生成（manual.ts）と
//   入力欄のヒントのリンク（manualKindHref）で同じものを使う。
// React / Next.js に依存しない（spec.md §2 移植性の決まり 3）。
// ============================================================
import { KIND_INFO } from "./kinds";
import type { KindId } from "./types";

/** アプリの中でマニュアルを表示するページの URL（app/manual/page.tsx） */
export const MANUAL_PAGE_PATH = "/manual";

/** 見出しの文字（タグ・記号を除いた表示の文字）から、GitHub と同じ規則でアンカーを作る（重複の番号は付けない） */
export function githubSlug(text: string): string {
    return text
        .toLowerCase()
        .replace(/[^\p{L}\p{M}\p{N}\p{Pc} -]/gu, "")
        .replace(/ /g, "-");
}

/** 重複に番号を付けるアンカーの作り手（文書1つにつき1つ作る） */
export function createSlugger(): (text: string) => string {
    const seen = new Map<string, number>();
    return (text: string) => {
        const base = githubSlug(text);
        let slug = base;
        let n = seen.get(base) ?? 0;
        // 番号付きの名前が既にある場合も避ける（github-slugger と同じ）
        while (seen.has(slug)) {
            n += 1;
            slug = `${base}-${n}`;
        }
        seen.set(base, n);
        seen.set(slug, 0);
        return slug;
    };
}

/** Markdown の見出しの中身（インライン）から表示の文字を取り出す（`code`・**強調**・[リンク](…) の記号を除く） */
export function headingPlainText(markdownInline: string): string {
    return markdownInline
        .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
        .replace(/`+([^`]*?)`+/g, "$1")
        .replace(/(\*\*|__)(.*?)\1/g, "$2")
        .trim();
}

/** 種類の節の見出し（「#### 」は含まない）。例: 文字枠（textBox）（`textBox`） */
export function kindHeading(kind: KindId): string {
    return `${KIND_INFO[kind].label}（\`${kind}\`）`;
}

/** 種類の節のアンカー（# は含まない） */
export function manualKindAnchor(kind: KindId): string {
    return githubSlug(headingPlainText(kindHeading(kind)));
}

/** アプリの中のマニュアルの、種類の節へのリンク */
export function manualKindHref(kind: KindId): string {
    return `${MANUAL_PAGE_PATH}#${manualKindAnchor(kind)}`;
}

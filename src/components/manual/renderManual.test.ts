// マニュアルの表示（/manual ページ）の単体試験: 見出しのアンカー、目次のリンク、表・コードの表示（段階7）
import { describe, expect, it } from "vitest";
import { MANUAL_MARKDOWN } from "@/src/generated/manualText";
import { KIND_IDS, createSlugger, githubSlug, manualKindAnchor, manualKindHref } from "@/src/schema";
import { renderManual } from "./renderManual";

const { html, headings } = renderManual(MANUAL_MARKDOWN);
const ids = new Set(headings.map((h) => h.id));

describe("アンカーの作り方（GitHub と同じ規則）", () => {
    it("記号と全角の括弧・中黒を消し、空白を - にし、小文字にする", () => {
        expect(githubSlug("JSON の属性（data-style・genfunc-params）")).toBe("json-の属性data-stylegenfunc-params");
        expect(githubSlug("文字枠（textBox）（textBox）")).toBe("文字枠textboxtextbox");
        expect(githubSlug("値の書式（6分類）")).toBe("値の書式6分類");
    });

    it("同じ見出しには -1, -2 を付ける", () => {
        const slug = createSlugger();
        expect([slug("注意"), slug("注意"), slug("注意")]).toEqual(["注意", "注意-1", "注意-2"]);
    });
});

describe("マニュアルの表示", () => {
    it("見出しに id が付き、id は重ならない", () => {
        expect(headings.length).toBeGreaterThan(50);
        expect(ids.size).toBe(headings.length);
        expect(html).toContain('<h2 id="はじめに">');
    });

    it("manual.md の中の #… のリンクはすべて見出しを指している（目次・種類の一覧など）", () => {
        const links = [...MANUAL_MARKDOWN.matchAll(/\]\(#([^)]+)\)/g)].map((m) => decodeURIComponent(m[1]));
        expect(links.length).toBeGreaterThan(30);
        for (const l of links) expect(ids, `#${l}`).toContain(l);
    });

    it("入力欄のヒントのリンク（種類の節）がすべて見出しを指している", () => {
        for (const k of KIND_IDS) {
            expect(ids, k).toContain(manualKindAnchor(k));
            expect(manualKindHref(k)).toBe(`/manual#${manualKindAnchor(k)}`);
        }
    });

    it("表・コード・リンクが HTML になっている", () => {
        expect((html.match(/<table>/g) ?? []).length).toBeGreaterThan(40);
        expect(html).toContain("<pre><code");
        // 目次のリンク（marked は href の日本語を %XX に直す。ブラウザではどちらも同じ見出しに飛ぶ）
        expect(html).toContain(`<a href="#${encodeURI("はじめに")}">`);
        // 生成部分の表のセルの中の <br> がそのまま改行になる
        expect(html).toContain("<br>");
        // 説明の中の要素名（<image> など）はタグにならず文字として出る
        expect(html).toContain("&lt;image&gt;");
    });
});

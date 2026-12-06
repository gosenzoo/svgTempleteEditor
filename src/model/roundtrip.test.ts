// 往復試験: public/samples の全テンプレートを読み込み → 何もせず保存 → 再解析し、元と DOM として一致することを確かめる
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SvgDocument } from "./document";

const SAMPLES = join(process.cwd(), "public", "samples");

/** サンプルの SVG（tokyu / JR_central × header / body） */
function sampleFiles(): string[] {
    const out: string[] = [];
    for (const set of ["tokyu", "JR_central"]) {
        for (const part of ["header", "body"]) {
            const dir = join(SAMPLES, set, part);
            for (const f of readdirSync(dir).filter((n) => n.endsWith(".svg")).sort()) out.push(join(set, part, f));
        }
    }
    return out;
}

/** DOM を比較用の文字列の列にする（要素・属性名と名前空間と値・順序・コメント・テキスト・CDATA・PI） */
function describeNode(node: Node, out: string[], path: string): void {
    switch (node.nodeType) {
        case 1: {
            const el = node as Element;
            const attrs = Array.from(el.attributes).map((a) => `${a.namespaceURI ?? ""}|${a.name}=${JSON.stringify(a.value)}`);
            out.push(`${path} <${el.namespaceURI}|${el.tagName}> ${attrs.join(" ")}`);
            Array.from(el.childNodes).forEach((c, i) => describeNode(c, out, `${path}/${i}`));
            return;
        }
        case 3:
            out.push(`${path} #text ${JSON.stringify((node as Text).data)}`);
            return;
        case 4:
            out.push(`${path} #cdata ${JSON.stringify((node as CDATASection).data)}`);
            return;
        case 7:
            out.push(`${path} #pi ${(node as ProcessingInstruction).target} ${JSON.stringify((node as ProcessingInstruction).data)}`);
            return;
        case 8:
            out.push(`${path} #comment ${JSON.stringify((node as Comment).data)}`);
            return;
        case 9:
        case 11:
            Array.from(node.childNodes).forEach((c, i) => describeNode(c, out, `${path}/${i}`));
            return;
        case 10:
            out.push(`${path} #doctype ${(node as DocumentType).name}`);
            return;
    }
}

function domLines(text: string): string[] {
    const d = new DOMParser().parseFromString(text, "image/svg+xml");
    const out: string[] = [];
    describeNode(d, out, "");
    return out;
}

describe("往復試験（サンプル16件）", () => {
    const files = sampleFiles();

    it("サンプルが16件ある", () => {
        expect(files).toHaveLength(16);
    });

    for (const f of files) {
        it(`${f} を読み込んで保存すると DOM が一致する`, () => {
            const text = readFileSync(join(SAMPLES, f), "utf8");
            const r = SvgDocument.parse(text);
            expect(r.ok).toBe(true);
            if (!r.ok) return;
            const out = r.doc.serialize();
            // DOM として一致（要素・属性・順序・コメント・テキストノード）
            expect(domLines(out)).toEqual(domLines(text));
            // 編集していないので文字列としても元と同じ（改行コード・属性の改行・引用符も保つ）
            expect(out).toBe(text);
            // 2回目の保存は1回目と文字列として同じ（安定している）
            const r2 = SvgDocument.parse(out);
            expect(r2.ok && r2.doc.serialize()).toBe(out);
            // エディタ内の ID は書き出されない
            expect(out).not.toMatch(/data-editor-id|svgte/);
        });
    }
});

describe("往復試験（XML 宣言・DOCTYPE・名前空間）", () => {
    it("XML 宣言・DOCTYPE・ルート前後のコメントを保つ", () => {
        const text =
            '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">\n<!-- 先頭 -->\n' +
            '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 10 10">\n  <image xlink:href="a.png" width="1" height="1"/>\n  <image href="b.png"/>\n  <style><![CDATA[ .a > b { fill: red } ]]></style>\n</svg>\n<!-- 末尾 -->\n';
        const r = SvgDocument.parse(text);
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        const out = r.doc.serialize();
        expect(out.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE svg PUBLIC')).toBe(true);
        expect(out.endsWith("</svg>\n<!-- 末尾 -->\n")).toBe(true);
        expect(domLines(out)).toEqual(domLines(text));
        expect(out).toContain('xlink:href="a.png"');
        expect(out).toContain("<![CDATA[ .a > b { fill: red } ]]>");
    });

    it("編集していない要素は元の書き方のまま、編集した要素は引用符を選んで書き出す", () => {
        const text = `<svg xmlns="http://www.w3.org/2000/svg">\r\n<rect data-style='{"a": "b"}'\r\n  isDraw="x &gt; 1"/>\r\n<rect id="b" isDraw="x &gt; 1 &amp;&amp; y" data-style='{"a": "b"}'/>\r\n</svg>`;
        const r = SvgDocument.parse(text);
        if (!r.ok) throw new Error(r.message);
        expect(r.doc.serialize()).toBe(text);
        const second = r.doc.childIds(r.doc.rootId)[1];
        r.doc.setAttribute(second, "x", "1");
        expect(r.doc.serialize()).toBe(
            `<svg xmlns="http://www.w3.org/2000/svg">\r\n<rect data-style='{"a": "b"}'\r\n  isDraw="x &gt; 1"/>\r\n<rect id="b" isDraw="x > 1 &amp;&amp; y" data-style='{"a": "b"}' x="1" />\r\n</svg>`,
        );
        // 取り消すと属性が元どおりになり、元の書き方に戻る
        r.doc.undo();
        expect(r.doc.serialize()).toBe(text);
    });

    it("解析エラーは結果として返す", () => {
        const r = SvgDocument.parse('<svg xmlns="http://www.w3.org/2000/svg"><rect></svg>');
        expect(r.ok).toBe(false);
        if (!r.ok) expect(r.message.length).toBeGreaterThan(0);
        const r2 = SvgDocument.parse("<html/>");
        expect(r2.ok).toBe(false);
    });
});

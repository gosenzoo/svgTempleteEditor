// 文書モデルの編集操作・取り消し・やり直しの試験
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { classify } from "./classify";
import { SvgDocument, DEFAULT_VIEWBOX } from "./document";
import { canPlace } from "./kinds";
import { getPlacement } from "../schema";
import { suggestLabel } from "./tree";

function load(text: string): SvgDocument {
    const r = SvgDocument.parse(text);
    if (!r.ok) throw new Error(r.message);
    return r.doc;
}

/** 字下げ4つの小さな文書 */
const SMALL = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
    <defs/>
    <!-- 枠 -->
    <rect id="a" lcdParts="static" x="1" y="2" width="3" height="4"/>
    <g lcdParts="group">
        <rect lcdParts="groupArea" x="0" y="0" width="10" height="10"/>
        <rect lcdParts="textBox" lcdText="駅名" x="1" y="1" width="5" height="2" data-style='{"fontFamily": "sans-serif", "textAnchor": "start"}'/>
    </g>
</svg>
`;

/** ID で要素を取り、無ければ失敗させる */
function el(doc: SvgDocument, id: string): Element {
    const e = doc.getElement(id);
    if (!e) throw new Error(`no element ${id}`);
    return e;
}

/** ツリーから summary の条件で ID を探す */
function findId(doc: SvgDocument, pred: (el: Element) => boolean): string {
    const all = [doc.root, ...Array.from(doc.root.getElementsByTagName("*"))];
    const found = all.find(pred);
    if (!found) throw new Error("not found");
    return doc.idOf(found);
}

describe("新規文書", () => {
    it("viewBox 既定 0 0 1920 1080 と空の defs", () => {
        const doc = SvgDocument.createNew();
        expect(doc.root.getAttribute("viewBox")).toBe(DEFAULT_VIEWBOX);
        expect(doc.root.children).toHaveLength(1);
        expect(doc.root.children[0].localName).toBe("defs");
        expect(doc.root.children[0].children).toHaveLength(0);
        expect(doc.serialize()).toBe(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080">\n    <defs/>\n</svg>\n`);
    });
});

describe("ID と種類とツリー", () => {
    it("全要素に安定した ID が振られ、ID で引ける", () => {
        const doc = load(SMALL);
        const tree = doc.getTree();
        expect(tree.summary.kind).toBe("root");
        const ids = new Set<string>();
        const walk = (n: typeof tree) => {
            ids.add(n.id);
            expect(doc.getElement(n.id)).not.toBeNull();
            n.children.forEach(walk);
        };
        walk(tree);
        expect(ids.size).toBe(6);
        // 何度ツリーを作っても同じ ID
        expect(doc.getTree()).toEqual(tree);
    });

    it("要約に lcdText・id・直前のコメントが入る", () => {
        const doc = load(SMALL);
        const tree = doc.getTree();
        const rect = tree.children[1];
        expect(rect.summary).toMatchObject({ tagName: "rect", kind: "static", idAttr: "a", comment: "枠" });
        const tb = tree.children[2].children[1];
        expect(tb.summary.kind).toBe("textBox");
        expect(suggestLabel(tb.summary)).toBe("駅名");
    });

    it("サンプルの全要素を種類に分けられる", () => {
        const text = readFileSync(join(process.cwd(), "public/samples/tokyu/body/defaultLineSVG.svg"), "utf8");
        const doc = load(text);
        const counts: Record<string, number> = {};
        const walk = (n: ReturnType<SvgDocument["getTree"]>) => {
            counts[n.summary.kind] = (counts[n.summary.kind] ?? 0) + 1;
            n.children.forEach(walk);
        };
        walk(doc.getTree());
        expect(counts.root).toBe(1);
        expect(counts.defs).toBe(1);
        expect(counts.funcDef).toBe(2);
        expect(counts.funcCall).toBeGreaterThan(0);
        expect(counts.mulShadow).toBe(2);
        expect(counts.slot).toBeGreaterThan(0);
    });

    it("lcdParts のない参考画像は下絵（underlay）", () => {
        const text = readFileSync(join(process.cwd(), "public/samples/tokyu/body/platform.svg"), "utf8");
        const doc = load(text);
        const img = Array.from(doc.root.children).find((e) => e.getAttribute("id") === "platform-jitubutu");
        expect(img && classify(img)).toBe("underlay");
    });

    it("classify の規則", () => {
        const doc = load(`<svg xmlns="http://www.w3.org/2000/svg">
<defs><linearGradient id="g"><stop/></linearGradient></defs>
<g lcd-funcDef="f"><rect lcdParts="funcArea"/><rect lcd-funcCall="h"/></g>
<g lcdParts="static"><rect/><g lcdParts="group"/></g>
<image lcdParts="static"/>
<image opacity="0.2"/>
<rect lcdParts="textBox"><animate/></rect>
<g lcdParts="text"><rect lcdParts="textArea"/><rect lcdParts="textLine"/></g>
<g lcdParts="arrange"><rect lcdParts="arrangeArea"/><g lcdParts="slot"><rect lcdParts="slotArea"/></g></g>
<g lcdParts="generate" genfunc="rail"/>
<rect lcdParts="mulShadow"/>
<rect lcdParts="numbering"/>
<g><rect lcdParts="static"/></g>
</svg>`);
        const kinds = Array.from(doc.root.getElementsByTagName("*")).map((e) => `${e.localName}:${classify(e)}`);
        expect(kinds).toEqual([
            "defs:defs",
            "linearGradient:defsItem",
            "stop:inner",
            "g:funcDef",
            "rect:funcArea",
            "rect:funcCall",
            "g:static",
            "rect:inner",
            "g:inner",
            "image:image",
            "image:underlay",
            "rect:textBox",
            "animate:inner",
            "g:text",
            "rect:textArea",
            "rect:textLine",
            "g:arrange",
            "rect:arrangeArea",
            "g:slot",
            "rect:slotArea",
            "g:generate",
            "rect:mulShadow",
            "rect:numbering",
            "g:underlay",
            "rect:inner",
        ]);
    });

    it("置き場所の判定", () => {
        expect(canPlace("root", "funcDef").level).toBe("ok");
        expect(canPlace("group", "funcDef").level).toBe("no");
        expect(canPlace("arrange", "text").level).toBe("warn");
        expect(canPlace("arrange", "textBox").level).toBe("ok");
        expect(canPlace("group", "generate", true).level).toBe("warn");
        expect(canPlace("group", "generate", false).level).toBe("ok");
        expect(canPlace("defs", "defsItem").level).toBe("ok");
        // 規則は schema の getPlacement に一本化した（段階2c）。model と schema で食い違っていた3点
        expect(canPlace("arrange", "mulShadow").level).toBe("ok");
        expect(canPlace("slot", "static").level).toBe("warn");
        expect(canPlace("textBox", "inner").level).toBe("warn");
        // 同じ結果を返す
        expect(canPlace("slot", "image")).toEqual(getPlacement("slot", "image"));
    });
});

describe("属性の編集と取り消し", () => {
    it("設定・削除・取り消し・やり直し（順序も戻る）", () => {
        const doc = load(SMALL);
        const id = findId(doc, (e) => e.getAttribute("id") === "a");
        const before = doc.serialize();
        expect(doc.setAttribute(id, "x", "10").ok).toBe(true);
        expect(el(doc, id).getAttribute("x")).toBe("10");
        expect(doc.setAttribute(id, "y", null).ok).toBe(true);
        expect(el(doc, id).hasAttribute("y")).toBe(false);
        expect(doc.setAttribute(id, "isDraw", "a == 1").ok).toBe(true);
        expect(doc.canUndo()).toBe(true);
        doc.undo();
        doc.undo();
        expect(doc.getAttributes(id).map((a) => a.name)).toEqual(["id", "lcdParts", "x", "y", "width", "height"]);
        doc.undo();
        expect(doc.serialize()).toBe(before);
        expect(doc.canUndo()).toBe(false);
        doc.redo();
        doc.redo();
        doc.redo();
        expect(doc.getAttributes(id).map((a) => a.name)).toEqual(["id", "lcdParts", "x", "width", "height", "isDraw"]);
    });

    it("xlink:href は名前空間つきで設定し、href の補助は既存の方を書き換える", () => {
        const doc = load(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"><image xlink:href="a"/><image/></svg>`);
        const [a, b] = doc.childIds(doc.rootId);
        doc.setHref(a, "x.png");
        doc.setHref(b, "y.png");
        expect(el(doc, a).getAttributeNS("http://www.w3.org/1999/xlink", "href")).toBe("x.png");
        expect(el(doc, b).getAttribute("href")).toBe("y.png");
        doc.setAttribute(b, "xlink:title", "t");
        expect(el(doc, b).getAttributeNS("http://www.w3.org/1999/xlink", "title")).toBe("t");
    });

    it("JSON 属性の1キーだけを書き換える", () => {
        const doc = load(SMALL);
        const id = findId(doc, (e) => e.getAttribute("lcdParts") === "textBox");
        expect(doc.setJsonKey(id, "data-style", "letterSpacing", "2px").ok).toBe(true);
        expect(el(doc, id).getAttribute("data-style")).toBe('{"fontFamily": "sans-serif", "textAnchor": "start", "letterSpacing": "2px"}');
        doc.setJsonKey(id, "data-style", "fontFamily", undefined);
        expect(el(doc, id).getAttribute("data-style")).toBe('{"textAnchor": "start", "letterSpacing": "2px"}');
        // 全キーを消すと属性ごと消える
        doc.setJsonKey(id, "data-style", "textAnchor", undefined);
        doc.setJsonKey(id, "data-style", "letterSpacing", undefined);
        expect(el(doc, id).hasAttribute("data-style")).toBe(false);
        // 新しい属性として作る
        doc.setJsonKey(id, "genfunc-params", "n", 3);
        expect(el(doc, id).getAttribute("genfunc-params")).toBe('{"n": 3}');
        // 壊れた JSON はエラー
        doc.setAttribute(id, "data-style", "{oops");
        const r = doc.setJsonKey(id, "data-style", "a", 1);
        expect(r.ok).toBe(false);
    });

    it("mergeKey の操作は1つにまとまり、seal で打ち切られる", () => {
        const doc = load(SMALL);
        const id = findId(doc, (e) => e.getAttribute("id") === "a");
        for (let i = 0; i < 5; i++) doc.translate([id], 1, 0, { mergeKey: "drag" });
        expect(el(doc, id).getAttribute("x")).toBe("6");
        doc.seal();
        doc.translate([id], 1, 0, { mergeKey: "drag" });
        expect(el(doc, id).getAttribute("x")).toBe("7");
        doc.undo();
        expect(el(doc, id).getAttribute("x")).toBe("6");
        doc.undo();
        expect(el(doc, id).getAttribute("x")).toBe("1");
        expect(doc.canUndo()).toBe(false);
    });

    it("transaction で複数の操作を1つの履歴にする", () => {
        const doc = load(SMALL);
        const id = findId(doc, (e) => e.getAttribute("id") === "a");
        doc.transaction("まとめて", () => {
            doc.setAttribute(id, "x", "5");
            doc.setAttribute(id, "fill", "red");
        });
        expect(doc.history.undoLabel()).toBe("まとめて");
        doc.undo();
        expect(el(doc, id).getAttribute("x")).toBe("1");
        expect(el(doc, id).hasAttribute("fill")).toBe(false);
    });

    it("変更を通知する", () => {
        const doc = load(SMALL);
        const id = findId(doc, (e) => e.getAttribute("id") === "a");
        const events: string[] = [];
        const off = doc.subscribe((e) => events.push(`${e.reason}:${e.version}`));
        doc.setAttribute(id, "x", "9");
        doc.setAttribute(id, "x", "9"); // 同じ値は変更なし
        doc.undo();
        doc.redo();
        off();
        doc.setAttribute(id, "x", "8");
        expect(events).toEqual(["edit:1", "undo:2", "redo:3"]);
    });
});

describe("要素の追加・削除・複製・移動", () => {
    it("XML 断片を字下げを合わせて挿入し、取り消せる", () => {
        const doc = load(SMALL);
        const before = doc.serialize();
        const g = findId(doc, (e) => e.getAttribute("lcdParts") === "group");
        const r = doc.insertXml('<rect lcdParts="static" x="0" y="0" width="1" height="1"/>', { parentId: g, index: 1 });
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        expect(r.ids).toHaveLength(1);
        expect(doc.childIds(g)[1]).toBe(r.ids[0]);
        expect(doc.serialize()).toContain(
            `<rect lcdParts="groupArea" x="0" y="0" width="10" height="10"/>\n        <rect lcdParts="static" x="0" y="0" width="1" height="1" />\n        <rect lcdParts="textBox"`,
        );
        // 末尾へ
        const r2 = doc.insertXml("<g lcdParts=\"group\"/>", { parentId: doc.rootId });
        expect(r2.ok).toBe(true);
        expect(doc.serialize()).toMatch(/<\/g>\n {4}<g lcdParts="group" \/>\n<\/svg>\n$/);
        // 子のない要素の中へ
        if (!r2.ok) return;
        doc.insertXml("<rect/>", { parentId: r2.ids[0] });
        expect(doc.serialize()).toMatch(/<g lcdParts="group">\n {8}<rect\/>\n {4}<\/g>\n<\/svg>\n$/);
        doc.undo();
        doc.undo();
        doc.undo();
        expect(doc.serialize()).toBe(before);
    });

    it("解析できない断片はエラーで、文書は変わらない", () => {
        const doc = load(SMALL);
        const before = doc.serialize();
        const r = doc.insertXml("<rect", { parentId: doc.rootId });
        expect(r.ok).toBe(false);
        expect(doc.serialize()).toBe(before);
        expect(doc.canUndo()).toBe(false);
    });

    it("削除・複製・取り消し", () => {
        const doc = load(SMALL);
        const before = doc.serialize();
        const id = findId(doc, (e) => e.getAttribute("id") === "a");
        const d = doc.duplicate(id);
        expect(d.ok).toBe(true);
        if (!d.ok) return;
        expect(d.id).not.toBe(id);
        expect(doc.childIds(doc.rootId).indexOf(d.id)).toBe(doc.childIds(doc.rootId).indexOf(id) + 1);
        expect(doc.remove([id, d.id]).ok).toBe(true);
        expect(doc.getElement(id)).toBeNull();
        doc.undo();
        // 削除を取り消すと同じ ID で戻る
        expect(doc.getElement(id)).not.toBeNull();
        doc.undo();
        expect(doc.serialize()).toBe(before);
        expect(doc.remove([doc.rootId]).ok).toBe(false);
    });

    it("並べ替えと別の親への移動（ID は変わらない）", () => {
        const doc = load(SMALL);
        const before = doc.serialize();
        const a = findId(doc, (e) => e.getAttribute("id") === "a");
        const g = findId(doc, (e) => e.getAttribute("lcdParts") === "group");
        const area = findId(doc, (e) => e.getAttribute("lcdParts") === "groupArea");
        // 並べ替え: a を末尾へ
        expect(doc.reorder(a, 99).ok).toBe(true);
        expect(doc.childIds(doc.rootId)).toEqual([doc.childIds(doc.rootId)[0], g, a]);
        // 別の親へ: a を groupArea の後へ
        expect(doc.move(a, { afterId: area }).ok).toBe(true);
        expect(doc.childIds(g)[1]).toBe(a);
        expect(doc.serialize()).toContain(`height="10"/>\n        <rect id="a"`);
        // 自分の中へは動かせない
        expect(doc.move(g, { parentId: area }).ok).toBe(false);
        doc.undo();
        doc.undo();
        expect(doc.serialize()).toBe(before);
    });

    it("ソースの取得と置き換え（ID を引き継ぐ。解析エラーは結果で返す）", () => {
        const doc = load(SMALL);
        const before = doc.serialize();
        const g = findId(doc, (e) => e.getAttribute("lcdParts") === "group");
        const src = doc.getSource(g);
        expect(src.ok).toBe(true);
        if (!src.ok) return;
        expect(src.source.startsWith('<g lcdParts="group">')).toBe(true);
        expect(src.source).not.toContain("xmlns");
        const bad = doc.replaceSource(g, "<g><rect></g>");
        expect(bad.ok).toBe(false);
        expect(doc.replaceSource(g, "<g/><g/>").ok).toBe(false);
        const r = doc.replaceSource(g, src.source.replace('lcdParts="group"', 'lcdParts="group" isDraw="x"'));
        expect(r.ok).toBe(true);
        expect(el(doc, g).getAttribute("isDraw")).toBe("x");
        expect(doc.childIds(g)).toHaveLength(2);
        doc.undo();
        expect(doc.serialize()).toBe(before);
        expect(el(doc, g).hasAttribute("isDraw")).toBe(false);
        doc.redo();
        expect(el(doc, g).getAttribute("isDraw")).toBe("x");
    });
});

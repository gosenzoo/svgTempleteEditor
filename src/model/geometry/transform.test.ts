// 範囲・移動・拡大縮小・points の試験
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SvgDocument } from "../document";
import { getBBox } from "./bbox";
import { parsePath, samplePath } from "./path";
import { deletePoint, insertPointOnEdge, movePoint, parsePoints, serializePoints } from "./points";
import { planResize, planTranslate, resize, translate } from "./transform";

function svg(body: string): SvgDocument {
    const r = SvgDocument.parse(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080">${body}</svg>`);
    if (!r.ok) throw new Error(r.message);
    return r.doc;
}

function first(doc: SvgDocument): Element {
    return doc.root.children[0];
}

describe("範囲", () => {
    it("基本図形", () => {
        const doc = svg(`<rect x="10" y="20" width="30" height="40"/><circle cx="5" cy="5" r="5"/><ellipse cx="0" cy="0" rx="4" ry="2"/>
<line x1="1" y1="9" x2="7" y2="3"/><polygon points="0,0 10,5 3,8"/><path d="M0 0 C0 10 10 10 10 0"/><image width="8" height="9"/>`);
        const [rect, circle, ellipse, line, poly, path, image] = Array.from(doc.root.children);
        expect(getBBox(rect)).toEqual({ box: { x: 10, y: 20, width: 30, height: 40 }, exact: true, reasons: [] });
        expect(getBBox(circle).box).toEqual({ x: 0, y: 0, width: 10, height: 10 });
        expect(getBBox(ellipse).box).toEqual({ x: -4, y: -2, width: 8, height: 4 });
        expect(getBBox(line).box).toEqual({ x: 1, y: 3, width: 6, height: 6 });
        expect(getBBox(poly).box).toEqual({ x: 0, y: 0, width: 10, height: 8 });
        expect(getBBox(path).box!.height).toBeCloseTo(7.5, 9);
        expect(getBBox(image).box).toEqual({ x: 0, y: 0, width: 8, height: 9 });
    });

    it("g は子孫の合成。defs・animate は含めない", () => {
        const doc = svg(`<g lcdParts="group"><rect x="0" y="0" width="10" height="10"><animate attributeName="x"/></rect><g><circle cx="20" cy="20" r="2"/></g><defs><rect x="900" width="1" height="1"/></defs></g>`);
        expect(getBBox(first(doc)).box).toEqual({ x: 0, y: 0, width: 22, height: 22 });
    });

    it("transform を反映する（回転も厳密）", () => {
        const doc = svg(`<g transform="translate(100,50)"><rect x="0" y="0" width="10" height="20" transform="rotate(90)"/></g>`);
        const rect = first(doc).children[0];
        const b = getBBox(rect);
        expect(b.exact).toBe(true);
        expect(b.box!.x).toBeCloseTo(80, 9);
        expect(b.box!.y).toBeCloseTo(50, 9);
        expect(b.box!.width).toBeCloseTo(20, 9);
        expect(b.box!.height).toBeCloseTo(10, 9);
    });

    it("text は正確に計算しない印を返す", () => {
        const doc = svg(`<text x="5" y="5">abc</text>`);
        expect(getBBox(first(doc)).exact).toBe(false);
    });

    it("サンプルの全要素で例外にならない", () => {
        const text = readFileSync(join(process.cwd(), "public/samples/tokyu/body/defaultLineSVG.svg"), "utf8");
        const r = SvgDocument.parse(text);
        if (!r.ok) throw new Error(r.message);
        for (const el of Array.from(r.doc.root.getElementsByTagName("*"))) getBBox(el);
        expect(getBBox(r.doc.root).box).not.toBeNull();
    });
});

describe("移動", () => {
    it("各図形の属性を書き換え、逆に動かすと元に戻る", () => {
        const body = `<g lcdParts="group" slotPoint="2" data-style='{"a": 1}'>
<rect x="10" y="20" width="30" height="40" rx="3"/><circle cx="5" cy="5" r="5"/><ellipse cx="0" cy="0" rx="4" ry="2"/>
<line x1="1" y1="9" x2="7" y2="3"/><polyline points="0,0 10,5 3,8"/><path d="M0 0 l10 0 H20 V5 c1 1 2 2 3 3 A5 5 0 0 1 30 5 z"/>
<text x="1 2 3" y="4">t</text><image href="a.png" x="0.5" y="0.25" width="1" height="1"/></g>`;
        const doc = svg(body);
        const before = doc.serialize();
        const g = first(doc);
        translate(g, 7.5, -3);
        const rect = g.children[0];
        expect(rect.getAttribute("x")).toBe("17.5");
        expect(rect.getAttribute("y")).toBe("17");
        expect(rect.getAttribute("rx")).toBe("3");
        expect(g.children[1].getAttribute("cx")).toBe("12.5");
        expect(g.children[3].getAttribute("x2")).toBe("14.5");
        expect(g.children[4].getAttribute("points")).toBe("7.5,-3 17.5,2 10.5,5");
        // 相対座標はそのまま、絶対座標だけ動く
        expect(g.children[5].getAttribute("d")).toBe("M7.5 -3 l10 0 H27.5 V2 c1 1 2 2 3 3 A5 5 0 0 1 37.5 2 z");
        expect(g.children[6].getAttribute("x")).toBe("8.5 9.5 10.5");
        // レイアウトの値は書き換えない
        expect(g.getAttribute("slotPoint")).toBe("2");
        translate(g, -7.5, 3);
        // 逆に動かすと属性の値が元と同じになる（元の書き方で書き出される）
        expect(doc.serialize()).toBe(before);
    });

    it("transform を持つ要素も見た目どおりに動く（transform 属性は書き換えない）", () => {
        const doc = svg(`<rect x="0" y="0" width="10" height="20" transform="rotate(90)"/>`);
        const rect = first(doc);
        const b0 = getBBox(rect).box!;
        const plan = planTranslate(rect, 5, 7);
        expect(plan.exact).toBe(true);
        translate(rect, 5, 7);
        expect(rect.getAttribute("transform")).toBe("rotate(90)");
        const b1 = getBBox(rect).box!;
        expect(b1.x - b0.x).toBeCloseTo(5, 9);
        expect(b1.y - b0.y).toBeCloseTo(7, 9);
    });

    it("generate と defs は書き換えず、理由を返す", () => {
        const doc = svg(`<g lcdParts="group"><g lcdParts="generate" genfunc="rail" genfunc-params='{"x": 1}'><rect x="0" width="1" height="1"/></g><defs><linearGradient x1="0"/></defs></g>`);
        const plan = planTranslate(first(doc), 10, 0);
        expect(plan.patches).toHaveLength(0);
        expect(plan.skipped.map((s) => s.reason)).toEqual(["generate の位置は genfunc-params で指定する"]);
    });

    it("文書のコマンドとして移動し、取り消せる", () => {
        const doc = svg(`<g lcdParts="group"><rect x="0" y="0" width="10" height="10"/></g>`);
        const gid = doc.idOf(first(doc));
        const rid = doc.idOf(first(doc).children[0]);
        // 祖先と子孫を両方指定しても二重に動かない
        const r = doc.translate([gid, rid], 3, 4);
        expect(r.ok && r.exact).toBe(true);
        expect(doc.getAttribute(rid, "x")).toBe("3");
        doc.undo();
        expect(doc.getAttribute(rid, "x")).toBe("0");
    });
});

describe("拡大縮小", () => {
    it("範囲を合わせる（g は子孫すべて）", () => {
        const doc = svg(`<g lcdParts="group"><rect x="0" y="0" width="10" height="10"/><circle cx="15" cy="15" r="5"/><polygon points="0,20 20,20"/></g>`);
        const g = first(doc);
        const from = getBBox(g).box!;
        expect(from).toEqual({ x: 0, y: 0, width: 20, height: 20 });
        const plan = resize(g, from, { x: 100, y: 100, width: 40, height: 40 });
        expect(plan.exact).toBe(true);
        expect(g.children[0].getAttribute("x")).toBe("100");
        expect(g.children[0].getAttribute("width")).toBe("20");
        expect(g.children[1].getAttribute("r")).toBe("10");
        expect(g.children[2].getAttribute("points")).toBe("100,140 140,140");
        expect(getBBox(g).box).toEqual({ x: 100, y: 100, width: 40, height: 40 });
    });

    it("縦横別の倍率: circle は近似の印、ellipse・path は正確", () => {
        const doc = svg(`<circle cx="5" cy="5" r="5"/><ellipse cx="5" cy="5" rx="5" ry="5"/><path d="M0 0 A5 5 0 0 1 10 0"/>`);
        const [c, e, p] = Array.from(doc.root.children);
        const from = { x: 0, y: 0, width: 10, height: 10 };
        const to = { x: 0, y: 0, width: 20, height: 10 };
        expect(planResize(c, from, to).exact).toBe(false);
        const pe = resize(e, from, to);
        expect(pe.exact).toBe(true);
        expect(e.getAttribute("rx")).toBe("10");
        expect(e.getAttribute("ry")).toBe("5");
        const before = samplePath(parsePath("M0 0 A5 5 0 0 1 10 0").segs, 8).map((q) => ({ x: q.x * 2, y: q.y }));
        resize(p, from, to);
        const after = samplePath(parsePath(p.getAttribute("d")).segs, 8);
        after.forEach((q, i) => {
            expect(q.x).toBeCloseTo(before[i].x, 2);
            expect(q.y).toBeCloseTo(before[i].y, 2);
        });
    });

    it("反転しても幅・高さは正の値", () => {
        const doc = svg(`<rect x="0" y="0" width="10" height="10"/>`);
        const rect = first(doc);
        resize(rect, { x: 0, y: 0, width: 10, height: 10 }, { x: 10, y: 0, width: -10, height: 10 });
        expect(rect.getAttribute("x")).toBe("0");
        expect(rect.getAttribute("width")).toBe("10");
    });

    it("文書のコマンドとして拡大縮小し、取り消せる", () => {
        const doc = svg(`<rect x="0" y="0" width="10" height="10"/>`);
        const id = doc.idOf(first(doc));
        const before = doc.serialize();
        doc.resize(id, { x: 0, y: 0, width: 10, height: 10 }, { x: 5, y: 5, width: 2, height: 3 });
        expect(doc.getAttributes(id)).toEqual([
            { name: "x", value: "5" },
            { name: "y", value: "5" },
            { name: "width", value: "2" },
            { name: "height", value: "3" },
        ]);
        doc.undo();
        expect(doc.serialize()).toBe(before);
    });
});

describe("polygon / polyline の頂点", () => {
    it("解析・書き出し・移動・追加・削除", () => {
        const pts = parsePoints("0,0 10 0, 10,10");
        expect(pts).toEqual([
            { x: 0, y: 0 },
            { x: 10, y: 0 },
            { x: 10, y: 10 },
        ]);
        expect(serializePoints(movePoint(pts, 1, 5.12345, 0))).toBe("0,0 5.123,0 10,10");
        // 閉じた図形の最後の辺（最後 → 先頭）に足す
        const ins = insertPointOnEdge(pts, 2, true);
        expect(ins.index).toBe(3);
        expect(ins.points[3]).toEqual({ x: 5, y: 5 });
        // 開いた図形の最後の頂点の後は同じ点
        expect(insertPointOnEdge(pts, 2, false).points[3]).toEqual({ x: 10, y: 10 });
        expect(serializePoints(deletePoint(pts, 0))).toBe("10,0 10,10");
    });
});

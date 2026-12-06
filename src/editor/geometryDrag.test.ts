// 移動・拡大縮小のドラッグ（開始時からの合計の変換・取り消しの1項目・generate の知らせ）の試験
import { describe, expect, it } from "vitest";
import { geometry, SvgDocument } from "@/src/model";
import { GeometryDragSession, geometryNotice } from "./geometryDrag";

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080">
  <rect id="r" lcdParts="static" x="10" y="20" width="100" height="50"/>
  <g id="g" lcdParts="group">
    <rect id="a" lcdParts="groupArea" x="0" y="0" width="200" height="100"/>
    <path id="p" lcdParts="static" d="M0 0 L10 10"/>
    <g id="gen" lcdParts="generate" genfunc="rail" genfunc-params="{}"/>
  </g>
</svg>`;

function open() {
    const r = SvgDocument.parse(SVG);
    if (!r.ok) throw new Error(r.message);
    const doc = r.doc;
    const id = (v: string) => doc.idOf(doc.root.querySelector(`#${v}`)!);
    const attr = (v: string, n: string) => doc.root.querySelector(`#${v}`)!.getAttribute(n);
    return { doc, id, attr };
}

const move = (dx: number, dy: number) => geometry.scaleTranslate(1, 1, dx, dy);

describe("移動のドラッグ", () => {
    it("毎回開始時からの合計で書き換え、取り消し1回で全部戻る", () => {
        const { doc, id, attr } = open();
        const before = doc.serialize();
        const s = new GeometryDragSession(doc, [id("r")], "移動");
        // 小数の移動を何度繰り返しても、最後の合計だけが効く（丸めが積み重ならない）
        for (let i = 1; i <= 30; i++) s.apply(move(i * 0.3333, 0));
        s.apply(move(5, 7));
        s.end();
        expect(attr("r", "x")).toBe("15");
        expect(attr("r", "y")).toBe("27");
        expect(s.hasChanged).toBe(true);
        doc.undo();
        expect(doc.serialize()).toBe(before);
        expect(doc.canUndo()).toBe(false);
    });

    it("合計が 0 に戻ったら元の値になる", () => {
        const { doc, id, attr } = open();
        const s = new GeometryDragSession(doc, [id("r")], "移動");
        s.apply(move(0, 3));
        s.apply(move(4, 0));
        expect(attr("r", "y")).toBe("20");
        expect(attr("r", "x")).toBe("14");
        s.apply(move(0, 0));
        expect(attr("r", "x")).toBe("10");
        s.end();
    });

    it("group は子孫をまとめて動かし、generate は残して知らせる", () => {
        const { doc, id, attr } = open();
        const s = new GeometryDragSession(doc, [id("g"), id("a")], "移動");
        const rep = s.apply(move(10, 0));
        s.end();
        expect(attr("a", "x")).toBe("10");
        expect(attr("p", "d")).toBe("M10 0 L20 10");
        expect(rep.skipped.map((k) => k.id)).toEqual([id("gen")]);
        expect(geometryNotice(rep)).toMatch(/generate 1 個は動かずに残りました/);
    });

    it("seal の後の別のドラッグは別の取り消しの項目", () => {
        const { doc, id, attr } = open();
        const s1 = new GeometryDragSession(doc, [id("r")], "移動");
        s1.apply(move(1, 0));
        s1.end();
        const s2 = new GeometryDragSession(doc, [id("r")], "移動");
        s2.apply(move(1, 0));
        s2.end();
        expect(attr("r", "x")).toBe("12");
        doc.undo();
        expect(attr("r", "x")).toBe("11");
    });
});

describe("拡大縮小のドラッグ", () => {
    it("開始時の範囲 → 新しい範囲の行列で書き換える", () => {
        const { doc, id, attr } = open();
        const from = doc.getBBox(id("r"))!.box!;
        const s = new GeometryDragSession(doc, [id("r")], "拡大縮小");
        s.apply(geometry.boxToBoxMatrix(from, { x: 10, y: 20, width: 150, height: 60 }));
        s.apply(geometry.boxToBoxMatrix(from, { x: 0, y: 20, width: 200, height: 100 }));
        s.end();
        expect([attr("r", "x"), attr("r", "y"), attr("r", "width"), attr("r", "height")]).toEqual(["0", "20", "200", "100"]);
        doc.undo();
        expect(attr("r", "width")).toBe("100");
    });

    it("知らせの文（何も無ければ null）", () => {
        expect(geometryNotice({ exact: true, skipped: [], approximated: [] })).toBeNull();
        expect(geometryNotice({ exact: false, skipped: [], approximated: [{ id: "e1", reason: "回転" }] })).toMatch(/近似/);
    });
});

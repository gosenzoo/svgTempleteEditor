// キャンバス上の頂点の編集（ハンドル・中点の印・移動・追加・削除・transform）の試験
import { describe, expect, it } from "vitest";
import { geometry, SvgDocument } from "@/src/model";
import { deleteVertex, insertAtEdge, listHandles, listMidMarkers, modelAttrs, moveHandleTo, nudgeHandle, readVertexModel } from "./vertexModel";

function el(markup: string): Element {
    const r = SvgDocument.parse(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${markup}</svg>`);
    if (!r.ok) throw new Error(r.message);
    return r.doc.root.querySelector("#t")!;
}

function model(markup: string) {
    const r = readVertexModel(el(markup));
    if (!r.ok) throw new Error(r.message);
    return r.model;
}

describe("polygon / polyline", () => {
    it("頂点のハンドルと辺の中点（polygon は最後の辺も）", () => {
        const m = model(`<polygon id="t" points="0,0 10,0 10,10"/>`);
        expect(listHandles(m).map((h) => [h.x, h.y])).toEqual([[0, 0], [10, 0], [10, 10]]);
        expect(listMidMarkers(m).map((k) => [k.edge, k.x, k.y])).toEqual([[0, 5, 0], [1, 10, 5], [2, 5, 5]]);
        const pl = model(`<polyline id="t" points="0,0 10,0 10,10"/>`);
        expect(listMidMarkers(pl)).toHaveLength(2);
    });

    it("移動・追加・削除（polygon は3つより減らさない）", () => {
        const m = model(`<polygon id="t" points="0,0 10,0 10,10 0,10"/>`);
        expect(modelAttrs(moveHandleTo(m, 1, "end", 20, 1))).toEqual({ points: "0,0 20,1 10,10 0,10" });
        const ins = insertAtEdge(m, 3)!;
        expect(ins.index).toBe(4);
        expect(modelAttrs(ins.model)).toEqual({ points: "0,0 10,0 10,10 0,10 0,5" });
        const d = deleteVertex(m, 0);
        expect(d.ok && modelAttrs(d.model)).toEqual({ points: "10,0 10,10 0,10" });
        const tri = model(`<polygon id="t" points="0,0 10,0 10,10"/>`);
        expect(deleteVertex(tri, 0).ok).toBe(false);
    });

    it("transform のある要素は文書の座標で表示し、逆変換して書く", () => {
        const m = model(`<g transform="translate(100 0)"><polygon id="t" points="0,0 10,0 10,10" transform="scale(2)"/></g>`);
        expect(listHandles(m)[1]).toMatchObject({ x: 120, y: 0 });
        // 文書の (130, 20) は要素の座標で (15, 10)
        expect(modelAttrs(moveHandleTo(m, 1, "end", 130, 20))).toEqual({ points: "0,0 15,10 10,10" });
        // 矢印キー: 文書の 2 単位 = 要素の 1 単位
        expect(modelAttrs(nudgeHandle(m, 0, "end", 2, 0))).toEqual({ points: "1,0 10,0 10,10" });
    });
});

describe("line", () => {
    it("両端の点を動かす。中点の印は無く、端は消せない", () => {
        const m = model(`<line id="t" x1="0" y1="0" x2="10" y2="5"/>`);
        expect(listHandles(m)).toHaveLength(2);
        expect(listMidMarkers(m)).toEqual([]);
        expect(modelAttrs(moveHandleTo(m, 1, "end", 30, 40))).toEqual({ x1: "0", y1: "0", x2: "30", y2: "40" });
        expect(deleteVertex(m, 0).ok).toBe(false);
    });
});

describe("path", () => {
    it("相対・H/V の path は正規化した形で扱う（書くと正規化も入る）", () => {
        const m = model(`<path id="t" d="m0 0 h10 v10 z"/>`);
        expect(modelAttrs(m)).toEqual({ d: "M0 0 L10 0 L10 10 Z" });
        expect(modelAttrs(moveHandleTo(m, 1, "end", 20, 0))).toEqual({ d: "M0 0 L20 0 L10 10 Z" });
    });

    it("制御点のハンドルと結ぶ線、曲線の分割で形が変わらない", () => {
        const m = model(`<path id="t" d="M0 0 C0 10 10 10 10 0 Q20 -10 30 0"/>`);
        const hs = listHandles(m);
        const c1 = hs.find((h) => h.index === 1 && h.role === "c1")!;
        expect(c1.links).toEqual([{ x: 0, y: 0 }]);
        const c2 = hs.find((h) => h.index === 1 && h.role === "c2")!;
        expect(c2.links).toEqual([{ x: 10, y: 0 }]);
        const q = hs.find((h) => h.index === 2 && h.role === "c1")!;
        expect(q.links).toHaveLength(2);
        // 曲線の中点の印は曲線の上（t = 0.5）
        const mids = listMidMarkers(m);
        expect(mids[0]).toMatchObject({ edge: 1, x: 5, y: 7.5 });
        const ins = insertAtEdge(m, 1)!;
        expect(ins.index).toBe(1);
        const before = geometry.samplePath(m.segs, 16);
        const after = geometry.samplePath(ins.model.segs, 8);
        // 分割後の標本点は元の曲線の上にある（端点が一致）
        expect(after[0]).toEqual(before[0]);
        expect(listHandles(ins.model).filter((h) => h.role === "end")).toHaveLength(4);
    });

    it("制御点の移動・頂点の移動で両側の制御点も動く・削除", () => {
        const m = model(`<path id="t" d="M0 0 C0 10 10 10 10 0 C10 -10 20 -10 20 0"/>`);
        expect(modelAttrs(moveHandleTo(m, 1, "c2", 5, 20)).d).toBe("M0 0 C0 10 5 20 10 0 C10 -10 20 -10 20 0");
        expect(modelAttrs(moveHandleTo(m, 1, "end", 10, 5)).d).toBe("M0 0 C0 10 10 15 10 5 C10 -5 20 -10 20 0");
        const d = deleteVertex(m, 1);
        expect(d.ok && modelAttrs(d.model).d).toBe("M0 0 C10 -10 20 -10 20 0");
        const two = model(`<path id="t" d="M0 0 L10 0"/>`);
        expect(deleteVertex(two, 1).ok).toBe(false);
    });

    it("長さ 0 の閉じる線には中点の印を出さない。円弧は端点だけ", () => {
        const m = model(`<path id="t" d="M0 0 L10 0 L0 0 Z"/>`);
        expect(listMidMarkers(m).map((k) => k.edge)).toEqual([1, 2]);
        const a = model(`<path id="t" d="M0 0 A5 5 0 0 1 10 0"/>`);
        expect(listHandles(a).map((h) => h.role)).toEqual(["end", "end"]);
    });

    it("読めない d・transform は頂点を編集できない", () => {
        expect(readVertexModel(el(`<path id="t" d="M0 0 L10 x"/>`)).ok).toBe(false);
        expect(readVertexModel(el(`<polygon id="t" points="0,0" transform="foo(1)"/>`)).ok).toBe(false);
        expect(readVertexModel(el(`<rect id="t"/>`)).ok).toBe(false);
    });
});

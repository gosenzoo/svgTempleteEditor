// キャンバスのキー操作（矢印キー・頂点の削除・Esc）の試験
import { describe, expect, it } from "vitest";
import { SvgDocument } from "@/src/model";
import { handleCanvasKey, type CanvasKeyEvent } from "./canvasKeys";
import { EditorStore } from "./store";

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080">
  <rect id="r" lcdParts="static" x="10" y="20" width="100" height="50"/>
  <polygon id="pg" lcdParts="static" points="0,0 10,0 10,10 0,10"/>
  <g id="gen" lcdParts="generate" genfunc="rail" genfunc-params="{}"/>
</svg>`;

function setup() {
    const r = SvgDocument.parse(SVG);
    if (!r.ok) throw new Error(r.message);
    const store = new EditorStore(r.doc, { fileName: "t.svg" });
    const doc = r.doc;
    const id = (v: string) => doc.idOf(doc.root.querySelector(`#${v}`)!);
    const attr = (v: string, n: string) => doc.root.querySelector(`#${v}`)!.getAttribute(n);
    return { store, doc, id, attr };
}

const key = (k: string, mods: Partial<CanvasKeyEvent> = {}): CanvasKeyEvent => ({ key: k, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, ...mods });

describe("キャンバスのキー操作", () => {
    it("矢印で1単位、Shift+矢印で10単位動かし、1回ずつ取り消せる", () => {
        const { store, doc, id, attr } = setup();
        store.select([id("r")]);
        expect(handleCanvasKey(store, key("ArrowRight"))).toBe(true);
        expect(handleCanvasKey(store, key("ArrowDown", { shiftKey: true }))).toBe(true);
        expect([attr("r", "x"), attr("r", "y")]).toEqual(["11", "30"]);
        doc.undo();
        expect(attr("r", "y")).toBe("20");
        expect(attr("r", "x")).toBe("11");
    });

    it("ロック中・generate は動かさない。Ctrl 付きやプレビューでは処理しない", () => {
        const { store, id, attr } = setup();
        store.select([id("r")]);
        store.toggleLocked(id("r"));
        expect(handleCanvasKey(store, key("ArrowRight"))).toBe(true);
        expect(attr("r", "x")).toBe("10");
        store.select([id("gen")]);
        expect(handleCanvasKey(store, key("ArrowRight"))).toBe(true);
        expect(store.getState().notice?.message).toMatch(/generate/);
        expect(handleCanvasKey(store, key("ArrowRight", { ctrlKey: true }))).toBe(false);
        store.setCanvasMode("preview");
        expect(handleCanvasKey(store, key("ArrowRight"))).toBe(false);
    });

    it("頂点の編集中: 矢印で頂点を動かし、Delete で頂点を消し、Esc で編集を終える", () => {
        const { store, id, attr } = setup();
        store.select([id("pg")]);
        store.setVertexEdit({ elementId: id("pg"), selected: { index: 1, role: "end" } });
        handleCanvasKey(store, key("ArrowUp"));
        expect(attr("pg", "points")).toBe("0,0 10,-1 10,10 0,10");
        expect(handleCanvasKey(store, key("Delete"))).toBe(true);
        expect(attr("pg", "points")).toBe("0,0 10,10 0,10");
        expect(store.getState().vertexEdit?.selected).toBeNull();
        // 頂点を選んでいない Delete は要素の削除（呼び出し側）に任せる
        expect(handleCanvasKey(store, key("Delete"))).toBe(false);
        expect(handleCanvasKey(store, key("Escape"))).toBe(true);
        expect(store.getState().vertexEdit).toBeNull();
        expect(store.getState().selection).toEqual([id("pg")]);
        expect(handleCanvasKey(store, key("Escape"))).toBe(false);
    });
});

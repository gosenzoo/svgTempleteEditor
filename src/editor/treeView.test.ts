// 要素ツリーの表示と操作の判定の試験
import { describe, expect, it } from "vitest";
import { SvgDocument } from "@/src/model";
import { addableKinds, checkDrop, conditionMarks, dropModeAt, flattenTree, indexTree, rangeSelect, resolveAddTarget, siblingPosition, treeLabel } from "./treeView";

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080">
  <defs><linearGradient id="g"><stop offset="0"/></linearGradient></defs>
  <g id="grp" lcdParts="group" isDraw="a == 1"><rect lcdParts="groupArea" x="0" y="0" width="10" height="10"/>
    <rect id="tb" lcdParts="textBox" lcdText="次は #{whole.name}" x="0" y="0" width="10" height="10"/>
  </g>
  <g id="arr" lcdParts="arrange"><rect lcdParts="arrangeArea" x="0" y="0" width="10" height="10"/>
    <g id="inner" lcdParts="group" lcd-arg="s:list"><rect lcdParts="groupArea" x="0" y="0" width="10" height="10"/></g>
  </g>
  <g lcd-funcDef="f"><rect lcdParts="funcArea" x="0" y="0" width="10" height="10"/></g>
  <rect id="st" lcdParts="static" x="0" y="0" width="5" height="5"/>
</svg>`;

function open() {
    const r = SvgDocument.parse(SVG);
    if (!r.ok) throw new Error(r.message);
    const doc = r.doc;
    const id = (v: string) => doc.idOf(doc.root.querySelector(`#${v}`)!);
    const funcDef = doc.idOf(doc.root.querySelector("[lcd-funcDef]")!);
    const defs = doc.idOf(doc.root.querySelector("defs")!);
    return { doc, id, funcDef, defs };
}

describe("ツリーの並び", () => {
    it("閉じた要素の子孫は出さない", () => {
        const { doc, id } = open();
        const tree = doc.getTree();
        const all = flattenTree(tree, new Set());
        const closed = flattenTree(tree, new Set([id("grp")]));
        expect(all.length).toBe(doc.root.querySelectorAll("*").length + 1);
        expect(closed.length).toBe(all.length - 2);
        expect(all[0].depth).toBe(0);
        expect(all.find((r) => r.node.id === id("tb"))!.depth).toBe(2);
        expect(indexTree(tree).get(id("tb"))!.parentId).toBe(id("grp"));
    });
    it("表示名と条件の印", () => {
        const { doc, id } = open();
        const idx = indexTree(doc.getTree());
        expect(treeLabel(idx.get(id("tb"))!.node)).toBe("次は #{whole.name}");
        expect(treeLabel(idx.get(id("tb"))!.node, 5)).toBe("次は #…");
        expect(conditionMarks(doc, idx.get(id("grp"))!.node)).toEqual({ isDraw: true, visible: false, arg: false });
        expect(conditionMarks(doc, idx.get(id("inner"))!.node).arg).toBe(true);
    });
    it("Shift の範囲選択", () => {
        const { doc, id } = open();
        const rows = flattenTree(doc.getTree(), new Set());
        const r = rangeSelect(rows, id("tb"), id("grp"));
        expect(r[0]).toBe(id("grp"));
        expect(r[r.length - 1]).toBe(id("tb"));
        expect(r.length).toBe(3);
        expect(rangeSelect(rows, null, id("tb"))).toEqual([id("tb")]);
    });
});

describe("追加先と追加できる種類", () => {
    it("入れ物を選べばその中、そうでなければ直後", () => {
        const { doc, id } = open();
        expect(resolveAddTarget(doc, null)).toMatchObject({ parentId: doc.rootId, parentKind: "root", afterId: null });
        expect(resolveAddTarget(doc, id("grp"))).toMatchObject({ parentId: id("grp"), afterId: null });
        expect(resolveAddTarget(doc, id("tb"))).toMatchObject({ parentId: id("grp"), afterId: id("tb") });
        expect(resolveAddTarget(doc, id("st"))).toMatchObject({ parentId: doc.rootId, afterId: id("st") });
    });
    it("置き場所の規則で候補を絞る", () => {
        const { doc, id, defs } = open();
        const root = addableKinds(resolveAddTarget(doc, null));
        expect(root).toContain("funcDef");
        expect(root).not.toContain("groupArea");
        expect(addableKinds(resolveAddTarget(doc, id("grp")))).toContain("groupArea");
        // arrange の中の group の中には text・generate を出さない
        const inner = addableKinds(resolveAddTarget(doc, id("inner")));
        expect(inner).not.toContain("text");
        expect(inner).not.toContain("generate");
        expect(addableKinds(resolveAddTarget(doc, id("arr")))).not.toContain("text");
        expect(addableKinds(resolveAddTarget(doc, defs))).toEqual(["defsItem"]);
    });
    it("兄弟の位置", () => {
        const { doc, id } = open();
        expect(siblingPosition(doc, id("st"))).toEqual({ index: 4, count: 5 });
        expect(siblingPosition(doc, doc.rootId)).toBeNull();
    });
});

describe("ドラッグ&ドロップ", () => {
    it("落とし方", () => {
        expect(dropModeAt(0.1, true)).toBe("before");
        expect(dropModeAt(0.5, true)).toBe("inside");
        expect(dropModeAt(0.9, true)).toBe("after");
        expect(dropModeAt(0.4, false)).toBe("before");
        expect(dropModeAt(0.6, false)).toBe("after");
    });
    it("置けない場所は不可、描かれない場所は警告つきで可", () => {
        const { doc, id, funcDef, defs } = open();
        expect(checkDrop(doc, id("tb"), id("st"), "after")).toMatchObject({ allowed: true, placement: { level: "ok" }, position: { afterId: id("st") } });
        // 関数定義は svg 直下だけ
        expect(checkDrop(doc, funcDef, id("grp"), "inside").allowed).toBe(false);
        // defs の中へ textBox は置けない
        expect(checkDrop(doc, id("tb"), defs, "inside").allowed).toBe(false);
        // 自分の中へは動かせない
        expect(checkDrop(doc, id("grp"), id("tb"), "after").allowed).toBe(false);
        // ルートの前後は不可
        expect(checkDrop(doc, id("tb"), doc.rootId, "before").allowed).toBe(false);
        // static を slot… の代わりに arrange の中の group へ: ok。text 相当として funcArea を arrange へ: 警告
        const area = doc.idOf(doc.root.querySelector("[lcdParts=funcArea]")!);
        const w = checkDrop(doc, area, id("arr"), "inside");
        expect(w.allowed).toBe(true);
        expect(w.placement.level).toBe("warn");
    });
});

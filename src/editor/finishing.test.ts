// 段階5・6: ストアのタブ・関数の操作、未保存の印、ドラッグの中止、参照の選択肢、追加のひな形、変数リストの構造の書き換えの試験
// （docs/design/05-functions.md §9・06-finishing.md §8）
import { describe, expect, it } from "vitest";
import { SvgDocument } from "@/src/model";
import { getAttrDefs } from "@/src/schema";
import { defsItemXml, imageRoleToggle, mulShadowXml, uniqueId, underlayImageXml } from "./addTemplates";
import { addObjectKey, appendArrayItem, removeAtPath } from "./drawParamsEdit";
import { GeometryDragSession } from "./geometryDrag";
import { geometry } from "@/src/model";
import { listGradients, listShadowNames, refOptionsFor, splitIdList, toggleInIdList } from "./refOptions";
import { EditorStore } from "./store";
import { MAIN_TAB } from "./tabs";

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080">
  <defs><linearGradient id="g1"/><radialGradient id="g2"/></defs>
  <rect id="r" lcdParts="static" x="0" y="0" width="10" height="10" fill="#fff"/>
  <rect id="call" lcd-funcCall="f" x="0" y="0" width="40" height="20"/>
  <rect id="sh" lcdParts="mulShadow" shadowId="inner" x="0" y="0" width="1" height="1" fill="url(#g1)"/>
  <g id="grp" lcdParts="group"><rect id="sh2" lcdParts="mulShadow" shadowId="outer" x="0" y="0" width="1" height="1" fill="url(#g1)"/></g>
  <g id="fd" lcd-funcDef="f"><rect id="fa" lcdParts="funcArea" x="0" y="0" width="40" height="20"/><rect id="in" lcdParts="static" x="1" y="1" width="2" height="2"/></g>
  <image id="img" lcdParts="static" href="data:image/png;base64,AAAA" x="0" y="0" width="4" height="2" preserveAspectRatio="none"/>
  <g id="g" lcdParts="group"><image id="img2" lcdParts="static" href="x.png" x="0" y="0" width="1" height="1"/></g>
  <image id="under" href="./ref.jpg" x="0" y="0" width="1920" height="1080" opacity="0.2"/>
</svg>`;

function setup(text = SVG) {
    const store = new EditorStore();
    store.open(text, { fileName: "t.svg", templateRole: "body" });
    const s = () => store.getState();
    const id = (v: string) => s().doc.idOf(s().doc.root.querySelector(`#${v}`)!);
    return { store, s, id };
}

describe("未保存の印（履歴の状態の番号）", () => {
    it("取り消しで保存した時点に戻ると印が消え、やり直しでまた付く", () => {
        const { store, s, id } = setup();
        expect(s().dirty).toBe(false);
        s().doc.setAttribute(id("r"), "fill", "#000");
        expect(s().dirty).toBe(true);
        store.undo();
        expect(s().dirty).toBe(false);
        store.redo();
        expect(s().dirty).toBe(true);
        store.markSaved("t.svg", null);
        expect(s().dirty).toBe(false);
        store.undo();
        expect(s().dirty).toBe(true);
        store.redo();
        expect(s().dirty).toBe(false);
    });
    it("まとめた操作（ドラッグ）で同じ項目が増えても別の状態になる", () => {
        const { store, s, id } = setup();
        s().doc.setAttribute(id("r"), "x", "1", { mergeKey: "k" });
        store.markSaved("t.svg", null);
        s().doc.setAttribute(id("r"), "x", "2", { mergeKey: "k" });
        expect(s().dirty).toBe(true);
    });
});

describe("ドラッグの中止（doc.abandon）", () => {
    it("中止すると開始時の値に戻り、取り消しにもやり直しにも残らない", () => {
        const { s, id } = setup();
        const doc = s().doc;
        doc.setAttribute(id("r"), "fill", "#123");
        const session = new GeometryDragSession(doc, [id("r")], "移動");
        session.apply(geometry.scaleTranslate(1, 1, 5, 7));
        expect(doc.getAttribute(id("r"), "x")).toBe("5");
        expect(session.cancel()).toBe(true);
        expect(doc.getAttribute(id("r"), "x")).toBe("0");
        expect(doc.canRedo()).toBe(false);
        expect(doc.history.undoLabel()).toBe("属性 fill");
        // 閉じた項目や違う鍵は捨てない
        expect(doc.abandon("other")).toBe(false);
    });
});

describe("タブと関数の操作（ストア）", () => {
    it("別のタブの要素を選ぶ・focusOn するとタブを切り替える。切り替えでそのタブに無い選択は外す", () => {
        const { store, s, id } = setup();
        store.select([id("in")]);
        expect(s().activeTab).toEqual({ kind: "func", defId: id("fd") });
        store.setActiveTab(MAIN_TAB);
        expect(s().selection).toEqual([]);
        store.focusOn(id("fa"), "width");
        expect(s().activeTab).toEqual({ kind: "func", defId: id("fd") });
        expect(s().selection).toEqual([id("fa")]);
        // defs の中はどのタブにも属する（切り替えない）
        store.select([id("g1")]);
        expect(s().activeTab).toEqual({ kind: "func", defId: id("fd") });
    });
    it("関数のタブで何も選ばずに追加すると関数定義の中へ入る", () => {
        const { store, s, id } = setup();
        store.setActiveTab({ kind: "func", defId: id("fd") });
        const r = store.addKind("textBox");
        expect(r.ok).toBe(true);
        if (r.ok) expect(s().doc.parentId(r.ids[0])).toBe(id("fd"));
    });
    it("関数を作る（タブが開く）・名前を変える（呼び出しも）・削除する（残った呼び出しを知らせる）", () => {
        const { store, s, id } = setup();
        expect(store.createFunction("f", { width: 10, height: 10 }).ok).toBe(false);
        const c = store.createFunction("newf", { width: 300, height: 50 });
        expect(c.ok).toBe(true);
        if (!c.ok) return;
        expect(s().activeTab).toEqual({ kind: "func", defId: c.id });
        const area = s().doc.getElement(c.areaId)!;
        expect([area.getAttribute("x"), area.getAttribute("y"), area.getAttribute("width")]).toEqual(["0", "0", "300"]);
        expect(s().doc.parentId(c.id)).toBe(s().doc.rootId);
        const rn = store.renameFunction(id("fd"), "g");
        expect(rn.ok && rn.updatedCalls).toBe(1);
        expect(s().doc.getAttribute(id("call"), "lcd-funcCall")).toBe("g");
        store.setActiveTab({ kind: "func", defId: id("fd") });
        const d = store.deleteFunction(id("fd"));
        expect(d.ok && d.remainingCalls).toBe(1);
        expect(s().notice?.level).toBe("warning");
        // 消えた関数のタブは本体に戻る
        expect(s().activeTab).toEqual(MAIN_TAB);
        expect(store.openFunction("nope")).toBe(false);
        expect(store.openFunction("newf")).toBe(true);
    });
    it("defs の項目・乗算影（グラデーションも）・下絵の追加", () => {
        const { store, s } = setup(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect lcdParts="static" x="0" y="0" width="1" height="1"/></svg>`);
        const doc = s().doc;
        // defs が無ければ作って足す（1回の取り消しで戻る）
        const r = store.addDefsItem("radialGradient");
        expect(r.ok).toBe(true);
        expect(doc.root.firstElementChild!.localName).toBe("defs");
        expect(doc.root.querySelector("defs > radialGradient")!.getAttribute("id")).toBe("gradient1");
        store.undo();
        expect(doc.root.querySelector("defs")).toBeNull();
        store.clearSelection();
        const m = store.addMulShadow();
        expect(m.ok).toBe(true);
        const sh = doc.root.querySelector('[lcdParts="mulShadow"]')!;
        expect(sh.getAttribute("shadowId")).toBe("shadow1");
        expect(doc.root.querySelector(`defs > linearGradient#${(sh.getAttribute("fill") ?? "").slice(5, -1)}`)).not.toBeNull();
        store.undo();
        expect(doc.root.querySelector('[lcdParts="mulShadow"]')).toBeNull();
        const u = store.addUnderlayImage({ dataUrl: "data:image/png;base64,AA", naturalWidth: 20, naturalHeight: 10 });
        expect(u.ok && doc.kindOf(u.ids[0])).toBe("underlay");
    });
});

describe("参照の選択肢", () => {
    it("関数名・乗算影・グラデーション・プリセット", () => {
        const { s, id } = setup();
        const doc = s().doc;
        expect(listShadowNames(doc)).toEqual(["inner", "outer"]);
        expect(listGradients(doc).map((g) => g.id)).toEqual(["g1", "g2"]);
        const callDefs = getAttrDefs("funcCall", { tagName: "rect", parentKind: "root" });
        expect(refOptionsFor(doc, callDefs.find((d) => d.name === "lcd-funcCall")!, null)!.options.map((o) => o.value)).toEqual(["f"]);
        const staticDefs = getAttrDefs("static", { tagName: "rect", parentKind: "root" });
        const shadow = refOptionsFor(doc, staticDefs.find((d) => d.name === "shadowId")!, null)!;
        expect(shadow.mode).toBe("multi");
        expect(refOptionsFor(doc, staticDefs.find((d) => d.name === "fill")!, null)!.options.map((o) => o.value)).toEqual(["url(#g1)", "url(#g2)"]);
        const numDefs = getAttrDefs("numbering", { tagName: "rect", parentKind: "root" });
        expect(refOptionsFor(doc, numDefs.find((d) => d.name === "lcd-numKey")!, ["N_a", "N_b"])!.options.length).toBe(2);
        // 目印の色（editorOnly）には出さない
        expect(refOptionsFor(doc, callDefs.find((d) => d.name === "fill")!, null)).toBeNull();
        void id;
    });
    it("カンマ区切りの一覧の足し引き", () => {
        expect(splitIdList(" a, ,b ")).toEqual(["a", "b"]);
        expect(toggleInIdList("a,b", "c")).toBe("a,b,c");
        expect(toggleInIdList("a, b", "a")).toBe("b");
        expect(toggleInIdList("a", "a")).toBeNull();
    });
});

describe("追加のひな形", () => {
    it("重ならない id・defs の項目・乗算影", () => {
        const r = SvgDocument.parse(`<svg xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="gradient1"/></defs><rect lcdParts="mulShadow" shadowId="shadow1"/></svg>`);
        if (!r.ok) throw new Error(r.message);
        const doc = r.doc;
        expect(uniqueId(doc, "gradient")).toBe("gradient2");
        expect(defsItemXml(doc, "linearGradient").xml).toContain('id="gradient2"');
        expect(defsItemXml(doc, "filter").xml).toMatch(/^<filter id="filter1"/);
        const m = mulShadowXml(doc);
        expect(m.name).toBe("shadow2");
        expect(m.shadowXml).toContain(`fill="url(#${m.gradientId})"`);
        expect(underlayImageXml({ dataUrl: "data:x", naturalWidth: 3, naturalHeight: 4 })).not.toContain("lcdParts");
    });
    it("固定画像 ⇔ 下絵の切り替え（下絵は svg 直下だけ）", () => {
        const { s, id } = setup();
        const doc = s().doc;
        expect(imageRoleToggle(doc, id("img"))).toEqual({ to: "underlay", attrs: { lcdParts: null } });
        expect(imageRoleToggle(doc, id("img2")).to).toBeNull();
        expect(imageRoleToggle(doc, id("under"))).toEqual({ to: "image", attrs: { lcdParts: "static", preserveAspectRatio: "none" } });
        expect(imageRoleToggle(doc, id("r")).to).toBeNull();
    });
});

describe("変数リストの構造の書き換え", () => {
    const v = { a: [1, { x: 2 }], o: { k: "v" }, s: "t" };
    it("要素・キーの削除（元の値は変えない）", () => {
        expect(removeAtPath(v, ["a", 0])).toEqual({ a: [{ x: 2 }], o: { k: "v" }, s: "t" });
        expect(removeAtPath(v, ["o", "k"])).toEqual({ a: [1, { x: 2 }], o: {}, s: "t" });
        expect(removeAtPath(v, ["s"])).toEqual({ a: [1, { x: 2 }], o: { k: "v" } });
        expect(v.a.length).toBe(2);
    });
    it("配列の要素の追加（最後の要素の複製）とキーの追加", () => {
        const n = appendArrayItem(v, ["a"]) as typeof v;
        expect(n.a).toEqual([1, { x: 2 }, { x: 2 }]);
        expect(n.a[2]).not.toBe(v.a[1]);
        expect(appendArrayItem(v, ["o"])).toBeNull();
        expect(appendArrayItem({ e: [] }, ["e"])).toEqual({ e: [null] });
        const k = addObjectKey(v, ["o"], "k2");
        expect(k.ok && k.value).toEqual({ ...v, o: { k: "v", k2: "" } });
        expect(addObjectKey(v, ["o"], "k").ok).toBe(false);
        expect(addObjectKey(v, [], "new").ok).toBe(true);
        expect(addObjectKey(v, ["a"], "z").ok).toBe(false);
    });
});

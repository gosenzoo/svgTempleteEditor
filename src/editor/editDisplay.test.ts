// 編集表示の複製と、クリックした要素の選び方の試験
import { describe, expect, it } from "vitest";
import { SvgDocument } from "@/src/model";
import { buildEditDisplay, EDITOR_LABEL_ATTR, EID_ATTR, fixDefsUrl, isLockedByAncestor, resolvePickTarget } from "./editDisplay";

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080">
  <defs><linearGradient id="g"/></defs>
  <g id="st" lcdParts="static" onclick="alert(1)"><rect id="in" x="0" y="0" width="5" height="5" fill="url(./defs.svg#g)"/><script>alert(1)</script></g>
  <g id="grp" lcdParts="group"><rect id="tb" lcdParts="textBox" x="0" y="0" width="5" height="5"/></g>
  <g id="fd" lcd-funcDef="f"><rect lcdParts="funcArea" x="0" y="0" width="1" height="1"/></g>
</svg>`;

function open() {
    const r = SvgDocument.parse(SVG);
    if (!r.ok) throw new Error(r.message);
    const doc = r.doc;
    const id = (v: string) => doc.idOf(doc.root.querySelector(`#${v}`)!);
    return { doc, id };
}

describe("編集表示の複製", () => {
    it("各要素に ID を付け、文書は変えない", () => {
        const { doc, id } = open();
        const before = doc.serialize();
        const clone = buildEditDisplay(doc);
        expect(clone.getAttribute(EID_ATTR)).toBe(doc.rootId);
        expect(clone.querySelector("#tb")!.getAttribute(EID_ATTR)).toBe(id("tb"));
        expect(doc.serialize()).toBe(before);
        expect(doc.root.hasAttribute(EID_ATTR)).toBe(false);
    });
    it("script と on〜 属性を除き、defs.svg の参照を直す", () => {
        const { doc } = open();
        const clone = buildEditDisplay(doc);
        expect(clone.getElementsByTagName("script").length).toBe(0);
        expect(clone.querySelector("#st")!.hasAttribute("onclick")).toBe(false);
        expect(clone.querySelector("#in")!.getAttribute("fill")).toBe("url(#g)");
        expect(fixDefsUrl("url('./defs.svg#a') url(#b)")).toBe("url(#a) url(#b)");
    });
    it("非表示の要素と関数定義（本体のタブ）は display=none", () => {
        const { doc, id } = open();
        const clone = buildEditDisplay(doc, { hidden: new Set([id("grp")]) });
        expect(clone.querySelector("#grp")!.getAttribute("display")).toBe("none");
        expect(clone.querySelector("#fd")!.getAttribute("display")).toBe("none");
        expect(buildEditDisplay(doc, { showFuncDefs: true }).querySelector("#fd")!.hasAttribute("display")).toBe(false);
    });
});

describe("クリックした要素から選ぶ要素", () => {
    it("内側の要素は親、ルートは選ばない、ロック中は親へ上がる", () => {
        const { doc, id } = open();
        const clone = buildEditDisplay(doc);
        expect(resolvePickTarget(doc, clone.querySelector("#in"))).toBe(id("st"));
        expect(resolvePickTarget(doc, clone.querySelector("#tb"))).toBe(id("tb"));
        expect(resolvePickTarget(doc, clone)).toBeNull();
        expect(resolvePickTarget(doc, null)).toBeNull();
        expect(resolvePickTarget(doc, clone.querySelector("#tb"), new Set([id("tb")]))).toBe(id("grp"));
        // 親がロックされていれば中身も選ばない
        expect(resolvePickTarget(doc, clone.querySelector("#tb"), new Set([id("grp")]))).toBeNull();
        expect(isLockedByAncestor(doc, id("tb"), new Set([id("grp")]))).toBe(true);
    });
});

describe("編集表示の飾り（段階3）", () => {
    const DECO = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080">
  <image id="u" href="bg.png" x="0" y="0" width="10" height="10"/>
  <g id="grp" lcdParts="group"><rect id="ga" lcdParts="groupArea" x="0" y="0" width="5" height="5" fill="red"/>
  <rect id="tb" lcdParts="textBox" lcdText="#{a.b}" x="10" y="20" width="100" height="30" transform="translate(1 2)"/></g>
</svg>`;
    function openDeco() {
        const r = SvgDocument.parse(DECO);
        if (!r.ok) throw new Error(r.message);
        return r.doc;
    }

    it("textBox の文字を枠の中に表示し、Area を色の破線の枠にする（文書は変えない）", () => {
        const doc = openDeco();
        const before = doc.serialize();
        const clone = buildEditDisplay(doc, { decorate: true });
        const label = clone.querySelector(`[${EDITOR_LABEL_ATTR}]`)!;
        expect(label).not.toBeNull();
        expect(label.textContent).toBe("#{a.b}");
        expect(label.getAttribute("transform")).toBe("translate(1 2)");
        expect(label.getAttribute("pointer-events")).toBe("none");
        expect(label.previousElementSibling!.getAttribute("id")).toBe("tb");
        expect(clone.querySelector("#ga")!.getAttribute("style")).toContain("stroke-dasharray");
        expect(doc.serialize()).toBe(before);
        // 飾りなしでは何も足さない
        expect(buildEditDisplay(doc).querySelector(`[${EDITOR_LABEL_ATTR}]`)).toBeNull();
    });

    it("下絵の表示の切り替えと不透明度", () => {
        const doc = openDeco();
        expect(buildEditDisplay(doc, { underlay: { visible: false, opacity: 1 } }).querySelector("#u")!.getAttribute("display")).toBe("none");
        expect(buildEditDisplay(doc, { underlay: { visible: true, opacity: 0.3 } }).querySelector("#u")!.getAttribute("opacity")).toBe("0.3");
        expect(buildEditDisplay(doc, { underlay: { visible: true, opacity: 0.3 } }).querySelector("#tb")!.hasAttribute("opacity")).toBe(false);
    });
});

// 段階5: 関数のタブ・関数呼び出し・関数のプレビューの試験（docs/design/05-functions.md §9）
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { SvgDocument } from "@/src/model";
import { buildEditDisplay, FUNC_GHOST_ATTR, FUNC_GHOST_MAX_DEPTH, generateAnchor, GENERATE_MARKER_ATTR } from "./editDisplay";
import { callArgRows, copiedCallAttrs, formatLcdArg, funcCallScale, funcCallXml, parseLcdArg, suggestFuncName, validateFuncName } from "./funcCanvas";
import { buildFuncPreview, funcPreviewNotice, PREVIEW_ARGS_KEY } from "./funcPreview";
import { funcDefOf, funcTabInfo, isInTab, listCanvasTabs, MAIN_TAB, tabOfElement, tabViewBox } from "./tabs";
import { allowedHandleDirs, collectPickCandidates, filterMovable, FUNC_AREA_HANDLE_DIRS, HANDLE_DIRS } from "./canvasOps";
import { resolveAddTarget, scopeTreeForTab } from "./treeView";

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080">
  <defs><linearGradient id="gr"><stop offset="0" stop-color="#fff"/></linearGradient></defs>
  <rect id="bg" lcdParts="static" x="0" y="0" width="1920" height="1080" fill="#fff"/>
  <rect id="call" lcd-funcCall="box" lcd-arg="item:list" isDraw="flag" x="100" y="200" width="800" height="200" fill="#99999930"/>
  <rect lcdParts="mulShadow" id="sh" shadowId="s1" x="0" y="0" width="10" height="10" fill="url(#gr)"/>
  <g id="fbox" lcd-funcDef="box">
    <rect id="area" lcdParts="funcArea" x="0" y="0" width="400" height="100" fill="none"/>
    <rect id="tb" lcdParts="textBox" lcdText="#{$item.name}" x="10" y="10" width="380" height="80"/>
    <rect id="inner" lcd-funcCall="sub" x="0" y="0" width="100" height="100"/>
  </g>
  <g id="fsub" lcd-funcDef="sub">
    <rect id="area2" lcdParts="funcArea" x="50" y="60" width="100" height="100"/>
    <rect id="st2" lcdParts="static" x="50" y="60" width="10" height="10" isDraw="$other.ok"/>
  </g>
  <g id="fnoarea" lcd-funcDef="noarea"><rect lcdParts="static" x="0" y="0" width="1" height="1"/></g>
</svg>`;

function open(text = SVG) {
    const r = SvgDocument.parse(text);
    if (!r.ok) throw new Error(r.message);
    const doc = r.doc;
    const id = (v: string) => doc.idOf(doc.root.querySelector(`#${v}`)!);
    return { doc, id };
}

describe("タブ", () => {
    it("本体 + 関数定義ごとのタブ。左上が (0,0) でない・funcArea の無い印", () => {
        const { doc, id } = open();
        const tabs = listCanvasTabs(doc);
        expect(tabs.map((t) => t.label)).toEqual(["本体", "box", "sub", "noarea"]);
        expect(tabs[1].offOrigin).toBe(false);
        expect(tabs[2].offOrigin).toBe(true);
        expect(tabs[3].noArea).toBe(true);
        expect(tabs[1].tab).toEqual({ kind: "func", defId: id("fbox") });
    });
    it("要素の属するタブ（関数の中身は関数のタブ、defs はどのタブにも属する）", () => {
        const { doc, id } = open();
        expect(tabOfElement(doc, id("tb"))).toEqual({ kind: "func", defId: id("fbox") });
        expect(tabOfElement(doc, id("fbox"))).toEqual({ kind: "func", defId: id("fbox") });
        expect(tabOfElement(doc, id("call"))).toEqual(MAIN_TAB);
        expect(funcDefOf(doc, id("bg"))).toBeNull();
        expect(isInTab(doc, id("gr"), { kind: "func", defId: id("fbox") })).toBe(true);
        expect(isInTab(doc, id("tb"), MAIN_TAB)).toBe(false);
        expect(isInTab(doc, doc.rootId, { kind: "func", defId: id("fsub") })).toBe(true);
    });
    it("表示範囲: 本体はルートの viewBox、関数は funcArea に余白", () => {
        const { doc, id } = open();
        const root = { x: 0, y: 0, width: 1920, height: 1080 };
        expect(tabViewBox(doc, MAIN_TAB, root)).toEqual(root);
        const vb = tabViewBox(doc, { kind: "func", defId: id("fbox") }, root);
        expect(vb.x).toBeLessThan(0);
        expect(vb.x + vb.width).toBeGreaterThan(400);
        expect(vb.width - 400).toBeCloseTo(-vb.x * 2);
        const info = funcTabInfo(doc, id("fsub"))!;
        expect(info).toMatchObject({ name: "sub", atOrigin: false, area: { x: 50, y: 60, width: 100, height: 100 } });
    });
});

describe("関数名と呼び出しの補助", () => {
    it("関数名の確かめと候補", () => {
        const { doc, id } = open();
        expect(validateFuncName(doc, "")).toMatch(/入れて/);
        expect(validateFuncName(doc, "a b")).toMatch(/空白/);
        expect(validateFuncName(doc, "box")).toMatch(/同じ名前/);
        expect(validateFuncName(doc, "box", id("fbox"))).toBeNull();
        expect(validateFuncName(doc, "new1")).toBeNull();
        expect(suggestFuncName(doc)).toBe("func1");
    });
    it("呼び出しのひな形は funcArea と同じ大きさ（倍率 1）", () => {
        const { doc } = open();
        expect(funcCallXml(doc, "box")).toBe('<rect lcd-funcCall="box" x="0" y="0" width="400" height="100" fill="#99999930"/>');
        // funcArea の無い関数は既定の大きさ
        expect(funcCallXml(doc, "noarea", { x: 5, y: 6 })).toContain('x="5" y="6" width="400" height="200"');
    });
    it("倍率はエンジンと同じ式（funcArea が 0 なら 1）", () => {
        expect(funcCallScale({ x: 100, y: 200, width: 800, height: 200 }, { x: 0, y: 0, width: 400, height: 100 })).toEqual({ sx: 2, sy: 2, tx: 100, ty: 200 });
        expect(funcCallScale({ x: 10, y: 20, width: 50, height: 50 }, { x: 50, y: 60, width: 100, height: 0 })).toEqual({ sx: 0.5, sy: 1, tx: -15, ty: -40 });
    });
    it("lcd-arg の読み書きと引数の一覧", () => {
        expect(parseLcdArg("item: a.b")).toEqual({ name: "item", path: "a.b" });
        expect(parseLcdArg("$old")).toBeNull();
        expect(formatLcdArg("x", " p ")).toBe("x:p");
        expect(formatLcdArg("x", "")).toBeNull();
        const rows = callArgRows(["item", "other", "gone"], "item:list", ["other"]);
        expect(rows).toEqual([
            { name: "item", via: "this", path: "list" },
            { name: "other", via: "outer" },
            { name: "gone", via: "missing" },
        ]);
    });
    it("中身にコピーされる属性（x・y・width・height・fill・lcd-funcCall 以外）", () => {
        const { doc, id } = open();
        expect(copiedCallAttrs(doc.getElement(id("call"))!)).toEqual(["id", "lcd-arg", "isDraw"]);
    });
});

describe("関数のタブの編集表示・当たり判定・動かせる要素・ツリー", () => {
    it("関数のタブではその関数定義と defs だけを表示する", () => {
        const { doc, id } = open();
        const clone = buildEditDisplay(doc, { scopeDefId: id("fbox") });
        expect(clone.querySelector("#fbox")!.getAttribute("display")).toBeNull();
        expect(clone.querySelector("#fsub")!.getAttribute("display")).toBe("none");
        expect(clone.querySelector("#bg")!.getAttribute("display")).toBe("none");
        expect(clone.querySelector("defs")!.getAttribute("display")).toBeNull();
        // 本体のタブでは関数定義を出さない
        const main = buildEditDisplay(doc, {});
        expect(main.querySelector("#fbox")!.getAttribute("display")).toBe("none");
        expect(main.querySelector("#bg")!.getAttribute("display")).toBeNull();
    });
    it("呼び出しの枠の中に関数の中身を縮尺に合わせて薄く表示する（当たり判定なし・入れ子）", () => {
        const { doc } = open();
        const clone = buildEditDisplay(doc, { decorate: true });
        const ghost = clone.querySelector("#call")!.nextElementSibling!;
        expect(ghost.getAttribute(FUNC_GHOST_ATTR)).toBe("1");
        expect(ghost.getAttribute("pointer-events")).toBe("none");
        expect(ghost.getAttribute("transform")).toBe("translate(100,200) scale(2,2)");
        // funcArea は出さず、中身の textBox と中の呼び出し（その薄い表示）を出す
        expect(ghost.querySelector('[lcdParts="funcArea"]')).toBeNull();
        expect(ghost.querySelector('[lcdParts="textBox"]')).not.toBeNull();
        expect(ghost.querySelector(`[${FUNC_GHOST_ATTR}="2"]`)).not.toBeNull();
        // 薄い表示の中の要素には data-eid が無い（クリックで選ばれない）
        expect(ghost.querySelector("[data-eid]")).toBeNull();
        // 呼び出しの枠は fill="none" でも選べるよう塗りを付ける
        expect(clone.querySelector("#call")!.getAttribute("style")).toContain("fill-opacity");
    });
    it("循環した呼び出しでも薄い表示は深さの上限で止まる", () => {
        const { doc } = open(`<svg xmlns="http://www.w3.org/2000/svg">
            <rect id="c" lcd-funcCall="a" x="0" y="0" width="10" height="10"/>
            <g lcd-funcDef="a"><rect lcdParts="funcArea" x="0" y="0" width="10" height="10"/><rect lcd-funcCall="b" x="0" y="0" width="10" height="10"/></g>
            <g lcd-funcDef="b"><rect lcdParts="funcArea" x="0" y="0" width="10" height="10"/><rect lcd-funcCall="a" x="0" y="0" width="10" height="10"/></g>
        </svg>`);
        const clone = buildEditDisplay(doc, { decorate: true });
        const ghosts = clone.querySelector("#c")!.parentElement!.querySelectorAll(`[${FUNC_GHOST_ATTR}]`);
        const depths = Array.from(ghosts).map((g) => Number(g.getAttribute(FUNC_GHOST_ATTR)));
        expect(Math.max(...depths)).toBe(FUNC_GHOST_MAX_DEPTH);
    });
    it("生成部品の目印（基準の位置。genfunc-params の数値 → 初期値）", () => {
        const { doc } = open(`<svg xmlns="http://www.w3.org/2000/svg"><g id="g1" lcdParts="generate" genfunc="train" genfunc-params='{"baseX": 1750, "baseY": "#{y}"}'/><g id="g2" lcdParts="generate" genfunc="rail"/></svg>`);
        const g1 = doc.root.querySelector("#g1")!;
        expect(generateAnchor(g1).x).toBe(1750);
        expect(generateAnchor(doc.root.querySelector("#g2")!)).toMatchObject({ x: 0, y: 837, genfunc: "rail" });
        const clone = buildEditDisplay(doc, { decorate: true });
        expect(clone.querySelector(`#g1 [${GENERATE_MARKER_ATTR}]`)).not.toBeNull();
    });
    it("当たり判定の候補は関数の中身だけ（関数定義そのものは除く）", () => {
        const { doc, id } = open();
        const ids = collectPickCandidates(doc, { scopeDefId: id("fbox") }).map((c) => c.id);
        expect(ids).toContain(id("tb"));
        expect(ids).toContain(id("area"));
        expect(ids).not.toContain(id("fbox"));
        expect(ids).not.toContain(id("bg"));
        expect(ids).not.toContain(id("st2"));
    });
    it("関数定義は動かせない。funcArea 1つだけなら右・下・右下のハンドル", () => {
        const { doc, id } = open();
        const r = filterMovable(doc, [id("fbox")], new Set(), new Set());
        expect(r.ids).toEqual([]);
        expect(r.excluded[0].reason).toMatch(/関数定義/);
        expect(allowedHandleDirs(doc, [id("area")])).toEqual(FUNC_AREA_HANDLE_DIRS);
        expect(allowedHandleDirs(doc, [id("tb")])).toEqual(HANDLE_DIRS);
    });
    it("ツリーはタブに合わせる。関数のタブで何も選んでいなければ関数定義の末尾に追加する", () => {
        const { doc, id } = open();
        const tree = doc.getTree();
        const main = scopeTreeForTab(tree, MAIN_TAB);
        expect(main.children.some((c) => c.summary.kind === "funcDef")).toBe(false);
        const f = scopeTreeForTab(tree, { kind: "func", defId: id("fbox") });
        expect(f.id).toBe(id("fbox"));
        expect(resolveAddTarget(doc, null, id("fbox"))).toMatchObject({ parentId: id("fbox"), parentKind: "funcDef", afterId: null });
        expect(resolveAddTarget(doc, null, null).parentId).toBe(doc.rootId);
    });
});

describe("関数のプレビューの組み立て", () => {
    const dp = { list: [{ name: "A" }, { name: "B" }], one: { name: "X" }, flag: true };
    it("svg 直下は defs・関数定義・mulShadow だけ、本体の代わりに関数を funcArea の位置で1回呼ぶ", () => {
        const { doc, id } = open();
        const r = buildFuncPreview(doc, id("fsub"), { drawParams: dp, args: [] });
        if (!r.ok) throw new Error(r.message);
        const p = SvgDocument.parse(r.svgText);
        if (!p.ok) throw new Error(p.message);
        const kids = Array.from(p.doc.root.children);
        expect(kids.map((k) => k.localName)).toEqual(["defs", "rect", "g", "g", "g", "rect"]);
        expect(kids.some((k) => k.getAttribute("id") === "bg")).toBe(false);
        const call = kids[kids.length - 1];
        expect(call.getAttribute("lcd-funcCall")).toBe("sub");
        expect([call.getAttribute("x"), call.getAttribute("y"), call.getAttribute("width"), call.getAttribute("height")]).toEqual(["50", "60", "100", "100"]);
        expect(p.doc.root.getAttribute("viewBox")).toBe(r.viewBox);
        expect(r.wrapped).toBe(false);
        // 元の文書は変わらない
        expect(doc.root.querySelector("#bg")).not.toBeNull();
    });
    it("試験値があれば arrange と group で包み、drawParams の複製に __svgte を足す（引数ごとに入れ子）", () => {
        const { doc, id } = open();
        const r = buildFuncPreview(doc, id("fbox"), { drawParams: dp, args: ["item", "other"], samples: { item: "one", other: "list[1]" } });
        if (!r.ok) throw new Error(r.message);
        expect(r.wrapped).toBe(true);
        expect(r.missing).toEqual([]);
        expect(r.drawParams[PREVIEW_ARGS_KEY]).toEqual({ item: [{ name: "X" }], other: [{ name: "B" }] });
        // 呼び出し側の値は変えない
        expect((dp as Record<string, unknown>)[PREVIEW_ARGS_KEY]).toBeUndefined();
        const p = SvgDocument.parse(r.svgText);
        if (!p.ok) throw new Error(p.message);
        const arrange = p.doc.root.querySelector('[lcdParts="arrange"]')!;
        expect(arrange.querySelector('[lcdParts="arrangeArea"]')!.getAttribute("width")).toBe("400");
        const g1 = arrange.querySelector(':scope > [lcdParts="group"]')!;
        expect(g1.getAttribute("lcd-arg")).toBe(`item:${PREVIEW_ARGS_KEY}.item`);
        const g2 = g1.querySelector(':scope > [lcdParts="group"]')!;
        expect(g2.getAttribute("lcd-arg")).toBe(`other:${PREVIEW_ARGS_KEY}.other`);
        expect(g2.querySelector(':scope > [lcdParts="groupArea"]')!.getAttribute("height")).toBe("100");
        expect(g2.querySelector(":scope > [lcd-funcCall]")!.getAttribute("lcd-funcCall")).toBe("box");
    });
    it("試験値の無い・値の無い引数を知らせる", () => {
        const { doc, id } = open();
        const r = buildFuncPreview(doc, id("fbox"), { drawParams: dp, args: ["item", "other"], samples: { item: "nope.path" } });
        if (!r.ok) throw new Error(r.message);
        expect(r.wrapped).toBe(false);
        expect(r.missing).toEqual(["item", "other"]);
        expect(funcPreviewNotice(r)).toMatch(/\$item（nope.path が変数リストに無い）.*\$other（試験値なし）/);
    });
    it("funcArea の無い関数・同じ名前の後の定義がある関数は描けない", () => {
        const { doc, id } = open();
        expect(buildFuncPreview(doc, id("fnoarea"), { args: [] }).ok).toBe(false);
        const two = open(SVG.replace('<g id="fnoarea" lcd-funcDef="noarea">', '<g id="dup" lcd-funcDef="box"><rect lcdParts="funcArea" x="0" y="0" width="1" height="1"/></g><g id="fnoarea" lcd-funcDef="noarea">'));
        const r = buildFuncPreview(two.doc, two.id("fbox"), { args: [] });
        expect(r.ok).toBe(false);
        expect(!r.ok && r.message).toMatch(/後にも/);
    });
    it("サンプル（transfers.svg）の関数を組み立てられる", () => {
        const text = fs.readFileSync(path.join(process.cwd(), "public/samples/tokyu/body/transfers.svg"), "utf8");
        const { doc } = open(text);
        const def = Array.from(doc.root.children).find((c) => c.getAttribute("lcd-funcDef") === "transferBox")!;
        const r = buildFuncPreview(doc, doc.idOf(def), { drawParams: { transfers: { transferList: [[{ name: "a" }]] } }, args: ["transfer"], samples: { transfer: "transfers.transferList[0][0]" } });
        if (!r.ok) throw new Error(r.message);
        expect(r.svgText).toContain('lcd-funcDef="transferLineBox"');
        expect(r.svgText).toContain('lcd-funcCall="transferBox"');
        expect(r.svgText).not.toContain("lcdText=\"のりかえ\"");
    });
});

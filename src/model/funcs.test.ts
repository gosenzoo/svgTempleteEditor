// 関数の補助と固定画像の補助の試験
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SvgDocument } from "./document";
import {
    addFuncDef,
    deleteFuncDef,
    detectCallCycles,
    dollarNamesInAttr,
    extractDollarNames,
    findFuncDef,
    funcArgs,
    funcCanvasBox,
    listFuncCalls,
    listFuncDefs,
    moveFuncAreaToOrigin,
    renameFuncDef,
} from "./funcs";
import { createStaticImageXml, estimateDataUrlBytes, fitRatio, getNaturalSize, naturalSizeAttrs } from "./staticImage";
import { classify } from "./classify";

function load(text: string): SvgDocument {
    const r = SvgDocument.parse(text);
    if (!r.ok) throw new Error(r.message);
    return r.doc;
}

const FUNCS = `<svg xmlns="http://www.w3.org/2000/svg">
    <rect lcd-funcCall="a" x="0" y="0" width="10" height="10"/>
    <g lcd-funcDef="a">
        <rect lcdParts="funcArea" x="100" y="50" width="20" height="10"/>
        <rect lcdParts="textBox" lcdText="#{$name.jp}" x="100" y="50" width="20" height="10" isDraw="$flag"/>
        <g lcdParts="arrange" lcd-arg="x:$list"><rect lcd-funcCall="b" lcdText="#{$x}" x="100" y="55" width="5" height="5"/></g>
    </g>
    <g lcd-funcDef="b"><rect lcdParts="funcArea" x="0" y="0" width="5" height="5"/><rect lcd-funcCall="a" x="0" y="0" width="5" height="5"/></g>
    <g lcd-funcDef="c"><rect x="1" y="2" width="3" height="4"/></g>
</svg>`;

describe("関数の補助", () => {
    it("定義の一覧・名前から引く・funcArea", () => {
        const doc = load(FUNCS);
        const defs = listFuncDefs(doc);
        expect(defs.map((d) => d.name)).toEqual(["a", "b", "c"]);
        expect(defs[0].area).toEqual({ x: 100, y: 50, width: 20, height: 10 });
        expect(defs[2].areaId).toBeNull();
        expect(findFuncDef(doc, "b")?.id).toBe(defs[1].id);
        expect(findFuncDef(doc, "zz")).toBeNull();
        expect(funcCanvasBox(doc, defs[0].id)).toEqual({ x: 100, y: 50, width: 20, height: 10 });
        // funcArea が無ければ中身の範囲
        expect(funcCanvasBox(doc, defs[2].id)).toEqual({ x: 1, y: 2, width: 3, height: 4 });
        expect(listFuncCalls(doc).map((c) => c.name)).toEqual(["a", "b", "a"]);
    });

    it("サンプル（tokyu defaultLineSVG）の関数", () => {
        const doc = load(readFileSync(join(process.cwd(), "public/samples/tokyu/body/defaultLineSVG.svg"), "utf8"));
        const defs = listFuncDefs(doc);
        expect(defs.map((d) => d.name)).toEqual(["stationInfo", "stationContent"]);
        expect(defs.every((d) => d.areaId !== null)).toBe(true);
        expect(funcArgs(doc, defs[1].id).used).toContain("dispStation");
        expect(detectCallCycles(doc)).toEqual([]);
    });

    it("引数の抽出（$名前。lcd-arg で中で宣言したものは external から除く）", () => {
        const doc = load(FUNCS);
        const a = listFuncDefs(doc)[0];
        expect(funcArgs(doc, a.id)).toEqual({ used: ["name", "flag", "list", "x"], local: ["x"], external: ["name", "flag", "list"] });
        expect(extractDollarNames(doc.root)).toEqual(["name", "flag", "list", "x"]);
    });

    it("引数の抽出は属性の書式に合わせて読む（文字の $ や genfunc-params の $ は数えない）", () => {
        const doc = load(`<svg xmlns="http://www.w3.org/2000/svg">
            <rect lcdParts="textBox" lcdText="$5 と #{ $a.b } と #{whole.x}" isDraw="$c.d == 1 and !$e" slotPoint="auto" lcd-color="$f[0]"/>
            <rect lcdParts="generate" genfunc="rail" genfunc-params='{"x": "$g"}' lcd-arg="h:$i.list" fill="$j"/>
            <g lcdParts="arrange" lcd-arg="$old"/>
        </svg>`);
        expect(extractDollarNames(doc.root)).toEqual(["a", "c", "e", "f", "i"]);
        expect(dollarNamesInAttr("slotNum", "$n.length+1")).toEqual(["n"]);
        expect(dollarNamesInAttr("lcdText", "#{$x}#{$x.y}")).toEqual(["x"]);
    });

    it("循環の検出", () => {
        const doc = load(FUNCS);
        expect(detectCallCycles(doc)).toEqual([["a", "b"]]);
        const self = load(`<svg xmlns="http://www.w3.org/2000/svg"><g lcd-funcDef="s"><rect lcdParts="funcArea"/><rect lcd-funcCall="s"/></g></svg>`);
        expect(detectCallCycles(self)).toEqual([["s"]]);
    });

    it("追加・名前変更（呼び出しも更新）・削除と取り消し", () => {
        const doc = load(FUNCS);
        const before = doc.serialize();
        const r = addFuncDef(doc, "d", { width: 300, height: 100 });
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        expect(classify(doc.getElement(r.id)!)).toBe("funcDef");
        expect(doc.getAttributes(r.areaId)).toEqual([
            { name: "lcdParts", value: "funcArea" },
            { name: "x", value: "0" },
            { name: "y", value: "0" },
            { name: "width", value: "300" },
            { name: "height", value: "100" },
            { name: "fill", value: "none" },
        ]);
        expect(addFuncDef(doc, "d").ok).toBe(false);

        const a = findFuncDef(doc, "a")!;
        const rn = renameFuncDef(doc, a.id, "alpha");
        expect(rn.ok && rn.updatedCalls).toBe(2);
        expect(listFuncCalls(doc).map((c) => c.name)).toEqual(["alpha", "b", "alpha"]);
        expect(renameFuncDef(doc, a.id, "b").ok).toBe(false);
        // 名前変更は1回の取り消しで全部戻る
        doc.undo();
        expect(listFuncCalls(doc).map((c) => c.name)).toEqual(["a", "b", "a"]);

        const del = deleteFuncDef(doc, findFuncDef(doc, "b")!.id);
        expect(del.ok && del.remainingCalls).toBe(1);
        doc.undo();
        doc.undo();
        expect(doc.serialize()).toBe(before);
    });

    it("funcArea の左上を (0,0) へ移す（中身ごと）", () => {
        const doc = load(FUNCS);
        const a = findFuncDef(doc, "a")!;
        const r = moveFuncAreaToOrigin(doc, a.id);
        expect(r.ok && [r.dx, r.dy]).toEqual([-100, -50]);
        expect(listFuncDefs(doc)[0].area).toEqual({ x: 0, y: 0, width: 20, height: 10 });
        const call = listFuncCalls(doc)[1];
        expect(doc.getAttribute(call.id, "x")).toBe("0");
        expect(doc.getAttribute(call.id, "y")).toBe("5");
        // 呼び出し側（本体）は動かない
        expect(doc.getAttribute(listFuncCalls(doc)[0].id, "x")).toBe("0");
        doc.undo();
        expect(listFuncDefs(doc)[0].area).toEqual({ x: 100, y: 50, width: 20, height: 10 });
    });
});

describe("固定画像の補助", () => {
    const url = "data:image/png;base64,iVBORw0KGgo=";

    it("XML を作り、文書に追加できる", () => {
        const xml = createStaticImageXml({ dataUrl: url, naturalWidth: 640, naturalHeight: 480 });
        expect(xml).toBe(
            `<image lcdParts="static" href="${url}" x="0" y="0" width="640" height="480" preserveAspectRatio="none" data-keep-ratio="true" data-natural-width="640" data-natural-height="480" />`,
        );
        const doc = SvgDocument.createNew();
        const r = doc.insertXml(xml, { parentId: doc.rootId });
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        const el = doc.getElement(r.ids[0])!;
        expect(classify(el)).toBe("image");
        expect(getNaturalSize(el)).toEqual({ width: 640, height: 480 });
        // 大きさを変えてから元に戻す
        doc.setAttributes(r.ids[0], { width: "100", height: "50" });
        doc.setAttributes(r.ids[0], naturalSizeAttrs(el)!);
        expect(el.getAttribute("width")).toBe("640");
    });

    it("縦横比の補助と大きさの見積もり", () => {
        expect(fitRatio({ x: 0, y: 0, width: 200, height: 1 }, 4 / 3, "width")).toEqual({ x: 0, y: 0, width: 200, height: 150 });
        expect(fitRatio({ x: 0, y: 0, width: 1, height: 300 }, 4 / 3, "height")).toEqual({ x: 0, y: 0, width: 400, height: 300 });
        expect(estimateDataUrlBytes("data:text/plain;base64,QUJD")).toBe(3);
    });
});

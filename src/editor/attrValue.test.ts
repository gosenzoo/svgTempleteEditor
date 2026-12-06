// 入力欄の値の扱いの試験
import { describe, expect, it } from "vitest";
import { getAttrDef, getAttrDefs, type AttrDef } from "@/src/schema";
import { SvgDocument } from "@/src/model";
import {
    applyPickedColor,
    booleanAttrValue,
    buildFieldState,
    colorToHex,
    formatBytes,
    getElementContext,
    groupFields,
    isChecked,
    isFieldVisible,
    isValidAttrName,
    keepRatioAttrs,
    listOtherAttrs,
    placeholderOf,
    textInputToAttr,
} from "./attrValue";

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080">
  <g lcdParts="arrange" arrange-axis="x"><rect lcdParts="arrangeArea" x="0" y="0" width="100" height="10"/>
    <rect id="tb" lcdParts="textBox" lcdText="a" x="0" y="0" width="10" height="10" lcd-holAlign="center" data-textHeightRatio="1" foo="bar" fill="red"/>
  </g>
  <rect id="tb2" lcdParts="textBox" lcdText="b" x="0" y="0" width="10" height="10" axis="vertical" lcd-holAlign="center"/>
</svg>`;

function open() {
    const r = SvgDocument.parse(SVG);
    if (!r.ok) throw new Error(r.message);
    const doc = r.doc;
    const byIdAttr = (v: string) => doc.idOf(doc.root.querySelector(`#${v}`)!);
    return { doc, tb: byIdAttr("tb"), tb2: byIdAttr("tb2") };
}

describe("要素の文脈", () => {
    it("親と祖先の種類を近い順に返す", () => {
        const { doc, tb } = open();
        const ec = getElementContext(doc, tb)!;
        expect(ec.kind).toBe("textBox");
        expect(ec.ctx).toEqual({ tagName: "rect", parentKind: "arrange", ancestorKinds: ["arrange", "root"] });
        expect(getElementContext(doc, doc.rootId)!.ctx.parentKind).toBeNull();
    });
    it("文脈で効く・効かないが変わる（lcd-holAlign は arrange の子でだけ有効）", () => {
        const { doc, tb, tb2 } = open();
        const inArrange = getElementContext(doc, tb)!;
        const top = getElementContext(doc, tb2)!;
        expect(getAttrDef(inArrange.kind, "lcd-holAlign", inArrange.ctx)?.status).toBe("active");
        expect(getAttrDef(top.kind, "lcd-holAlign", top.ctx)?.status).toBe("dead");
    });
});

describe("欄の状態", () => {
    it("初期値のまま・必須・条件付きの必須", () => {
        const { doc, tb2 } = open();
        const ec = getElementContext(doc, tb2)!;
        const read = (n: string) => doc.getAttribute(tb2, n);
        const defs = getAttrDefs(ec.kind, ec.ctx);
        const fields = defs.map((d) => buildFieldState(d, read));
        const spacing = fields.find((f) => f.def.name === "spacing")!;
        // 縦書き（axis="vertical"）のときだけ spacing が必須
        expect(spacing.required).toBe(true);
        expect(spacing.missingRequired).toBe(true);
        const x = fields.find((f) => f.def.name === "x")!;
        expect(x.value).toBe("0");
        const lcdFlex = fields.find((f) => f.def.name === "lcd-flex")!;
        expect(lcdFlex.isDefault).toBe(true);
        expect(lcdFlex.effective).toBe("true");
        // 効かない属性は値があるときだけ出す
        const hol = fields.find((f) => f.def.name === "lcd-holAlign")!;
        expect(hol.dead).toBe(true);
        expect(isFieldVisible(hol)).toBe(true);
        expect(fields.filter((f) => f.dead && f.value === null).every((f) => !isFieldVisible(f))).toBe(true);
        // 分類の順にまとまる
        const groups = groupFields(fields);
        expect(groups[0].category).toBe("geometry");
        expect(groups.every((g) => g.fields.length > 0)).toBe(true);
    });
    it("真偽: 初期値が true のものは外すと \"false\"、戻すと削除", () => {
        const defTrue = { default: "true" } as Pick<AttrDef, "default">;
        const defNull = { default: null } as Pick<AttrDef, "default">;
        expect(booleanAttrValue(false, defTrue)).toBe("false");
        expect(booleanAttrValue(true, defTrue)).toBeNull();
        expect(booleanAttrValue(true, defNull)).toBe("true");
        expect(booleanAttrValue(false, defNull)).toBeNull();
        expect(isChecked({ value: null, def: { default: "true" } as AttrDef })).toBe(true);
        expect(isChecked({ value: "false", def: { default: "true" } as AttrDef })).toBe(false);
        expect(isChecked({ value: "yes", def: { default: null } as AttrDef })).toBe(false);
    });
    it("文字の入力: 空なら削除、複数行は空白を保つ", () => {
        expect(textInputToAttr({ type: { kind: "number" } }, "  12 ")).toBe("12");
        expect(textInputToAttr({ type: { kind: "number" } }, "   ")).toBeNull();
        expect(textInputToAttr({ type: { kind: "text", multiline: true } }, " a\n b ")).toBe(" a\n b ");
        expect(placeholderOf({ default: "0", defaultNote: undefined })).toBe("初期値: 0");
        expect(placeholderOf({ default: null, defaultNote: "要素の y" })).toBe("初期値: 要素の y");
        expect(placeholderOf({ default: null })).toBe("");
    });
});

describe("その他の属性", () => {
    it("定義表にない属性を分類する", () => {
        const { doc, tb } = open();
        const ec = getElementContext(doc, tb)!;
        const shown = new Set(getAttrDefs(ec.kind, ec.ctx).map((d) => d.name));
        const others = listOtherAttrs(doc.getAttributes(tb), shown, ec.kind, ec.ctx);
        expect(others.map((o) => [o.name, o.cls])).toEqual([
            ["id", "standard"],
            ["data-textHeightRatio", "dead"],
            ["foo", "unknown"],
        ].filter(([n]) => !shown.has(n)));
        expect(others.find((o) => o.name === "data-textHeightRatio")?.note).toContain("効かない");
    });
    it("属性名の検査", () => {
        expect(isValidAttrName("data-a")).toBe(true);
        expect(isValidAttrName("xlink:href")).toBe(true);
        expect(isValidAttrName("1a")).toBe(false);
        expect(isValidAttrName("a b")).toBe(false);
    });
});

describe("色", () => {
    it("色の値を #rrggbb にする", () => {
        expect(colorToHex("#abc")).toBe("#aabbcc");
        expect(colorToHex("#99999950")).toBe("#999999");
        expect(colorToHex("rgb(255, 0, 16)")).toBe("#ff0010");
        expect(colorToHex("rgba(1,2,3,0.5)")).toBe("#010203");
        expect(colorToHex("whole.lineColor")).toBeNull();
        expect(colorToHex("url(#g)")).toBeNull();
    });
    it("選んだ色を元の書き方に合わせる", () => {
        expect(applyPickedColor("#99999950", "#ff0000")).toBe("#ff000050");
        expect(applyPickedColor("rgb(1, 2, 3)", "#ff0000")).toBe("rgb(255, 0, 0)");
        expect(applyPickedColor("rgba(1, 2, 3, 0.4)", "#00ff00")).toBe("rgba(0, 255, 0, 0.4)");
        expect(applyPickedColor(null, "#00ff00")).toBe("#00ff00");
    });
});

describe("固定画像", () => {
    it("縦横比を保つ", () => {
        const f = (n: number) => String(Math.round(n * 1000) / 1000);
        expect(keepRatioAttrs("width", "100", 2, f)).toEqual({ width: "100", height: "50" });
        expect(keepRatioAttrs("height", "30", 2, f)).toEqual({ width: "60", height: "30" });
        // 数値でない・比率が無いときは変えた方だけ
        expect(keepRatioAttrs("width", "abc", 2, f)).toEqual({ width: "abc" });
        expect(keepRatioAttrs("width", "10", null, f)).toEqual({ width: "10" });
    });
    it("大きさの表示", () => {
        expect(formatBytes(500)).toBe("500 B");
        expect(formatBytes(2048)).toBe("2.0 KB");
        expect(formatBytes(3 * 1024 * 1024)).toBe("3.00 MB");
    });
});

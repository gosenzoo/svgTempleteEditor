// SVG 文字列の解析の単体試験
import { describe, expect, it } from "vitest";
import { parseSvgText } from "./svgText";

describe("parseSvgText", () => {
    it("正しい SVG はルート要素を返す", () => {
        const r = parseSvgText('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect/></svg>');
        expect(r.ok).toBe(true);
        if (r.ok) {
            expect(r.svg.localName).toBe("svg");
            expect(r.svg.getAttribute("viewBox")).toBe("0 0 10 10");
        }
    });

    it("同じ文字列からは毎回別の要素ができる（load による書き換えが次に残らない）", () => {
        const text = '<svg xmlns="http://www.w3.org/2000/svg"><g id="a"/></svg>';
        const a = parseSvgText(text);
        const b = parseSvgText(text);
        expect(a.ok && b.ok).toBe(true);
        if (a.ok && b.ok) {
            a.svg.removeChild(a.svg.firstChild!);
            expect(b.svg.querySelector("#a")).not.toBeNull();
        }
    });

    it("空・壊れた XML・svg 以外のルートはエラー", () => {
        expect(parseSvgText("").ok).toBe(false);
        expect(parseSvgText("<svg><g></svg>").ok).toBe(false);
        expect(parseSvgText("<html/>").ok).toBe(false);
    });
});

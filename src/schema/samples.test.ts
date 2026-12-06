// 実テンプレート（public/samples/**.svg）の全属性が定義表で分類できることの試験
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { LCD_PARTS_TO_KIND, LCD_PARTS_TYPOS, classifyAttr, getPlacement } from "./index";
import { walkSvg } from "./testHelpers";

const SAMPLES = join(import.meta.dirname, "..", "..", "public", "samples");

/** public/samples の下の .svg をすべて集める */
function listSvg(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) return listSvg(p);
        return name.endsWith(".svg") ? [p] : [];
    });
}

const files = listSvg(SAMPLES);

describe("実テンプレートの属性の分類", () => {
    it("サンプルが16件ある（tokyu / JR_central × ヘッダー1 + ボディ7）", () => {
        expect(files.length).toBe(16);
    });

    it.each(files.map((f) => [relative(SAMPLES, f), f]))("%s の全属性が「定義あり / 効かない / 標準SVG」のどれかに分類できる", (_name, file) => {
        const doc = new DOMParser().parseFromString(readFileSync(file, "utf8"), "image/svg+xml");
        expect(doc.getElementsByTagName("parsererror").length).toBe(0);
        const unknown: string[] = [];
        for (const w of walkSvg(doc.documentElement)) {
            const ctx = { tagName: w.el.localName, parentKind: w.parentKind, ancestorKinds: w.ancestorKinds };
            for (const a of Array.from(w.el.attributes)) {
                const c = classifyAttr(w.kind, a.name, ctx);
                if (c.class === "unknown") unknown.push(`${w.kind}<${w.el.localName}> 親=${w.parentKind} ${a.name}="${a.value.slice(0, 40)}"`);
            }
        }
        expect(unknown).toEqual([]);
    });

    it("lcdParts の値はすべて既知の種類（表記ゆれなし）", () => {
        for (const file of files) {
            const doc = new DOMParser().parseFromString(readFileSync(file, "utf8"), "image/svg+xml");
            for (const el of Array.from(doc.querySelectorAll("[lcdParts]"))) {
                const v = el.getAttribute("lcdParts")!;
                expect(LCD_PARTS_TO_KIND[v], `${relative(SAMPLES, file)}: ${v}`).toBeDefined();
                expect(LCD_PARTS_TYPOS[v]).toBeUndefined();
            }
        }
    });

    it("置き場所の規則で「置けない（no）」と判定される要素がない", () => {
        for (const file of files) {
            const doc = new DOMParser().parseFromString(readFileSync(file, "utf8"), "image/svg+xml");
            for (const w of walkSvg(doc.documentElement)) {
                if (w.parentKind === null) continue;
                expect(getPlacement(w.parentKind, w.kind).level, `${relative(SAMPLES, file)}: ${w.parentKind} > ${w.kind}`).not.toBe("no");
            }
        }
    });

    it("既知の効かない属性（survey D §2.4）が効かないと分類される", () => {
        const found = new Map<string, string>();
        for (const file of files) {
            const doc = new DOMParser().parseFromString(readFileSync(file, "utf8"), "image/svg+xml");
            for (const w of walkSvg(doc.documentElement)) {
                const ctx = { tagName: w.el.localName, parentKind: w.parentKind, ancestorKinds: w.ancestorKinds };
                for (const a of Array.from(w.el.attributes)) {
                    const c = classifyAttr(w.kind, a.name, ctx);
                    if (c.class === "dead") found.set(`${w.kind}.${a.name}`, c.def.deadReason ?? "");
                }
            }
        }
        expect(found.get("group.argDirection")).toBe("unread");
        expect(found.get("static.data-basePoint")).toBe("unread");
        expect(found.get("textBox.data-textHeightRatio")).toBe("typo");
        expect(found.get("inner.keyTime")).toBe("typo");
        expect(found.get("arrange.visibility")).toBe("notOutput");
        expect(found.get("textBox.base")).toBe("noEffect");
    });
});

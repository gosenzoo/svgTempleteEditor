// JSON 属性のキーごとの欄の値の扱いの試験
import { describe, expect, it } from "vitest";
import { getGenfuncDef, getStyleKeyDefs, type JsonKeyDef } from "@/src/schema";
import { describeJsonType, extraKeys, formatJsonForEditing, formatJsonInput, isJsonRef, parseJsonInput, updateNestedObject } from "./jsonValue";

describe("欄の文字 ⇔ JSON の値", () => {
    it("数値", () => {
        expect(parseJsonInput({ kind: "number" }, "12.5")).toEqual({ ok: true, value: 12.5 });
        expect(parseJsonInput({ kind: "number" }, "")).toEqual({ ok: true, value: undefined });
        expect(parseJsonInput({ kind: "number" }, "abc").ok).toBe(false);
        expect(parseJsonInput({ kind: "number", integer: true }, "1.5").ok).toBe(false);
        // 値全体が #{変数} なら文字列のまま（型を保って渡される）
        expect(parseJsonInput({ kind: "number" }, "#{whole.carNum}")).toEqual({ ok: true, value: "#{whole.carNum}" });
        expect(isJsonRef("#{a.b}")).toBe(true);
        expect(isJsonRef("x#{a}")).toBe(false);
    });
    it("真偽・色・文字列", () => {
        expect(parseJsonInput({ kind: "boolean" }, "true")).toEqual({ ok: true, value: true });
        expect(parseJsonInput({ kind: "boolean" }, "x").ok).toBe(false);
        expect(parseJsonInput({ kind: "color", nullable: true }, "null")).toEqual({ ok: true, value: null });
        expect(parseJsonInput({ kind: "color" }, "#fff")).toEqual({ ok: true, value: "#fff" });
        expect(parseJsonInput({ kind: "string" }, " a b ")).toEqual({ ok: true, value: " a b " });
    });
    it("union（letterSpacing）: { で始まれば JSON、そうでなければ文字列", () => {
        const ls = getStyleKeyDefs().find((d) => d.key === "letterSpacing")!;
        expect(parseJsonInput(ls.type, "5px")).toEqual({ ok: true, value: "5px" });
        expect(parseJsonInput(ls.type, '{"2": "30px"}')).toEqual({ ok: true, value: { "2": "30px" } });
        expect(parseJsonInput(ls.type, "{bad").ok).toBe(false);
        expect(formatJsonInput(ls.type, { "2": "30px" })).toBe('{"2":"30px"}');
        expect(formatJsonInput(ls.type, "5px")).toBe("5px");
    });
    it("配列", () => {
        expect(parseJsonInput({ kind: "array", item: { kind: "string" }, nullable: true }, "null")).toEqual({ ok: true, value: null });
        expect(parseJsonInput({ kind: "array", item: { kind: "string" } }, '["a"]')).toEqual({ ok: true, value: ["a"] });
        expect(formatJsonInput({ kind: "number" }, undefined)).toBe("");
        expect(formatJsonInput({ kind: "number" }, 3)).toBe("3");
    });
});

describe("入れ子のオブジェクト", () => {
    it("merge: replace は全キーを埋めてから書く（platform の colors）", () => {
        const colors = getGenfuncDef("platform")!.params.find((p) => p.key === "colors")!;
        const r = updateNestedObject(colors, undefined, "topFill", "#123456")!;
        expect(r.topFill).toBe("#123456");
        if (colors.type.kind !== "object") throw new Error();
        // 初期値のあるキーはすべて書かれる
        for (const k of colors.type.keys) if (k.default !== undefined && k.key !== "topFill") expect(r[k.key]).toEqual(k.default);
        // 既にある値は保つ
        const r2 = updateNestedObject(colors, { frontFill: "#000" }, "topFill", "#111")!;
        expect(r2.frontFill).toBe("#000");
    });
    it("merge: oneLevel はそのキーだけ", () => {
        const def: JsonKeyDef = {
            key: "h",
            label: "h",
            type: { kind: "object", merge: "oneLevel", keys: [{ key: "a", label: "a", type: { kind: "number" }, default: 1, description: "", status: "active", source: [] }] },
            description: "",
            status: "active",
            source: [],
        };
        expect(updateNestedObject(def, undefined, "b", 2)).toEqual({ b: 2 });
        expect(updateNestedObject(def, { b: 2 }, "b", undefined)).toBeUndefined();
    });
    it("定義にないキー・JSON の表示", () => {
        expect(extraKeys({ fontFamily: "a", fontSize: "3px", textAnchor: "x" }, getStyleKeyDefs())).toEqual(["fontSize"]);
        expect(formatJsonForEditing({})).toBe("{}");
        expect(formatJsonForEditing({ a: 1 })).toBe('{\n  "a": 1\n}');
        expect(describeJsonType({ kind: "union", options: [{ kind: "string" }, { kind: "number" }] })).toBe("文字列 か 数値");
    });
});

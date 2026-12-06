// 式・テンプレート・パスの解析の単体試験（エンジンとの一致は engineParity.test.ts）
import { describe, expect, it } from "vitest";
import { analyzeExpr, evaluateExpr } from "./expr";
import { checkPathSyntax, makeResolveValue } from "./path";
import { analyzeIconTemplate, analyzeTemplate } from "./template";

const codes = (e: string, mode: "bool" | "num" = "bool") => analyzeExpr(e, mode).problems.map((p) => p.code);

describe("論理式の解析", () => {
    it.each([
        ["", "expr-empty"],
        ["a and", "expr-value-expected"],
        ["a == -1", "expr-negative"],
        ["a + 1 == 2", "expr-arith"],
        ["a == b == c", "expr-chained-compare"],
        ["a b", "expr-trailing"],
        ["a) or b", "expr-paren-extra"],
        ["(a or b", "expr-paren-missing"],
        ["a == 'x'", "expr-string-literal"],
        ["a = 1", "expr-single-eq"],
        ["a=1", "expr-single-eq"],
        ["a && b", "expr-js-op"],
        ["a AND b", "expr-keyword-case"],
        ["not a", "expr-keyword-case"],
        ["a and(b)", "expr-keyword-space"],
        ["a\tand b", "expr-bad-space"],
        ["a　and b", "expr-bad-space"],
        ["a ＝＝ b", "expr-bad-space"],
        ["!a == 1", "expr-not-precedence"],
    ])("「%s」で %s", (e, code) => {
        expect(codes(e)).toContain(code);
    });

    it.each([
        "a",
        "!a",
        "a and b",
        "(a == 1) or !(b != 2)",
        "$dispStation.name.length >= 3",
        "langId <= 1",
        "x[0] > 0 and y.length < 2",
        "true",
        "!(a == 1)",
    ])("「%s」は問題なし", (e) => {
        expect(analyzeExpr(e, "bool").problems).toEqual([]);
    });

    it("同じ所の誤りを二重に報告しない（負の数と読まれない残り）", () => {
        expect(codes("a == -1")).toEqual(["expr-negative"]);
    });

    it("変数の一覧と、エンジンが読まない部分", () => {
        const r = analyzeExpr("a.b and $c[0] + d", "bool");
        expect(r.refs.map((x) => [x.path, x.ignored])).toEqual([
            ["a.b", false],
            ["$c[0]", false],
            ["d", true],
        ]);
        expect(r.consumed).toBe(3);
        expect(r.problems[0]).toMatchObject({ code: "expr-arith", start: 14, end: 15 });
    });

    it("誤りがあってもエンジンと同じく読める所までで評価する", () => {
        const resolve = makeResolveValue({ a: 1, d: 0 }, {});
        expect(evaluateExpr("a + d", "bool", resolve).value).toBe(true);
        expect(evaluateExpr("(a == 1", "bool", resolve).value).toBe(true);
        expect(evaluateExpr("", "bool", resolve).value).toBe(false);
    });
});

describe("数式の解析", () => {
    it.each([
        ["a == 1", "expr-compare-in-num"],
        ["a and b", "expr-compare-in-num"],
        ["a *", "expr-value-expected"],
        ["2 2", "expr-trailing"],
        ["(2", "expr-paren-missing"],
        ["2)", "expr-paren-extra"],
        ["", "expr-empty"],
    ])("「%s」で %s", (e, code) => {
        expect(codes(e, "num")).toContain(code);
    });
    it.each(["a * 2 - 1", "-1", "(a + b) / 2", "$x.length - (y * 2)"])("「%s」は問題なし", (e) => {
        expect(analyzeExpr(e, "num").problems).toEqual([]);
    });
    it("負の数は数式では書ける・0 除算は NaN", () => {
        expect(evaluateExpr("-3 - -2", "num").value).toBe(-1);
        expect(evaluateExpr("1 / 0", "num").value).toBeNaN();
    });
});

describe("テンプレート", () => {
    it("参照・閉じ忘れ・空・囲まない $", () => {
        const t = analyzeTemplate("次は#{ whole.name }駅 #{$a.b} #{x #{} $c");
        expect(t.refs.map((r) => [r.path, r.isArg])).toEqual([
            ["whole.name", false],
            ["$a.b", true],
            ["x #{", false],
        ]);
        expect(analyzeTemplate("#{abc").problems.map((p) => p.code)).toEqual(["template-unclosed"]);
        expect(analyzeTemplate("a#{}b").problems.map((p) => p.code)).toEqual(["template-empty-ref"]);
        expect(analyzeTemplate("$stations.name").problems.map((p) => p.code)).toEqual(["template-bare-arg"]);
        expect(analyzeTemplate("#{a}と#{$b}").problems).toEqual([]);
    });
    it("文中アイコン: 文字だけで決まるキーと「:」の数", () => {
        const s = analyzeIconTemplate(":M:京浜東北線:#{x}:");
        expect(s.literalColons).toBe(4);
        expect(s.keys.map((k) => k.key)).toEqual(["M"]);
        expect(analyzeIconTemplate("12:30").literalColons).toBe(1);
    });
});

describe("パスの書き方", () => {
    it.each(["a", "a.b", "a[0].b", "$x.y[2]", "a.length", "日本語.名前"])("「%s」は正しい", (p) => {
        expect(checkPathSyntax(p)).toBeNull();
    });
    it.each(["a..b", "a[0", "a[b]", "a b", "$"])("「%s」は崩れている", (p) => {
        expect(checkPathSyntax(p)).not.toBeNull();
    });
});

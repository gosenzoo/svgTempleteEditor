// エンジンとの突き合わせの試験。
// public/engine の ExprParser.js・LcdPartsObj.js・GenerateObj.js を試験の中でだけ vm で読み込み、
// 同じ入力に対する結果が src/validate の書き写しと一致することを確かめる（実行時にはエンジンを呼ばない）。
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";
import { describe, expect, it } from "vitest";
import { evaluateExpr, tokenize } from "./expr";
import { drawerResolveValue, expandKeys, makeResolveValue, resolveArgToken, resolveDrawParam } from "./path";
import { expandTemplate, splitIconText } from "./template";
import { expandGenfuncParams, OMIT } from "./values";

const ROOT = join(import.meta.dirname, "..", "..");
const ENGINE = join(ROOT, "public", "engine");

/** エンジンのクラスを vm の中で読み込む */
function loadEngine() {
    const ctx = vm.createContext({ console });
    const files = ["utility/ExprParser.js", "objects/LcdPartsObj.js", "objects/GenerateObj.js"];
    const code = files.map((f) => readFileSync(join(ENGINE, f), "utf8")).join("\n");
    vm.runInContext(`${code}\nthis.ExprParser = ExprParser; this.LcdPartsObj = LcdPartsObj; this.GenerateObj = GenerateObj;`, ctx);
    return ctx as unknown as {
        ExprParser: new () => {
            tokenize(e: string): { type: string; value?: unknown }[];
            eval(e: string, r: (t: string) => unknown): boolean;
            evalNumber(e: string, r: (t: string) => unknown): number;
        };
        LcdPartsObj: {
            _expandKeys(t: string): string[];
            resolveDrawParam(t: string, d: unknown): unknown;
            resolveArgToken(t: string, a: unknown): unknown;
            resolveTemplate(t: string, d: unknown, a: unknown): string;
            makeResolveValue(d: unknown, a: unknown): (t: string) => unknown;
        };
        GenerateObj: { expandParams(v: unknown, d: unknown): unknown; OMIT: unknown };
    };
}

/** Drawer._resolveValue（Drawer.js は DOM に依存するので、メソッドの本文だけを取り出して評価する） */
function loadDrawerResolve(): (dp: unknown) => (t: string) => unknown {
    const src = readFileSync(join(ENGINE, "main", "Drawer.js"), "utf8");
    const start = src.indexOf("_resolveValue(token) {");
    expect(start).toBeGreaterThan(0);
    // 対応する閉じ括弧まで
    let depth = 0;
    let end = -1;
    for (let i = src.indexOf("{", start); i < src.length; i++) {
        if (src[i] === "{") depth++;
        else if (src[i] === "}" && --depth === 0) {
            end = i;
            break;
        }
    }
    const body = src.slice(src.indexOf("{", start) + 1, end);
    const ctx = vm.createContext({});
    const fn = vm.runInContext(`(function(token) {${body}})`, ctx) as (this: { _drawParams: unknown }, t: string) => unknown;
    return (dp) => (t) => fn.call({ _drawParams: dp }, t);
}

const engine = loadEngine();
const parser = new engine.ExprParser();
const drawerResolve = loadDrawerResolve();

const drawParams = JSON.parse(readFileSync(join(ROOT, "public", "samples", "drawParams.json"), "utf8"));
// $引数 の試験値（サンプルの複製で使われるもの）
const args = {
    dispStation: drawParams.defaultLine.dispStationList[0],
    section: drawParams.defaultLine.sections[0],
    transfer: drawParams.transfers.transferList[0][0],
    transfers: drawParams.transfers.transferList[0],
    n: 3,
    s: "abc",
    z: 0,
    e: "",
    nu: null,
};
// 試験用に変数リストへ足す値（"a[0]" のような名前のキーなど、経路による違いを出すため）
const dp = { ...drawParams, "a[0]": 7, "$x": 1, num: "12", list: [1, 2, 3], zero: 0, empty: "", t: true, f: false };

/** サンプルの式（isDraw / visible / slotNum / slotPoint）をすべて集める */
function sampleExprs(): { bool: string[]; num: string[] } {
    const bool = new Set<string>();
    const num = new Set<string>();
    const walk = (dir: string) => {
        for (const name of readdirSync(dir)) {
            const p = join(dir, name);
            if (statSync(p).isDirectory()) walk(p);
            else if (name.endsWith(".svg")) {
                const doc = new DOMParser().parseFromString(readFileSync(p, "utf8"), "image/svg+xml");
                for (const el of Array.from(doc.getElementsByTagName("*"))) {
                    for (const a of ["isDraw", "visible"]) if (el.hasAttribute(a)) bool.add(el.getAttribute(a)!);
                    for (const a of ["slotNum", "slotPoint"]) if (el.hasAttribute(a)) num.add(el.getAttribute(a)!);
                }
            }
        }
    };
    walk(join(ROOT, "public", "samples"));
    return { bool: [...bool], num: [...num] };
}

// 手で作った境界の入力（構文の誤り・字句の境界）
const EDGE = [
    "",
    " ",
    "a",
    "!a",
    "!!a",
    "a and",
    "and a",
    "a or or b",
    "a and(b)",
    "a andb",
    "a or)",
    "(a",
    "((a) or b",
    "a)",
    "a) or b",
    "a == -1",
    "-1 == a",
    "a + 1 == 2",
    "a == b == c",
    "a = 1",
    "a=1",
    "a==1",
    "a!=1",
    "a!b",
    "a<=1",
    "a>=1",
    "a<1",
    "a>1",
    "1 < 2",
    "'x' == x",
    "\"x\" == x",
    "a && b",
    "a || b",
    "AND",
    "not a",
    "a\tand b",
    "0x10 == 16",
    "1e3 == 1000",
    "Infinity > 1",
    ".5 == 0.5",
    "true == 1",
    "false == 0",
    "true",
    "false",
    "null",
    "$n == 3",
    "$n > 2 and $s == abc",
    "$dispStation.name.length >= 3",
    "$dispStation.name[0]",
    "$nu",
    "$e",
    "$z",
    "$undefined.x",
    "list.length == 3",
    "list[0] == 1",
    "list.0 == 1",
    "a[0] == 7",
    "$x == 1",
    "num == 12",
    "num > 9",
    "empty == 0",
    "zero == empty",
    "t and !f",
    "langId <= 1",
    "!langId == 0",
    "(langId == 0) or (langId == 1)",
    "whole.direction == 1 and !isTerminal or runState == 2",
    "1 + 2 * 3",
    "(1 + 2) * 3",
    "-3 - -2",
    "--1",
    "10 / 0",
    "10 / 4",
    "a * ",
    "* 2",
    "2 2",
    "(2",
    "2)",
    "list.length * 2 - 1",
    "defaultLine.stationFrameNum * 2 - 1",
    "$n * $n",
    "$s * 2",
    "auto",
    "1 == 1 and",
    "or",
    "a or",
    "!(a == 1",
    "　a",
    "a ! b",
    "a == ",
    ") a",
    "a,b",
    "a..b",
    "a[0",
    "$dispStation..name",
];

/** NaN を区別して比べる */
function same(a: unknown, b: unknown) {
    if (typeof a === "number" && typeof b === "number" && isNaN(a) && isNaN(b)) return true;
    return Object.is(a, b);
}

/** 乱数（再現できるように種つき） */
function rng(seed: number) {
    let s = seed >>> 0;
    return () => {
        s = (s * 1664525 + 1013904223) >>> 0;
        return s / 2 ** 32;
    };
}

/** でたらめな式を作る（字句の部品を並べる） */
function randomExprs(count: number): string[] {
    const parts = [
        "a", "b", "$n", "$s", "$dispStation.name", "list.length", "list[1]", "langId", "whole.direction", "num", "empty",
        "0", "1", "2", "-", "+", "*", "/", "(", ")", "!", "==", "!=", "<", ">", "<=", ">=", "and", "or", "true", "false",
        " ", " ", " ", "=", "and(", "or)", "x!", "'q'",
    ];
    const r = rng(12345);
    const out: string[] = [];
    for (let i = 0; i < count; i++) {
        const n = 1 + Math.floor(r() * 9);
        let e = "";
        for (let j = 0; j < n; j++) {
            e += parts[Math.floor(r() * parts.length)];
            if (r() < 0.6) e += " ";
        }
        out.push(e);
    }
    return out;
}

describe("エンジンとの突き合わせ: 式", () => {
    const samples = sampleExprs();
    const all = [...samples.bool, ...samples.num, ...EDGE, ...randomExprs(3000)];
    const engineResolve = engine.LcdPartsObj.makeResolveValue(dp, args);
    const myResolve = makeResolveValue(dp, args);

    it("サンプルの式が集まっている", () => {
        expect(samples.bool.length).toBeGreaterThan(50);
        expect(samples.num.length).toBeGreaterThan(5);
    });

    it("字句解析がエンジンと同じ（種類と値）", () => {
        for (const e of all) {
            const mine = tokenize(e).map((t) => ({ type: t.type, value: t.value }));
            const theirs = parser.tokenize(e).map((t) => ({ type: t.type, value: t.value }));
            expect(mine, e).toEqual(theirs);
        }
    });

    it("論理式の評価がエンジンと同じ（makeResolveValue）", () => {
        for (const e of all) {
            expect(evaluateExpr(e, "bool", myResolve).value, e).toBe(parser.eval(e, engineResolve));
        }
    });

    it("論理式の評価がエンジンと同じ（arrange・slot の外の visible: Drawer._resolveValue）", () => {
        const theirs = drawerResolve(dp);
        const mine = drawerResolveValue(dp);
        for (const e of all) {
            expect(evaluateExpr(e, "bool", mine).value, e).toBe(parser.eval(e, theirs));
        }
    });

    it("数式の評価がエンジンと同じ", () => {
        for (const e of all) {
            const a = evaluateExpr(e, "num", myResolve).value;
            const b = parser.evalNumber(e, engineResolve);
            expect(same(a, b), `${e}: ${a} / ${b}`).toBe(true);
        }
    });

    it("エンジンが読んだ字句の数が、評価で解決した識別子の範囲と一致する（読まれない部分の識別子は解決されない）", () => {
        for (const e of all) {
            const seen: string[] = [];
            parser.eval(e, (t) => {
                seen.push(t);
                return engineResolve(t);
            });
            const r = evaluateExpr(e, "bool", myResolve);
            expect(r.refs.filter((x) => !x.ignored).map((x) => x.path), e).toEqual(seen);
        }
    });
});

describe("エンジンとの突き合わせ: 変数パス・テンプレート", () => {
    const paths = [
        "whole.nowStation.name",
        "defaultLine.sections[0].color1",
        "defaultLine.sections.0.color1",
        "defaultLine.dispStationList[1].name.length",
        "a[0]",
        "a..b",
        "list[",
        "list]1[",
        "transfers.transferList[0][1].name",
        "missing.x.y",
        "",
        "page.length",
        "$x",
    ];
    it("resolveDrawParam・_expandKeys が同じ", () => {
        for (const p of paths) {
            expect(expandKeys(p), p).toEqual(engine.LcdPartsObj._expandKeys(p));
            expect(resolveDrawParam(p, dp), p).toEqual(engine.LcdPartsObj.resolveDrawParam(p, dp));
        }
    });
    it("resolveArgToken が同じ", () => {
        for (const p of ["$dispStation.name", "$dispStation.name[0]", "$section", "$nu.x", "$n", "n", "$", "$transfers[1].name"]) {
            expect(resolveArgToken(p, args), p).toEqual(engine.LcdPartsObj.resolveArgToken(p, args));
        }
    });
    it("resolveTemplate が同じ", () => {
        const tpls = [
            "次は#{whole.nowStation.name}駅",
            "#{$dispStation.name}",
            "#{ $n }-#{ list }",
            "#{}",
            "#{ }",
            "#{abc",
            "#{a}#{b}}",
            "#{nu}#{$nu}#{t}#{zero}",
            "",
            "#{list[1]}#{$transfers}",
            "#{$transfer.lineIcon}#{$transfer.name}",
        ];
        for (const t of tpls) expect(expandTemplate(t, dp, args), t).toBe(engine.LcdPartsObj.resolveTemplate(t, dp, args));
    });
    it("GenerateObj.expandParams が同じ", () => {
        const values = [
            { cars: "#{list.length}", list: "#{list}", miss: "#{nope}", s: "x#{num}y", n: null, nested: { a: ["#{zero}", "#{nope}", 1] } },
            "#{whole}",
            ["#{nope}", "#{num}"],
        ];
        const norm = (v: unknown, omit: unknown): unknown => (v === omit ? "<OMIT>" : v);
        for (const v of values) {
            expect(norm(expandGenfuncParams(v, dp), OMIT)).toEqual(norm(engine.GenerateObj.expandParams(v, dp), engine.GenerateObj.OMIT));
        }
    });
    it("文中アイコンの分割が TextDrawer.createIconTextByArea の規則と同じ（奇数の「:」は描かない）", () => {
        expect(splitIconText(":M:京浜東北線")).toMatchObject({ mode: "icon", paired: true, iconKeys: ["M"] });
        expect(splitIconText("A:x:B:y:C").iconKeys).toEqual(["x", "y"]);
        expect(splitIconText("12:30")).toMatchObject({ mode: "icon", paired: false });
        expect(splitIconText("渋谷")).toMatchObject({ mode: "plain", paired: true });
    });
});

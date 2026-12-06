// 段階4b: 確認の接続（validation.ts）・警告の一覧の計算（issueView.ts）・候補の挿入（candidateInsert.ts）・
// 変数リストの書き換え（drawParamsEdit.ts）・ストアの追加分の試験
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EditorStore } from "./store";
import { createFieldAssistProvider, describeSamplePath, formatEvaluation, listFuncArgInfo, startValidation, toEditorIssue, ValidationRunner } from "./validation";
import { countByLevel, filterIssues, groupIssues, issueLocation, splitRange } from "./issueView";
import { applyCandidate, argNameForPath, filterCandidates, insertTextForPath, tokenAtCaret } from "./candidateInsert";
import { formatEditValue, formatJsonPath, getAtPath, isEditedAt, jsonChildren, parseEditValue, setAtPath } from "./drawParamsEdit";
import { analyzeDocument, type VariableCandidate } from "@/src/validate";
import type { EditorIssue } from "./issues";

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080">
  <defs/>
  <rect id="t" lcdParts="textBox" lcdText="次は#{whole.name}" isDraw="whole.flag" x="0" y="0" width="10" height="10"/>
  <g id="arr" lcdParts="arrange" arrange-axis="x"><rect lcdParts="arrangeArea" x="0" y="0" width="100" height="10"/>
    <rect id="c" lcdParts="textBox" lcd-arg="st:whole.list" lcdText="#{$st.name}" x="0" y="0" width="10" height="10"/>
  </g>
  <rect id="call" lcd-funcCall="f" x="0" y="0" width="10" height="10"/>
  <g lcd-funcDef="f"><rect lcdParts="funcArea" x="0" y="0" width="10" height="10"/>
    <rect id="inF" lcdParts="textBox" lcdText="#{$p.name}" isDraw="$q" x="0" y="0" width="10" height="10"/>
  </g>
</svg>`;

const DP = { whole: { name: "渋谷", flag: true, list: [{ name: "a" }, { name: "b" }] } };

function setup(withVars = true) {
    const store = new EditorStore();
    store.open(SVG, { fileName: "t.svg" });
    if (withVars) store.setDrawParams({ name: "dp.json", value: DP, source: "file" });
    const s = () => store.getState();
    const id = (v: string) => s().doc.idOf(s().doc.root.querySelector(`#${v}`)!);
    return { store, s, id };
}

afterEach(() => vi.useRealTimers());

describe("確認の接続（ValidationRunner）", () => {
    it("待ち時間の後に確認して store に入れる。入力が同じなら作り直さない", () => {
        vi.useFakeTimers();
        const { store, s } = setup();
        const runner = startValidation(store, { delayMs: 100 });
        expect(s().analysis).toBeNull();
        vi.advanceTimersByTime(100);
        const a1 = s().analysis;
        expect(a1).not.toBeNull();
        expect(s().fieldAssist).not.toBeNull();
        // 関数の呼び出しに引数が無い（func-arg-missing）
        expect(s().issues.some((i) => i.code === "func-arg-missing")).toBe(true);
        // 選択だけの変化では作り直さない
        store.select([s().doc.rootId]);
        vi.advanceTimersByTime(200);
        expect(s().analysis).toBe(a1);
        runner.stop();
    });

    it("文書・変数リストが変わると確認し直す。変数リストが無いと vars-not-loaded（info）", () => {
        vi.useFakeTimers();
        const { store, s, id } = setup();
        const runner = startValidation(store, { delayMs: 50 });
        vi.advanceTimersByTime(50);
        expect(s().issues.some((i) => i.code === "var-missing")).toBe(false);
        s().doc.setAttribute(id("t"), "lcdText", "#{whole.nothing}");
        vi.advanceTimersByTime(50);
        expect(s().issues.some((i) => i.code === "var-missing" && i.attr === "lcdText")).toBe(true);
        store.setDrawParams(null);
        vi.advanceTimersByTime(50);
        const info = s().issues.find((i) => i.code === "vars-not-loaded");
        expect(info?.level).toBe("info");
        expect(s().issues.some((i) => i.code === "var-missing")).toBe(false);
        runner.stop();
    });

    it("関数の引数の試験値を確認に渡す", () => {
        const { store, s } = setup();
        const runner = new ValidationRunner(store);
        runner.runNow();
        const funcs = listFuncArgInfo(s().analysis!);
        expect(funcs).toEqual([expect.objectContaining({ name: "f", args: ["p", "q"], registered: true })]);
        store.setFuncArgSample("f", "p", "whole.list[0]");
        expect(s().funcArgSamples).toEqual({ f: { p: "whole.list[0]" } });
        runner.runNow();
        // 試験値の束縛が入る
        const inF = s().doc.idOf(s().doc.root.querySelector("#inF")!);
        expect(s().analysis!.scopeOf(inF)!.args.some((b) => b.name === "p" && b.origin === "sample")).toBe(true);
        store.setFuncArgSample("f", "p", "");
        expect(s().funcArgSamples).toEqual({});
        expect(describeSamplePath("whole.list[0]", DP)).toEqual({ ok: true, text: expect.stringContaining("name") });
        expect(describeSamplePath("whole.zz", DP)?.ok).toBe(false);
        expect(describeSamplePath("whole", null)).toBeNull();
    });

    it("プリセットのキーを入れると lcd-numKey を確かめる", () => {
        const store = new EditorStore();
        store.open(`<svg xmlns="http://www.w3.org/2000/svg"><g lcdParts="numbering" lcd-numKey="N_zzz" x="0" y="0" width="10" height="10"/></svg>`, { fileName: "n.svg" });
        const runner = new ValidationRunner(store);
        runner.runNow();
        expect(store.getState().issues.some((i) => i.code === "ref-num-preset")).toBe(false);
        runner.setPresetKeys(["N_tokyu"]);
        runner.runNow();
        expect(store.getState().issues.some((i) => i.code === "ref-num-preset")).toBe(true);
    });
});

describe("入力欄の補助（createFieldAssistProvider）", () => {
    const make = (withVars = true) => {
        const ctx = setup(withVars);
        const opts = { drawParams: withVars ? DP : undefined };
        const analysis = analyzeDocument(ctx.s().doc, opts);
        return { ...ctx, assist: createFieldAssistProvider(() => analysis, opts) };
    };

    it("その場の評価（真偽・展開後の文字列・配列の件数）", () => {
        const { assist, id } = make();
        expect(assist({ elementId: id("t"), attr: "isDraw", value: "whole.flag" })?.evaluation).toEqual({ text: "真", level: "info" });
        expect(assist({ elementId: id("t"), attr: "lcdText", value: "次は#{whole.name}" })?.evaluation?.text).toBe('"次は渋谷"');
        expect(assist({ elementId: id("c"), attr: "lcd-arg", value: "st:whole.list" })?.evaluation?.text).toContain("配列 2件");
        // 文中アイコン
        const icon = assist({ elementId: id("t"), attr: "lcdText", value: "a:I_x:b" })?.evaluation;
        expect(icon?.iconLines?.[0].map((u) => u.type)).toEqual(["text", "icon", "text"]);
    });

    it("入力途中の値の確認（draft のときだけ issues を返す）", () => {
        const { assist, id } = make();
        const bad = assist({ elementId: id("t"), attr: "isDraw", value: "a ==", draft: true });
        expect(bad?.issues?.some((i) => i.level === "error" && i.range)).toBe(true);
        expect(assist({ elementId: id("t"), attr: "isDraw", value: "a ==" })?.issues).toBeUndefined();
        expect(assist({ elementId: id("t"), attr: "isDraw", value: "whole.flag", draft: true })?.issues).toEqual([]);
    });

    it("変数リストが無いと評価できない理由を返す", () => {
        const { assist, id } = make(false);
        const ev = assist({ elementId: id("t"), attr: "lcdText", value: "#{whole.name}" })?.evaluation;
        expect(ev?.level).toBe("unavailable");
        expect(ev?.text).toContain("変数リスト");
        // 変数を含まない式は評価できる
        expect(assist({ elementId: id("t"), attr: "isDraw", value: "1 == 1" })?.evaluation?.text).toBe("真");
    });

    it("候補: 書式に合わせる。isDraw は arrange の外では $引数 を出さない。中では出す", () => {
        const { assist, id } = make();
        const tpl = assist({ elementId: id("t"), attr: "lcdText", value: null })!.candidates!;
        expect(tpl.format).toBe("template");
        expect(tpl.list().find((c) => c.path === "whole.name")?.insertText).toBe("#{whole.name}");
        const inArr = assist({ elementId: id("c"), attr: "lcdText", value: null })!.candidates!.list();
        expect(inArr.some((c) => c.path === "$st.name" && c.insertText === "#{$st.name}")).toBe(true);
        const bool = assist({ elementId: id("t"), attr: "isDraw", value: null })!.candidates!;
        expect(bool.format).toBe("boolExpr");
        expect(bool.list().some((c) => c.isArg)).toBe(false);
        // 同じ組の候補は使い回す
        expect(bool.list()).toBe(bool.list());
        // 変数が使えない欄は候補なし
        expect(assist({ elementId: id("t"), attr: "x", value: "0" })?.candidates).toBeUndefined();
    });

    it("genfunc-params のキー: #{変数} の評価と候補（$引数 は出さない）", () => {
        const { assist, id } = make();
        const r = assist({ elementId: id("c"), attr: "genfunc-params.colors.topFill", value: "#{whole.name}" });
        expect(r?.evaluation?.text).toContain("渋谷");
        expect(r?.candidates?.format).toBe("jsonRef");
        expect(r?.candidates?.list().some((c) => c.isArg)).toBe(false);
        expect(assist({ elementId: id("c"), attr: "genfunc-params.x", value: "#{whole.zz}" })?.evaluation?.level).toBe("error");
        expect(assist({ elementId: id("c"), attr: "data-style.fontSize", value: "1" })).toBeNull();
    });
});

describe("結果の形の変換", () => {
    it("toEditorIssue は key・range・code を写す", () => {
        expect(toEditorIssue({ elementId: "e1", attr: "a", key: "k", level: "info", code: "attr-unknown", message: "m", range: [1, 2] })).toEqual({
            elementId: "e1",
            attr: "a",
            key: "k",
            level: "info",
            code: "attr-unknown",
            message: "m",
            range: [1, 2],
        });
    });
    it("formatEvaluation: 評価できない・NaN・評価しない属性", () => {
        expect(formatEvaluation({ available: false, kind: "text", display: "理由" })).toEqual({ text: "理由", level: "unavailable" });
        expect(formatEvaluation({ available: true, kind: "number", display: "NaN", value: NaN })?.level).toBe("error");
        expect(formatEvaluation({ available: false, kind: "none", display: "" })).toBeNull();
    });
});

describe("警告の一覧の計算（issueView）", () => {
    const issues: EditorIssue[] = [
        { elementId: "a", attr: "x", level: "warning", code: "var-missing", message: "変数 whole.a が無い" },
        { elementId: "b", level: "error", code: "place-invalid", message: "置けない" },
        { elementId: "a", attr: "genfunc-params", key: "colors.topFill", level: "warning", code: "var-missing", message: "変数 whole.b が無い" },
        { elementId: "r", level: "info", code: "vars-not-loaded", message: "変数リストが無い" },
    ];
    it("件数・絞り込み・まとめ", () => {
        expect(countByLevel(issues)).toEqual({ error: 1, warning: 2, info: 1 });
        expect(filterIssues(issues, { levels: new Set(["error", "warning"]) })).toHaveLength(3);
        expect(filterIssues(issues, { levels: new Set(["warning"]), text: "WHOLE.B" })).toHaveLength(1);
        expect(filterIssues(issues, { levels: new Set(["error", "warning", "info"]), elementId: "a" })).toHaveLength(2);
        expect(filterIssues(issues, { levels: new Set(["error"]), text: "ボタン", labelOf: () => "ボタン" })).toHaveLength(1);
        const g = groupIssues(issues);
        expect(g.map((x) => [x.level, x.code, x.items.length])).toEqual([
            ["error", "place-invalid", 1],
            ["warning", "var-missing", 2],
            ["info", "vars-not-loaded", 1],
        ]);
        expect(g[1].label).toContain("変数");
        expect(issueLocation(issues[2])).toBe("genfunc-params › colors.topFill");
        expect(issueLocation(issues[1])).toBe("");
    });
    it("値の中の位置を前後に分ける", () => {
        expect(splitRange("abcdefgh", [2, 4], 1)).toEqual({ before: "b", mark: "cd", after: "e", cutBefore: true, cutAfter: true });
        expect(splitRange("ab", [2, 2])?.mark).toBe(" ");
        expect(splitRange("ab", [5, 6])).toBeNull();
    });
});

describe("候補の挿入（candidateInsert）", () => {
    it("式: カーソルを含む語を置き換える", () => {
        expect(tokenAtCaret("a == who", 8, "boolExpr")).toEqual({ start: 5, end: 8, query: "who" });
        expect(applyCandidate("a == who and b", 8, 8, "boolExpr", "whole.flag")).toEqual({ text: "a == whole.flag and b", caret: 15 });
        expect(applyCandidate("(x)", 1, 2, "numExpr", "$n.length")).toEqual({ text: "($n.length)", caret: 10 });
    });
    it("テンプレート: #{ の中なら参照全体、外なら挿入", () => {
        expect(tokenAtCaret("次は#{who", 7, "template")).toEqual({ start: 2, end: 7, query: "who" });
        expect(applyCandidate("次は#{who}です", 6, 6, "template", "#{whole.name}")).toEqual({ text: "次は#{whole.name}です", caret: 15 });
        expect(applyCandidate("次は", 2, 2, "template", "#{whole.name}").text).toBe("次は#{whole.name}");
        // 閉じていない参照の後ろに別の参照があるとき
        expect(tokenAtCaret("#{a #{b}", 3, "template")).toEqual({ start: 0, end: 3, query: "a" });
    });
    it("lcd-arg: コロンの右側。コロンが無ければ名前を付ける", () => {
        expect(applyCandidate("st:who", 6, 6, "lcdArg", "whole.list").text).toBe("st:whole.list");
        expect(applyCandidate("", 0, 0, "lcdArg", "whole.stations").text).toBe("stations:whole.stations");
        expect(argNameForPath("$a.list[0].items")).toBe("items");
        expect(applyCandidate("old", 1, 1, "color", "whole.color").text).toBe("whole.color");
    });
    it("絞り込みの並び（先頭一致 → キーの先頭 → 含む）", () => {
        const c = (path: string): VariableCandidate => ({ path, insertText: path, type: "string", summary: "", isArg: false });
        const list = [c("a.nowStation"), c("station.name"), c("whole.station"), c("$st.x")];
        expect(filterCandidates(list, "sta").map((x) => x.path)).toEqual(["station.name", "whole.station", "a.nowStation"]);
        expect(filterCandidates(list, "#{st").map((x) => x.path)[0]).toBe("station.name");
        expect(filterCandidates(list, "$st").map((x) => x.path)).toEqual(["$st.x", "station.name", "whole.station"]);
        expect(filterCandidates(list, "", 2)).toHaveLength(2);
        expect(insertTextForPath("template", "a.b")).toBe("#{a.b}");
        expect(insertTextForPath("boolExpr", "a.b")).toBe("a.b");
    });
});

describe("変数リストの書き換え（drawParamsEdit）とストア", () => {
    it("パス・値の取得・書き換え（元の値を変えない）", () => {
        expect(formatJsonPath(["whole", "list", 0, "name"])).toBe("whole.list[0].name");
        expect(getAtPath(DP, ["whole", "list", 1, "name"])).toBe("b");
        const next = setAtPath(DP, ["whole", "list", 1, "name"], "z") as typeof DP;
        expect(next.whole.list[1].name).toBe("z");
        expect(DP.whole.list[1].name).toBe("b");
        expect(next.whole.list[0]).toBe(DP.whole.list[0]);
        expect(isEditedAt(DP, next, ["whole", "list", 1, "name"])).toBe(true);
        expect(isEditedAt(DP, next, ["whole", "name"])).toBe(false);
        const ch = jsonChildren(DP.whole);
        expect(ch.items.map((x) => [x.key, x.kind, x.expandable])).toEqual([
            ["name", "string", false],
            ["flag", "boolean", false],
            ["list", "array", true],
        ]);
        expect(jsonChildren([1, 2, 3], 2)).toMatchObject({ total: 3, items: [{ key: 0 }, { key: 1 }] });
    });
    it("書き換えの入力の読み方", () => {
        expect(parseEditValue("12", "x")).toBe("12");
        expect(parseEditValue('"a"', "x")).toBe("a");
        expect(parseEditValue("12", 1)).toBe(12);
        expect(parseEditValue("false", true)).toBe(false);
        expect(parseEditValue("abc", 1)).toBe("abc");
        expect(formatEditValue("a")).toBe("a");
        expect(formatEditValue(null)).toBe("null");
    });
    it("ストア: 一時的な書き換えと元に戻す。一時保存には元の値", () => {
        const { store, s } = setup();
        store.editDrawParams(setAtPath(DP, ["whole", "name"], "品川") as Record<string, unknown>);
        expect((s().drawParams!.value as typeof DP).whole.name).toBe("品川");
        expect(s().drawParams!.original).toBe(DP);
        store.editDrawParams(setAtPath(s().drawParams!.value, ["whole", "flag"], false) as Record<string, unknown>);
        expect(s().drawParams!.original).toBe(DP);
        expect(store.makeAutosaveRecord().drawParams?.value).toBe(DP);
        store.revertDrawParams();
        expect(s().drawParams!.value).toBe(DP);
        expect(s().drawParams!.original).toBeUndefined();
    });
    it("ストア: focusOn にキーと位置を渡せる。開き直すと試験値と解析結果は消える", () => {
        const { store, s, id } = setup();
        store.focusOn(id("t"), "isDraw", { range: [1, 3] });
        expect(s().focus).toMatchObject({ elementId: id("t"), attr: "isDraw", range: [1, 3] });
        store.setFuncArgSample("f", "p", "whole");
        new ValidationRunner(store).runNow();
        expect(s().analysis).not.toBeNull();
        store.open(SVG, { fileName: "t2.svg" });
        expect(s().analysis).toBeNull();
        expect(s().funcArgSamples).toEqual({});
    });
});

describe("サンプル（doorAnim.svg）", () => {
    it("error は url(#backGradient の閉じ括弧なしの1件", () => {
        const store = new EditorStore();
        const text = readFileSync(join(process.cwd(), "public/samples/tokyu/body/doorAnim.svg"), "utf8");
        store.open(text, { fileName: "doorAnim.svg" });
        store.setDrawParams({ name: "drawParams.json", value: JSON.parse(readFileSync(join(process.cwd(), "public/samples/drawParams.json"), "utf8")), source: "sample" });
        new ValidationRunner(store).runNow();
        const errors = store.getState().issues.filter((i) => i.level === "error");
        expect(errors).toHaveLength(1);
        expect(errors[0]).toMatchObject({ code: "ref-url-syntax", attr: "fill" });
    });
});

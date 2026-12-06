// 文書全体の確認（validateDocument）・属性単位の確認・その場の評価・変数の候補の単体試験。
// spec.md §8.2 の各項目について「無効な入力で出る」「有効な入力で出ない」の両方を確かめる。
import { describe, expect, it } from "vitest";
import { SvgDocument } from "../model/document";
import {
    ISSUE_CODES,
    analyzeDocument,
    evaluateAttr,
    getElementScope,
    listVariableCandidates,
    validateAttr,
    validateDocument,
    type Issue,
    type IssueCode,
    type ValidateOptions,
} from "./index";

/** 試験用の変数リスト */
const vars = {
    langId: 0,
    flag: true,
    count: 3,
    name: "渋谷",
    numStr: "12",
    text: "abc",
    colorVar: "#ff0000",
    colorList: ["#ff0000", "#00ff00"],
    notColor: 5,
    list: [{ name: "a", color: "#111111", items: [1, 2] }, { name: "b", color: "#222222", items: [] }],
    empty: [],
    obj: { x: 1 },
    withColon: "a:b",
    icons: ":M:京浜東北線",
    red: undefined as unknown,
};
const iconList = { M: "data:image/png;base64,AA==" };
const presetKeys = ["N_tokyu"];
const FULL: ValidateOptions = { drawParams: vars, iconList, presetKeys };

/** SVG を組み立てる */
const svg = (body: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080">\n${body}\n</svg>`;

/** 文書を読む */
function load(body: string): SvgDocument {
    const r = SvgDocument.parse(svg(body));
    if (!r.ok) throw new Error(r.message);
    return r.doc;
}

/** 確かめてコードの一覧を返す（vars-not-loaded は除く） */
function codesOf(body: string, opts: ValidateOptions = FULL): IssueCode[] {
    return run(body, opts).map((i) => i.code);
}
function run(body: string, opts: ValidateOptions = FULL): Issue[] {
    return validateDocument(load(body), opts).filter((i) => i.code !== "vars-not-loaded");
}

// よく使う部品
const AREA = (k: string) => `<rect lcdParts="${k}" x="0" y="0" width="100" height="100" />`;
const TB = (attrs: string) => `<rect lcdParts="textBox" x="0" y="0" width="100" height="20" ${attrs} />`;
const inArrange = (inner: string, attrs = "") => `<g lcdParts="arrange" ${attrs}>${AREA("arrangeArea")}${inner}</g>`;

/** 無効な入力でコードが出て、有効な入力で出ないことを確かめる */
function both(code: IssueCode, bad: string, good: string, opts: ValidateOptions = FULL) {
    it(`${code}: 無効な入力で出る`, () => {
        expect(codesOf(bad, opts)).toContain(code);
    });
    it(`${code}: 有効な入力で出ない`, () => {
        expect(codesOf(good, opts)).not.toContain(code);
    });
}

describe("全体", () => {
    it("変数リストが無いと vars-not-loaded を1件返し、変数の有無は確かめない", () => {
        const issues = validateDocument(load(TB('lcdText="#{nope}" isDraw="nope2"')));
        expect(issues.filter((i) => i.code === "vars-not-loaded")).toHaveLength(1);
        expect(issues.map((i) => i.code)).not.toContain("var-missing");
    });
    it("変数リストがあれば vars-not-loaded は出ない", () => {
        expect(validateDocument(load(""), FULL).map((i) => i.code)).not.toContain("vars-not-loaded");
    });
    it("確認結果の形（要素の ID・属性・重さ・範囲）", () => {
        const doc = load(TB('id="t" isDraw="a +"'));
        const issue = validateDocument(doc, FULL).find((i) => i.code === "expr-arith")!;
        const el = doc.root.querySelector("#t")!;
        expect(issue).toMatchObject({ elementId: doc.idOf(el), attr: "isDraw", level: "error", range: [2, 3] });
        expect(typeof issue.message).toBe("string");
    });
    it("すべてのコードに重さと対象がある", () => {
        for (const info of Object.values(ISSUE_CODES)) {
            expect(["error", "warning", "info"]).toContain(info.level);
            expect(info.target).toBeTruthy();
        }
    });
});

describe("論理式", () => {
    both("expr-empty", TB('isDraw=""'), TB('isDraw="flag"'));
    both("expr-arith", TB('isDraw="count + 1 == 4"'), TB('isDraw="count == 3"'));
    both("expr-negative", TB('isDraw="count == -1"'), TB('isDraw="count &lt; 0"'));
    both("expr-string-literal", TB(`isDraw="name == '渋谷'"`), TB('isDraw="name == text"'));
    both("expr-paren-missing", TB('visible="(langId == 0"'), TB('visible="(langId == 0)"'));
    both("expr-bad-space", TB('isDraw="flag&#9;and flag"'), TB('isDraw="flag and flag"'));
    both("expr-not-precedence", TB('isDraw="!count == 3"'), TB('isDraw="!(count == 3)"'));
    it("構文の誤りは error、範囲つき", () => {
        const i = run(TB('isDraw="flag flag"')).find((x) => x.code === "expr-trailing")!;
        expect(i.level).toBe("error");
        expect(i.range).toEqual([5, 9]);
    });
    both(
        "expr-visible-bracket",
        TB('visible="list[0].name == count"'),
        inArrange(TB('visible="list[0].name == count"')),
    );
    it("arrange・slot の外でも isDraw はブラケット記法を解決できる", () => {
        expect(codesOf(TB('isDraw="list[0].name"'))).toEqual([]);
    });
    it("arrange 自身の visible は arrange の外として扱う", () => {
        expect(codesOf(inArrange("", 'visible="list[0].name"'))).toContain("expr-visible-bracket");
    });
});

describe("数式", () => {
    const slot = (inner: string, attrs = 'slotNum="3"') => `<g lcdParts="slot" ${attrs}>${AREA("slotArea")}${inner}</g>`;
    both("expr-compare-in-num", slot(TB('slotPoint="count == 1"')), slot(TB('slotPoint="count - 1"')));
    both("num-nan", slot(TB('slotPoint="text * 2"')), slot(TB('slotPoint="numStr - 10"')));
    both("num-slot-range", slot(TB('slotPoint="count + 2"')), slot(TB('slotPoint="count - 1"')));
    both("num-slot-range", slot(TB('slotPoint="0"'), 'slotNum="count - 3"'), slot(TB('slotPoint="0"'), 'slotNum="count"'));
    it("slotPoint の auto は確かめない", () => {
        expect(codesOf(slot(TB('slotPoint="auto"')))).toEqual([]);
    });
});

describe("変数", () => {
    both("var-missing", TB('isDraw="nope.x"'), TB('isDraw="obj.x"'));
    it("var-missing は warning で、どこまであるかを言う", () => {
        const i = run(TB('isDraw="obj.y"')).find((x) => x.code === "var-missing")!;
        expect(i.level).toBe("warning");
        expect(i.message).toContain("obj まではある");
    });
    both("var-path-syntax", TB('isDraw="obj..x"'), TB('isDraw="obj.x"'));
    both("arg-undeclared", TB('isDraw="$item.name"'), inArrange(TB('lcd-arg="item:list" isDraw="$item.name"')));
    it("arg-undeclared は error", () => {
        expect(run(TB('lcdText="#{$x}"')).find((i) => i.code === "arg-undeclared")!.level).toBe("error");
    });
    both(
        "arg-key-missing",
        inArrange(TB('lcd-arg="item:list" lcdText="#{$item.nam}"')),
        inArrange(TB('lcd-arg="item:list" lcdText="#{$item.name} #{$item.items.length}"')),
    );
    it("入れ子の複製では外側と内側の引数の両方が使える（外側から引き継ぐ）", () => {
        const body = inArrange(inArrange(TB('lcd-arg="it:$item.items" lcdText="#{$item.name}#{$it}"'), 'lcd-arg="item:list"'));
        expect(codesOf(body)).toEqual([]);
    });
    it("lcd-arg の右側は自分の宣言を含めずに解決する", () => {
        expect(codesOf(inArrange(TB('lcd-arg="item:$item.items"')))).toContain("arg-undeclared");
    });
    it("arrange・slot の外の group の lcd-arg は効かないので $引数 は宣言されない", () => {
        const body = `<g lcdParts="group" lcd-arg="item:list">${TB('lcdText="#{$item.name}"')}</g>`;
        const codes = codesOf(body);
        expect(codes).toContain("attr-dead");
        expect(codes).toContain("arg-undeclared");
    });
    it("arrange の中の group の子の lcd-arg は効く", () => {
        const body = inArrange(`<g lcdParts="group">${AREA("groupArea")}${TB('lcd-arg="item:list" lcdText="#{$item.name}"')}</g>`);
        expect(codesOf(body)).toEqual([]);
    });
    both("var-type", TB('lcd-color="notColor"'), TB('lcd-color="colorVar"'));
});

describe("テンプレート", () => {
    both("template-unclosed", TB('lcdText="#{name"'), TB('lcdText="#{name}"'));
    both("template-empty-ref", TB('lcdText="a#{}b"'), TB('lcdText="ab"'));
    both("template-bare-arg", inArrange(TB('lcd-arg="item:list" lcdText="$item.name"')), inArrange(TB('lcd-arg="item:list" lcdText="#{$item.name}"')));
    both("text-icon-unpaired", TB('lcdText="12:30"'), TB('lcdText=":M:京浜東北線"'));
    it("縦書きの textBox は文中アイコンにならない", () => {
        expect(codesOf(TB('lcdText="12:30" axis="vertical" spacing="5"'))).toEqual([]);
    });
    both("text-icon-unpaired-value", TB('lcdText="#{withColon}"'), TB('lcdText="#{icons}"'));
    it("text-icon-unpaired-value: 変数リストが無いとき、文字の部分の「:」が奇数なら出る", () => {
        expect(codesOf(TB('lcdText="時刻:#{name}"'), {})).toContain("text-icon-unpaired-value");
    });
    both("text-icon-unknown", TB('lcdText=":Z:路線"'), TB('lcdText=":M:路線"'));
    it("text-icon-unknown: 変数の値に入っているキーも確かめる", () => {
        expect(codesOf(TB('lcdText="#{icons}"'), { ...FULL, iconList: {} })).toContain("text-icon-unknown");
    });
    it("text（複数行）は行ごとに「:」を数える", () => {
        const text = (t: string) =>
            `<g lcdParts="text" lcdText="${t}">${AREA("textArea")}<rect lcdParts="textLine" x="0" y="0" width="100" height="20" /></g>`;
        expect(codesOf(text(":M:a\\n:M:b"))).toEqual([]);
        expect(codesOf(text(":M:a\\nb:c"))).toContain("text-icon-unpaired");
    });
    const NUM = (attrs: string) => `<rect lcdParts="numbering" lcd-numKey="N_tokyu" x="0" y="0" width="50" height="50" ${attrs} />`;
    both("numbering-colon", NUM('symbolText="T:Y"'), NUM('symbolText="TY"'));
    both("numbering-colon-value", NUM('numberText="#{withColon}"'), NUM('numberText="#{numStr}"'));
    both("value-number-template", NUM('outlineWidth="abc"'), NUM('outlineWidth="#{count}"'));
});

describe("変数パス", () => {
    both("color-literal-name", TB('lcd-color="red"'), TB('lcd-color="#ff0000"'));
    it("色名でも変数リストにその名前があれば変数として使える", () => {
        expect(codesOf(TB('lcd-color="red"'), { ...FULL, drawParams: { red: "#f00" } })).toEqual([]);
    });
    both("color-template", TB('lcd-color="#{colorVar}"'), TB('lcd-color="colorVar"'));
    both("color-invalid", TB('lcd-color="#ff00f"'), TB('lcd-color="#ff0000aa"'));
    both("lcdarg-old-format", inArrange(TB('lcd-arg="$list"')), inArrange(TB('lcd-arg="item:list"')));
    both("lcdarg-no-colon", inArrange(TB('lcd-arg="list"')), inArrange(TB('lcd-arg="item:list"')));
    it("arrange 自身のコロンの無い lcd-arg は宣言なので lcdarg-no-colon にならない", () => {
        expect(codesOf(inArrange("", 'lcd-arg="list"'))).not.toContain("lcdarg-no-colon");
    });
    both("lcdarg-bad-name", inArrange(TB('lcd-arg=":list"')), inArrange(TB('lcd-arg="item:list"')));
    both("lcdarg-template", inArrange(TB('lcd-arg="item:#{list}"')), inArrange(TB('lcd-arg="item:list"')));
    both("lcdarg-not-array", inArrange(TB('lcd-arg="item:obj"')), inArrange(TB('lcd-arg="item:list"')));
    both("lcdarg-empty-array", inArrange(TB('lcd-arg="item:empty"')), inArrange(TB('lcd-arg="item:list"')));
    it("lcdarg-not-array のとき、中の $引数 の参照は重ねて警告しない", () => {
        const codes = codesOf(inArrange(TB('lcd-arg="item:obj" lcdText="#{$item.zzz}"')));
        expect(codes).toContain("lcdarg-not-array");
        expect(codes).not.toContain("arg-key-missing");
    });
    const grp = (attrs: string) => inArrange(`<g lcdParts="group" ${attrs}>${AREA("groupArea")}</g>`);
    both("lcdarg-ignored-by-color", grp('lcd-arg="item:list" lcd-color="colorList"'), grp('lcd-arg="item:list" lcd-color="colorVar"'));
});

describe("genfunc-params", () => {
    const gen = (fn: string, params: string, attrs = "") => `<g lcdParts="generate" genfunc="${fn}" genfunc-params='${params}' ${attrs}/>`;
    both("json-parse", gen("rail", '{"anchorY": 837,}'), gen("rail", '{"anchorY": 837}'));
    it("json-parse は位置を返す", () => {
        expect(run(gen("rail", '{"anchorY": 837,}')).find((i) => i.code === "json-parse")!.range).toBeDefined();
    });
    both("json-not-object", gen("rail", "[1]"), gen("rail", "{}"));
    both("genfunc-unknown", gen("rails", "{}"), gen("rail", "{}"));
    both("genfunc-unknown-key", gen("rail", '{"anchorZ": 1}'), gen("rail", '{"anchorX": 1}'));
    it("genfunc-unknown-key は入れ子のキーも確かめ、key を返す", () => {
        const i = run(gen("platform", '{"colors": {"topFil": "#fff"}}')).find((x) => x.code === "genfunc-unknown-key")!;
        expect(i.key).toBe("colors.topFil");
    });
    both("genfunc-dead-key", gen("train", '{"animate": true}'), gen("train", '{"approach": true}'));
    both("genfunc-arg", gen("rail", '{"anchorY": "#{$a}"}'), gen("rail", '{"anchorY": "#{count}"}'));
    both("genfunc-type", gen("rail", '{"anchorY": "837"}'), gen("rail", '{"anchorY": 837, "colorSleeperSide": null}'));
    it("genfunc-type: \"#{変数}\" の値の型も確かめる", () => {
        expect(codesOf(gen("rail", '{"anchorY": "#{numStr}"}'))).toContain("genfunc-type");
    });
    both(
        "genfunc-lineLabel-wholeLength",
        gen("train", '{"lineLabel": {"name": "a"}}'),
        gen("train", '{"lineLabel": {"name": "a"}, "wholeLength": 100}'),
    );
    both("genfunc-ref-omitted", gen("rail", '{"anchorY": "#{nope}"}'), gen("rail", '{"anchorY": "#{count}"}'));
    it("文中の #{変数} が無いときは var-missing", () => {
        expect(codesOf(gen("train", '{"highlightMixColor": "x#{nope}"}'))).toContain("var-missing");
    });
});

describe("data-style", () => {
    both("style-parse", TB(`data-style='{"fontFamily": sans}'`), TB(`data-style='{"fontFamily": "sans-serif"}'`));
    both("style-enum", TB(`data-style='{"textAnchor": "center"}'`), TB(`data-style='{"textAnchor": "middle"}'`));
});

describe("置き場所", () => {
    both("place-invalid", `<g lcdParts="group"><defs /></g>`, `<defs /><g lcdParts="group" />`);
    both(
        "place-ignored",
        inArrange(`<g lcdParts="text">${AREA("textArea")}<rect lcdParts="textLine" x="0" y="0" width="1" height="1" /></g>`),
        `<g lcdParts="text">${AREA("textArea")}<rect lcdParts="textLine" x="0" y="0" width="1" height="1" /></g>`,
    );
    both("place-ignored", inArrange(`<g lcdParts="generate" genfunc="rail" />`), `<g lcdParts="generate" genfunc="rail" />`);
    both("place-area-missing", `<g lcdParts="arrange">${TB("")}</g>`, inArrange(TB("")));
    both("place-area-missing", `<g lcdParts="slot" />`, `<g lcdParts="slot">${AREA("slotArea")}</g>`);
    both("place-area-missing", `<g lcd-funcDef="f">${TB("")}</g>`, `<g lcd-funcDef="f">${AREA("funcArea")}${TB("")}</g>`);
    both("place-area-missing-warn", inArrange(`<g lcdParts="group">${TB("")}</g>`), `<g lcdParts="group">${TB("")}</g>`);
    both(
        "place-funcdef-not-root",
        `<g lcdParts="group"><g lcd-funcDef="f">${AREA("funcArea")}</g></g>`,
        `<g lcd-funcDef="f">${AREA("funcArea")}</g>`,
    );
    const slot = (inner: string) => `<g lcdParts="slot">${AREA("slotArea")}${inner}</g>`;
    both("attr-required", slot(TB("")), slot(TB('slotPoint="0"')));
    both("attr-required", TB('axis="vertical"'), TB('axis="vertical" spacing="5"'));
    it("関数の中身の一番上の要素の slotPoint は、呼び出し側にあればよい", () => {
        const body =
            slot(`<rect lcd-funcCall="f" slotPoint="auto" x="0" y="0" width="10" height="10" />`) +
            `<g lcd-funcDef="f">${AREA("funcArea")}<g lcdParts="group">${AREA("groupArea")}</g></g>`;
        expect(codesOf(body)).toEqual([]);
    });
    it("呼び出しの slotPoint は、関数の中身の一番上の要素にあればよい", () => {
        const body =
            slot(`<rect lcd-funcCall="f" x="0" y="0" width="10" height="10" />`) +
            `<g lcd-funcDef="f">${AREA("funcArea")}${TB('slotPoint="0"')}</g>`;
        expect(codesOf(body)).toEqual([]);
    });
    it("関数の中身は呼び出した場所の置き場所で確かめる（arrange から呼んだ関数の text は描かれない）", () => {
        const text = `<g lcdParts="text">${AREA("textArea")}<rect lcdParts="textLine" x="0" y="0" width="1" height="1" /></g>`;
        const fn = `<g lcd-funcDef="f">${AREA("funcArea")}${text}</g>`;
        const call = `<rect lcd-funcCall="f" x="0" y="0" width="10" height="10" />`;
        expect(codesOf(inArrange(call) + fn)).toContain("place-ignored");
        expect(codesOf(call + fn)).not.toContain("place-ignored");
    });
});

describe("参照", () => {
    const FN = (name: string, inner = TB("")) => `<g lcd-funcDef="${name}">${AREA("funcArea")}${inner}</g>`;
    const CALL = (name: string, attrs = "") => `<rect lcd-funcCall="${name}" x="0" y="0" width="10" height="10" ${attrs} />`;
    both("ref-func-missing", CALL("g") + FN("f"), CALL("f") + FN("f"));
    both("ref-func-no-area", CALL("f") + `<g lcd-funcDef="f">${TB("")}</g>`, CALL("f") + FN("f"));
    both("ref-func-duplicate", FN("f") + FN("f"), FN("f") + FN("g"));
    const SHADOW = `<defs><linearGradient id="gr" /></defs><rect lcdParts="mulShadow" shadowId="s1" fill="url(#gr)" x="0" y="0" width="1" height="1" />`;
    both("ref-shadow-missing", SHADOW + `<rect lcdParts="static" shadowId="s1, s2" />`, SHADOW + `<rect lcdParts="static" shadowId="s1" />`);
    both("ref-url-missing", `<rect lcdParts="static" fill="url(#nope)" />`, `<defs><linearGradient id="g" /></defs><rect lcdParts="static" fill="url(#g)" />`);
    both("ref-url-missing", `<use href="#nope" />`, `<rect id="r" /><use href="#r" />`);
    both("ref-url-syntax", `<defs><linearGradient id="g" /></defs><rect lcdParts="static" fill="url(#g" />`, `<defs><linearGradient id="g" /></defs><rect lcdParts="static" fill="url(#g)" />`);
    const NUM = (key: string) => `<rect lcdParts="numbering" lcd-numKey="${key}" x="0" y="0" width="50" height="50" />`;
    both("ref-num-preset", NUM("N_nope"), NUM("N_tokyu"));
    it("lcd-numKey の #{変数} は展開してから確かめる", () => {
        expect(codesOf(NUM("#{name}"))).toContain("ref-num-preset");
    });
    both("ref-id-duplicate", `<rect id="a" /><rect id="a" />`, `<rect id="a" /><rect id="b" />`);
});

describe("関数", () => {
    const FN = (name: string, inner: string) => `<g lcd-funcDef="${name}">${AREA("funcArea")}${inner}</g>`;
    const CALL = (name: string, attrs = "") => `<rect lcd-funcCall="${name}" x="0" y="0" width="10" height="10" ${attrs} />`;
    it("関数の中の未宣言の $引数 は警告しない（呼び出し側で渡すもの）", () => {
        expect(codesOf(FN("f", TB('lcdText="#{$st.name}"')))).toEqual([]);
    });
    both(
        "func-arg-missing",
        inArrange(CALL("f")) + FN("f", TB('lcdText="#{$st.name}"')),
        inArrange(CALL("f", 'lcd-arg="st:list"')) + FN("f", TB('lcdText="#{$st.name}"')),
    );
    it("func-arg-missing: 関数から呼ぶ関数の引数もたどる", () => {
        const body = inArrange(CALL("f")) + FN("g", TB('isDraw="$st.name"')) + FN("f", `<g lcdParts="group">${AREA("groupArea")}${CALL("g")}</g>`);
        expect(codesOf(body)).toContain("func-arg-missing");
    });
    it("呼び出し側の引数の値で、関数の中の $引数 のキーを確かめる", () => {
        const fn = FN("f", TB('lcdText="#{$st.nam}"'));
        expect(codesOf(inArrange(CALL("f", 'lcd-arg="st:list"')) + fn)).toContain("arg-key-missing");
        expect(codesOf(inArrange(CALL("f", 'lcd-arg="st:list"')) + FN("f", TB('lcdText="#{$st.name}"')))).toEqual([]);
    });
    it("引数の試験値（funcArgSamples）で、呼び出しの無い関数の中も確かめる", () => {
        const fn = FN("f", TB('lcdText="#{$st.nam}"'));
        expect(codesOf(fn, { ...FULL, funcArgSamples: { f: { st: "list[0]" } } })).toContain("arg-key-missing");
        expect(codesOf(fn)).not.toContain("arg-key-missing");
    });
    both("func-cycle", FN("f", CALL("g")) + FN("g", CALL("f")), FN("f", CALL("g")) + FN("g", TB("")));
    both(
        "func-nested-order",
        FN("a", CALL("b")) + FN("b", CALL("c")) + FN("c", TB("")),
        FN("c", TB("")) + FN("b", CALL("c")) + FN("a", CALL("b")),
    );
    both("func-call-override", CALL("f", 'isDraw="flag"') + FN("f", TB('isDraw="count"')), CALL("f", 'isDraw="flag"') + FN("f", TB("")));
});

describe("値", () => {
    both("value-enum", inArrange("", 'lcd-verAlign="middle"'), inArrange("", 'lcd-verAlign="center"'));
    both("value-number", inArrange("", 'arrange-interval="abc"'), inArrange("", 'arrange-interval="10"'));
    both("value-boolean", inArrange(TB('lcd-fitX="yes"')), inArrange(TB('lcd-fitX="true"')));
    both("value-lcdparts", `<rect lcdParts="numberingIcon" />`, `<rect lcdParts="static" />`);
    both("attr-dead", `<g lcdParts="group" argDirection="0" />`, `<g lcdParts="group" />`);
    both("attr-typo", TB('data-textHeightRatio="0.9"'), TB('data-text-height-ratio="0.9"'));
    both("attr-unknown", TB('foo="1"'), TB('id="foo"'));
});

describe("属性単位の確認とその場の評価", () => {
    const body = inArrange(TB('id="t" lcd-arg="item:list" lcdText="#{$item.name}"')) + TB('id="top" visible="langId == 0"');
    const doc = load(body);
    const idOf = (id: string) => doc.idOf(doc.root.querySelector(`#${id}`)!);

    it("validateAttr は入力途中の値を確かめる（文書は変えない）", () => {
        const before = doc.serialize();
        expect(validateAttr(doc, idOf("t"), "lcdText", "#{$item.nam", FULL).map((i) => i.code)).toEqual(["template-unclosed"]);
        expect(validateAttr(doc, idOf("t"), "lcdText", "#{$item.nam}", FULL).map((i) => i.code)).toEqual(["arg-key-missing"]);
        expect(validateAttr(doc, idOf("top"), "visible", "$item.name", FULL).map((i) => i.code)).toEqual(["arg-undeclared"]);
        expect(doc.serialize()).toBe(before);
    });
    it("validateAttr: 必須の属性を消すとき", () => {
        const d = load(`<g lcdParts="slot">${AREA("slotArea")}${TB('id="c" slotPoint="0"')}</g>`);
        expect(validateAttr(d, d.idOf(d.root.querySelector("#c")!), "slotPoint", null, FULL).map((i) => i.code)).toEqual(["attr-required"]);
    });
    it("解析結果を使い回せる", () => {
        const analysis = analyzeDocument(doc, FULL);
        expect(validateAttr(doc, idOf("t"), "lcdText", "#{$item.name}", { ...FULL, analysis })).toEqual([]);
    });
    it("evaluateAttr: 論理式の真偽", () => {
        expect(evaluateAttr(doc, idOf("top"), "visible", "langId == 0", FULL)).toMatchObject({ available: true, kind: "bool", display: "真" });
        expect(evaluateAttr(doc, idOf("top"), "visible", "langId == 1", FULL).display).toBe("偽");
        const e = evaluateAttr(doc, idOf("top"), "visible", "langId == 0 + 1", FULL);
        expect(e.value).toBe(true);
        expect(e.note).toContain("エンジンが読む範囲");
    });
    it("evaluateAttr: テンプレートの展開（$引数 は配列の最初の要素）", () => {
        expect(evaluateAttr(doc, idOf("t"), "lcdText", "次は#{$item.name}", FULL)).toMatchObject({ available: true, value: "次はa" });
    });
    it("evaluateAttr: lcd-arg の配列の件数", () => {
        expect(evaluateAttr(doc, idOf("t"), "lcd-arg", "item:list", FULL)).toMatchObject({ arrayLength: 2, display: "配列 2件（2個に複製）" });
    });
    it("evaluateAttr: 文中アイコンの分割", () => {
        const e = evaluateAttr(doc, idOf("top"), "lcdText", "#{icons}", FULL);
        expect(e.iconLines).toEqual([[{ type: "icon", content: "M" }, { type: "text", content: "京浜東北線" }]]);
    });
    it("evaluateAttr: 変数リストが無いと評価できない理由を返す", () => {
        expect(evaluateAttr(doc, idOf("top"), "visible", "langId == 0", {})).toMatchObject({ available: false, display: "変数リストが読み込まれていない" });
        expect(evaluateAttr(doc, idOf("top"), "visible", "1 == 1", {})).toMatchObject({ available: true, display: "真" });
    });
    it("evaluateAttr: 数式・slotPoint の auto・lcd-color", () => {
        const d = load(`<g lcdParts="slot" slotNum="3">${AREA("slotArea")}${TB('id="c" slotPoint="0" lcd-color="colorList"')}</g>`);
        const id = d.idOf(d.root.querySelector("#c")!);
        expect(evaluateAttr(d, id, "slotPoint", "count / 2", FULL).display).toBe("1.5（四捨五入して 2）");
        expect(evaluateAttr(d, id, "slotPoint", "auto", FULL).value).toBe("auto");
        expect(evaluateAttr(d, id, "lcd-color", "colorList", FULL).arrayLength).toBe(2);
        expect(evaluateAttr(d, id, "lcd-color", "#123456", FULL).display).toContain("色のリテラル");
    });
});

describe("変数の候補", () => {
    it("書式で絞る（lcd-arg は配列だけ、lcd-color は文字列）", () => {
        const arr = listVariableCandidates(vars, { format: "lcdArg" }).map((c) => c.path);
        expect(arr).toContain("list");
        expect(arr).toContain("list[0].items");
        expect(arr).not.toContain("name");
        const color = listVariableCandidates(vars, { format: "color" }).map((c) => c.path);
        expect(color).toContain("colorVar");
        expect(color).toContain("colorList");
        expect(color).not.toContain("count");
    });
    it("テンプレートは #{ } で囲み、.length も出す", () => {
        const c = listVariableCandidates(vars, { format: "template" }).find((x) => x.path === "name.length")!;
        expect(c.insertText).toBe("#{name.length}");
        expect(c.type).toBe("number");
    });
    it("有効な $引数 とその中のキーも出す", () => {
        const doc = load(inArrange(TB('id="t" lcd-arg="item:list"')));
        const scope = getElementScope(doc, doc.idOf(doc.root.querySelector("#t")!), FULL)!;
        expect(scope.inContainer).toBe(true);
        const paths = listVariableCandidates(vars, { format: "boolExpr", scopeArgs: scope.args }).map((c) => c.path);
        expect(paths).toContain("$item.name");
        expect(paths).toContain("$item.items.length");
        // genfunc-params では $引数 は使えない
        expect(listVariableCandidates(vars, { format: "jsonRef", scopeArgs: scope.args }).some((c) => c.isArg)).toBe(false);
    });
});

// パラメータ定義表の整合の単体試験
import { describe, expect, it } from "vitest";
import {
    ALL_ATTR_DEFS,
    GLOBAL_DEAD_ATTRS,
    KIND_IDS,
    KIND_INFO,
    PLACEMENT_RULES,
    SHAPE_TAGS,
    classifyAttr,
    findDeadAttr,
    getAllowedChildKinds,
    getAttrDef,
    getAttrDefs,
    getGenfuncDef,
    getGenfuncDefs,
    getKindInfo,
    getPlacement,
    getRequiredChildren,
    getStyleKeyDefs,
    matchAttrDefsRaw,
    type AttrContext,
    type JsonKeyDef,
    type KindId,
} from "./index";
import { classifyForTest } from "./testHelpers";

const SVG_NS = "http://www.w3.org/2000/svg";

/** 種類ごとに、置ける親の種類（ignored も含む）を集める */
function parentKindsOf(kind: KindId): (KindId | null)[] {
    if (kind === "root") return [null];
    const parents = PLACEMENT_RULES.filter((r) => r.allowed.includes(kind) || r.ignored.some((i) => i.kind === kind)).map(
        (r) => r.parent,
    );
    return parents;
}

/** 親の種類から、ありうる祖先の並びを作る（arrange・slot の中かどうかの両方） */
function ancestorVariants(parent: KindId | null): KindId[][] {
    if (parent === null) return [[]];
    if (parent === "root") return [["root"]];
    const variants: KindId[][] = [
        [parent, "root"],
        [parent, "arrange", "root"],
        [parent, "slot", "root"],
        [parent, "group", "root"],
        [parent, "funcDef", "root"],
        [parent, "static", "root"],
        [parent, "defs", "root"],
    ];
    return variants;
}

/** 種類ごとに試す要素名 */
function tagNamesOf(kind: KindId): (string | undefined)[] {
    const tags = KIND_INFO[kind].tagNames.length > 0 ? [...KIND_INFO[kind].tagNames] : [...SHAPE_TAGS, "stop", "animate"];
    if (kind === "inner" || kind === "underlay") tags.push(...SHAPE_TAGS, "stop", "animate", "feDropShadow");
    return [undefined, ...new Set(tags)];
}

/** XML のひな形を解析する（名前空間は付け足す） */
function parseTemplate(xml: string): Element {
    const wrapped = xml.startsWith("<svg") ? xml.replace("<svg", `<svg xmlns="${SVG_NS}"`) : `<svg xmlns="${SVG_NS}">${xml}</svg>`;
    const doc = new DOMParser().parseFromString(wrapped, "image/svg+xml");
    const err = doc.getElementsByTagName("parsererror")[0];
    if (err) throw new Error(`XML として読めない: ${xml}\n${err.textContent}`);
    return xml.startsWith("<svg") ? doc.documentElement : doc.documentElement.firstElementChild!;
}

/** ひな形を置く親の種類 */
const TEMPLATE_PARENT: Partial<Record<KindId, KindId | null>> = {
    root: null,
    defsItem: "defs",
    inner: "static",
    groupArea: "group",
    arrangeArea: "arrange",
    slotArea: "slot",
    funcArea: "funcDef",
    textArea: "text",
    textLine: "text",
};

describe("種類", () => {
    it("種類IDは model と共有する23種類（文字列のまま）", () => {
        expect(KIND_IDS).toEqual([
            "root",
            "static",
            "image",
            "textBox",
            "text",
            "textArea",
            "textLine",
            "numbering",
            "group",
            "groupArea",
            "arrange",
            "arrangeArea",
            "slot",
            "slotArea",
            "generate",
            "funcCall",
            "funcDef",
            "funcArea",
            "mulShadow",
            "defs",
            "defsItem",
            "underlay",
            "inner",
        ]);
    });

    it("全種類に表示名・説明・記述例・ひな形・根拠がある", () => {
        for (const kind of KIND_IDS) {
            const info = getKindInfo(kind);
            expect(info.id).toBe(kind);
            expect(info.label, kind).not.toBe("");
            expect(info.description, kind).not.toBe("");
            expect(info.example, kind).not.toBe("");
            expect(info.template, kind).not.toBe("");
            expect(info.source.length, kind).toBeGreaterThan(0);
        }
    });

    it("ひな形は XML として読め、種類の判定・置き場所・必須の子・属性の定義に合う", () => {
        for (const kind of KIND_IDS) {
            const info = KIND_INFO[kind];
            const el = parseTemplate(info.template);
            const parent = kind in TEMPLATE_PARENT ? TEMPLATE_PARENT[kind]! : "root";
            // 種類の判定
            expect(classifyForTest(el, parent), `${kind} のひな形の種類`).toBe(kind);
            if (parent !== null) expect(getPlacement(parent, kind).level, `${kind} を ${parent} に置ける`).toBe("ok");
            // 必須の子がある（条件付きのものも含めて満たす）
            const childKinds = Array.from(el.children).map((c) => classifyForTest(c, kind));
            for (const req of getRequiredChildren(kind)) {
                expect(childKinds, `${kind} のひな形に ${req.kind} がある`).toContain(req.kind);
            }
            // 子の置き場所
            for (const ck of childKinds) expect(getPlacement(kind, ck).level, `${kind} の子 ${ck}`).toBe("ok");
            // 属性はすべて定義表にある（効かない属性・未知の属性を使わない）
            const ctx: AttrContext = { tagName: el.localName, parentKind: parent, ancestorKinds: parent ? [parent, "root"] : [] };
            for (const a of Array.from(el.attributes)) {
                if (a.name === "xmlns") continue;
                const c = classifyAttr(kind, a.name, ctx);
                expect(c.class, `${kind} のひな形の属性 ${a.name}`).toBe("defined");
            }
            // 必須の属性がある
            for (const def of getAttrDefs(kind, ctx)) {
                if (def.required === true && def.status !== "dead") {
                    expect(el.hasAttribute(def.name), `${kind} のひな形に必須の ${def.name}`).toBe(true);
                }
            }
        }
    });

    it("lcdParts を持つ種類のひな形は、記述例も XML として読める", () => {
        for (const kind of KIND_IDS) {
            const ex = KIND_INFO[kind].example.replace(/…/g, "").replace(/'\{…\}'/g, "'{}'");
            // 省略記号を含む記述例は対象外
            if (KIND_INFO[kind].example.includes("…")) continue;
            expect(() => parseTemplate(ex), kind).not.toThrow();
        }
    });
});

describe("属性定義の整合", () => {
    it("全定義に名前・表示名・説明・根拠・対象の種類がある", () => {
        for (const d of [...ALL_ATTR_DEFS, ...GLOBAL_DEAD_ATTRS]) {
            expect(d.name, JSON.stringify(d)).not.toBe("");
            expect(d.label, d.name).not.toBe("");
            expect(d.description, d.name).not.toBe("");
            expect(d.source.length, d.name).toBeGreaterThan(0);
            expect(d.kinds.length, d.name).toBeGreaterThan(0);
            for (const k of d.kinds) expect(KIND_IDS, d.name).toContain(k);
        }
    });

    it("効かない属性には理由があり、表記ゆれには正しい名前がある。必須の属性は効かないものではない", () => {
        for (const d of [...ALL_ATTR_DEFS, ...GLOBAL_DEAD_ATTRS]) {
            if (d.status === "dead") expect(d.deadReason, d.name).toBeDefined();
            if (d.deadReason === "typo") expect(d.correctName, d.name).toBeDefined();
            if (d.required) expect(d.status, d.name).not.toBe("dead");
        }
    });

    it("選択肢の型では、初期値が選択肢に含まれ、選択肢の値が重複しない", () => {
        for (const d of ALL_ATTR_DEFS) {
            if (d.type.kind !== "enum") continue;
            const values = d.type.options.map((o) => o.value);
            expect(new Set(values).size, d.name).toBe(values.length);
            if (d.default !== null) expect(values, `${d.name} の初期値`).toContain(d.default);
        }
    });

    it("真偽の型の初期値は true / false のどちらか", () => {
        for (const d of ALL_ATTR_DEFS) {
            if (d.type.kind === "boolean" && d.default !== null) expect(["true", "false"], d.name).toContain(d.default);
        }
    });

    it("必須の条件が参照する属性は、同じ種類に定義がある", () => {
        for (const d of ALL_ATTR_DEFS) {
            if (d.required && d.required !== true) {
                for (const k of d.kinds) expect(getAttrDef(k, d.required.whenAttr), `${k}.${d.required.whenAttr}`).toBeDefined();
            }
        }
    });

    it("どの種類・要素名・親・祖先の組み合わせでも、当てはまる定義の属性名が重複しない", () => {
        let checked = 0;
        for (const kind of KIND_IDS) {
            for (const parent of parentKindsOf(kind)) {
                for (const ancestors of ancestorVariants(parent)) {
                    for (const tagName of tagNamesOf(kind)) {
                        const ctx: AttrContext = { parentKind: parent, ancestorKinds: ancestors, tagName };
                        const names = matchAttrDefsRaw(kind, ctx).map((d) => d.name);
                        const dup = names.filter((n, i) => names.indexOf(n) !== i);
                        // 親が funcDef（呼び出し先が分からない）・祖先に funcDef があるときは、条件違いの定義が両方当てはまるのは正しい
                        if (parent === "funcDef" || ancestors.includes("funcDef")) continue;
                        expect(dup, `${kind} 親=${parent} 祖先=${ancestors.join(">")} 要素=${tagName}`).toEqual([]);
                        checked++;
                    }
                }
            }
        }
        expect(checked).toBeGreaterThan(500);
    });

    it("文脈が足りないときは同じ名前を1つにまとめ、有効な定義を優先する", () => {
        const defs = getAttrDefs("textBox");
        const names = defs.map((d) => d.name);
        expect(new Set(names).size).toBe(names.length);
        expect(getAttrDef("textBox", "lcd-fitX")?.status).toBe("active");
        // 親が分かれば、効かない方になる
        expect(getAttrDef("textBox", "lcd-fitX", { parentKind: "group" })?.status).toBe("dead");
        expect(getAttrDef("textBox", "lcd-fitX", { parentKind: "arrange" })?.status).toBe("active");
    });
});

describe("survey に出る主要な属性が定義にある", () => {
    // [種類, 属性名, 文脈]（survey A §4.1、B §1.2・§1.5・§3.2・§3.4、C §1.2・§3.2・§4.1・§5.1、D §1.1・§2.4）
    const cases: [KindId, string, AttrContext?][] = [
        ["static", "lcdParts"],
        ["static", "isDraw"],
        ["static", "visible"],
        ["static", "lcd-animType"],
        ["static", "lcd-kuruTop"],
        ["static", "lcd-kuruBottom"],
        ["static", "transform"],
        ["static", "lcd-color"],
        ["static", "shadowId"],
        ["static", "fill", { tagName: "rect" }],
        ["static", "points", { tagName: "polygon" }],
        ["static", "d", { tagName: "path" }],
        ["static", "rx", { tagName: "rect" }],
        ["static", "cx", { tagName: "circle" }],
        ["static", "x1", { tagName: "line" }],
        ["static", "lcd-noFilter", { parentKind: "group" }],
        ["static", "noFilterZ", { parentKind: "arrange" }],
        ["image", "href"],
        ["image", "preserveAspectRatio"],
        ["image", "data-keep-ratio"],
        ["group", "filter"],
        ["group", "lcd-color"],
        ["group", "lcd-fitDir", { parentKind: "group" }],
        ["group", "lcd-arg", { parentKind: "arrange", ancestorKinds: ["arrange", "root"] }],
        ["group", "slotPoint", { parentKind: "slot" }],
        ["arrange", "arrange-axis"],
        ["arrange", "arrange-interval"],
        ["arrange", "arrange-alignDepth"],
        ["arrange", "arrange-lineAlign"],
        ["arrange", "arrangeDirection"],
        ["arrange", "lcd-arg"],
        ["arrange", "lcd-holAlign"],
        ["arrange", "lcd-verAlign"],
        ["arrange", "lcd-flex"],
        ["arrange", "lcd-fitX", { parentKind: "arrange" }],
        ["arrange", "lcd-minComRatio", { parentKind: "arrange" }],
        ["arrange", "lcd-margin", { parentKind: "arrange" }],
        ["arrange", "argOrder", { parentKind: "arrange", ancestorKinds: ["arrange", "root"] }],
        ["arrangeArea", "x"],
        ["arrangeArea", "width"],
        ["slot", "slotNum"],
        ["slot", "axis"],
        ["slot", "setPoint"],
        ["slot", "interval"],
        ["slot", "slotStart"],
        ["slotArea", "height"],
        ["textBox", "lcdText"],
        ["textBox", "data-style"],
        ["textBox", "lang"],
        ["textBox", "axis"],
        ["textBox", "spacing"],
        ["textBox", "base"],
        ["textBox", "data-text-height-ratio"],
        ["textBox", "lcd-flex"],
        ["textBox", "lcd-color"],
        ["textBox", "lcd-fitY", { parentKind: "arrange" }],
        ["text", "lcdText"],
        ["text", "interval"],
        ["text", "lcd-holAlign"],
        ["text", "lcd-verAlign"],
        ["text", "breakType"],
        ["textArea", "x"],
        ["textLine", "height"],
        ["textLine", "data-style"],
        ["textLine", "lang"],
        ["numbering", "lcd-numKey"],
        ["numbering", "symbolText"],
        ["numbering", "numberText"],
        ["numbering", "lineColor"],
        ["numbering", "outlineWidth"],
        ["generate", "genfunc"],
        ["generate", "genfunc-params"],
        ["funcDef", "lcd-funcDef"],
        ["funcCall", "lcd-funcCall"],
        ["funcCall", "lcd-arg", { parentKind: "slot", ancestorKinds: ["slot", "root"] }],
        ["funcCall", "argOrder", { parentKind: "slot", ancestorKinds: ["slot", "root"] }],
        ["funcCall", "slotPoint", { parentKind: "slot" }],
        ["funcCall", "filter"],
        ["funcCall", "lcd-verAlign", { parentKind: "arrange" }],
        ["funcArea", "width"],
        ["mulShadow", "shadowId"],
        ["mulShadow", "fill"],
        ["mulShadow", "x"],
        ["root", "viewBox"],
        ["defsItem", "id"],
        ["defsItem", "x1", { tagName: "linearGradient" }],
        ["inner", "stop-color", { tagName: "stop" }],
        ["inner", "visible", { ancestorKinds: ["static", "root"] }],
    ];
    it.each(cases)("%s の %s", (kind, name, ctx) => {
        const def = getAttrDef(kind, name, ctx ?? {});
        expect(def).toBeDefined();
    });

    it("値の書式が spec.md §5 の例どおり", () => {
        expect(getAttrDef("static", "isDraw")?.format).toBe("boolExpr");
        expect(getAttrDef("static", "visible")?.format).toBe("boolExpr");
        expect(getAttrDef("slot", "slotNum")?.format).toBe("numExpr");
        expect(getAttrDef("group", "slotPoint", { parentKind: "slot" })?.format).toBe("numExpr");
        expect(getAttrDef("textBox", "lcdText")?.format).toBe("template");
        expect(getAttrDef("numbering", "lcd-numKey")?.format).toBe("template");
        expect(getAttrDef("numbering", "symbolText")?.format).toBe("template");
        expect(getAttrDef("numbering", "lineColor")?.format).toBe("template");
        expect(getAttrDef("numbering", "outlineWidth")?.format).toBe("template");
        expect(getAttrDef("static", "lcd-color")?.format).toBe("varPath");
        expect(getAttrDef("group", "lcd-arg", { parentKind: "arrange" })?.format).toBe("varPath");
        expect(getAttrDef("generate", "genfunc-params")?.format).toBe("jsonRef");
        expect(getAttrDef("arrange", "arrange-axis")?.format).toBe("fixed");
        expect(getAttrDef("textBox", "data-style")?.format).toBe("fixed");
    });

    it("縦書きの spacing は axis=vertical のとき必須、slotPoint は slot の子で必須", () => {
        expect(getAttrDef("textBox", "spacing")?.required).toEqual({ whenAttr: "axis", equals: "vertical" });
        expect(getAttrDef("textBox", "slotPoint", { parentKind: "slot" })?.required).toBe(true);
        expect(getAttrDef("textBox", "slotPoint", { parentKind: "arrange" })?.status).toBe("dead");
    });
});

describe("効かない属性", () => {
    it("種類によらないもの（argDirection・data-basePoint・表記ゆれ）を名前で引ける", () => {
        expect(findDeadAttr("argDirection")[0]?.deadReason).toBe("unread");
        expect(findDeadAttr("data-basePoint")[0]?.deadReason).toBe("unread");
        expect(findDeadAttr("data-textHeightRatio")[0]?.correctName).toBe("data-text-height-ratio");
        expect(findDeadAttr("keyTime")[0]?.correctName).toBe("keyTimes");
        expect(findDeadAttr("isDraw")).toEqual([]);
    });

    it("種類ごとのものは種類と文脈で引ける", () => {
        expect(findDeadAttr("shadowId", "textBox").length).toBe(1);
        expect(findDeadAttr("shadowId", "static")).toEqual([]);
        expect(findDeadAttr("visibility", "arrange")[0]?.deadReason).toBe("notOutput");
        expect(findDeadAttr("base", "textBox").length).toBe(1);
        expect(findDeadAttr("lcd-flex", "numbering").length).toBe(1);
        expect(findDeadAttr("lcd-arg", "textBox", { parentKind: "root", ancestorKinds: ["root"] }).length).toBe(1);
    });

    it("分類: 定義あり / 効かない / 標準SVG / 未知", () => {
        expect(classifyAttr("textBox", "lcdText").class).toBe("defined");
        expect(classifyAttr("textBox", "shadowId").class).toBe("dead");
        expect(classifyAttr("group", "argDirection").class).toBe("dead");
        expect(classifyAttr("inner", "attributeName", { tagName: "animate" }).class).toBe("standard");
        expect(classifyAttr("textBox", "lcd-unknown").class).toBe("unknown");
    });
});

describe("JSON の中身", () => {
    /** キーを入れ子まで平らにする */
    function flatten(keys: readonly JsonKeyDef[], prefix = ""): JsonKeyDef[] {
        return keys.flatMap((k) => [
            { ...k, key: prefix + k.key },
            ...(k.type.kind === "object" ? flatten(k.type.keys, `${prefix}${k.key}.`) : []),
        ]);
    }

    it("data-style は特別扱いの4キーとよく使う CSS を持ち、キーが重複しない", () => {
        const keys = getStyleKeyDefs();
        const special = keys.filter((k) => k.role === "special").map((k) => k.key);
        expect(special.sort()).toEqual(["isComIcon", "letterSpacing", "stroke", "textAnchor"]);
        for (const css of ["fontFamily", "fontWeight", "fill", "textShadow"]) expect(keys.map((k) => k.key)).toContain(css);
        expect(new Set(keys.map((k) => k.key)).size).toBe(keys.length);
    });

    it("genfunc は rail / platform / train の3つで、引数名が重複せず、選択肢の初期値が選択肢にある", () => {
        expect(getGenfuncDefs().map((g) => g.name)).toEqual(["rail", "platform", "train"]);
        for (const g of getGenfuncDefs()) {
            const flat = flatten(g.params);
            expect(new Set(flat.map((k) => k.key)).size, g.name).toBe(flat.length);
            for (const k of flat) {
                expect(k.description, `${g.name}.${k.key}`).not.toBe("");
                if (k.type.kind === "enum" && k.default !== undefined) {
                    expect(k.type.options.map((o) => o.value), `${g.name}.${k.key}`).toContain(k.default);
                }
            }
        }
    });

    it("generators.js の既定値と、効かない引数の印が survey D の表どおり", () => {
        const rail = flatten(getGenfuncDef("rail")!.params);
        const platform = flatten(getGenfuncDef("platform")!.params);
        const train = flatten(getGenfuncDef("train")!.params);
        const get = (list: JsonKeyDef[], key: string) => list.find((k) => k.key === key);
        expect(rail.length).toBe(19);
        expect(get(rail, "anchorY")?.default).toBe(837);
        expect(get(platform, "colors.topFill")?.default).toBe("#e6e6e6ff");
        expect(get(train, "highlight.height")?.default).toBe(90);
        expect(get(train, "carLength")?.default).toBe(154);
        const dead = [...platform, ...train].filter((k) => k.status === "dead").map((k) => k.key);
        expect(dead.sort()).toEqual(
            ["yellowWidth", "yellowOffset", "yellowDashLength", "colors.yellow", "animate", "animStartX", "animInitialSpeed", "textDrawer"].sort(),
        );
        // createTrain の引数がすべてある（D §1.6）
        for (const key of ["approach", "highlightMixColor", "lineLabel.lineIcon", "lineLabel.name", "lineLabel.eng", "stopDuration", "slideOffset", "slideSpeed", "easing", "wholeLength", "carLabels", "labelStyleNormal", "lineColor"]) {
            expect(get(train, key), key).toBeDefined();
        }
    });
});

describe("置き場所", () => {
    it("全種類に規則がある", () => {
        for (const kind of KIND_IDS) expect(() => getAllowedChildKinds(kind), kind).not.toThrow();
    });

    it("spec.md §4 の置ける場所", () => {
        expect(getAllowedChildKinds("root")).toEqual(expect.arrayContaining(["funcDef", "defs", "underlay", "text", "generate", "mulShadow"]));
        expect(getAllowedChildKinds("arrange")).toEqual(
            expect.arrayContaining(["arrangeArea", "arrange", "slot", "textBox", "numbering", "static", "group"]),
        );
        expect(getAllowedChildKinds("arrange")).not.toContain("text");
        expect(getAllowedChildKinds("arrange")).not.toContain("generate");
        expect(getAllowedChildKinds("group")).toContain("text");
        expect(getAllowedChildKinds("group", { insideContainer: true })).not.toContain("text");
        expect(getAllowedChildKinds("text")).toEqual(["textArea", "textLine"]);
        expect(getAllowedChildKinds("defs")).toEqual(["defsItem"]);
    });

    it("置けない・描かれない場所の判定", () => {
        expect(getPlacement("group", "funcDef").level).toBe("no");
        expect(getPlacement("group", "defs").level).toBe("no");
        expect(getPlacement("arrange", "text").level).toBe("warn");
        expect(getPlacement("slot", "static").level).toBe("warn");
        expect(getPlacement("group", "generate", { insideContainer: true }).level).toBe("warn");
        expect(getPlacement("root", "arrangeArea").level).toBe("warn");
        expect(getPlacement("textBox", "inner").level).toBe("warn");
        expect(getPlacement("root", "textBox").level).toBe("ok");
    });

    it("必須の子要素", () => {
        expect(getRequiredChildren("arrange").map((r) => r.kind)).toEqual(["arrangeArea"]);
        expect(getRequiredChildren("slot").map((r) => r.kind)).toEqual(["slotArea"]);
        expect(getRequiredChildren("text").map((r) => r.kind)).toEqual(["textArea", "textLine"]);
        expect(getRequiredChildren("funcDef").map((r) => r.kind)).toEqual(["funcArea"]);
        expect(getRequiredChildren("group", "root")).toEqual([]);
        expect(getRequiredChildren("group", "slot").map((r) => r.kind)).toEqual(["groupArea"]);
    });
});

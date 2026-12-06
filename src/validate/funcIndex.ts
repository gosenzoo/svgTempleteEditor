// ============================================================
// 関数（lcd-funcDef / lcd-funcCall）の索引と、関数が呼び出し側から受け取る $引数 の計算。
// エンジンの展開（Drawer._resolveFuncCalls）の規則に合わせる（survey A §3）:
// - 登録されるのは svg 直下の lcd-funcDef のうち funcArea を持つものだけ。同じ名前は後のものが使われる。
// - 中身は funcArea 以外の直下の子すべて（funcArea が複数あってもすべて除く）。
// - 展開の順は「名前が最初に登録された順」。中身の中の呼び出しは、その時点の呼ばれる側の中身で展開される。
// ============================================================
import { classifyWithParent } from "../model/classify";
import type { KindId } from "../schema/types";
import { evaluateExpr } from "./expr";
import { expandKeys } from "./path";
import { analyzeTemplate } from "./template";
import { COLOR_LITERAL_RE } from "./values";

/** 登録された関数 */
export interface FuncEntry {
    name: string;
    /** 定義の要素（同じ名前が複数あれば後のもの） */
    def: Element;
    /** 中身（funcArea 以外の直下の要素） */
    content: Element[];
    /** 展開の順（名前が最初に登録された順。0 から） */
    order: number;
}

/** 関数の索引 */
export interface FuncIndex {
    /** 登録された関数（funcArea を持つもの）: 名前 → 情報 */
    registered: Map<string, FuncEntry>;
    /** svg 直下の定義すべて（funcArea の有無によらない）: 名前 → 要素（文書順） */
    allDefs: Map<string, Element[]>;
    /** 関数が呼び出し側から受け取る $引数 の名前（中の呼び出しの分も含む） */
    externalArgs: Map<string, Set<string>>;
}

/** $引数 を使える属性と、その書式 */
export const ARG_ATTR_FORMATS: Readonly<Record<string, "bool" | "num" | "template" | "color" | "lcdArg">> = {
    isDraw: "bool",
    visible: "bool",
    slotNum: "num",
    slotPoint: "num",
    lcdText: "template",
    "lcd-numKey": "template",
    symbolText: "template",
    numberText: "template",
    lineColor: "template",
    outlineWidth: "template",
    "lcd-color": "color",
    "lcd-arg": "lcdArg",
};

/** $パス から引数名（最初のキー）を取り出す */
export function argNameOf(path: string): string {
    return expandKeys(path.slice(1))[0] ?? "";
}

/** 属性の値の中で使われている $引数 の名前（書式に合わせて読む。エンジンが読まない部分は除く） */
export function argNamesIn(format: (typeof ARG_ATTR_FORMATS)[string], value: string): string[] {
    const names: string[] = [];
    const add = (path: string) => {
        const n = argNameOf(path);
        if (n && !names.includes(n)) names.push(n);
    };
    if (format === "bool" || format === "num") {
        if (format === "num" && value.trim() === "auto") return names;
        for (const r of evaluateExpr(value, format).refs) if (!r.ignored && r.path.trim().startsWith("$")) add(r.path.trim());
    } else if (format === "template") {
        for (const r of analyzeTemplate(value).refs) if (r.isArg) add(r.path);
    } else if (format === "color") {
        const t = value.trim();
        if (t.startsWith("$") && !COLOR_LITERAL_RE.test(t)) add(t);
    } else {
        // lcd-arg: 右側（コロンの後）が $ で始まるときだけ（コロンの無い古い書式はエンジンが読まない）
        const c = value.indexOf(":");
        if (c >= 0) {
            const right = value.slice(c + 1).trim();
            if (right.startsWith("$")) add(right);
        }
    }
    return names;
}

/** lcd-arg（名前:パス）で宣言される名前（コロンが無い・名前が空なら null） */
export function lcdArgNameOf(el: Element): string | null {
    const v = el.getAttribute("lcd-arg");
    if (!v || !v.includes(":")) return null;
    const n = v.slice(0, v.indexOf(":")).trim();
    return n || null;
}

/** 関数の中身（funcArea 以外の直下の要素） */
export function funcContent(def: Element): Element[] {
    return Array.from(def.children).filter((c) => c.getAttribute("lcdParts") !== "funcArea");
}

/** 文書から関数の索引を作る */
export function buildFuncIndex(root: Element): FuncIndex {
    const registered = new Map<string, FuncEntry>();
    const allDefs = new Map<string, Element[]>();
    let order = 0;
    for (const child of Array.from(root.children)) {
        // 種類の判定は model の classify に合わせる（ルート直下の lcd-funcDef を持つ g）
        if (classifyWithParent(child, "root" as KindId) !== "funcDef") continue;
        const name = child.getAttribute("lcd-funcDef") ?? "";
        if (!name) continue; // エンジンは名前の無い定義を読まない
        const list = allDefs.get(name) ?? [];
        list.push(child);
        allDefs.set(name, list);
        const hasArea = Array.from(child.children).some((c) => c.getAttribute("lcdParts") === "funcArea");
        if (!hasArea) continue;
        const prev = registered.get(name);
        // 辞書への上書きと同じ: 順は最初の登録のまま、中身は後の定義
        registered.set(name, { name, def: child, content: funcContent(child), order: prev ? prev.order : order++ });
    }
    const index: FuncIndex = { registered, allDefs, externalArgs: new Map() };
    for (const name of Array.from(registered.keys())) externalArgsOf(index, name, new Set());
    return index;
}

/**
 * 関数が呼び出し側から受け取る $引数（中で宣言していない $名前。中で呼ぶ関数の分も含む）。
 * lcd-arg の右側は自分の宣言より外側の引数で解決されるので、自分の宣言名を含めずに判定する。
 */
function externalArgsOf(index: FuncIndex, name: string, visiting: Set<string>): Set<string> {
    const memo = index.externalArgs.get(name);
    if (memo) return memo;
    const entry = index.registered.get(name);
    if (!entry || visiting.has(name)) return new Set();
    visiting.add(name);
    const result = new Set<string>();
    const visit = (el: Element, declared: ReadonlySet<string>) => {
        const own = lcdArgNameOf(el);
        const withOwn = new Set(declared);
        if (own) withOwn.add(own);
        for (const [attr, format] of Object.entries(ARG_ATTR_FORMATS)) {
            const v = el.getAttribute(attr);
            if (v === null) continue;
            const scope = attr === "lcd-arg" ? declared : withOwn;
            for (const n of argNamesIn(format, v)) if (!scope.has(n)) result.add(n);
        }
        const callee = el.getAttribute("lcd-funcCall");
        if (callee !== null) {
            for (const n of Array.from(externalArgsOf(index, callee, visiting))) if (!withOwn.has(n)) result.add(n);
        }
        for (const c of Array.from(el.children)) visit(c, withOwn);
    };
    for (const c of entry.content) visit(c, new Set());
    visiting.delete(name);
    index.externalArgs.set(name, result);
    return result;
}

// 関数（lcd-funcDef / lcd-funcCall）の補助（spec.md §7、docs/survey/A-drawer-core.md §3）。
// - 定義は「ルート直下の lcd-funcDef を持つ g」。基準枠は直下の lcdParts="funcArea"（複数あれば最後）。
// - 同じ名前の定義が複数あると、エンジンは後のものを使う（名前をキーにした辞書に上書きで入れるため）。

import { Box, getBBox } from "./geometry/bbox";
import { fmt, parseNum } from "./geometry/number";
import { planTranslate } from "./geometry/transform";
import { ModelError, Result, SvgDocument } from "./document";
import { formatAttribute } from "./xml";
import { ALL_ATTR_DEFS } from "../schema/index";
import type { ValueFormat } from "../schema/types";

export interface FuncDefInfo {
    /** 定義の g の ID */
    id: string;
    name: string;
    /** funcArea の rect の ID（無ければ null。その定義はエンジンに登録されない） */
    areaId: string | null;
    /** funcArea の範囲（属性の値。未指定は 0） */
    area: Box | null;
    /** 同じ名前の定義が後にもある（この定義はエンジンに使われない） */
    shadowed: boolean;
}

/** ルート直下の関数定義の要素 */
function funcDefElements(doc: SvgDocument): Element[] {
    return Array.from(doc.root.children).filter((c) => c.localName === "g" && c.hasAttribute("lcd-funcDef"));
}

/** 定義の直下の funcArea（複数あれば最後。Drawer.js:73-95） */
export function funcAreaOf(def: Element): Element | null {
    let area: Element | null = null;
    for (const c of Array.from(def.children)) if (c.getAttribute("lcdParts") === "funcArea") area = c;
    return area;
}

/** funcArea の範囲（エンジンと同じく parseFloat、未指定は 0） */
export function funcAreaBox(area: Element): Box {
    return {
        x: parseNum(area.getAttribute("x")) ?? 0,
        y: parseNum(area.getAttribute("y")) ?? 0,
        width: parseNum(area.getAttribute("width")) ?? 0,
        height: parseNum(area.getAttribute("height")) ?? 0,
    };
}

/** 関数定義の一覧（文書順） */
export function listFuncDefs(doc: SvgDocument): FuncDefInfo[] {
    const els = funcDefElements(doc);
    return els.map((el, i) => {
        const name = el.getAttribute("lcd-funcDef") ?? "";
        const area = funcAreaOf(el);
        return {
            id: doc.idOf(el),
            name,
            areaId: area ? doc.idOf(area) : null,
            area: area ? funcAreaBox(area) : null,
            shadowed: els.slice(i + 1).some((o) => o.getAttribute("lcd-funcDef") === name),
        };
    });
}

/** 名前から定義を引く（同名が複数ならエンジンと同じく後のもの） */
export function findFuncDef(doc: SvgDocument, name: string): FuncDefInfo | null {
    const list = listFuncDefs(doc).filter((d) => d.name === name);
    return list.length ? list[list.length - 1] : null;
}

/** 呼び出し（lcd-funcCall を持つ要素。任意の深さ）の ID と関数名 */
export function listFuncCalls(doc: SvgDocument): Array<{ id: string; name: string }> {
    return Array.from(doc.root.querySelectorAll("[lcd-funcCall]")).map((el) => ({
        id: doc.idOf(el),
        name: el.getAttribute("lcd-funcCall") ?? "",
    }));
}

/**
 * 関数定義を svg の末尾に追加する。funcArea の左上は (0, 0)（spec.md §7「データ上の置き場所」）。
 * @param size funcArea の大きさ（既定 400×200）
 */
export function addFuncDef(
    doc: SvgDocument,
    name: string,
    size: { width: number; height: number } = { width: 400, height: 200 },
): Result<{ id: string; areaId: string }> {
    if (!name) return { ok: false, message: "関数名が空です" };
    if (findFuncDef(doc, name)) return { ok: false, message: `同じ名前の関数があります: ${name}` };
    const xml =
        `<g${formatAttribute("lcd-funcDef", name)}>` +
        `<rect lcdParts="funcArea" x="0" y="0" width="${fmt(size.width)}" height="${fmt(size.height)}" fill="none" />` +
        `</g>`;
    const r = doc.insertXml(xml, { parentId: doc.rootId });
    if (!r.ok) return r;
    const id = r.ids[0];
    const areaId = doc.childIds(id)[0];
    return { ok: true, id, areaId };
}

/** 関数の名前を変え、呼び出し側の lcd-funcCall も同じ名前に書き換える（1つの操作） */
export function renameFuncDef(doc: SvgDocument, defId: string, newName: string): Result<{ updatedCalls: number }> {
    const def = doc.getElement(defId);
    if (!def || !def.hasAttribute("lcd-funcDef")) return { ok: false, message: "関数定義が見つかりません" };
    if (!newName) return { ok: false, message: "関数名が空です" };
    const oldName = def.getAttribute("lcd-funcDef") ?? "";
    if (oldName === newName) return { ok: true, updatedCalls: 0 };
    if (findFuncDef(doc, newName)) return { ok: false, message: `同じ名前の関数があります: ${newName}` };
    // 同じ旧名の定義が他にもあるときは、呼び出しがどちらを指すか曖昧になる
    const sameOld = listFuncDefs(doc).filter((d) => d.name === oldName);
    let updated = 0;
    doc.transaction(`関数名の変更 ${oldName} → ${newName}`, () => {
        doc.setAttribute(defId, "lcd-funcDef", newName);
        if (sameOld.length > 1) return; // 他に同名の定義が残るので呼び出しは書き換えない
        for (const c of listFuncCalls(doc)) {
            if (c.name === oldName) {
                doc.setAttribute(c.id, "lcd-funcCall", newName);
                updated++;
            }
        }
    });
    return { ok: true, updatedCalls: updated };
}

/** 関数定義を削除する。呼び出しは残す（数を返す。UI が警告に使う） */
export function deleteFuncDef(doc: SvgDocument, defId: string): Result<{ remainingCalls: number }> {
    const def = doc.getElement(defId);
    if (!def || !def.hasAttribute("lcd-funcDef")) return { ok: false, message: "関数定義が見つかりません" };
    const name = def.getAttribute("lcd-funcDef") ?? "";
    const r = doc.remove([defId]);
    if (!r.ok) return r;
    const remaining = findFuncDef(doc, name) ? 0 : listFuncCalls(doc).filter((c) => c.name === name).length;
    return { ok: true, remainingCalls: remaining };
}

/** funcArea の左上を (0, 0) へ移す（中身ごと平行移動。spec.md §7「左上へ移す」） */
export function moveFuncAreaToOrigin(doc: SvgDocument, defId: string): Result<{ dx: number; dy: number }> {
    const def = doc.getElement(defId);
    if (!def || !def.hasAttribute("lcd-funcDef")) return { ok: false, message: "関数定義が見つかりません" };
    const area = funcAreaOf(def);
    if (!area) return { ok: false, message: "funcArea がありません" };
    const box = funcAreaBox(area);
    const dx = -box.x;
    const dy = -box.y;
    if (dx === 0 && dy === 0) return { ok: true, dx, dy };
    try {
        doc.execute("関数を左上へ移す", (tx) => {
            for (const c of Array.from(def.children)) {
                for (const p of planTranslate(c, dx, dy).patches) tx.setAttr(p.el, p.name, p.value);
            }
        });
    } catch (e) {
        if (e instanceof ModelError) return { ok: false, message: e.message };
        throw e;
    }
    return { ok: true, dx, dy };
}

/** funcArea の範囲（無ければ中身の範囲） */
export function funcCanvasBox(doc: SvgDocument, defId: string): Box | null {
    const def = doc.getElement(defId);
    if (!def) return null;
    const area = funcAreaOf(def);
    return area ? funcAreaBox(area) : getBBox(def).box;
}

// ---------------------------------------------------------------------------
// 引数と循環
// ---------------------------------------------------------------------------

/**
 * $引数 を使える属性の名前 → 値の書式（定義表で args が allowed / containerOnly のもの）。
 * これ以外の属性（文字だけの lcdText 以外の属性、genfunc-params など）の `$` は引数として数えない。
 */
let argAttrFormats: Map<string, ValueFormat> | null = null;
function getArgAttrFormats(): Map<string, ValueFormat> {
    if (!argAttrFormats) {
        argAttrFormats = new Map();
        for (const d of ALL_ATTR_DEFS) {
            if (d.args === "allowed" || d.args === "containerOnly") argAttrFormats.set(d.name, d.format);
        }
    }
    return argAttrFormats;
}

/** `$名前.キー[0]` の名前の部分（$ の直後から . か [ の前まで）。$ で始まらなければ null */
function dollarNameOf(path: string): string | null {
    const m = /^\$([^.[\]\s]+)/.exec(path.trim());
    return m ? m[1] : null;
}

/**
 * 属性の値の中で使われている $引数 の名前（書式に合わせて読む。04a §11 の申し送りの修正）。
 * - 論理式・数式: 式の区切り（半角スペース・括弧・! == < > + - * /）で分けた語のうち $ で始まるもの
 * - テンプレート: #{…} の中身が $ で始まるもの（#{ } で囲まない $ は文字のまま出るので数えない）
 * - 変数パス: lcd-arg は「:」の右側、lcd-color は値全体が $ で始まるとき
 * 確認モジュール（src/validate の funcIndex.argNamesIn）と同じ規則の簡易版（読まれない残りの字句の区別はしない）。
 */
export function dollarNamesInAttr(name: string, value: string): string[] {
    const format = getArgAttrFormats().get(name);
    if (!format) return [];
    const out: string[] = [];
    const add = (path: string) => {
        const n = dollarNameOf(path);
        if (n && !out.includes(n)) out.push(n);
    };
    if (format === "boolExpr" || format === "numExpr") {
        if (format === "numExpr" && value.trim() === "auto") return out;
        for (const w of value.split(/==| |\(|\)|!|<|>|\+|-|\*|\//)) if (w.startsWith("$")) add(w);
    } else if (format === "template") {
        const re = /#\{([^}]+)\}/g;
        let m: RegExpExecArray | null;
        while ((m = re.exec(value)) !== null) add(m[1]);
    } else if (format === "varPath") {
        if (name === "lcd-arg") {
            // コロンの無い古い書き方はエンジンが読まない
            const c = value.indexOf(":");
            if (c >= 0) add(value.slice(c + 1));
        } else add(value);
    }
    return out;
}

/** 要素と子孫の属性から、$引数 として読まれる `$名前` を集める（出現順、重複なし。書式に合わせて読む） */
export function extractDollarNames(el: Element): string[] {
    const names: string[] = [];
    const walk = (e: Element) => {
        for (const a of Array.from(e.attributes)) {
            for (const n of dollarNamesInAttr(a.name, a.value)) if (!names.includes(n)) names.push(n);
        }
        for (const c of Array.from(e.children)) walk(c);
    };
    walk(el);
    return names;
}

/** 関数の中の lcd-arg（`名前:パス`）で宣言される名前（関数の中だけで使う引数） */
export function extractLocalArgNames(el: Element): string[] {
    const names: string[] = [];
    const walk = (e: Element) => {
        const v = e.getAttribute("lcd-arg");
        if (v !== null) {
            const colon = v.indexOf(":");
            if (colon > 0) {
                const n = v.slice(0, colon).trim();
                if (n && !names.includes(n)) names.push(n);
            }
        }
        for (const c of Array.from(e.children)) walk(c);
    };
    walk(el);
    return names;
}

/**
 * 関数の引数の一覧。
 * - used: 中で使われている `$名前` すべて
 * - local: 中の lcd-arg で宣言されている名前
 * - external: used のうち local でないもの（呼び出し側から渡す必要がある引数）
 */
export function funcArgs(doc: SvgDocument, defId: string): { used: string[]; local: string[]; external: string[] } {
    const def = doc.getElement(defId);
    if (!def) return { used: [], local: [], external: [] };
    const used = extractDollarNames(def);
    const local = extractLocalArgNames(def);
    return { used, local, external: used.filter((n) => !local.includes(n)) };
}

/** 関数ごとに、その中から呼んでいる関数名 */
export function funcCallGraph(doc: SvgDocument): Map<string, string[]> {
    const g = new Map<string, string[]>();
    for (const def of funcDefElements(doc)) {
        const name = def.getAttribute("lcd-funcDef") ?? "";
        const callees = g.get(name) ?? [];
        for (const c of Array.from(def.querySelectorAll("[lcd-funcCall]"))) {
            const n = c.getAttribute("lcd-funcCall") ?? "";
            if (!callees.includes(n)) callees.push(n);
        }
        g.set(name, callees);
    }
    return g;
}

/**
 * 呼び出しの循環を見つける（自分自身の呼び出しも含む）。
 * @returns 循環ごとの関数名の列（例: ["a", "b"] は a → b → a）。同じ循環は1回だけ
 */
export function detectCallCycles(doc: SvgDocument): string[][] {
    const g = funcCallGraph(doc);
    const cycles: string[][] = [];
    const seen = new Set<string>();
    const state = new Map<string, 1 | 2>(); // 1: 探索中, 2: 済み
    const stack: string[] = [];
    const dfs = (n: string) => {
        state.set(n, 1);
        stack.push(n);
        for (const m of g.get(n) ?? []) {
            if (!g.has(m)) continue; // 未定義の関数
            if (state.get(m) === 1) {
                const cyc = stack.slice(stack.indexOf(m));
                // 回転させても同じ循環は1回だけ数える
                const minIdx = cyc.indexOf([...cyc].sort()[0]);
                const norm = [...cyc.slice(minIdx), ...cyc.slice(0, minIdx)];
                const key = norm.join("\u0000");
                if (!seen.has(key)) {
                    seen.add(key);
                    cycles.push(norm);
                }
            } else if (!state.has(m)) dfs(m);
        }
        stack.pop();
        state.set(n, 2);
    };
    for (const n of Array.from(g.keys())) if (!state.has(n)) dfs(n);
    return cycles;
}

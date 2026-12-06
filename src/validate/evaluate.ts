// ============================================================
// その場の評価（spec.md §6.3「その場で評価した結果（真偽・展開後の文字列・配列の件数）を欄の下に表示する」）。
// エンジンと同じ規則で、入力途中の値を評価する。値が分からないとき（変数リストが無い、
// 関数の呼び出し元が分からず $引数 の値が不明など）は available: false と理由を返す。
// ============================================================
import { classifyAttr } from "../schema/index";
import type { ElemInfo } from "./analyze";
import { lcdArgEffective, resolveLcdArgPath } from "./analyze";
import { argsRecord, isDrawerVisible, refKnown, schemaCtx, templateKnown, type Env } from "./attrChecks";
import { evaluateExpr } from "./expr";
import { argNameOf } from "./funcIndex";
import { drawerResolveValue, expandKeys, kindOfValue, makeResolveValue, resolveDrawParam, summarizeValue } from "./path";
import { analyzeTemplate, expandTemplate, splitIconText, splitTextLines, type IconTextUnit } from "./template";
import { COLOR_LITERAL_RE, expandGenfuncParams, isPlainObject, parseJsonWithPosition } from "./values";

/** その場の評価の結果 */
export interface AttrEvaluation {
    /** 評価できたか（false なら display に理由） */
    available: boolean;
    /** 結果の種類: bool = 真偽、number = 数値、text = 文字列、value = 変数の値、json = JSON、none = 評価しない属性 */
    kind: "bool" | "number" | "text" | "value" | "json" | "none";
    /** 入力欄の下に出す文（例「真」「12」「"次は渋谷"」「配列 8件」） */
    display: string;
    /** 評価した値 */
    value?: unknown;
    /** 補足（構文の誤りがあってもエンジンが読む範囲で評価した、四捨五入した値など） */
    note?: string;
    /** 値が配列のときの件数（lcd-arg の複製の数など） */
    arrayLength?: number;
    /** lcdText の文中アイコンの分割（行ごと） */
    iconLines?: IconTextUnit[][];
}

const none = (display = ""): AttrEvaluation => ({ available: false, kind: "none", display });

/** 値が分からない理由 */
function unknownReason(env: Env, info: ElemInfo, paths: readonly string[]): string | null {
    for (const p of paths) {
        if (refKnown(env, info, p)) continue;
        const t = p.trim();
        if (t.startsWith("$")) {
            const b = info.scope.get(argNameOf(t));
            if (!b) return `$${argNameOf(t)} の値が分からない（関数の呼び出し元が無い。引数の試験値を指定すると評価できる）`;
            return `$${b.name} の値が分からない（${env.opts.hasVars ? "配列が空" : "変数リストが読み込まれていない"}）`;
        }
        return "変数リストが読み込まれていない";
    }
    return null;
}

/** 属性を評価する（Env と要素の文脈は analyze.ts の結果を使う） */
export function evaluateAttribute(env: Env, info: ElemInfo, name: string, value: string): AttrEvaluation {
    const c = classifyAttr(info.kind, name, schemaCtx(info));
    if (c.class !== "defined") return none();
    const def = c.def;
    const args = argsRecord(info.scope);
    const dp = env.opts.drawParams;

    switch (def.format) {
        case "boolExpr":
        case "numExpr": {
            const mode = def.format === "boolExpr" ? "bool" : "num";
            if (mode === "num" && name === "slotPoint" && value.trim() === "auto") {
                return { available: true, kind: "number", display: "auto（空いているスロットに順に割り当てる）", value: "auto" };
            }
            const drawer = isDrawerVisible(info, name);
            const r = evaluateExpr(value, mode, drawer ? drawerResolveValue(dp) : makeResolveValue(dp, args));
            const reason = unknownReason(env, info, r.refs.filter((x) => !x.ignored).map((x) => x.path));
            if (reason) return { available: false, kind: mode === "bool" ? "bool" : "number", display: reason };
            const note = r.hasError
                ? `構文に誤りがあるので、エンジンが読む範囲（${value.slice(0, r.tokens[r.consumed]?.start ?? value.length).trim() || "なし"}）で評価した結果`
                : undefined;
            if (mode === "bool") {
                const res: AttrEvaluation = { available: true, kind: "bool", display: r.value ? "真" : "偽", value: r.value };
                if (note) res.note = note;
                return res;
            }
            const v = r.value as number;
            const rounded = Math.round(v);
            let display = isNaN(v) ? "NaN（数値にならない）" : String(v);
            let extra: string | undefined;
            if (!isNaN(v) && rounded !== v) extra = `四捨五入して ${rounded}`;
            if (name === "slotNum" && (isNaN(v) || rounded <= 0)) extra = "1 として扱われる";
            if (name === "slotPoint" && isNaN(v)) extra = "この要素は描かれない";
            if (extra) display += `（${extra}）`;
            const res: AttrEvaluation = { available: true, kind: "number", display, value: v };
            if (note) res.note = note;
            return res;
        }
        case "template": {
            const tpl = analyzeTemplate(value);
            if (!templateKnown(env, info, tpl)) {
                return { available: false, kind: "text", display: unknownReason(env, info, tpl.refs.map((r) => r.path)) ?? "" };
            }
            const s = expandTemplate(value, dp, args);
            const res: AttrEvaluation = { available: true, kind: "text", display: s === "" ? "（空。何も描かれない）" : JSON.stringify(s), value: s };
            if (name === "lcdText" && !(info.kind === "textBox" && info.el.getAttribute("axis") === "vertical")) {
                const lines = info.kind === "text" ? splitTextLines(s) : [s];
                const splits = lines.map(splitIconText);
                if (splits.some((sp) => sp.mode === "icon")) {
                    res.iconLines = splits.map((sp) => sp.units);
                    if (splits.some((sp) => sp.mode === "icon" && !sp.paired)) res.note = "「:」が対になっていない行は描かれない";
                }
                if (info.kind === "text" && lines.length > 1) res.note = `${lines.length}行${res.note ? `。${res.note}` : ""}`;
            }
            return res;
        }
        case "varPath": {
            const t = value.trim();
            if (name === "lcd-arg") {
                if (!value.includes(":")) return none();
                const right = value.slice(value.indexOf(":") + 1).trim();
                const r = resolveLcdArgPath(right, { ...info.ctx }, env.opts);
                if (!r.known) return { available: false, kind: "value", display: unknownReason(env, info, [right]) ?? "値が分からない" };
                if (!Array.isArray(r.value)) {
                    return { available: true, kind: "value", display: `${summarizeValue(r.value)}（配列でないので複製しない）`, value: r.value };
                }
                const eff = lcdArgEffective(info.ctx);
                return {
                    available: true,
                    kind: "value",
                    display: `配列 ${r.value.length}件${eff ? `（${r.value.length}個に複製）` : "（この場所では複製されない）"}`,
                    value: r.value,
                    arrayLength: r.value.length,
                };
            }
            if (t === "") return none();
            if (COLOR_LITERAL_RE.test(t)) return { available: true, kind: "value", display: `${t}（色のリテラル）`, value: t };
            if (!refKnown(env, info, t)) return { available: false, kind: "value", display: unknownReason(env, info, [t]) ?? "" };
            let v: unknown;
            if (t.startsWith("$")) {
                const b = info.scope.get(argNameOf(t));
                v = b && b.known && !b.broken ? resolveArgFrom(b.sample, expandKeys(t.slice(1)).slice(1)) : undefined;
            } else v = resolveDrawParam(t, dp);
            const k = kindOfValue(v);
            const res: AttrEvaluation = { available: true, kind: "value", display: summarizeValue(v), value: v };
            if (k === "array") {
                res.arrayLength = (v as unknown[]).length;
                res.display = `配列 ${res.arrayLength}件（先頭 ${summarizeValue((v as unknown[])[0])} を使う）`;
            }
            if (k === "undefined") res.display = "未定義（色は付かない）";
            return res;
        }
        case "jsonRef": {
            const parsed = parseJsonWithPosition(value);
            if (!parsed.ok) return { available: false, kind: "json", display: "JSON として読めない" };
            if (!env.opts.hasVars && JSON.stringify(parsed.value).includes("#{")) return { available: false, kind: "json", display: "変数リストが読み込まれていない" };
            const expanded = expandGenfuncParams(parsed.value, dp);
            const text = JSON.stringify(expanded);
            return {
                available: true,
                kind: "json",
                display: text.length > 120 ? `${text.slice(0, 119)}…` : text,
                value: expanded,
                note: isPlainObject(parsed.value) ? "未定義の \"#{変数}\" の引数は省かれ、既定値が使われる" : undefined,
            };
        }
        default:
            return none();
    }
}

/** 値をキーの並びで辿る */
function resolveArgFrom(v: unknown, keys: readonly string[]): unknown {
    for (const k of keys) {
        if (v === null || v === undefined) return undefined;
        v = (v as Record<string, unknown>)[k];
    }
    return v;
}

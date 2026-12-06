// ============================================================
// 変数の候補（spec.md §6.3「変数が使える欄は、読み込んだ変数リストから候補を選べる」）。
// 変数リストを辿ってパスの一覧（型・値の要約つき）を作り、欄の書式に合わせて絞る。
// 有効な $引数（lcd-arg で複製された要素の中など）とその中のキーも候補に入れる。
// ============================================================
import type { AttrDef } from "../schema/types";
import { kindOfValue, summarizeValue, type ValueKind } from "./path";
import type { ArgBinding } from "./types";

/**
 * 候補の書式:
 * - boolExpr: 論理式（真偽・数値・文字列・.length）
 * - numExpr: 数式（数値・数値の文字列・.length）
 * - template: テンプレート（文字列・数値・真偽・.length）
 * - color: lcd-color（文字列・文字列の配列）
 * - lcdArg: lcd-arg の右側（配列だけ）
 * - jsonRef: genfunc-params の "#{変数}"（何でも。$引数 は使えない）
 * - any: 絞らない
 */
export type CandidateFormat = "boolExpr" | "numExpr" | "template" | "color" | "lcdArg" | "jsonRef" | "any";

/** 候補1件 */
export interface VariableCandidate {
    /** パス（例 "whole.nowStation.name"、"$dispStation.name.length"） */
    path: string;
    /** 欄に入れる文字（テンプレートは "#{…}" で囲む） */
    insertText: string;
    /** 値の型（$引数 の値が分からないときは "unknown"） */
    type: ValueKind | "unknown";
    /** 値の要約（例 "\"渋谷\""、"配列 8件"） */
    summary: string;
    /** $引数 か */
    isArg: boolean;
    /** 配列の件数（配列のとき） */
    length?: number;
}

/** 候補の作り方の指定 */
export interface CandidateOptions {
    format: CandidateFormat;
    /** 有効な $引数（DocumentAnalysis.scopeOf(id).args） */
    scopeArgs?: readonly ArgBinding[];
    /** 辿る深さ（既定 6） */
    maxDepth?: number;
    /** 候補の最大数（既定 3000） */
    limit?: number;
}

/** 属性の定義から候補の書式を決める（変数を使えない欄は null） */
export function candidateFormatFor(def: AttrDef): CandidateFormat | null {
    if (def.name === "lcd-arg") return "lcdArg";
    if (def.name === "lcd-color") return "color";
    switch (def.format) {
        case "boolExpr":
        case "numExpr":
        case "template":
        case "jsonRef":
            return def.format;
        case "varPath":
            return "any";
        default:
            return null;
    }
}

/** 値が書式の候補に合うか */
function accepts(format: CandidateFormat, v: unknown, viaLength: boolean): boolean {
    const k = kindOfValue(v);
    switch (format) {
        case "boolExpr":
            return viaLength || k === "boolean" || k === "number" || k === "string" || k === "null";
        case "numExpr":
            return viaLength || k === "number" || k === "boolean" || (k === "string" && (v as string).trim() !== "" && !isNaN(Number(v)));
        case "template":
            return viaLength || k === "string" || k === "number" || k === "boolean";
        case "color":
            return k === "string" || (k === "array" && (v as unknown[]).every((x) => typeof x === "string"));
        case "lcdArg":
            return k === "array";
        default:
            return true;
    }
}

/** 欄に入れる文字 */
function insertTextFor(format: CandidateFormat, path: string): string {
    return format === "template" || format === "jsonRef" ? `#{${path}}` : path;
}

/**
 * 変数の候補の一覧を作る。
 * 配列は最初の要素だけを [0] として辿り、配列と文字列には .length も出す（論理式・数式・テンプレートのとき）。
 */
export function listVariableCandidates(drawParams: unknown, options: CandidateOptions): VariableCandidate[] {
    const { format } = options;
    const maxDepth = options.maxDepth ?? 6;
    const limit = options.limit ?? 3000;
    const out: VariableCandidate[] = [];
    const lengthOk = format === "boolExpr" || format === "numExpr" || format === "template";

    const add = (path: string, v: unknown, isArg: boolean, viaLength = false) => {
        if (out.length >= limit || !accepts(format, v, viaLength)) return;
        const k = kindOfValue(v);
        const c: VariableCandidate = { path, insertText: insertTextFor(format, path), type: k, summary: summarizeValue(v), isArg };
        if (k === "array") c.length = (v as unknown[]).length;
        out.push(c);
    };
    const walk = (v: unknown, path: string, depth: number, isArg: boolean) => {
        if (out.length >= limit) return;
        if (path) add(path, v, isArg);
        if (depth >= maxDepth) return;
        const k = kindOfValue(v);
        if (k === "array") {
            const arr = v as unknown[];
            if (lengthOk && path) add(`${path}.length`, arr.length, isArg, true);
            if (arr.length > 0) walk(arr[0], `${path}[0]`, depth + 1, isArg);
        } else if (k === "object") {
            for (const [key, child] of Object.entries(v as Record<string, unknown>)) {
                // 式の区切りになる文字を含むキーは式の中で参照できないので出さない
                if (/[\s()!<>+\-*/=[\].]/.test(key)) continue;
                walk(child, path ? `${path}.${key}` : key, depth + 1, isArg);
            }
        } else if (k === "string" && lengthOk && path) {
            add(`${path}.length`, (v as string).length, isArg, true);
        }
    };

    // $引数（内側の宣言が優先。genfunc-params では使えない）
    if (format !== "jsonRef" && options.scopeArgs) {
        const seen = new Set<string>();
        for (const b of [...options.scopeArgs].reverse()) {
            if (seen.has(b.name)) continue;
            seen.add(b.name);
            if (b.known && !b.broken) walk(b.sample, `$${b.name}`, 0, true);
            else if (format !== "lcdArg" || !b.known) {
                out.push({ path: `$${b.name}`, insertText: insertTextFor(format, `$${b.name}`), type: "unknown", summary: "値が分からない", isArg: true });
            }
        }
    }
    if (drawParams !== undefined && drawParams !== null) walk(drawParams, "", 0, false);
    return out;
}

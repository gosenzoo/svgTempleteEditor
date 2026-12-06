// ============================================================
// 変数パスの解決（ドット記法・[0]・.length・$引数）。
// エンジンの解決関数は経路で3種類ある（survey A §5.3）ので、それぞれを書き写す。
// - LcdPartsObj.resolveDrawParam / resolveArgToken / makeResolveValue（ドット・ブラケット・$引数）
// - Drawer._resolveValue（arrange・slot の外の visible。ドット記法だけ。$引数 と [0] は解決できない）
// - LcdPartsObj.resolveTemplate（#{…}。template.ts）
// ============================================================

/** ドット記法とブラケット記法をキーの並びにする（LcdPartsObj._expandKeys と同じ） */
export function expandKeys(token: string): string[] {
    const keys: string[] = [];
    for (const part of token.split(".")) {
        // "[" と "]" で分け、空の部分は捨てる
        for (const seg of part.split(/[[\]]/)) {
            if (seg !== "") keys.push(seg);
        }
    }
    return keys;
}

/** 値のプロパティを辿る（null / undefined なら undefined。エンジンと同じく JS のプロパティとして読む） */
function step(val: unknown, key: string): unknown {
    if (val === null || val === undefined) return undefined;
    return (val as Record<string, unknown>)[key];
}

/** 変数リストをパスで辿る（LcdPartsObj.resolveDrawParam と同じ） */
export function resolveDrawParam(token: string, drawParams: unknown): unknown {
    if (!token) return undefined;
    let val = drawParams;
    for (const key of expandKeys(token)) {
        if (val === null || val === undefined) return undefined;
        val = step(val, key);
    }
    return val;
}

/** $引数 のパスを引数から辿る（LcdPartsObj.resolveArgToken と同じ） */
export function resolveArgToken(token: string, args: Readonly<Record<string, unknown>>): unknown {
    if (!token.startsWith("$")) return undefined;
    const keys = expandKeys(token.slice(1));
    let val: unknown = args[keys[0]];
    for (let i = 1; i < keys.length; i++) {
        if (val === null || val === undefined) return undefined;
        val = step(val, keys[i]);
    }
    return val;
}

/** 論理式・数式の識別子の解決（LcdPartsObj.makeResolveValue と同じ） */
export function makeResolveValue(drawParams: unknown, args: Readonly<Record<string, unknown>>): (token: string) => unknown {
    return (token: string) => {
        token = token.trim();
        if (token === "true") return true;
        if (token === "false") return false;
        const num = Number(token);
        if (token !== "" && !isNaN(num)) return num;
        if (token.startsWith("$")) return resolveArgToken(token, args);
        return resolveDrawParam(token, drawParams);
    };
}

/** arrange・slot の外の visible の識別子の解決（Drawer._resolveValue と同じ。ドット記法だけ） */
export function drawerResolveValue(drawParams: unknown): (token: string) => unknown {
    return (token: string) => {
        token = token.trim();
        if (token === "true") return true;
        if (token === "false") return false;
        const num = Number(token);
        if (token !== "" && !isNaN(num)) return num;
        let val = drawParams;
        for (const key of token.split(".")) {
            if (val === null || val === undefined) return undefined;
            val = step(val, key);
        }
        return val;
    };
}

/** パスを辿った結果（どこで途切れたか） */
export interface PathTrace {
    /** 辿った結果の値 */
    value: unknown;
    /** 値がある（undefined でない） */
    found: boolean;
    /** 途切れたキーの番号（keys の中。found なら -1） */
    missingAt: number;
    keys: string[];
}

/**
 * 値をキーの並びで辿り、どこで途切れたかを返す（存在の確認と、利用者向けの説明に使う）。
 * 辿り方は resolveDrawParam と同じ。
 */
export function tracePath(root: unknown, keys: readonly string[]): PathTrace {
    let val = root;
    for (let i = 0; i < keys.length; i++) {
        const next = step(val, keys[i]);
        if (next === undefined) return { value: undefined, found: false, missingAt: i, keys: [...keys] };
        val = next;
    }
    return { value: val, found: val !== undefined, missingAt: val === undefined ? 0 : -1, keys: [...keys] };
}

/** キーの並びを利用者向けのパスに戻す（数字のキーは [n]） */
export function joinKeys(keys: readonly string[], prefix = ""): string {
    let out = prefix;
    keys.forEach((k, i) => {
        if (/^\d+$/.test(k)) out += `[${k}]`;
        else out += i === 0 && !prefix ? k : `.${k}`;
    });
    return out;
}

/** パスの書き方の問題 */
export interface PathSyntaxProblem {
    message: string;
}

/** パスの正しい書き方: 名前 ( .名前 | [数字] )* （先頭の $ は引数） */
const PATH_RE = /^\$?[^.[\]\s]+(?:\.[^.[\]\s]+|\[\d+\])*$/;

/**
 * パスの書き方を確かめる。エンジンは崩れた書き方も黙って読む（a..b → a.b、a[0 → a.0）ので、
 * 意図と違う可能性がある書き方を警告する。
 */
export function checkPathSyntax(path: string): PathSyntaxProblem | null {
    if (path === "" || path === "$") return { message: "パスが空。" };
    if (PATH_RE.test(path)) return null;
    if (/\s/.test(path)) return { message: `パス「${path}」に空白がある。変数のパスには空白を入れない。` };
    const inBracket = /\[([^\]]*)\]/.exec(path);
    if (inBracket && !/^\d+$/.test(inBracket[1])) {
        return {
            message: `[ ] の中には数字だけを書く（「[${inBracket[1]}]」は変数ではなく名前「${inBracket[1]}」として読まれる）。`,
        };
    }
    return {
        message: `パス「${path}」の書き方が崩れている（エンジンは「${joinKeys(expandKeys(path.replace(/^\$/, "")), path.startsWith("$") ? "$" : "")}」と読む）。名前を . でつなぎ、配列の番号は [0] と書く。`,
    };
}

/** 値の型（候補・説明の表示用） */
export type ValueKind = "string" | "number" | "boolean" | "null" | "array" | "object" | "undefined" | "other";

/** 値の型を返す */
export function kindOfValue(v: unknown): ValueKind {
    if (v === null) return "null";
    if (Array.isArray(v)) return "array";
    const t = typeof v;
    if (t === "string" || t === "number" || t === "boolean" || t === "undefined") return t;
    if (t === "object") return "object";
    return "other";
}

/** 値を短く要約する（入力欄の候補・評価結果の表示用） */
export function summarizeValue(v: unknown, max = 40): string {
    const k = kindOfValue(v);
    const cut = (s: string) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);
    switch (k) {
        case "string":
            return cut(JSON.stringify(v));
        case "number":
        case "boolean":
            return String(v);
        case "null":
            return "null";
        case "undefined":
            return "未定義";
        case "array":
            return `配列 ${(v as unknown[]).length}件`;
        case "object":
            return `{${cut(Object.keys(v as object).join(", "))}}`;
        default:
            return cut(String(v));
    }
}

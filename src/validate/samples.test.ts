// 実テンプレート（public/samples の16件）を、サンプルの変数リスト・アイコン辞書で確かめ、結果を集計する試験。
// 実際に動いているテンプレートなので、error は「本当の誤り」（survey D §2.9 のテンプレートの誤記など）だけのはず。
// 残る error / warning の内訳は docs/design/04a-validate.md §8 に記録している。
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { SvgDocument } from "../model/document";
import { validateDocument, type Issue } from "./index";

const SAMPLES = join(import.meta.dirname, "..", "..", "public", "samples");
const drawParams = JSON.parse(readFileSync(join(SAMPLES, "drawParams.json"), "utf8"));
const iconList = JSON.parse(readFileSync(join(SAMPLES, "iconList.json"), "utf8"));
const presetKeys = readdirSync(join(SAMPLES, "..", "iconPresets"))
    .filter((f) => /^N_.*\.svg$/.test(f))
    .map((f) => f.replace(/\.svg$/, ""));

/** public/samples の下の .svg をすべて集める */
function listSvg(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) return listSvg(p);
        return name.endsWith(".svg") ? [p] : [];
    });
}

const files = listSvg(SAMPLES).map((f) => ({ name: relative(SAMPLES, f).replace(/\\/g, "/"), text: readFileSync(f, "utf8") }));

/** 確かめた結果（ファイルごと） */
function run(withVars: boolean) {
    return files.map(({ name, text }) => {
        const r = SvgDocument.parse(text);
        if (!r.ok) throw new Error(`${name}: ${r.message}`);
        const doc = r.doc;
        const issues = validateDocument(doc, withVars ? { drawParams, iconList, presetKeys } : {});
        return { name, doc, issues };
    });
}

/** 集計: ファイル → level:code → 件数 */
function tally(results: ReturnType<typeof run>) {
    const out: Record<string, Record<string, number>> = {};
    for (const { name, issues } of results) {
        const t: Record<string, number> = {};
        for (const i of issues) t[`${i.level}:${i.code}`] = (t[`${i.level}:${i.code}`] ?? 0) + 1;
        out[name] = t;
    }
    return out;
}

/** 1件を読みやすく（要素の開始タグの先頭と属性の値） */
function describeIssue(doc: SvgDocument, i: Issue): string {
    const el = doc.getElement(i.elementId)!;
    const attr = i.attr ? ` ${i.attr}="${(el.getAttribute(i.attr) ?? "").slice(0, 60)}"` : "";
    return `${i.level}:${i.code} <${el.localName}${el.getAttribute("lcdParts") ? ` lcdParts=${el.getAttribute("lcdParts")}` : ""}>${attr}`;
}

/** コードごとの合計 */
function totals(results: ReturnType<typeof run>) {
    const out: Record<string, number> = {};
    for (const { issues } of results) for (const i of issues) out[`${i.level}:${i.code}`] = (out[`${i.level}:${i.code}`] ?? 0) + 1;
    return out;
}

describe("サンプル16件の確認", () => {
    const results = run(true);
    const noVars = run(false);

    it("16件ある", () => {
        expect(files.length).toBe(16);
    });

    it("error は本当の誤り（doorAnim.svg の url(#backGradient の閉じ括弧なし。survey D §2.9）だけ", () => {
        const errors = results.flatMap(({ name, doc, issues }) =>
            issues.filter((i) => i.level === "error").map((i) => `${name}: ${describeIssue(doc, i)}`),
        );
        expect(errors).toEqual([
            'JR_central/body/doorAnim.svg: error:ref-url-syntax <rect lcdParts=static> fill="url(#backGradient"',
            'tokyu/body/doorAnim.svg: error:ref-url-syntax <rect lcdParts=static> fill="url(#backGradient"',
        ]);
    });

    it("集計（変数リスト・アイコン辞書・プリセットのキーあり）が設計書 §8 の表と一致する", () => {
        expect(totals(results)).toEqual({
            "warning:var-missing": 132,
            "warning:genfunc-ref-omitted": 72,
            "warning:attr-dead": 46,
            "warning:attr-typo": 16,
            "warning:ref-id-duplicate": 10,
            "warning:ref-url-missing": 8,
            "warning:value-enum": 4,
            "warning:arg-key-missing": 2,
            "error:ref-url-syntax": 2,
        });
    });

    it("変数リストが無いときは変数に関する結果が出ず、vars-not-loaded が1件ずつ出る", () => {
        expect(totals(noVars)).toEqual({
            "info:vars-not-loaded": 16,
            "warning:attr-dead": 46,
            "warning:attr-typo": 16,
            "warning:ref-id-duplicate": 10,
            "warning:ref-url-missing": 8,
            "warning:value-enum": 4,
            "error:ref-url-syntax": 2,
        });
    });

    it("ファイルごとの集計（失敗したときの手がかり）", () => {
        const t = tally(results);
        expect(Object.keys(t).sort()).toEqual(files.map((f) => f.name).sort());
        // 変数リストに無いもの（var-missing など）は platform.svg・trainTypeChange.svg・infoMessage.svg・headerSVG.svg に集まる
        expect(t["tokyu/body/defaultLineSVG.svg"]["warning:var-missing"]).toBeUndefined();
    });
});

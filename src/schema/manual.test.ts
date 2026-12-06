// マニュアル生成の単体試験（定義表との一致、手書き部分の保持、docs/manual.md が最新か）
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { MANUAL_MARKDOWN } from "@/src/generated/manualText";
import { ISSUE_CODES } from "../validate/codes";
import { ISSUES_BEGIN, ISSUES_END, generateIssuesChapter } from "../validate/manualIssues";
import { ALL_ATTR_DEFS, GLOBAL_DEAD_ATTRS, KIND_IDS, KIND_INFO, getGenfuncDefs, getStyleKeyDefs, kindHeading, type JsonKeyDef } from "./index";
import { MANUAL_BEGIN, MANUAL_END, extractGenerated, generateParameterChapter, mergeGeneratedBlock, mergeManual } from "./manual";

const chapter = generateParameterChapter();

describe("マニュアルの生成", () => {
    it("定義表の全属性・全種類・data-style の全キー・genfunc の全引数が載っている", () => {
        for (const d of [...ALL_ATTR_DEFS, ...GLOBAL_DEAD_ATTRS]) expect(chapter, d.name).toContain(`\`${d.name}\``);
        for (const k of KIND_IDS) expect(chapter, k).toContain(`（\`${k}\`）`);
        for (const k of getStyleKeyDefs()) expect(chapter, k.key).toContain(`\`${k.key}\``);
        for (const g of getGenfuncDefs()) {
            for (const p of g.params) expect(chapter, `${g.name}.${p.key}`).toContain(`\`${p.key}\``);
        }
    });

    it("表の行の列数がそろっている（セルの中の | が逃がしてある）", () => {
        const lines = chapter.split("\n");
        let header = 0;
        for (const line of lines) {
            if (!line.startsWith("|")) {
                header = 0;
                continue;
            }
            // \| を除いて列を数える
            const cols = line.replace(/\\\|/g, "").split("|").length;
            if (header === 0) header = cols;
            else expect(cols, line.slice(0, 80)).toBe(header);
        }
    });

    it("目印の間だけを置き換え、手書きの部分は残す", () => {
        const hand = "# 手書き\n\n操作の説明\n\n";
        const first = mergeManual(`${hand}${MANUAL_BEGIN}\n古い生成\n${MANUAL_END}\n\n## 付録（手書き）\n`, "## 新しい生成");
        expect(first.startsWith(hand)).toBe(true);
        expect(first).toContain("## 新しい生成");
        expect(first).not.toContain("古い生成");
        expect(first.endsWith("## 付録（手書き）\n")).toBe(true);
        // 2回目も同じ結果（冪等）
        expect(mergeManual(first, "## 新しい生成")).toBe(first);
    });

    it("ファイルが無ければひな形を作り、目印の無いファイルには末尾に足す", () => {
        const created = mergeManual(null, "## 生成");
        expect(created).toContain(MANUAL_BEGIN);
        expect(created).toContain("## エディタの操作方法");
        const appended = mergeManual("# 既存\n", "## 生成");
        expect(appended.startsWith("# 既存\n")).toBe(true);
        expect(appended).toContain(MANUAL_END);
    });

    // 段階7（受入試験 10）: ファイルとしての docs/manual.md に、定義表の全属性・全種類・全キー・全引数の名前が現れる
    it("docs/manual.md（ファイル）に定義表の全属性名・全種類・data-style の全キー・genfunc の全引数が現れる", () => {
        const onDisk = readFileSync(join(import.meta.dirname, "..", "..", "docs", "manual.md"), "utf8");
        for (const d of [...ALL_ATTR_DEFS, ...GLOBAL_DEAD_ATTRS]) expect(onDisk, d.name).toContain(`\`${d.name}\``);
        for (const k of KIND_IDS) expect(onDisk, k).toContain(`#### ${kindHeading(k)}`);
        for (const k of getStyleKeyDefs()) expect(onDisk, k.key).toContain(`\`${k.key}\``);
        for (const g of getGenfuncDefs()) {
            const walk = (keys: readonly JsonKeyDef[], prefix: string) => {
                for (const p of keys) {
                    expect(onDisk, `${g.name}.${prefix}${p.key}`).toContain(`\`${prefix}${p.key}\``);
                    if (p.type.kind === "object") walk(p.type.keys, `${prefix}${p.key}.`);
                }
            };
            walk(g.params, "");
        }
    });

    it("種類ごとに記述例がある", () => {
        for (const k of KIND_IDS) expect(KIND_INFO[k].example.trim(), k).not.toBe("");
    });

    it("2つ目以降の生成部分は目印の間だけを置き換え、目印が無ければ何もしない", () => {
        const text = "前\n<!-- B -->\n古い\n<!-- E -->\n後\n";
        const merged = mergeGeneratedBlock(text, "<!-- B -->", "<!-- E -->", "新しい");
        expect(merged).toBe("前\n<!-- B -->\n\n新しい\n\n<!-- E -->\n後\n");
        expect(mergeGeneratedBlock(merged, "<!-- B -->", "<!-- E -->", "新しい")).toBe(merged);
        expect(mergeGeneratedBlock("目印なし", "<!-- B -->", "<!-- E -->", "x")).toBe("目印なし");
    });

    it("docs/manual.md の確認のコードの表が最新で、全コードが載っている", () => {
        const onDisk = readFileSync(join(import.meta.dirname, "..", "..", "docs", "manual.md"), "utf8").replace(/\r\n/g, "\n");
        expect(onDisk).toContain(ISSUES_BEGIN);
        expect(mergeGeneratedBlock(onDisk, ISSUES_BEGIN, ISSUES_END, generateIssuesChapter())).toBe(onDisk);
        for (const code of Object.keys(ISSUE_CODES)) expect(onDisk, code).toContain(`\`${code}\``);
    });

    it("/manual ページ用の写し（src/generated/manualText.ts）が docs/manual.md と同じ（ずれていたら npm run gen:manual）", () => {
        const onDisk = readFileSync(join(import.meta.dirname, "..", "..", "docs", "manual.md"), "utf8").replace(/\r\n/g, "\n");
        expect(MANUAL_MARKDOWN).toBe(onDisk);
    });

    it("docs/manual.md の生成部分が定義表と一致している（ずれていたら node scripts/generateManual.mjs を実行する）", () => {
        const path = join(import.meta.dirname, "..", "..", "docs", "manual.md");
        expect(existsSync(path)).toBe(true);
        const onDisk = readFileSync(path, "utf8").replace(/\r\n/g, "\n");
        expect(extractGenerated(onDisk)).toBe(extractGenerated(mergeManual(onDisk, chapter)));
    });
});

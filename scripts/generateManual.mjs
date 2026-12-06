// ============================================================
// 定義表（src/schema/）から docs/manual.md のパラメータの章を生成する。
// 実行: node scripts/generateManual.mjs（npm run gen:manual。npm run dev / build の前にも自動で実行される）
//
// TypeScript の定義表を node だけで読むため、vitest が使っている vite の runnerImport で
// src/schema/manual.ts を読み込む（tsx などの追加の依存は不要）。
// 手書きの章は目印コメントの外にあるので、再生成しても消えない（mergeManual）。
// 段階7:
//   - 確認のコードの一覧（src/validate/manualIssues.ts）を、manual.md の2つ目の目印の間に差し込む
//   - アプリの /manual ページが読むため、manual.md の内容を src/generated/manualText.ts に写す
// ============================================================
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { runnerImport } from "vite";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const manualPath = join(root, "docs", "manual.md");
const manualTextPath = join(root, "src", "generated", "manualText.ts");

// vite の設定ファイルは読まない（vitest.config.mts の test 設定は不要なため）。別名 @ だけ合わせる
const importTs = async (file) =>
    (
        await runnerImport(file, {
            configFile: false,
            root,
            logLevel: "error",
            resolve: { alias: { "@": root } },
        })
    ).module;
const manual = await importTs(join(root, "src", "schema", "manual.ts"));
const issues = await importTs(join(root, "src", "validate", "manualIssues.ts"));

const existing = existsSync(manualPath) ? readFileSync(manualPath, "utf8").replace(/\r\n/g, "\n") : null;
let next = manual.mergeManual(existing);
next = manual.mergeGeneratedBlock(next, issues.ISSUES_BEGIN, issues.ISSUES_END, issues.generateIssuesChapter());
if (existing === next) {
    console.log("docs/manual.md: 変更なし");
} else {
    writeFileSync(manualPath, next);
    console.log(`docs/manual.md: 生成しました（${next.length} 文字）`);
}

// /manual ページ用の写し（内容が同じなら書き換えない。不要な更新で開発サーバーが再読み込みしないように）
const textModule = [
    "// このファイルは scripts/generateManual.mjs（npm run gen:manual）が docs/manual.md から作る。手で編集しない。",
    "// アプリの /manual ページ（app/manual/page.tsx）がビルド時に読み込む。",
    `export const MANUAL_MARKDOWN: string = ${JSON.stringify(next)};`,
    "",
].join("\n");
if (!existsSync(manualTextPath) || readFileSync(manualTextPath, "utf8") !== textModule) {
    mkdirSync(dirname(manualTextPath), { recursive: true });
    writeFileSync(manualTextPath, textModule);
    console.log("src/generated/manualText.ts: 書き出しました");
}

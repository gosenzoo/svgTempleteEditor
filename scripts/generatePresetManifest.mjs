// ============================================================
// public/iconPresets/ の SVG 一覧からマニフェスト（manifest.json）を作る。
// ブラウザはフォルダの中身を列挙できないため、engineAdapter はこの一覧を読んで
// プリセットを全件フェッチする（spec.md §3「プリセットは全件を起動時に読み込む」）。
// npm run dev / npm run build の前に自動で実行される（package.json の predev / prebuild）。
// ============================================================
import { readdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * ファイル名の一覧からマニフェストを組み立てる。
 * N_*.svg → numbering 用、I_*.svg → 文中アイコン（IconDrawer）用。キーは拡張子を除いたファイル名。
 * @param {string[]} fileNames
 * @returns {{ numIconPresets: string[], iconPresets: string[] }}
 */
export function buildManifest(fileNames) {
    const keys = fileNames
        .filter((name) => name.toLowerCase().endsWith(".svg"))
        .map((name) => name.slice(0, -4))
        .sort();
    return {
        numIconPresets: keys.filter((key) => key.startsWith("N_")),
        iconPresets: keys.filter((key) => key.startsWith("I_")),
    };
}

// コマンドとして実行されたときだけファイルを書き出す（試験から import したときは書かない）
const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
    const presetDir = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "iconPresets");
    const manifestPath = join(presetDir, "manifest.json");
    const manifest = buildManifest(readdirSync(presetDir));
    const text = JSON.stringify(manifest, null, 2) + "\n";
    // 内容が同じなら書き換えない（不要な更新で開発サーバーが再読み込みしないように）
    if (!existsSync(manifestPath) || readFileSync(manifestPath, "utf8") !== text) {
        writeFileSync(manifestPath, text);
    }
    console.log(
        `iconPresets manifest: N_ ${manifest.numIconPresets.length} 件, I_ ${manifest.iconPresets.length} 件`,
    );
}

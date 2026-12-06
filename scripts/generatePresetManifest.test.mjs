// プリセットのマニフェスト生成の単体試験
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildManifest } from "./generatePresetManifest.mjs";

describe("buildManifest", () => {
    it("N_ と I_ に分け、拡張子を除いて並べる。svg 以外は無視する", () => {
        expect(buildManifest(["N_b.svg", "I_x.svg", "N_a.svg", "O_N_a.png", "manifest.json"])).toEqual({
            numIconPresets: ["N_a", "N_b"],
            iconPresets: ["I_x"],
        });
    });

    it("public/iconPresets/manifest.json が実ファイルと一致している", () => {
        const dir = join(import.meta.dirname, "..", "public", "iconPresets");
        const onDisk = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
        expect(onDisk).toEqual(buildManifest(readdirSync(dir)));
    });
});

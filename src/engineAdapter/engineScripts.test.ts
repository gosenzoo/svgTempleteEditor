// 読み込み順の一覧が public/engine の実ファイルと一致しているかの試験
import { readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { ENGINE_SCRIPTS } from "./engineScripts";

const ENGINE_DIR = join(__dirname, "..", "..", "public", "engine");

/** public/engine 以下の .js をすべて列挙する */
function listJs(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
        const full = join(dir, name);
        if (statSync(full).isDirectory()) return listJs(full);
        return name.endsWith(".js") ? [relative(ENGINE_DIR, full).split("\\").join("/")] : [];
    });
}

describe("ENGINE_SCRIPTS", () => {
    it("public/engine の .js を過不足なく1回ずつ含む", () => {
        expect([...ENGINE_SCRIPTS].sort()).toEqual(listJs(ENGINE_DIR).sort());
        expect(new Set(ENGINE_SCRIPTS).size).toBe(ENGINE_SCRIPTS.length);
    });

    it("依存の順序（display.html と同じ: Animator が最初、Drawer が最後、IconDrawer は Drawer より前）", () => {
        expect(ENGINE_SCRIPTS[0]).toBe("utility/Animator.js");
        expect(ENGINE_SCRIPTS[ENGINE_SCRIPTS.length - 1]).toBe("main/Drawer.js");
        const idx = (p: string) => ENGINE_SCRIPTS.indexOf(p);
        expect(idx("utility/TextDrawer.js")).toBeLessThan(idx("utility/IconDrawer.js"));
        expect(idx("objects/LcdPartsObj.js")).toBeLessThan(idx("objects/GObj.js"));
        expect(idx("objects/GObj.js")).toBeLessThan(idx("objects/GroupObj.js"));
        expect(idx("generators/TransferWidget.js")).toBeLessThan(idx("generators/generators.js"));
    });
});

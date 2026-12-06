// サンプル一覧が public/samples の実ファイルと一致しているかの試験
import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { defaultOverlayFor, SAMPLE_TEMPLATES } from "./sampleCatalog";

const PUBLIC_DIR = join(__dirname, "..", "..", "public");

describe("SAMPLE_TEMPLATES", () => {
    it("tokyu と JR_central でヘッダー1 + ボディ7 ずつ、ファイルが実在する", () => {
        expect(SAMPLE_TEMPLATES).toHaveLength(16);
        for (const t of SAMPLE_TEMPLATES) {
            expect(existsSync(join(PUBLIC_DIR, t.url)), t.url).toBe(true);
        }
    });

    it("既定で重ねる相手は、ボディならヘッダー、ヘッダーならボディ", () => {
        const body = SAMPLE_TEMPLATES.find((t) => t.id === "tokyu/body/platform.svg")!;
        expect(defaultOverlayFor(body)?.id).toBe("tokyu/header/headerSVG.svg");
        const header = SAMPLE_TEMPLATES.find((t) => t.id === "JR_central/header/headerSVG.svg")!;
        expect(defaultOverlayFor(header)?.id).toBe("JR_central/body/defaultLineSVG.svg");
    });
});

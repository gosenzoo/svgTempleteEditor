// engineAdapter 本体の単体試験。エンジンは偽物（FakeDrawer）に差し替え、手順と引数の受け渡しを確かめる。
// 本物のエンジンでの描画はブラウザで確認する（docs/design/01-foundation.md §6）。
import { describe, expect, it, vi } from "vitest";
import { createEngineAdapter, DEFAULT_BODY_PAGE_NAME } from "./adapter";
import type { DrawerInstance, DrawParams, EngineEnv, IconList, PresetMap } from "./types";

const SVG_NS = "http://www.w3.org/2000/svg";
const HEADER = `<svg xmlns="${SVG_NS}" viewBox="0 0 1920 300"><rect id="h" lcdParts="static"/></svg>`;
const BODY = `<svg xmlns="${SVG_NS}" viewBox="0 0 1920 1080"><rect id="b" lcdParts="static"/></svg>`;

/** load() に渡された引数を記録する偽の Drawer */
interface LoadCall {
    drawParams: DrawParams;
    iconList: IconList;
    numIconPresets: PresetMap;
    iconPresets: PresetMap;
    headerSVG: Element;
    bodySVGMap: Map<string, Element>;
    /** 受け取った時点で、既に書き換えられた跡があったか */
    alreadyMutated: boolean;
}

function createFakeEnv(opts: { failLoad?: boolean; throwOn?: "load" | "draw" } = {}) {
    const loadCalls: LoadCall[] = [];
    const langCalls: [number, number, number][] = [];
    const debugCalls: boolean[] = [];
    let drawerCount = 0;
    let animator: unknown = null;

    class FakeDrawer implements DrawerInstance {
        constructor() {
            drawerCount++;
        }
        load(...args: Parameters<DrawerInstance["load"]>) {
            const [drawParams, iconList, numIconPresets, iconPresets, headerSVG, bodySVGMap] = args;
            const alreadyMutated = headerSVG.hasAttribute("data-mutated");
            loadCalls.push({ drawParams, iconList, numIconPresets, iconPresets, headerSVG, bodySVGMap, alreadyMutated });
            // 本物の load と同じく、渡された SVG を書き換える
            headerSVG.setAttribute("data-mutated", "1");
            if (opts.throwOn === "load") throw new Error("load で失敗");
        }
        draw() {
            if (opts.throwOn === "draw") throw new Error("draw で失敗");
            const frag = document.createDocumentFragment();
            frag.appendChild(document.createElementNS(SVG_NS, "g"));
            return frag;
        }
        langChange(id: number, t: number, g: number) {
            langCalls.push([id, t, g]);
        }
        setDebug(v: boolean) {
            debugCalls.push(v);
        }
    }

    const numPreset = document.createElementNS(SVG_NS, "svg");
    const iconPreset = document.createElementNS(SVG_NS, "svg");
    const env: EngineEnv = {
        loadEngine: vi.fn(async () => {
            if (opts.failLoad) throw new Error("スクリプトを読み込めません");
            return { Drawer: FakeDrawer, LcdAnimator: class {} };
        }),
        waitFonts: vi.fn(async () => {}),
        loadPresets: vi.fn(async () => ({
            numIconPresets: { N_tokyu: numPreset },
            iconPresets: { I_tokyu: iconPreset },
        })),
        installAnimator: vi.fn((a: unknown) => {
            animator = a;
        }),
    };
    return {
        env,
        loadCalls,
        langCalls,
        debugCalls,
        get drawerCount() {
            return drawerCount;
        },
        get animator() {
            return animator;
        },
    };
}

describe("initEngine", () => {
    it("エンジン・アニメーター・フォント・プリセットを1回だけ読み込む", async () => {
        const fake = createFakeEnv();
        const adapter = createEngineAdapter(fake.env);
        expect(adapter.isEngineReady()).toBe(false);
        const [a, b] = await Promise.all([adapter.initEngine(), adapter.initEngine()]);
        expect(a.ok && b.ok).toBe(true);
        expect(fake.env.loadEngine).toHaveBeenCalledTimes(1);
        expect(fake.env.waitFonts).toHaveBeenCalledTimes(1);
        expect(fake.env.loadPresets).toHaveBeenCalledTimes(1);
        expect(fake.animator).not.toBeNull();
        expect(adapter.isEngineReady()).toBe(true);
        expect(adapter.getPresetKeys()).toEqual({ numIconPresetKeys: ["N_tokyu"], iconPresetKeys: ["I_tokyu"] });
    });

    it("読み込みに失敗したら init のエラーを返し、例外は投げない", async () => {
        const adapter = createEngineAdapter(createFakeEnv({ failLoad: true }).env);
        const r = await adapter.initEngine();
        expect(r.ok).toBe(false);
        if (!r.ok) expect(r.error.stage).toBe("init");
        const p = await adapter.renderPreview({ templateSvgText: HEADER, drawParams: {}, iconList: {} });
        expect(p.ok).toBe(false);
    });
});

describe("renderPreview", () => {
    it("単独のときはヘッダー枠に渡し、ボディは空", async () => {
        const fake = createFakeEnv();
        const adapter = createEngineAdapter(fake.env);
        const r = await adapter.renderPreview({ templateSvgText: BODY, drawParams: { langId: 0 }, iconList: {} });
        expect(r.ok).toBe(true);
        if (r.ok) expect(r.viewBox).toBe("0 0 1920 1080");
        const call = fake.loadCalls[0];
        expect(call.headerSVG.querySelector("#b")).not.toBeNull();
        expect(call.bodySVGMap.size).toBe(0);
        expect(Object.keys(call.numIconPresets)).toEqual(["N_tokyu"]);
        expect(Object.keys(call.iconPresets)).toEqual(["I_tokyu"]);
    });

    it("ボディ編集中にヘッダーを重ねると、ヘッダー枠に重ねるSVG・ボディ枠に編集中のSVGが入る", async () => {
        const fake = createFakeEnv();
        const adapter = createEngineAdapter(fake.env);
        const r = await adapter.renderPreview({
            templateSvgText: BODY,
            overlaySvgText: HEADER,
            templateRole: "body",
            drawParams: { page: "defaultLineSVG.svg" },
            iconList: {},
        });
        expect(r.ok).toBe(true);
        // viewBox はヘッダー枠に渡したSVG（重ねるヘッダー）のもの
        if (r.ok) expect(r.viewBox).toBe("0 0 1920 300");
        const call = fake.loadCalls[0];
        expect(call.headerSVG.querySelector("#h")).not.toBeNull();
        expect(call.bodySVGMap.get(DEFAULT_BODY_PAGE_NAME)?.querySelector("#b")).not.toBeNull();
        expect(call.drawParams.page).toBe(DEFAULT_BODY_PAGE_NAME);
    });

    it("ヘッダー編集中にボディを重ねると、編集中がヘッダー枠・重ねるSVGがボディ枠に入る", async () => {
        const fake = createFakeEnv();
        const adapter = createEngineAdapter(fake.env);
        await adapter.renderPreview({
            templateSvgText: HEADER,
            overlaySvgText: BODY,
            templateRole: "header",
            bodyPageName: "platform.svg",
            drawParams: {},
            iconList: {},
        });
        const call = fake.loadCalls[0];
        expect(call.headerSVG.querySelector("#h")).not.toBeNull();
        expect(call.bodySVGMap.get("platform.svg")?.querySelector("#b")).not.toBeNull();
        expect(call.drawParams.page).toBe("platform.svg");
    });

    it("毎回新しく解析した要素を渡し、呼び出し側の drawParams を書き換えない", async () => {
        const fake = createFakeEnv();
        const adapter = createEngineAdapter(fake.env);
        const drawParams = { langId: 0, page: "x.svg", nested: { a: 1 } };
        await adapter.renderPreview({ templateSvgText: HEADER, drawParams, iconList: {}, langId: 1 });
        await adapter.renderPreview({ templateSvgText: HEADER, drawParams, iconList: {} });
        expect(fake.loadCalls[0].headerSVG).not.toBe(fake.loadCalls[1].headerSVG);
        // 2回目に渡した要素は、1回目の load による書き換えの影響を受けていない
        expect(fake.loadCalls[1].alreadyMutated).toBe(false);
        expect(fake.loadCalls[0].drawParams).not.toBe(drawParams);
        expect(fake.loadCalls[0].drawParams.langId).toBe(1);
        expect(drawParams).toEqual({ langId: 0, page: "x.svg", nested: { a: 1 } });
        // Drawer は使い回す
        expect(fake.drawerCount).toBe(1);
    });

    it("debug をそのまま setDebug に渡す", async () => {
        const fake = createFakeEnv();
        const adapter = createEngineAdapter(fake.env);
        await adapter.renderPreview({ templateSvgText: HEADER, drawParams: {}, iconList: {}, debug: true });
        await adapter.renderPreview({ templateSvgText: HEADER, drawParams: {}, iconList: {} });
        expect(fake.debugCalls).toEqual([true, false]);
    });

    it("SVG が壊れていれば parse のエラーを返す", async () => {
        const adapter = createEngineAdapter(createFakeEnv().env);
        const r = await adapter.renderPreview({ templateSvgText: "<svg><g></svg>", drawParams: {}, iconList: {} });
        expect(r.ok).toBe(false);
        if (!r.ok) expect(r.error.stage).toBe("parse");
        const r2 = await adapter.renderPreview({
            templateSvgText: HEADER,
            overlaySvgText: "not xml",
            drawParams: {},
            iconList: {},
        });
        expect(r2.ok).toBe(false);
        if (!r2.ok) expect(r2.error.message).toContain("重ねるSVG");
    });

    it.each(["load", "draw"] as const)("エンジンが %s で例外を出したらエラーとして返す", async (stage) => {
        const adapter = createEngineAdapter(createFakeEnv({ throwOn: stage }).env);
        const r = await adapter.renderPreview({ templateSvgText: HEADER, drawParams: {}, iconList: {} });
        expect(r.ok).toBe(false);
        if (!r.ok) {
            expect(r.error.stage).toBe(stage);
            expect(r.error.message).toContain(stage);
        }
        // 失敗した後は言語切替できない
        expect(adapter.changeLang(1).ok).toBe(false);
    });
});

describe("changeLang", () => {
    it("描画前は state のエラー", () => {
        const adapter = createEngineAdapter(createFakeEnv().env);
        const r = adapter.changeLang(1);
        expect(r.ok).toBe(false);
        if (!r.ok) expect(r.error.stage).toBe("state");
    });

    it("描画後は既定の時間（500ms / 0ms）で langChange を呼ぶ", async () => {
        const fake = createFakeEnv();
        const adapter = createEngineAdapter(fake.env);
        await adapter.renderPreview({ templateSvgText: HEADER, drawParams: {}, iconList: {} });
        expect(adapter.changeLang(1).ok).toBe(true);
        expect(adapter.changeLang(0, { transTime: 100, gapTime: 20 }).ok).toBe(true);
        expect(fake.langCalls).toEqual([
            [1, 500, 0],
            [0, 100, 20],
        ]);
    });
});

describe("onFontsChanged（受入試験の不具合2）", () => {
    it("初期化の後に新しいフォントが読み込まれたら知らせ、初期化の前と解除の後は知らせない", async () => {
        const fake = createFakeEnv();
        let emit: (() => void) | null = null;
        const subscribe = vi.fn((l: () => void) => {
            emit = l;
            return () => {};
        });
        fake.env.onFontsLoaded = subscribe;
        const adapter = createEngineAdapter(fake.env);
        const listener = vi.fn();
        const off = adapter.onFontsChanged(listener);
        // 2つ目の購読でも環境への登録は1回だけ
        const off2 = adapter.onFontsChanged(() => {});
        expect(subscribe).toHaveBeenCalledTimes(1);
        emit!();
        expect(listener).not.toHaveBeenCalled(); // 初期化の前
        await adapter.initEngine();
        emit!();
        expect(listener).toHaveBeenCalledTimes(1);
        off();
        off2();
        emit!();
        expect(listener).toHaveBeenCalledTimes(1);
    });

    it("環境が知らせを持たなければ何もしない", () => {
        const adapter = createEngineAdapter(createFakeEnv().env);
        const off = adapter.onFontsChanged(() => {});
        expect(typeof off).toBe("function");
        off();
    });
});

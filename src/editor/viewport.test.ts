// キャンバスの表示範囲と座標変換の試験
import { describe, expect, it } from "vitest";
import {
    clampZoom,
    docToScreen,
    docToStage,
    fitView,
    formatViewBox,
    MAX_ZOOM,
    MIN_ZOOM,
    panBy,
    parseViewBox,
    screenLengthToDoc,
    screenToDoc,
    stageToDoc,
    wheelFactor,
    zoomAt,
} from "./viewport";

describe("viewBox", () => {
    it("読み書き", () => {
        expect(parseViewBox("0 0 1920 1080")).toEqual({ x: 0, y: 0, width: 1920, height: 1080 });
        expect(parseViewBox("10,20,300,400")).toEqual({ x: 10, y: 20, width: 300, height: 400 });
        expect(formatViewBox({ x: 1, y: 2, width: 3, height: 4 })).toBe("1 2 3 4");
    });
    it("読めない値は既定値", () => {
        expect(parseViewBox(null).width).toBe(1920);
        expect(parseViewBox("0 0 0 100").width).toBe(1920);
        expect(parseViewBox("a b c d").height).toBe(1080);
    });
});

describe("座標変換", () => {
    const vb = { x: 100, y: 50, width: 1920, height: 1080 };
    const view = { zoom: 0.5, panX: 20, panY: 30 };
    it("ステージ ⇔ 文書 は逆変換", () => {
        const s = docToStage(view, vb, 500, 600);
        expect(s).toEqual({ x: (500 - 100) * 0.5 + 20, y: (600 - 50) * 0.5 + 30 });
        expect(stageToDoc(view, vb, s.x, s.y)).toEqual({ x: 500, y: 600 });
    });
    it("画面 ⇔ 文書 は枠の位置を考える", () => {
        const frame = { left: 300, top: 80 };
        const p = docToScreen(view, vb, frame, 100, 50);
        expect(p).toEqual({ x: 320, y: 110 });
        expect(screenToDoc(view, vb, frame, p.x, p.y)).toEqual({ x: 100, y: 50 });
        expect(screenLengthToDoc(view, 10)).toBe(20);
    });
    it("全体表示は枠に収まり中央に置く", () => {
        const v = fitView({ x: 0, y: 0, width: 1920, height: 1080 }, 1000, 1000, 0);
        expect(v.zoom).toBeCloseTo(1000 / 1920);
        expect(v.panX).toBeCloseTo(0);
        expect(v.panY).toBeCloseTo((1000 - 1080 * v.zoom) / 2);
    });
    it("拡大縮小の中心の点は動かない", () => {
        const before = stageToDoc(view, vb, 400, 300);
        const z = zoomAt(view, 2, 400, 300);
        expect(z.zoom).toBe(1);
        const after = stageToDoc(z, vb, 400, 300);
        expect(after.x).toBeCloseTo(before.x);
        expect(after.y).toBeCloseTo(before.y);
    });
    it("倍率の範囲・移動・ホイール", () => {
        expect(clampZoom(1000)).toBe(MAX_ZOOM);
        expect(clampZoom(0)).toBe(MIN_ZOOM);
        expect(panBy(view, 5, -5)).toEqual({ zoom: 0.5, panX: 25, panY: 25 });
        expect(wheelFactor(-100)).toBeCloseTo(1.2);
        expect(wheelFactor(100)).toBeCloseTo(1 / 1.2);
        expect(wheelFactor(-1, 1)).toBeGreaterThan(1);
    });
});

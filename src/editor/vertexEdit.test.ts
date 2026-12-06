// 頂点の一覧の数値編集の試験
import { describe, expect, it } from "vitest";
import {
    addPathVertexAfter,
    addPointAfter,
    deletePathVertexAt,
    deletePointAt,
    normalizedPathString,
    pathToString,
    pointsToString,
    readPathForEditing,
    readPoints,
    setPathClosed,
    setPathSegmentType,
    setPathVertex,
    setPoint,
} from "./vertexEdit";

describe("path", () => {
    it("正規化していない path は一覧を出さない", () => {
        const r = readPathForEditing("m0 0 h10");
        expect(r.normalized).toBe(false);
        expect(r.rows).toEqual([]);
        expect(normalizedPathString("m0 0 h10 v10 z")).toBe("M0 0 L10 0 L10 10 Z");
    });
    it("頂点の一覧と部分パス", () => {
        const r = readPathForEditing("M0 0 L10 0 L10 10 Z M20 20 L30 30");
        expect(r.rows.map((v) => [v.index, v.cmd, v.x, v.y, v.subpathStart])).toEqual([
            [0, "M", 0, 0, 0],
            [1, "L", 10, 0, 0],
            [2, "L", 10, 10, 0],
            [3, "M", 20, 20, 4],
            [4, "L", 30, 30, 4],
        ]);
        expect(r.subpaths).toEqual([
            { start: 0, closed: true },
            { start: 4, closed: false },
        ]);
    });
    it("頂点の移動・追加・削除・区間の種類・閉じる", () => {
        const { segs } = readPathForEditing("M0 0 L10 0 L10 10");
        expect(pathToString(setPathVertex(segs, 1, 20, 0))).toBe("M0 0 L20 0 L10 10");
        // 途中の頂点の後ろ: 次の区間を分割
        expect(pathToString(addPathVertexAfter(segs, 1))).toBe("M0 0 L10 0 L10 5 L10 10");
        // 最後の頂点の後ろ: 少しずらした直線
        expect(pathToString(addPathVertexAfter(segs, 2))).toBe("M0 0 L10 0 L10 10 L20 20");
        expect(pathToString(deletePathVertexAt(segs, 1))).toBe("M0 0 L10 10");
        expect(pathToString(setPathSegmentType(segs, 1, "C"))).toMatch(/^M0 0 C/);
        expect(pathToString(setPathClosed(segs, 0, true))).toBe("M0 0 L10 0 L10 10 Z");
    });
});

describe("polygon / polyline", () => {
    it("頂点の移動・追加・削除", () => {
        const pts = readPoints("0,0 10,0 10,10");
        expect(pointsToString(setPoint(pts, 0, 5, 5))).toBe("5,5 10,0 10,10");
        expect(pointsToString(addPointAfter(pts, 0, true))).toBe("0,0 5,0 10,0 10,10");
        // polygon の最後の辺は先頭へ戻る
        expect(pointsToString(addPointAfter(pts, 2, true))).toBe("0,0 10,0 10,10 5,5");
        // polyline の最後の頂点は少しずらして足す
        expect(pointsToString(addPointAfter(pts, 2, false))).toBe("0,0 10,0 10,10 20,20");
        expect(pointsToString(deletePointAt(pts, 1))).toBe("0,0 10,10");
    });
});

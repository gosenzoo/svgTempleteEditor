// path の解析・正規化・範囲・頂点の編集の試験
import { describe, expect, it } from "vitest";
import {
    deletePathVertex,
    insertPathVertex,
    isSubpathClosed,
    listPathHandles,
    listPathVertices,
    movePathHandle,
    normalizePath,
    parsePath,
    pathBounds,
    PathSeg,
    samplePath,
    serializePath,
    setSegmentType,
    setSubpathClosed,
    transformPath,
} from "./path";
import { fmt } from "./number";
import { parseTransform } from "./matrix";

/** 点の列がほぼ一致するか */
function expectSamePoints(a: Array<{ x: number; y: number }>, b: Array<{ x: number; y: number }>, eps = 1e-6) {
    expect(a.length).toBe(b.length);
    a.forEach((p, i) => {
        expect(Math.abs(p.x - b[i].x)).toBeLessThan(eps);
        expect(Math.abs(p.y - b[i].y)).toBeLessThan(eps);
    });
}

/** 全命令を含む path（相対・絶対・省略・円弧のフラグの詰め書き） */
const ALL = "M10,10 l20,0 h10 v10 H60 V40 c10,0 20,10 20,20 s10,20 0,30 C70,100 60,100 50,90 S40,70 30,80 q-10,10 -20,0 t-10,-10 Q0,50 10,40 T20,20 a5,5 0 0,1 10,0 A10 10 30 1 0 50 20 a3 3 0 1150 0 z m5 5 10 0 0 10 Z";

describe("解析と書き出し", () => {
    it("全命令を読み、省略された命令は1区間ずつに分ける", () => {
        const r = parsePath(ALL);
        expect(r.error).toBeUndefined();
        const cmds = r.segs.map((s) => s.cmd).join("");
        expect(cmds).toBe("MlhvHVcsCSqtQTaAazmllZ");
        // 円弧のフラグの詰め書き "1150 0" → large=1 sweep=1 x=50 y=0
        const lastArc = r.segs[16];
        expect(lastArc.args).toEqual([3, 3, 0, 1, 1, 50, 0]);
    });

    it("書き出しは再解析で同じになる", () => {
        const segs = parsePath(ALL).segs;
        const out = serializePath(segs);
        expect(parsePath(out).segs).toEqual(segs);
    });

    it("読めない文字はエラーを返し、そこまでの区間を返す", () => {
        const r = parsePath("M0 0 L10 10 X 5");
        expect(r.error).toBeDefined();
        expect(r.segs).toHaveLength(2);
        expect(parsePath("L0 0").error).toBeDefined();
    });

    it("数値は小数3桁に丸め、末尾の 0 を落とす", () => {
        expect(fmt(1.23456)).toBe("1.235");
        expect(fmt(2.5)).toBe("2.5");
        expect(fmt(3.0)).toBe("3");
        expect(fmt(-0.0001)).toBe("0");
        expect(serializePath([{ cmd: "M", args: [1 / 3, 2] }])).toBe("M0.333 2");
    });
});

describe("正規化", () => {
    it("M/L/C/Q/A/Z の絶対座標だけになり、形が変わらない", () => {
        const segs = parsePath(ALL).segs;
        const norm = normalizePath(segs);
        expect(norm.every((s) => /^[MLCQAZ]$/.test(s.cmd))).toBe(true);
        // 標本点の比較: 元の区間を自前で辿った点と、正規化後の点が一致する
        expectSamePoints(samplePath(norm, 16), samplePathRaw(segs, 16));
    });

    it("S→C は制御点を反射し、T→Q も同様", () => {
        const norm = normalizePath(parsePath("M0 0 C0 10 10 10 10 0 S20 -10 20 0 M0 0 Q5 10 10 0 T20 0").segs);
        expect(norm[2]).toEqual({ cmd: "C", args: [10, -10, 20, -10, 20, 0] });
        expect(norm[5]).toEqual({ cmd: "Q", args: [15, -10, 20, 0] });
    });

    it("H/V と相対座標を直す", () => {
        const norm = normalizePath(parsePath("M10 10 h5 v5 H0 V0 l1 1 z l2 2").segs);
        expect(serializePath(norm)).toBe("M10 10 L15 10 L15 15 L0 15 L0 0 L1 1 Z L12 12");
    });
});

/** 正規化を使わずに元の命令から標本点を作る（試験用の参照実装。相対・S・T・H・V を個別に扱う） */
function samplePathRaw(segs: PathSeg[], per: number) {
    // 1区間ずつ正規化して標本化する（正規化は1区間ごとに独立に検証される）
    const pts: Array<{ x: number; y: number }> = [];
    let cx = 0, cy = 0, sx = 0, sy = 0;
    let lastC2: number[] | null = null, lastQ: number[] | null = null;
    for (const s of segs) {
        const rel = s.cmd === s.cmd.toLowerCase();
        const a = s.args.slice();
        const ox = rel ? cx : 0, oy = rel ? cy : 0;
        const up = s.cmd.toUpperCase();
        const bez = (p: number[][], t: number) => {
            let q = p;
            while (q.length > 1) q = q.slice(1).map((pt, i) => [q[i][0] + (pt[0] - q[i][0]) * t, q[i][1] + (pt[1] - q[i][1]) * t]);
            return { x: q[0][0], y: q[0][1] };
        };
        let ctrl: number[][] | null = null;
        let end: number[] = [cx, cy];
        let nC2: number[] | null = null, nQ: number[] | null = null;
        if (up === "M") {
            cx = sx = a[0] + ox; cy = sy = a[1] + oy;
            pts.push({ x: cx, y: cy });
            lastC2 = lastQ = null;
            continue;
        }
        if (up === "L") end = [a[0] + ox, a[1] + oy];
        if (up === "H") end = [a[0] + ox, cy];
        if (up === "V") end = [cx, a[0] + oy];
        if (up === "Z") end = [sx, sy];
        if (up === "C") { ctrl = [[a[0] + ox, a[1] + oy], [a[2] + ox, a[3] + oy]]; end = [a[4] + ox, a[5] + oy]; nC2 = ctrl[1]; }
        if (up === "S") { ctrl = [lastC2 ? [2 * cx - lastC2[0], 2 * cy - lastC2[1]] : [cx, cy], [a[0] + ox, a[1] + oy]]; end = [a[2] + ox, a[3] + oy]; nC2 = ctrl[1]; }
        if (up === "Q") { ctrl = [[a[0] + ox, a[1] + oy]]; end = [a[2] + ox, a[3] + oy]; nQ = ctrl[0]; }
        if (up === "T") { ctrl = [lastQ ? [2 * cx - lastQ[0], 2 * cy - lastQ[1]] : [cx, cy]]; end = [a[0] + ox, a[1] + oy]; nQ = ctrl[0]; }
        if (up === "A") {
            // 円弧は正規化の対象外（絶対座標にするだけ）なので path.ts の samplePath に任せる
            const abs: PathSeg[] = [{ cmd: "M", args: [cx, cy] }, { cmd: "A", args: [a[0], a[1], a[2], a[3], a[4], a[5] + ox, a[6] + oy] }];
            pts.push(...samplePath(abs, per).slice(1));
            cx = a[5] + ox; cy = a[6] + oy;
            lastC2 = lastQ = null;
            continue;
        }
        for (let k = 1; k <= per; k++) pts.push(bez([[cx, cy], ...(ctrl ?? []), end], k / per));
        [cx, cy] = end;
        lastC2 = nC2; lastQ = nQ;
    }
    return pts;
}

describe("範囲", () => {
    it("直線は端点、3次曲線は極値まで", () => {
        expect(pathBounds(parsePath("M0 0 L10 5").segs)).toEqual({ minX: 0, minY: 0, maxX: 10, maxY: 5 });
        // 0,0 → 10,0 で制御点が y=10: 頂点は y = 7.5
        const b = pathBounds(parsePath("M0 0 C0 10 10 10 10 0").segs)!;
        expect(b.maxY).toBeCloseTo(7.5, 9);
        expect(b.minX).toBe(0);
        expect(b.maxX).toBe(10);
    });

    it("2次曲線の極値", () => {
        const b = pathBounds(parsePath("M0 0 Q5 10 10 0").segs)!;
        expect(b.maxY).toBeCloseTo(5, 9);
    });

    it("円弧の極値（半円）", () => {
        // 中心 (10,0) 半径 10 の上半分（sweep=1 は時計回り = y が増える側…SVG は y 下向き）
        const b = pathBounds(parsePath("M0 0 A10 10 0 0 1 20 0").segs)!;
        expect(b.minX).toBeCloseTo(0, 9);
        expect(b.maxX).toBeCloseTo(20, 9);
        expect(b.minY).toBeCloseTo(-10, 9);
        expect(b.maxY).toBeCloseTo(0, 9);
    });

    it("回転した楕円弧の範囲は標本点を包む", () => {
        const segs = parsePath("M0 0 A30 10 45 1 1 20 5").segs;
        const b = pathBounds(segs)!;
        const pts = samplePath(segs, 400);
        const minX = Math.min(...pts.map((p) => p.x));
        const maxY = Math.max(...pts.map((p) => p.y));
        expect(b.minX).toBeLessThanOrEqual(minX + 1e-9);
        expect(b.minX).toBeCloseTo(minX, 1);
        expect(b.maxY).toBeCloseTo(maxY, 1);
    });
});

describe("アフィン変換", () => {
    it("拡大＋移動で命令の種類を保ち、形が対応する", () => {
        const segs = parsePath(ALL).segs;
        const m = { a: 2, b: 0, c: 0, d: 3, e: 5, f: -7 };
        const t = transformPath(segs, m);
        expect(t.map((s) => s.cmd)).toEqual(segs.map((s) => s.cmd));
        const p0 = samplePath(segs, 8).map((p) => ({ x: p.x * 2 + 5, y: p.y * 3 - 7 }));
        expectSamePoints(samplePath(t, 8), p0, 1e-6);
    });

    it("回転を含む変換は正規化してから変換し、形が対応する", () => {
        const segs = parsePath(ALL).segs;
        const m = parseTransform("rotate(30) scale(1.5, 0.5)")!;
        const t = transformPath(segs, m);
        const p0 = samplePath(segs, 8).map((p) => ({ x: m.a * p.x + m.c * p.y + m.e, y: m.b * p.x + m.d * p.y + m.f }));
        expectSamePoints(samplePath(t, 8), p0, 1e-6);
    });

    it("左右反転で円弧の sweep を反転する", () => {
        const segs = parsePath("M0 0 A10 10 0 0 1 20 0").segs;
        const t = transformPath(segs, { a: -1, b: 0, c: 0, d: 1, e: 0, f: 0 });
        expect(t[1].args[4]).toBe(0);
        const p0 = samplePath(segs, 8).map((p) => ({ x: -p.x, y: p.y }));
        expectSamePoints(samplePath(t, 8), p0, 1e-6);
    });
});

describe("頂点の編集", () => {
    const tri = () => normalizePath(parsePath("M0 0 L10 0 C10 5 5 10 0 10 Z").segs);

    it("頂点と制御点の一覧", () => {
        const h = listPathHandles(tri());
        expect(h.map((x) => `${x.segIndex}:${x.role}`)).toEqual(["0:end", "1:end", "2:c1", "2:c2", "2:end"]);
        expect(listPathVertices(tri())).toHaveLength(3);
    });

    it("頂点の移動で隣の制御点も動く。制御点だけも動かせる", () => {
        const s = movePathHandle(tri(), 1, "end", 20, 0);
        expect(s[1].args).toEqual([20, 0]);
        expect(s[2].args.slice(0, 2)).toEqual([20, 5]);
        const s2 = movePathHandle(tri(), 2, "c2", 0, 0);
        expect(s2[2].args).toEqual([10, 5, 0, 0, 0, 10]);
        const s3 = movePathHandle(tri(), 1, "end", 20, 0, false);
        expect(s3[2].args.slice(0, 2)).toEqual([10, 5]);
    });

    it("閉じた部分パスで始点と重なる最後の頂点は一緒に動く", () => {
        const s = normalizePath(parsePath("M0 0 L10 0 L10 10 L0 0 Z").segs);
        const m = movePathHandle(s, 0, "end", 1, 1);
        expect(m[0].args).toEqual([1, 1]);
        expect(m[3].args).toEqual([1, 1]);
    });

    it("直線に頂点を足す（L を挿入）と見た目が変わらない", () => {
        const r = insertPathVertex(tri(), 1);
        expect(r.segs[1]).toEqual({ cmd: "L", args: [5, 0] });
        expect(r.segIndex).toBe(1);
        expect(pathBounds(r.segs)).toEqual(pathBounds(tri()));
    });

    it("曲線に頂点を足すと分割され、形が変わらない", () => {
        const base = tri();
        const r = insertPathVertex(base, 2, 0.5);
        expect(r.segs.map((s) => s.cmd).join("")).toBe("MLCCZ");
        // 分割前の t=0..1 の点は、分割後の2区間の点と一致する
        const before = samplePath(base, 16).slice(17, 33);
        const after = samplePath(r.segs, 8).slice(9, 25);
        expectSamePoints(after, before, 1e-9);
    });

    it("円弧・2次曲線・閉じる線に頂点を足す", () => {
        const arc = normalizePath(parsePath("M0 0 A10 10 0 0 1 20 0").segs);
        const ra = insertPathVertex(arc, 1);
        expect(ra.segs.map((s) => s.cmd).join("")).toBe("MAA");
        expect(ra.segs[1].args[5]).toBeCloseTo(10, 9);
        expect(ra.segs[1].args[6]).toBeCloseTo(-10, 9);
        const q = normalizePath(parsePath("M0 0 Q5 10 10 0").segs);
        const rq = insertPathVertex(q, 1);
        expect(rq.segs[1].args.slice(2)).toEqual([5, 5]);
        const rz = insertPathVertex(tri(), 3);
        expect(rz.segs[3]).toEqual({ cmd: "L", args: [0, 5] });
    });

    it("頂点の削除（途中・始点・最後の1点）", () => {
        expect(serializePath(deletePathVertex(tri(), 1))).toBe("M0 0 C10 5 5 10 0 10 Z");
        expect(serializePath(deletePathVertex(tri(), 0))).toBe("M10 0 C10 5 5 10 0 10 Z");
        const one = normalizePath(parsePath("M0 0 Z M5 5 L6 6").segs);
        expect(serializePath(deletePathVertex(one, 0))).toBe("M5 5 L6 6");
    });

    it("区間の種類の変更（直線⇔3次曲線、2次・円弧→3次）", () => {
        const c = setSegmentType(tri(), 1, "C");
        expect(c[1].cmd).toBe("C");
        expectSamePoints(samplePath(c, 8), samplePath(tri(), 8), 1e-9);
        const l = setSegmentType(tri(), 2, "L");
        expect(l[2]).toEqual({ cmd: "L", args: [0, 10] });
        const q = normalizePath(parsePath("M0 0 Q5 10 10 0").segs);
        expectSamePoints(samplePath(setSegmentType(q, 1, "C"), 16), samplePath(q, 16), 1e-9);
        const arc = normalizePath(parsePath("M0 0 A10 10 0 0 1 20 0").segs);
        const ac = setSegmentType(arc, 1, "C");
        expect(ac.slice(1).every((s) => s.cmd === "C")).toBe(true);
        // 3次曲線による円弧の近似の誤差は十分小さい
        const pts = samplePath(ac, 16);
        for (const p of pts) expect(Math.abs(Math.hypot(p.x - 10, p.y) - 10)).toBeLessThan(0.01);
    });

    it("閉じる・開く", () => {
        const s = normalizePath(parsePath("M0 0 L10 0 M20 20 L30 30 Z").segs);
        expect(isSubpathClosed(s, 1)).toBe(false);
        expect(isSubpathClosed(s, 3)).toBe(true);
        expect(serializePath(setSubpathClosed(s, 0, true))).toBe("M0 0 L10 0 Z M20 20 L30 30 Z");
        expect(serializePath(setSubpathClosed(s, 3, false))).toBe("M0 0 L10 0 M20 20 L30 30");
    });
});

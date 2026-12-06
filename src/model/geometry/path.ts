// path の d 属性の解析・正規化・書き出しと、頂点・制御点の編集（spec.md §6.2「頂点の編集」）。
// - 解析は全命令（M L H V C S Q T A Z の絶対・相対）に対応。省略された命令の繰り返しは1区間ずつに分ける。
// - 正規化: 絶対座標の M / L / C / Q / A / Z だけにする（S→C、T→Q、H/V→L）。見た目は変わらない。
// - 編集関数は「正規化済み」の区間の配列を受け取り、新しい配列を返す（受け取った配列は書き換えない）。

import { arcBounds, arcToCubics, ArcEndpoint, splitArc, transformEllipse } from "./arc";
import { applyPoint, isAxisAligned, Matrix } from "./matrix";
import { fmt } from "./number";

/** 1区間。cmd は命令の文字（大文字=絶対、小文字=相対）、args はその引数 */
export interface PathSeg {
    cmd: string;
    args: number[];
}

/** 命令ごとの引数の数 */
const ARG_COUNT: Record<string, number> = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7, z: 0 };

export interface PathParseResult {
    segs: PathSeg[];
    /** 途中で読めなくなった場合の説明（segs はそこまでの区間） */
    error?: string;
}

/** d 属性を区間の配列にする（SVG の文法どおり。円弧のフラグは区切りなしの "0" "1" も読む） */
export function parsePath(d: string | null | undefined): PathParseResult {
    const s = d || "";
    const segs: PathSeg[] = [];
    let i = 0;
    const n = s.length;
    const isWs = (c: string) => c === " " || c === "\t" || c === "\n" || c === "\r" || c === "\f";
    const skip = () => {
        while (i < n && (isWs(s[i]) || s[i] === ",")) i++;
    };
    const numRe = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/;
    const readNum = (): number | null => {
        skip();
        const m = numRe.exec(s.slice(i, i + 64));
        if (!m) return null;
        i += m[0].length;
        return Number(m[0]);
    };
    const readFlag = (): number | null => {
        skip();
        const c = s[i];
        if (c === "0" || c === "1") {
            i++;
            return c === "1" ? 1 : 0;
        }
        return null;
    };
    let prevCmd = "";
    skip();
    while (i < n) {
        skip();
        if (i >= n) break;
        let cmd = s[i];
        if (/[MmLlHhVvCcSsQqTtAaZz]/.test(cmd)) {
            i++;
        } else if (prevCmd && prevCmd.toLowerCase() !== "z" && numRe.test(s.slice(i, i + 64))) {
            // 命令の省略（直前の命令の繰り返し。M の後は L）
            cmd = prevCmd === "M" ? "L" : prevCmd === "m" ? "l" : prevCmd;
        } else {
            return { segs, error: `${i} 文字目を読めません: "${s.slice(i, i + 10)}"` };
        }
        if (segs.length === 0 && cmd.toLowerCase() !== "m") {
            return { segs, error: "パスが M で始まっていません" };
        }
        const count = ARG_COUNT[cmd.toLowerCase()];
        const args: number[] = [];
        for (let k = 0; k < count; k++) {
            const isFlag = cmd.toLowerCase() === "a" && (k === 3 || k === 4);
            const v = isFlag ? readFlag() : readNum();
            if (v === null) return { segs, error: `${cmd} 命令の引数が足りません（${i} 文字目）` };
            args.push(v);
        }
        segs.push({ cmd, args });
        prevCmd = cmd;
    }
    return { segs };
}

/** 区間の配列を d 属性の文字列にする（例: "M10 20 L30 40 Z"） */
export function serializePath(segs: readonly PathSeg[]): string {
    return segs
        .map((sg) => {
            if (sg.args.length === 0) return sg.cmd;
            const lower = sg.cmd.toLowerCase();
            const parts = sg.args.map((v, k) => (lower === "a" && (k === 3 || k === 4) ? (v ? "1" : "0") : fmt(v)));
            return sg.cmd + parts.join(" ");
        })
        .join(" ");
}

/** 絶対座標の M / L / C / Q / A / Z だけにする（見た目は変えない） */
export function normalizePath(segs: readonly PathSeg[]): PathSeg[] {
    const out: PathSeg[] = [];
    let cx = 0;
    let cy = 0;
    let sx = 0;
    let sy = 0;
    // S / T の反射に使う直前の制御点
    let lastC2: { x: number; y: number } | null = null;
    let lastQ: { x: number; y: number } | null = null;
    for (const sg of segs) {
        const rel = sg.cmd === sg.cmd.toLowerCase();
        const a = sg.args;
        const ox = rel ? cx : 0;
        const oy = rel ? cy : 0;
        const up = sg.cmd.toUpperCase();
        let nextC2: { x: number; y: number } | null = null;
        let nextQ: { x: number; y: number } | null = null;
        switch (up) {
            case "M":
                cx = a[0] + ox;
                cy = a[1] + oy;
                sx = cx;
                sy = cy;
                out.push({ cmd: "M", args: [cx, cy] });
                break;
            case "L":
                cx = a[0] + ox;
                cy = a[1] + oy;
                out.push({ cmd: "L", args: [cx, cy] });
                break;
            case "H":
                cx = a[0] + ox;
                out.push({ cmd: "L", args: [cx, cy] });
                break;
            case "V":
                cy = a[0] + oy;
                out.push({ cmd: "L", args: [cx, cy] });
                break;
            case "C": {
                const c1x = a[0] + ox;
                const c1y = a[1] + oy;
                const c2x = a[2] + ox;
                const c2y = a[3] + oy;
                cx = a[4] + ox;
                cy = a[5] + oy;
                out.push({ cmd: "C", args: [c1x, c1y, c2x, c2y, cx, cy] });
                nextC2 = { x: c2x, y: c2y };
                break;
            }
            case "S": {
                // 1つ目の制御点は直前の C/S の2つ目の制御点を現在点で反射したもの
                const c1x: number = lastC2 ? 2 * cx - lastC2.x : cx;
                const c1y: number = lastC2 ? 2 * cy - lastC2.y : cy;
                const c2x = a[0] + ox;
                const c2y = a[1] + oy;
                cx = a[2] + ox;
                cy = a[3] + oy;
                out.push({ cmd: "C", args: [c1x, c1y, c2x, c2y, cx, cy] });
                nextC2 = { x: c2x, y: c2y };
                break;
            }
            case "Q": {
                const qx = a[0] + ox;
                const qy = a[1] + oy;
                cx = a[2] + ox;
                cy = a[3] + oy;
                out.push({ cmd: "Q", args: [qx, qy, cx, cy] });
                nextQ = { x: qx, y: qy };
                break;
            }
            case "T": {
                const qx: number = lastQ ? 2 * cx - lastQ.x : cx;
                const qy: number = lastQ ? 2 * cy - lastQ.y : cy;
                cx = a[0] + ox;
                cy = a[1] + oy;
                out.push({ cmd: "Q", args: [qx, qy, cx, cy] });
                nextQ = { x: qx, y: qy };
                break;
            }
            case "A":
                cx = a[5] + ox;
                cy = a[6] + oy;
                out.push({ cmd: "A", args: [a[0], a[1], a[2], a[3] ? 1 : 0, a[4] ? 1 : 0, cx, cy] });
                break;
            case "Z":
                cx = sx;
                cy = sy;
                out.push({ cmd: "Z", args: [] });
                break;
        }
        lastC2 = nextC2;
        lastQ = nextQ;
    }
    return out;
}

/** 正規化済みか（絶対座標の M L C Q A Z だけ） */
export function isNormalized(segs: readonly PathSeg[]): boolean {
    return segs.every((s) => /^[MLCQAZ]$/.test(s.cmd));
}

/** 区間 i の始点（正規化済みの配列に対して） */
export function segStart(segs: readonly PathSeg[], i: number): { x: number; y: number } {
    let cx = 0;
    let cy = 0;
    let sx = 0;
    let sy = 0;
    for (let k = 0; k < i; k++) {
        const s = segs[k];
        if (s.cmd === "Z") {
            cx = sx;
            cy = sy;
        } else {
            cx = s.args[s.args.length - 2];
            cy = s.args[s.args.length - 1];
            if (s.cmd === "M") {
                sx = cx;
                sy = cy;
            }
        }
    }
    return { x: cx, y: cy };
}

/** 区間 i を含む部分パス（M から次の M の手前まで）の範囲 [start, end)（正規化済み） */
export function subpathRange(segs: readonly PathSeg[], i: number): { start: number; end: number } {
    let start = i;
    while (start > 0 && segs[start].cmd !== "M") start--;
    let end = i + 1;
    while (end < segs.length && segs[end].cmd !== "M") end++;
    return { start, end };
}

/** 部分パスの始点（M の点） */
function subpathStartPoint(segs: readonly PathSeg[], i: number): { x: number; y: number } {
    const { start } = subpathRange(segs, i);
    const m = segs[start];
    return { x: m.args[0], y: m.args[1] };
}

// ---------------------------------------------------------------------------
// 範囲と点の計算
// ---------------------------------------------------------------------------

export interface Bounds {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
}

/** 3次ベジェの1軸の極値となる t（0<t<1） */
function cubicExtrema(p0: number, p1: number, p2: number, p3: number): number[] {
    // B'(t) = 3[(p1-p0)(1-t)^2 + 2(p2-p1)(1-t)t + (p3-p2)t^2] を t の2次式にする
    const a = -p0 + 3 * p1 - 3 * p2 + p3;
    const b = 2 * (p0 - 2 * p1 + p2);
    const c = p1 - p0;
    const ts: number[] = [];
    if (Math.abs(a) < 1e-12) {
        if (Math.abs(b) > 1e-12) ts.push(-c / b);
    } else {
        const disc = b * b - 4 * a * c;
        if (disc >= 0) {
            const sq = Math.sqrt(disc);
            ts.push((-b + sq) / (2 * a), (-b - sq) / (2 * a));
        }
    }
    return ts.filter((t) => t > 0 && t < 1);
}

function cubicAt(p0: number, p1: number, p2: number, p3: number, t: number): number {
    const u = 1 - t;
    return u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3;
}

function quadAt(p0: number, p1: number, p2: number, t: number): number {
    const u = 1 - t;
    return u * u * p0 + 2 * u * t * p1 + t * t * p2;
}

/** 区間の配列（正規化済みでなくてもよい）の範囲。曲線と円弧は極値まで計算する。区間が無ければ null */
export function pathBounds(segsIn: readonly PathSeg[]): Bounds | null {
    const segs = isNormalized(segsIn) ? segsIn : normalizePath(segsIn);
    let b: Bounds | null = null;
    const add = (x: number, y: number) => {
        if (!b) b = { minX: x, minY: y, maxX: x, maxY: y };
        else {
            b.minX = Math.min(b.minX, x);
            b.minY = Math.min(b.minY, y);
            b.maxX = Math.max(b.maxX, x);
            b.maxY = Math.max(b.maxY, y);
        }
    };
    let cx = 0;
    let cy = 0;
    let sx = 0;
    let sy = 0;
    for (const s of segs) {
        const a = s.args;
        switch (s.cmd) {
            case "M":
                cx = sx = a[0];
                cy = sy = a[1];
                add(cx, cy);
                break;
            case "L":
                cx = a[0];
                cy = a[1];
                add(cx, cy);
                break;
            case "C":
                for (const t of cubicExtrema(cx, a[0], a[2], a[4])) add(cubicAt(cx, a[0], a[2], a[4], t), cubicAt(cy, a[1], a[3], a[5], t));
                for (const t of cubicExtrema(cy, a[1], a[3], a[5])) add(cubicAt(cx, a[0], a[2], a[4], t), cubicAt(cy, a[1], a[3], a[5], t));
                cx = a[4];
                cy = a[5];
                add(cx, cy);
                break;
            case "Q": {
                // 2次ベジェの極値 t = (p0 - p1) / (p0 - 2p1 + p2)
                const tx = (cx - a[0]) / (cx - 2 * a[0] + a[2]);
                const ty = (cy - a[1]) / (cy - 2 * a[1] + a[3]);
                for (const t of [tx, ty]) {
                    if (t > 0 && t < 1) add(quadAt(cx, a[0], a[2], t), quadAt(cy, a[1], a[3], t));
                }
                cx = a[2];
                cy = a[3];
                add(cx, cy);
                break;
            }
            case "A": {
                const r = arcBounds(toArc(cx, cy, a));
                add(r.minX, r.minY);
                add(r.maxX, r.maxY);
                cx = a[5];
                cy = a[6];
                break;
            }
            case "Z":
                cx = sx;
                cy = sy;
                break;
        }
    }
    return b;
}

function toArc(x1: number, y1: number, a: number[]): ArcEndpoint {
    return { x1, y1, rx: a[0], ry: a[1], rot: a[2], large: a[3], sweep: a[4], x2: a[5], y2: a[6] };
}

/**
 * パス上の点を一定の割合で取り出す（試験や当たり判定用）。
 * 各区間（Z の閉じる線も含む）を perSeg 等分した点を返す。
 */
export function samplePath(segsIn: readonly PathSeg[], perSeg = 8): Array<{ x: number; y: number }> {
    const segs = isNormalized(segsIn) ? segsIn : normalizePath(segsIn);
    const pts: Array<{ x: number; y: number }> = [];
    let cx = 0;
    let cy = 0;
    let sx = 0;
    let sy = 0;
    for (const s of segs) {
        const a = s.args;
        if (s.cmd === "M") {
            cx = sx = a[0];
            cy = sy = a[1];
            pts.push({ x: cx, y: cy });
            continue;
        }
        for (let k = 1; k <= perSeg; k++) {
            const t = k / perSeg;
            switch (s.cmd) {
                case "L":
                    pts.push({ x: cx + (a[0] - cx) * t, y: cy + (a[1] - cy) * t });
                    break;
                case "Z":
                    pts.push({ x: cx + (sx - cx) * t, y: cy + (sy - cy) * t });
                    break;
                case "C":
                    pts.push({ x: cubicAt(cx, a[0], a[2], a[4], t), y: cubicAt(cy, a[1], a[3], a[5], t) });
                    break;
                case "Q":
                    pts.push({ x: quadAt(cx, a[0], a[2], t), y: quadAt(cy, a[1], a[3], t) });
                    break;
                case "A": {
                    const sp = splitArc(toArc(cx, cy, a), t);
                    pts.push(sp ? { x: sp[0][5], y: sp[0][6] } : { x: cx + (a[5] - cx) * t, y: cy + (a[6] - cy) * t });
                    break;
                }
            }
        }
        if (s.cmd === "Z") {
            cx = sx;
            cy = sy;
        } else {
            cx = a[a.length - 2];
            cy = a[a.length - 1];
        }
    }
    return pts;
}

// ---------------------------------------------------------------------------
// アフィン変換（移動・拡大縮小）
// ---------------------------------------------------------------------------

/**
 * 区間の配列にアフィン変換をかける。
 * - 平行移動と拡大縮小だけの変換なら、命令の種類（相対・H/V など）をそのまま保つ（書き換えを最小にする）。
 * - 回転・傾きを含む変換なら、先に正規化してから点を変換する。
 * 円弧の半径と回転は楕円の変換として厳密に求める。
 */
export function transformPath(segs: readonly PathSeg[], m: Matrix): PathSeg[] {
    if (!isAxisAligned(m)) {
        return normalizePath(segs).map((s) => transformAbsSeg(s, m));
    }
    const sx = m.a;
    const sy = m.d;
    return segs.map((s) => {
        const rel = s.cmd === s.cmd.toLowerCase();
        const a = s.args;
        // 絶対座標は拡大＋移動、相対座標は拡大のみ
        const X = (v: number) => (rel ? v * sx : v * sx + m.e);
        const Y = (v: number) => (rel ? v * sy : v * sy + m.f);
        switch (s.cmd.toUpperCase()) {
            case "M":
            case "L":
            case "T":
                return { cmd: s.cmd, args: [X(a[0]), Y(a[1])] };
            case "H":
                return { cmd: s.cmd, args: [X(a[0])] };
            case "V":
                return { cmd: s.cmd, args: [Y(a[0])] };
            case "C":
                return { cmd: s.cmd, args: [X(a[0]), Y(a[1]), X(a[2]), Y(a[3]), X(a[4]), Y(a[5])] };
            case "S":
            case "Q":
                return { cmd: s.cmd, args: [X(a[0]), Y(a[1]), X(a[2]), Y(a[3])] };
            case "A": {
                const e = transformEllipse(a[0], a[1], a[2], m);
                const sweep = e.flipSweep ? (a[4] ? 0 : 1) : a[4] ? 1 : 0;
                return { cmd: s.cmd, args: [e.rx, e.ry, e.rot, a[3] ? 1 : 0, sweep, X(a[5]), Y(a[6])] };
            }
            default:
                return { cmd: s.cmd, args: a.slice() };
        }
    });
}

/** 正規化済みの1区間にアフィン変換をかける */
function transformAbsSeg(s: PathSeg, m: Matrix): PathSeg {
    const a = s.args;
    const P = (x: number, y: number) => {
        const p = applyPoint(m, x, y);
        return [p.x, p.y];
    };
    switch (s.cmd) {
        case "M":
        case "L":
            return { cmd: s.cmd, args: P(a[0], a[1]) };
        case "C":
            return { cmd: "C", args: [...P(a[0], a[1]), ...P(a[2], a[3]), ...P(a[4], a[5])] };
        case "Q":
            return { cmd: "Q", args: [...P(a[0], a[1]), ...P(a[2], a[3])] };
        case "A": {
            const e = transformEllipse(a[0], a[1], a[2], m);
            const sweep = e.flipSweep ? (a[4] ? 0 : 1) : a[4] ? 1 : 0;
            return { cmd: "A", args: [e.rx, e.ry, e.rot, a[3] ? 1 : 0, sweep, ...P(a[5], a[6])] };
        }
        default:
            return { cmd: s.cmd, args: a.slice() };
    }
}

// ---------------------------------------------------------------------------
// 頂点・制御点の編集（正規化済みの配列に対して）
// ---------------------------------------------------------------------------

/** 編集用のハンドル。end は頂点、c1 / c2 は制御点（Q の制御点は c1） */
export type HandleRole = "end" | "c1" | "c2";

export interface PathHandle {
    segIndex: number;
    role: HandleRole;
    x: number;
    y: number;
    /** 区間の命令（M / L / C / Q / A） */
    cmd: string;
}

/** 頂点と制御点の一覧（Z は頂点を持たない） */
export function listPathHandles(segs: readonly PathSeg[]): PathHandle[] {
    const out: PathHandle[] = [];
    segs.forEach((s, i) => {
        const a = s.args;
        switch (s.cmd) {
            case "C":
                out.push({ segIndex: i, role: "c1", x: a[0], y: a[1], cmd: "C" });
                out.push({ segIndex: i, role: "c2", x: a[2], y: a[3], cmd: "C" });
                out.push({ segIndex: i, role: "end", x: a[4], y: a[5], cmd: "C" });
                break;
            case "Q":
                out.push({ segIndex: i, role: "c1", x: a[0], y: a[1], cmd: "Q" });
                out.push({ segIndex: i, role: "end", x: a[2], y: a[3], cmd: "Q" });
                break;
            case "M":
            case "L":
            case "A":
                out.push({ segIndex: i, role: "end", x: a[a.length - 2], y: a[a.length - 1], cmd: s.cmd });
                break;
        }
    });
    return out;
}

/** 頂点（end）だけの一覧。入力欄の頂点の表に使う */
export function listPathVertices(segs: readonly PathSeg[]): PathHandle[] {
    return listPathHandles(segs).filter((h) => h.role === "end");
}

function cloneSegs(segs: readonly PathSeg[]): PathSeg[] {
    return segs.map((s) => ({ cmd: s.cmd, args: s.args.slice() }));
}

/** 区間 i の頂点の座標を書き換える（配列 out を直接変更） */
function setEnd(out: PathSeg[], i: number, x: number, y: number): void {
    const a = out[i].args;
    a[a.length - 2] = x;
    a[a.length - 1] = y;
}

/** 閉じた部分パスで、最後の区間の頂点が始点（M）と重なっているときの、その区間の番号 */
function coincidentClosingSeg(segs: readonly PathSeg[], i: number): number {
    const { start, end } = subpathRange(segs, i);
    if (segs[end - 1]?.cmd !== "Z") return -1;
    const last = end - 2;
    if (last <= start) return -1;
    const m = segs[start].args;
    const a = segs[last].args;
    if (a.length < 2) return -1;
    return Math.abs(a[a.length - 2] - m[0]) < 1e-9 && Math.abs(a[a.length - 1] - m[1]) < 1e-9 ? last : -1;
}

/**
 * ハンドルを (x, y) へ動かす。
 * @param moveAttached 頂点を動かすとき、その両側の 3次曲線の制御点も一緒に動かす（既定 true）。
 *   閉じた部分パスで始点と最後の頂点が重なっている場合は、両方を一緒に動かす。
 */
export function movePathHandle(
    segs: readonly PathSeg[],
    segIndex: number,
    role: HandleRole,
    x: number,
    y: number,
    moveAttached = true,
): PathSeg[] {
    const out = cloneSegs(segs);
    const s = out[segIndex];
    if (!s || s.cmd === "Z") return out;
    if (role === "c1") {
        if (s.cmd === "C" || s.cmd === "Q") {
            s.args[0] = x;
            s.args[1] = y;
        }
        return out;
    }
    if (role === "c2") {
        if (s.cmd === "C") {
            s.args[2] = x;
            s.args[3] = y;
        }
        return out;
    }
    // 頂点を動かす
    const a = s.args;
    const dx = x - a[a.length - 2];
    const dy = y - a[a.length - 1];
    const moveVertex = (i: number) => {
        const sg = out[i];
        const ag = sg.args;
        setEnd(out, i, ag[ag.length - 2] + dx, ag[ag.length - 1] + dy);
        if (!moveAttached) return;
        // この頂点に入る曲線の2つ目の制御点と、出る曲線の1つ目の制御点
        if (sg.cmd === "C") {
            ag[2] += dx;
            ag[3] += dy;
        }
        const next = out[i + 1];
        if (next && next.cmd === "C") {
            next.args[0] += dx;
            next.args[1] += dy;
        }
    };
    moveVertex(segIndex);
    // 閉じた部分パスで始点と終点が重なっていれば一緒に動かす
    const closing = coincidentClosingSeg(segs, segIndex);
    if (closing >= 0) {
        const { start } = subpathRange(segs, segIndex);
        if (segIndex === start) moveVertex(closing);
        else if (segIndex === closing) moveVertex(start);
    }
    return out;
}

/**
 * 区間 segIndex の途中（割合 t）に頂点を足す。
 * - 直線（L）と閉じる線（Z）は L を挿入する。
 * - 3次・2次曲線と円弧は、形を変えずに2つの区間に分割する。
 * @returns 新しい配列と、足した頂点を終点に持つ区間の番号
 */
export function insertPathVertex(
    segs: readonly PathSeg[],
    segIndex: number,
    t = 0.5,
): { segs: PathSeg[]; segIndex: number } {
    const out = cloneSegs(segs);
    const s = out[segIndex];
    if (!s || s.cmd === "M") return { segs: out, segIndex: -1 };
    const p0 = segStart(out, segIndex);
    const a = s.args;
    const lerp = (u: number, v: number) => u + (v - u) * t;
    switch (s.cmd) {
        case "L":
            out.splice(segIndex, 0, { cmd: "L", args: [lerp(p0.x, a[0]), lerp(p0.y, a[1])] });
            return { segs: out, segIndex };
        case "Z": {
            const sp = subpathStartPoint(out, segIndex);
            out.splice(segIndex, 0, { cmd: "L", args: [lerp(p0.x, sp.x), lerp(p0.y, sp.y)] });
            return { segs: out, segIndex };
        }
        case "C": {
            // de Casteljau で分割
            const [x1, y1, x2, y2, x3, y3] = a;
            const ax = lerp(p0.x, x1), ay = lerp(p0.y, y1);
            const bx = lerp(x1, x2), by = lerp(y1, y2);
            const cx = lerp(x2, x3), cy = lerp(y2, y3);
            const dx = lerp(ax, bx), dy = lerp(ay, by);
            const ex = lerp(bx, cx), ey = lerp(by, cy);
            const fx = lerp(dx, ex), fy = lerp(dy, ey);
            out.splice(segIndex, 1, { cmd: "C", args: [ax, ay, dx, dy, fx, fy] }, { cmd: "C", args: [ex, ey, cx, cy, x3, y3] });
            return { segs: out, segIndex };
        }
        case "Q": {
            const [x1, y1, x2, y2] = a;
            const ax = lerp(p0.x, x1), ay = lerp(p0.y, y1);
            const bx = lerp(x1, x2), by = lerp(y1, y2);
            const mx = lerp(ax, bx), my = lerp(ay, by);
            out.splice(segIndex, 1, { cmd: "Q", args: [ax, ay, mx, my] }, { cmd: "Q", args: [bx, by, x2, y2] });
            return { segs: out, segIndex };
        }
        case "A": {
            const sp = splitArc(toArc(p0.x, p0.y, a), t);
            if (!sp) {
                // 半径 0 などで円弧にならない場合は直線として L を挿入する
                out.splice(segIndex, 0, { cmd: "L", args: [lerp(p0.x, a[5]), lerp(p0.y, a[6])] });
                return { segs: out, segIndex };
            }
            out.splice(segIndex, 1, { cmd: "A", args: sp[0] }, { cmd: "A", args: sp[1] });
            return { segs: out, segIndex };
        }
    }
    return { segs: out, segIndex: -1 };
}

/**
 * 区間 segIndex の頂点を消す。
 * - 部分パスの始点（M）を消すと、次の区間の終点が新しい始点（M）になる。
 * - 部分パスに頂点が残らなければ、その部分パス（M と Z）ごと消す。
 */
export function deletePathVertex(segs: readonly PathSeg[], segIndex: number): PathSeg[] {
    const out = cloneSegs(segs);
    const s = out[segIndex];
    if (!s || s.cmd === "Z") return out;
    if (s.cmd !== "M") {
        out.splice(segIndex, 1);
        return out;
    }
    const next = out[segIndex + 1];
    if (next && next.cmd !== "M" && next.cmd !== "Z") {
        const a = next.args;
        out.splice(segIndex, 2, { cmd: "M", args: [a[a.length - 2], a[a.length - 1]] });
        return out;
    }
    // 頂点が残らない: M と続く Z を消す
    const { start, end } = subpathRange(out, segIndex);
    out.splice(start, end - start);
    return out;
}

/**
 * 区間の種類を変える。
 * - "L": 曲線・円弧を直線にする（終点は保つ）。
 * - "C": 直線は 1/3・2/3 の位置に制御点を置いた3次曲線（見た目は直線のまま）、2次曲線は厳密に3次へ、
 *   円弧は3次曲線の列で近似する（区間が増えることがある）。
 */
export function setSegmentType(segs: readonly PathSeg[], segIndex: number, type: "L" | "C"): PathSeg[] {
    const out = cloneSegs(segs);
    const s = out[segIndex];
    if (!s || s.cmd === "M" || s.cmd === "Z" || s.cmd === type) return out;
    const a = s.args;
    const end = { x: a[a.length - 2], y: a[a.length - 1] };
    if (type === "L") {
        out[segIndex] = { cmd: "L", args: [end.x, end.y] };
        return out;
    }
    const p0 = segStart(out, segIndex);
    if (s.cmd === "L") {
        out[segIndex] = {
            cmd: "C",
            args: [p0.x + (end.x - p0.x) / 3, p0.y + (end.y - p0.y) / 3, p0.x + ((end.x - p0.x) * 2) / 3, p0.y + ((end.y - p0.y) * 2) / 3, end.x, end.y],
        };
    } else if (s.cmd === "Q") {
        // 2次 → 3次の次数上げ（厳密）
        const [qx, qy] = a;
        out[segIndex] = {
            cmd: "C",
            args: [p0.x + ((qx - p0.x) * 2) / 3, p0.y + ((qy - p0.y) * 2) / 3, end.x + ((qx - end.x) * 2) / 3, end.y + ((qy - end.y) * 2) / 3, end.x, end.y],
        };
    } else if (s.cmd === "A") {
        const cubics = arcToCubics(toArc(p0.x, p0.y, a));
        out.splice(segIndex, 1, ...cubics.map((c) => ({ cmd: "C", args: c })));
    }
    return out;
}

/** 区間 i を含む部分パスが閉じているか（Z で終わるか） */
export function isSubpathClosed(segs: readonly PathSeg[], i: number): boolean {
    const { end } = subpathRange(segs, i);
    return segs[end - 1]?.cmd === "Z";
}

/** 区間 i を含む部分パスを閉じる・開く（Z を足す・消す） */
export function setSubpathClosed(segs: readonly PathSeg[], i: number, closed: boolean): PathSeg[] {
    const out = cloneSegs(segs);
    const { end } = subpathRange(out, i);
    const isClosed = out[end - 1]?.cmd === "Z";
    if (closed && !isClosed) out.splice(end, 0, { cmd: "Z", args: [] });
    else if (!closed && isClosed) out.splice(end - 1, 1);
    return out;
}

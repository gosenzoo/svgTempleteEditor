// 円弧（path の A 命令）の計算。SVG 仕様 F.6.5（端点表現 → 中心表現）に従う。

import { Matrix } from "./matrix";

/** A 命令の端点表現（始点を含む） */
export interface ArcEndpoint {
    x1: number;
    y1: number;
    rx: number;
    ry: number;
    /** x 軸の回転（度） */
    rot: number;
    large: number;
    sweep: number;
    x2: number;
    y2: number;
}

/** 中心表現 */
export interface ArcCenter {
    cx: number;
    cy: number;
    /** 補正後の半径（小さすぎる半径は仕様どおり拡大される） */
    rx: number;
    ry: number;
    /** 回転（ラジアン） */
    phi: number;
    /** 開始角（ラジアン） */
    theta1: number;
    /** 角度の変化量（ラジアン。sweep=1 なら正） */
    dtheta: number;
}

function vecAngle(ux: number, uy: number, vx: number, vy: number): number {
    const dot = ux * vx + uy * vy;
    const len = Math.sqrt(ux * ux + uy * uy) * Math.sqrt(vx * vx + vy * vy);
    let a = Math.acos(Math.max(-1, Math.min(1, dot / len)));
    if (ux * vy - uy * vx < 0) a = -a;
    return a;
}

/** 端点表現を中心表現にする。半径が 0 か始点と終点が同じなら null（直線または描かれない） */
export function arcToCenter(a: ArcEndpoint): ArcCenter | null {
    let rx = Math.abs(a.rx);
    let ry = Math.abs(a.ry);
    if (rx === 0 || ry === 0) return null;
    if (a.x1 === a.x2 && a.y1 === a.y2) return null;
    const phi = (a.rot * Math.PI) / 180;
    const cos = Math.cos(phi);
    const sin = Math.sin(phi);
    const dx2 = (a.x1 - a.x2) / 2;
    const dy2 = (a.y1 - a.y2) / 2;
    const x1p = cos * dx2 + sin * dy2;
    const y1p = -sin * dx2 + cos * dy2;
    // 半径が足りなければ拡大する
    const lambda = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
    if (lambda > 1) {
        const s = Math.sqrt(lambda);
        rx *= s;
        ry *= s;
    }
    const num = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p;
    const den = rx * rx * y1p * y1p + ry * ry * x1p * x1p;
    let coef = Math.sqrt(Math.max(0, num / den));
    if ((a.large ? 1 : 0) === (a.sweep ? 1 : 0)) coef = -coef;
    const cxp = (coef * rx * y1p) / ry;
    const cyp = (-coef * ry * x1p) / rx;
    const cx = cos * cxp - sin * cyp + (a.x1 + a.x2) / 2;
    const cy = sin * cxp + cos * cyp + (a.y1 + a.y2) / 2;
    const theta1 = vecAngle(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
    let dtheta = vecAngle((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
    if (!a.sweep && dtheta > 0) dtheta -= 2 * Math.PI;
    else if (a.sweep && dtheta < 0) dtheta += 2 * Math.PI;
    return { cx, cy, rx, ry, phi, theta1, dtheta };
}

/** 中心表現の円弧上で、角度 theta の点 */
export function arcPointAt(c: ArcCenter, theta: number): { x: number; y: number } {
    const cos = Math.cos(c.phi);
    const sin = Math.sin(c.phi);
    const ct = Math.cos(theta);
    const st = Math.sin(theta);
    return {
        x: c.cx + c.rx * cos * ct - c.ry * sin * st,
        y: c.cy + c.rx * sin * ct + c.ry * cos * st,
    };
}

/** 角度 theta での接線ベクトル（d/dθ） */
function arcDerivAt(c: ArcCenter, theta: number): { x: number; y: number } {
    const cos = Math.cos(c.phi);
    const sin = Math.sin(c.phi);
    const ct = Math.cos(theta);
    const st = Math.sin(theta);
    return { x: -c.rx * cos * st - c.ry * sin * ct, y: -c.rx * sin * st + c.ry * cos * ct };
}

/** 角度 theta が円弧の範囲にあるか */
function inSweep(c: ArcCenter, theta: number): boolean {
    const twoPi = 2 * Math.PI;
    // 開始角からの相対角を sweep の向きに 0..2π へ揃える
    let d = (theta - c.theta1) * Math.sign(c.dtheta || 1);
    d = ((d % twoPi) + twoPi) % twoPi;
    return d <= Math.abs(c.dtheta) + 1e-12;
}

/** 円弧の範囲（端点と、x・y の極値） */
export function arcBounds(a: ArcEndpoint): { minX: number; minY: number; maxX: number; maxY: number } {
    let minX = Math.min(a.x1, a.x2);
    let maxX = Math.max(a.x1, a.x2);
    let minY = Math.min(a.y1, a.y2);
    let maxY = Math.max(a.y1, a.y2);
    const c = arcToCenter(a);
    if (c) {
        const cos = Math.cos(c.phi);
        const sin = Math.sin(c.phi);
        const tx = Math.atan2(-c.ry * sin, c.rx * cos);
        const ty = Math.atan2(c.ry * cos, c.rx * sin);
        for (const t of [tx, tx + Math.PI, ty, ty + Math.PI]) {
            if (!inSweep(c, t)) continue;
            const p = arcPointAt(c, t);
            minX = Math.min(minX, p.x);
            maxX = Math.max(maxX, p.x);
            minY = Math.min(minY, p.y);
            maxY = Math.max(maxY, p.y);
        }
    }
    return { minX, minY, maxX, maxY };
}

/** 円弧を 3 次ベジェ曲線の列で近似する（90 度ごとに分割）。各要素は [c1x,c1y,c2x,c2y,x,y] */
export function arcToCubics(a: ArcEndpoint): number[][] {
    const c = arcToCenter(a);
    if (!c) {
        // 直線として扱う
        return [[a.x1, a.y1, a.x2, a.y2, a.x2, a.y2]];
    }
    const n = Math.max(1, Math.ceil(Math.abs(c.dtheta) / (Math.PI / 2) - 1e-9));
    const step = c.dtheta / n;
    const k = (4 / 3) * Math.tan(step / 4);
    const out: number[][] = [];
    for (let i = 0; i < n; i++) {
        const t1 = c.theta1 + step * i;
        const t2 = t1 + step;
        const p0 = arcPointAt(c, t1);
        const p3 = i === n - 1 ? { x: a.x2, y: a.y2 } : arcPointAt(c, t2);
        const d1 = arcDerivAt(c, t1);
        const d2 = arcDerivAt(c, t2);
        out.push([p0.x + k * d1.x, p0.y + k * d1.y, p3.x - k * d2.x, p3.y - k * d2.y, p3.x, p3.y]);
    }
    return out;
}

/** 円弧を割合 t（角度の割合）で2つに分ける。各要素は A 命令の引数 [rx,ry,rot,large,sweep,x,y] */
export function splitArc(a: ArcEndpoint, t: number): [number[], number[]] | null {
    const c = arcToCenter(a);
    if (!c) return null;
    const tm = c.theta1 + c.dtheta * t;
    const pm = arcPointAt(c, tm);
    const rot = a.rot;
    const d1 = Math.abs(c.dtheta * t);
    const d2 = Math.abs(c.dtheta * (1 - t));
    return [
        [c.rx, c.ry, rot, d1 > Math.PI ? 1 : 0, a.sweep ? 1 : 0, pm.x, pm.y],
        [c.rx, c.ry, rot, d2 > Math.PI ? 1 : 0, a.sweep ? 1 : 0, a.x2, a.y2],
    ];
}

/**
 * 楕円（半径 rx, ry、回転 rot 度）にアフィン変換 m の線形部分をかけた結果の楕円を求める。
 * 単位円 → R(rot)·diag(rx,ry) → m の合成を特異値分解して、新しい半径と回転を得る（厳密）。
 * 向きが反転する変換（行列式が負）では sweep を反転する必要がある（flipSweep）。
 */
export function transformEllipse(
    rx: number,
    ry: number,
    rotDeg: number,
    m: Matrix,
): { rx: number; ry: number; rot: number; flipSweep: boolean } {
    const phi = (rotDeg * Math.PI) / 180;
    const cos = Math.cos(phi);
    const sin = Math.sin(phi);
    // E = R(phi)·diag(rx, ry) の列: (rx cos, rx sin), (-ry sin, ry cos)
    const e00 = rx * cos;
    const e10 = rx * sin;
    const e01 = -ry * sin;
    const e11 = ry * cos;
    // M = m · E
    const m00 = m.a * e00 + m.c * e10;
    const m10 = m.b * e00 + m.d * e10;
    const m01 = m.a * e01 + m.c * e11;
    const m11 = m.b * e01 + m.d * e11;
    // 2x2 の特異値分解（M = R(φ)·diag(s1,s2)·R(θ)）
    const E = (m00 + m11) / 2;
    const F = (m00 - m11) / 2;
    const G = (m10 + m01) / 2;
    const H = (m10 - m01) / 2;
    const Q = Math.sqrt(E * E + H * H);
    const R = Math.sqrt(F * F + G * G);
    const s1 = Q + R;
    const s2 = Q - R;
    const a1 = Math.atan2(G, F);
    const a2 = Math.atan2(H, E);
    let rotOut = ((a2 + a1) / 2) * (180 / Math.PI);
    let outRx = Math.abs(s1);
    let outRy = Math.abs(s2);
    // 同じ楕円は (rx, ry, rot) と (ry, rx, rot±90) の2通りに書ける。元の回転に近い方を選び、
    // 拡大縮小だけで回転の値が 0 → 90 に変わるような無用な書き換えを避ける
    let diff = normalizeDeg(rotOut - rotDeg);
    if (diff > 90) diff -= 180;
    if (diff <= -90) diff += 180;
    if (Math.abs(diff) > 45) {
        const t = outRx;
        outRx = outRy;
        outRy = t;
        diff -= diff > 0 ? 90 : -90;
    }
    rotOut = rotDeg + diff;
    const det = m.a * m.d - m.b * m.c;
    return { rx: outRx, ry: outRy, rot: normalizeDeg(rotOut), flipSweep: det < 0 };
}

/** 角度を (-180, 180] に揃える */
function normalizeDeg(d: number): number {
    let r = d % 360;
    if (r > 180) r -= 360;
    if (r <= -180) r += 360;
    if (Math.abs(r) < 1e-9) r = 0;
    return r;
}

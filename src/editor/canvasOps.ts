// ============================================================
// キャンバスのドラッグ操作（spec.md §6.2「ドラッグ操作」）の計算。React に依存しない純粋な関数だけを置く。
// - 選択枠の8方向のハンドルの位置と、ハンドルを動かしたときの新しい範囲（縦横比の固定・最小の大きさ・整数への丸め）
// - クリックとドラッグを分けるしきい値、矢印キーの移動量、移動量の丸め
// - 動かせる要素の絞り込み（ロック・非表示・generate・ロック中の子孫を含む入れ物を除く）
// - 重ね表示のクリックの当たり判定（範囲 getBBox で判定し、小さいもの・上にあるものを優先。再クリックで順送り）
// - 要素の座標系 ⇔ 文書（ルート）の座標系の行列（頂点のハンドルに使う）
// 座標はすべて文書の座標系（viewBox の単位。doc.getBBox と同じ）。
// ============================================================
import { geometry, type Box, type SvgDocument } from "@/src/model";

type Matrix = geometry.Matrix;

/** 8方向のハンドル（n = 上、s = 下、w = 左、e = 右） */
export type HandleDir = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";

export const HANDLE_DIRS: readonly HandleDir[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];

/** クリックとドラッグを分けるしきい値（画面のピクセル。これ未満の移動はクリック扱い） */
export const DRAG_THRESHOLD_PX = 3;

/** ドラッグで作る範囲の幅・高さの下限（文書の単位。0 や負にしない） */
export const MIN_BOX_SIZE = 1;

/** ハンドルの CSS カーソル */
export const HANDLE_CURSORS: Record<HandleDir, string> = {
    nw: "nwse-resize",
    se: "nwse-resize",
    ne: "nesw-resize",
    sw: "nesw-resize",
    n: "ns-resize",
    s: "ns-resize",
    e: "ew-resize",
    w: "ew-resize",
};

/** 範囲の8方向のハンドルの位置（文書の座標） */
export function handlePositions(box: Box): Record<HandleDir, { x: number; y: number }> {
    const { x, y, width: w, height: h } = box;
    const cx = x + w / 2;
    const cy = y + h / 2;
    return {
        nw: { x, y },
        n: { x: cx, y },
        ne: { x: x + w, y },
        e: { x: x + w, y: cy },
        se: { x: x + w, y: y + h },
        s: { x: cx, y: y + h },
        sw: { x, y: y + h },
        w: { x, y: cy },
    };
}

/** 動かした量がしきい値を超えたか（画面のピクセル） */
export function exceedsThreshold(dx: number, dy: number, threshold = DRAG_THRESHOLD_PX): boolean {
    return Math.abs(dx) >= threshold || Math.abs(dy) >= threshold;
}

export interface ResizeOptions {
    /** 縦横比を固定する（Shift・circle・data-keep-ratio の固定画像） */
    keepRatio?: boolean;
    /** 固定する比率（幅 / 高さ）。省略すると開始時の範囲の比率 */
    ratio?: number;
    /** 動かした辺を整数に丸める */
    snap?: boolean;
    /** 幅・高さの下限（既定 MIN_BOX_SIZE） */
    minSize?: number;
}

/**
 * ハンドル dir を (dx, dy) 動かしたときの新しい範囲。反対側の辺（角）は動かない。
 * - 幅・高さは minSize より小さくならない（裏返しはしない）。開始時に 0 の方向（水平な線など）は 0 のまま
 * - keepRatio: 角は相対的に大きく動いた方の軸に合わせ、辺のハンドルはもう一方の軸を中心を保って合わせる
 * - snap: 動かした辺の座標を整数に丸める（比率を固定した側の軸は比率を優先し丸めない）
 */
export function resizeBox(start: Box, dir: HandleDir, dx: number, dy: number, opts: ResizeOptions = {}): Box {
    const min = opts.minSize ?? MIN_BOX_SIZE;
    const hasW = dir.includes("w");
    const hasE = dir.includes("e");
    const hasN = dir.includes("n");
    const hasS = dir.includes("s");
    const round = (v: number) => (opts.snap ? Math.round(v) : v);
    let x0 = start.x;
    let x1 = start.x + start.width;
    let y0 = start.y;
    let y1 = start.y + start.height;
    // 幅・高さが 0 の方向は動かさない（倍率が決まらないため）
    const canW = start.width > 0;
    const canH = start.height > 0;
    if (canW && hasE) x1 = Math.max(round(x1 + dx), x0 + min);
    if (canW && hasW) x0 = Math.min(round(x0 + dx), x1 - min);
    if (canH && hasS) y1 = Math.max(round(y1 + dy), y0 + min);
    if (canH && hasN) y0 = Math.min(round(y0 + dy), y1 - min);
    let w = x1 - x0;
    let h = y1 - y0;
    const ratio = opts.ratio && opts.ratio > 0 ? opts.ratio : start.width / start.height;
    if (opts.keepRatio && canW && canH && Number.isFinite(ratio) && ratio > 0) {
        const corner = (hasW || hasE) && (hasN || hasS);
        if (corner) {
            // 相対的に大きく動いた方の軸に合わせる
            if (Math.abs(w / start.width - 1) >= Math.abs(h / start.height - 1)) h = w / ratio;
            else w = h * ratio;
        } else if (hasW || hasE) {
            h = w / ratio;
        } else {
            w = h * ratio;
        }
        // 下限を下回ったら比率を保って広げる
        if (w < min) {
            w = min;
            h = w / ratio;
        }
        if (h < min) {
            h = min;
            w = h * ratio;
        }
        // 反対側の辺（角）を基準に置き直す。辺のハンドルではもう一方の軸の中心を保つ
        const cx = start.x + start.width / 2;
        const cy = start.y + start.height / 2;
        if (hasW) x0 = x1 - w;
        else if (hasE) x1 = x0 + w;
        else {
            x0 = cx - w / 2;
            x1 = cx + w / 2;
        }
        if (hasN) y0 = y1 - h;
        else if (hasS) y1 = y0 + h;
        else {
            y0 = cy - h / 2;
            y1 = cy + h / 2;
        }
    }
    return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

/**
 * 移動量を丸める。snap のときは、開始時の範囲の左上が整数の位置に来るようにする
 * （範囲が無いときは移動量そのものを整数に）。
 */
export function snapMoveDelta(start: Box | null, dx: number, dy: number, snap: boolean): { dx: number; dy: number } {
    if (!snap) return { dx, dy };
    if (!start) return { dx: Math.round(dx), dy: Math.round(dy) };
    return { dx: Math.round(start.x + dx) - start.x, dy: Math.round(start.y + dy) - start.y };
}

/** 点を丸める（頂点のドラッグ） */
export function snapPoint(p: { x: number; y: number }, snap: boolean): { x: number; y: number } {
    return snap ? { x: Math.round(p.x), y: Math.round(p.y) } : p;
}

/** 矢印キーの移動量（Shift で10単位）。矢印キーでなければ null */
export function arrowDelta(key: string, shift: boolean): { dx: number; dy: number } | null {
    const step = shift ? 10 : 1;
    switch (key) {
        case "ArrowLeft":
            return { dx: -step, dy: 0 };
        case "ArrowRight":
            return { dx: step, dy: 0 };
        case "ArrowUp":
            return { dx: 0, dy: -step };
        case "ArrowDown":
            return { dx: 0, dy: step };
        default:
            return null;
    }
}

/** 範囲の合成（null は無視） */
export function unionBoxes(boxes: ReadonlyArray<Box | null | undefined>): Box | null {
    let acc: Box | null = null;
    for (const b of boxes) if (b) acc = geometry.unionBox(acc, b);
    return acc;
}

// ---------------------------------------------------------------------------
// 動かせる要素
// ---------------------------------------------------------------------------

/** 祖先（自身を含む）のどれかが集合に入っているか */
function selfOrAncestorIn(doc: SvgDocument, id: string, set: ReadonlySet<string>): boolean {
    if (set.size === 0) return false;
    for (let p: string | null = id; p; p = doc.parentId(p)) if (set.has(p)) return true;
    return false;
}

/** 子孫のどれかが集合に入っているか */
function descendantIn(doc: SvgDocument, id: string, set: ReadonlySet<string>): boolean {
    if (set.size === 0) return false;
    for (const c of doc.childIds(id)) if (set.has(c) || descendantIn(doc, c, set)) return true;
    return false;
}

/** 動かせない理由（動かせるなら null） */
export function immovableReason(doc: SvgDocument, id: string, locked: ReadonlySet<string>, hidden: ReadonlySet<string>): string | null {
    if (id === doc.rootId) return "ルート";
    const el = doc.getElement(id);
    if (!el) return "要素がない";
    if (selfOrAncestorIn(doc, id, locked)) return "ロック中";
    if (selfOrAncestorIn(doc, id, hidden)) return "非表示";
    const kind = doc.kindOf(id);
    if (kind === "defs" || kind === "defsItem" || kind === "inner") return "形を持たない要素";
    // 関数定義そのもの（段階5）: 動かしても描画は変わらず funcArea が (0,0) から外れるだけなので動かさない
    if (kind === "funcDef") return "関数定義（中身や funcArea を選んで動かす）";
    // generate はドラッグの対象外（位置は genfunc-params で決まる。spec.md §6.2）
    for (let p: string | null = id; p; p = doc.parentId(p)) {
        if (doc.kindOf(p) === "generate") return "generate（位置は genfunc-params で指定する）";
    }
    // ロック中の要素を含む入れ物を動かすと、ロック中の要素も動いてしまう
    if (descendantIn(doc, id, locked)) return "ロック中の要素を含む";
    return null;
}

/**
 * 選択のうち、ドラッグ・矢印キーで動かせる要素（他の対象の子孫は除く。親を動かせば一緒に動くため）。
 * excluded に動かさなかった要素と理由を返す（画面の知らせに使う）。
 */
export function filterMovable(
    doc: SvgDocument,
    ids: readonly string[],
    locked: ReadonlySet<string>,
    hidden: ReadonlySet<string>,
): { ids: string[]; excluded: Array<{ id: string; reason: string }> } {
    const ok: string[] = [];
    const excluded: Array<{ id: string; reason: string }> = [];
    for (const id of ids) {
        const r = immovableReason(doc, id, locked, hidden);
        if (r) excluded.push({ id, reason: r });
        else if (!ok.includes(id)) ok.push(id);
    }
    const set = new Set(ok);
    const top = ok.filter((id) => {
        for (let p = doc.parentId(id); p; p = doc.parentId(p)) if (set.has(p)) return false;
        return true;
    });
    return { ids: top, excluded };
}

/** 縦横比を固定するか（Shift のほか、circle と data-keep-ratio="true" の固定画像は常に固定）と、その比率 */
export function ratioLock(doc: SvgDocument, ids: readonly string[], shift: boolean): { keepRatio: boolean; ratio?: number } {
    if (ids.length === 1) {
        const el = doc.getElement(ids[0]);
        if (el && el.localName === "circle") return { keepRatio: true };
        if (el && doc.kindOf(ids[0]) === "image" && el.getAttribute("data-keep-ratio") === "true") {
            // 比率は元画像の大きさ（spec.md §9）。分からなければ今の範囲
            const nw = Number(el.getAttribute("data-natural-width"));
            const nh = Number(el.getAttribute("data-natural-height"));
            return { keepRatio: true, ratio: nw > 0 && nh > 0 ? nw / nh : undefined };
        }
    }
    return { keepRatio: shift };
}

// ---------------------------------------------------------------------------
// 要素の座標系
// ---------------------------------------------------------------------------

/**
 * 要素自身の座標系 → 文書（ルート）の座標系の行列（祖先と自身の transform）。
 * 読めない transform があれば null。頂点のハンドルの表示（順方向）と書き込み（逆方向）に使う。
 */
export function elementMatrix(el: Element): Matrix | null {
    const pm = geometry.ancestorMatrix(el);
    const own = geometry.parseTransform(el.getAttribute("transform"));
    if (!pm || !own) return null;
    return geometry.multiply(pm, own);
}

// ---------------------------------------------------------------------------
// 重ね表示のクリックの当たり判定
// ---------------------------------------------------------------------------

/** 当たり判定の候補（範囲と文書順） */
export interface PickCandidate {
    id: string;
    box: Box;
    /** 文書順（大きいほど後 = 上に描かれる） */
    order: number;
    /** Area（groupArea など）か。同じ大きさなら入れ物の方を先にする */
    isArea: boolean;
}

/** 重ね表示で選べない種類 */
const UNPICKABLE_KINDS = new Set(["root", "defs", "defsItem", "inner", "underlay", "mulShadow"]);
const AREA_KINDS = new Set(["groupArea", "arrangeArea", "slotArea", "funcArea", "textArea"]);

/**
 * 当たり判定の候補を集める（非表示・ロック中とその子孫、選べない種類を除く）。
 * 本体のタブでは関数定義とその中身を除く。
 */
export function collectPickCandidates(
    doc: SvgDocument,
    opts: {
        hidden?: ReadonlySet<string>;
        locked?: ReadonlySet<string>;
        showFuncDefs?: boolean;
        /** 関数のタブ（段階5）: この関数定義の中身だけを候補にする（関数定義そのものは候補にしない） */
        scopeDefId?: string | null;
    } = {},
): PickCandidate[] {
    const hidden = opts.hidden ?? new Set<string>();
    const locked = opts.locked ?? new Set<string>();
    const out: PickCandidate[] = [];
    let order = 0;
    const walk = (id: string) => {
        for (const c of doc.childIds(id)) {
            order++;
            if (hidden.has(c) || locked.has(c)) continue; // 子孫も選ばない
            const kind = doc.kindOf(c);
            if (opts.scopeDefId && id === doc.rootId) {
                // 関数のタブ: svg 直下はその関数定義の中だけを辿る
                if (c === opts.scopeDefId) walk(c);
                continue;
            }
            if (!kind || kind === "defs" || kind === "underlay") continue;
            if (kind === "funcDef" && !opts.showFuncDefs) continue;
            if (!UNPICKABLE_KINDS.has(kind)) {
                const box = doc.getBBox(c)?.box;
                if (box) out.push({ id: c, box, order, isArea: AREA_KINDS.has(kind) });
            }
            // static / image の中身（inner）は親の一部なので降りない
            if (kind !== "static" && kind !== "image" && kind !== "mulShadow" && kind !== "defsItem") walk(c);
        }
    };
    walk(doc.rootId);
    return out;
}

/** 単独で選んだ funcArea のハンドル（段階5。左上 (0,0) を保つため、右・下・右下だけ） */
export const FUNC_AREA_HANDLE_DIRS: readonly HandleDir[] = ["e", "se", "s"];

/**
 * 拡大縮小のハンドルを出す方向（段階5）。funcArea 1つだけの選択では、左上を動かさない右・下・右下だけ。
 * それ以外は8方向。
 */
export function allowedHandleDirs(doc: SvgDocument, ids: readonly string[]): readonly HandleDir[] {
    if (ids.length === 1 && doc.kindOf(ids[0]) === "funcArea") return FUNC_AREA_HANDLE_DIRS;
    return HANDLE_DIRS;
}

/**
 * 点 (x, y) に当たる候補を優先順に並べる。
 * 優先: 小さいもの → 同じ大きさなら Area でない方 → 上にある（文書順で後の）もの。
 * @param tolerance 範囲の外側の余裕（文書の単位。線など幅 0 の範囲を選べるように）
 */
export function pickAt(cands: readonly PickCandidate[], x: number, y: number, tolerance = 0): string[] {
    const hits = cands.filter(
        (c) => x >= c.box.x - tolerance && x <= c.box.x + c.box.width + tolerance && y >= c.box.y - tolerance && y <= c.box.y + c.box.height + tolerance,
    );
    const area = (b: Box) => b.width * b.height;
    hits.sort((a, b) => {
        const da = area(a.box) - area(b.box);
        if (Math.abs(da) > 1e-6 * Math.max(1, area(a.box), area(b.box))) return da;
        if (a.isArea !== b.isArea) return a.isArea ? 1 : -1;
        return b.order - a.order;
    });
    return hits.map((h) => h.id);
}

/**
 * 点 (x, y) が「選択中の動かせる要素の範囲（getBBox）」のどれかの中にあるか。
 * 編集表示で、別の要素が上に重なっていても選択中の要素をそのままドラッグするための判定（受入試験の不具合1）。
 * 動かせない要素（ロック中・generate など）の範囲は数えない。
 * @param tolerance 範囲の外側の余裕（文書の単位。幅 0 の線なども押せるように）
 */
export function selectionHitAt(
    doc: SvgDocument,
    selection: readonly string[],
    locked: ReadonlySet<string>,
    hidden: ReadonlySet<string>,
    x: number,
    y: number,
    tolerance = 0,
): boolean {
    const { ids } = filterMovable(doc, selection, locked, hidden);
    return ids.some((id) => {
        const b = doc.getBBox(id)?.box;
        return !!b && x >= b.x - tolerance && x <= b.x + b.width + tolerance && y >= b.y - tolerance && y <= b.y + b.height + tolerance;
    });
}

/**
 * 同じ場所の再クリックで下の要素へ順送りする。今の主の選択が候補にあれば次の候補（最後なら先頭へ戻る）、
 * 無ければ先頭の候補。候補が無ければ null。
 */
export function cyclePick(ordered: readonly string[], current: string | null): string | null {
    if (ordered.length === 0) return null;
    const i = current ? ordered.indexOf(current) : -1;
    return i < 0 ? ordered[0] : ordered[(i + 1) % ordered.length];
}

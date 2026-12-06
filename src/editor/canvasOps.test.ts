// キャンバスのドラッグ操作の計算（ハンドル・範囲・しきい値・動かせる要素・当たり判定）の試験
import { describe, expect, it } from "vitest";
import { SvgDocument } from "@/src/model";
import {
    arrowDelta,
    collectPickCandidates,
    cyclePick,
    elementMatrix,
    exceedsThreshold,
    filterMovable,
    handlePositions,
    pickAt,
    ratioLock,
    resizeBox,
    selectionHitAt,
    snapMoveDelta,
    unionBoxes,
} from "./canvasOps";

const B = { x: 100, y: 50, width: 200, height: 100 };

function open(svg: string) {
    const r = SvgDocument.parse(svg);
    if (!r.ok) throw new Error(r.message);
    const doc = r.doc;
    const id = (v: string) => doc.idOf(doc.root.querySelector(`#${v}`)!);
    return { doc, id };
}

describe("ハンドルと新しい範囲", () => {
    it("8方向のハンドルの位置", () => {
        const h = handlePositions(B);
        expect(h.nw).toEqual({ x: 100, y: 50 });
        expect(h.se).toEqual({ x: 300, y: 150 });
        expect(h.n).toEqual({ x: 200, y: 50 });
        expect(h.w).toEqual({ x: 100, y: 100 });
    });

    it("各ハンドルは反対側の辺を動かさない", () => {
        expect(resizeBox(B, "se", 20, 10)).toEqual({ x: 100, y: 50, width: 220, height: 110 });
        expect(resizeBox(B, "nw", 20, 10)).toEqual({ x: 120, y: 60, width: 180, height: 90 });
        expect(resizeBox(B, "e", 20, 999)).toEqual({ x: 100, y: 50, width: 220, height: 100 });
        expect(resizeBox(B, "n", 999, -30)).toEqual({ x: 100, y: 20, width: 200, height: 130 });
        expect(resizeBox(B, "sw", -10, 5)).toEqual({ x: 90, y: 50, width: 210, height: 105 });
    });

    it("幅・高さは下限より小さくならず、裏返らない", () => {
        const r = resizeBox(B, "e", -500, 0);
        expect(r.width).toBe(1);
        expect(r.x).toBe(100);
        const l = resizeBox(B, "nw", 1000, 1000, { minSize: 2 });
        expect(l).toEqual({ x: 298, y: 148, width: 2, height: 2 });
    });

    it("縦横比の固定: 角は大きく動いた軸に合わせ、辺は中心を保つ", () => {
        const c = resizeBox(B, "se", 100, 10, { keepRatio: true });
        expect(c.width).toBe(300);
        expect(c.height).toBe(150);
        expect(c.x).toBe(100);
        const nw = resizeBox(B, "nw", -100, 0, { keepRatio: true });
        expect(nw).toEqual({ x: 0, y: 0, width: 300, height: 150 });
        const e = resizeBox(B, "e", 200, 0, { keepRatio: true });
        expect(e.width).toBe(400);
        expect(e.height).toBe(200);
        expect(e.y + e.height / 2).toBe(100); // 縦の中心は動かない
        const n = resizeBox(B, "n", 0, -50, { keepRatio: true });
        expect(n.height).toBe(150);
        expect(n.width).toBe(300);
        expect(n.x + n.width / 2).toBe(200);
    });

    it("指定の比率（固定画像の元の大きさ）で固定する", () => {
        const r = resizeBox({ x: 0, y: 0, width: 100, height: 100 }, "e", 100, 0, { keepRatio: true, ratio: 2 });
        expect(r.width).toBe(200);
        expect(r.height).toBe(100);
    });

    it("整数への丸め", () => {
        expect(resizeBox(B, "se", 10.4, 3.6, { snap: true })).toEqual({ x: 100, y: 50, width: 210, height: 104 });
        expect(snapMoveDelta({ x: 10.5, y: 0, width: 1, height: 1 }, 3.2, 0.6, true)).toEqual({ dx: 3.5, dy: 1 });
        expect(snapMoveDelta(null, 3.2, 0.6, true)).toEqual({ dx: 3, dy: 1 });
        expect(snapMoveDelta(B, 3.2, 0.6, false)).toEqual({ dx: 3.2, dy: 0.6 });
    });

    it("幅 0 の方向（水平な線など）は動かさない", () => {
        const r = resizeBox({ x: 0, y: 10, width: 100, height: 0 }, "se", 50, 50);
        expect(r).toEqual({ x: 0, y: 10, width: 150, height: 0 });
    });

    it("しきい値・矢印キー・範囲の合成", () => {
        expect(exceedsThreshold(2, 2)).toBe(false);
        expect(exceedsThreshold(0, -3)).toBe(true);
        expect(arrowDelta("ArrowLeft", false)).toEqual({ dx: -1, dy: 0 });
        expect(arrowDelta("ArrowDown", true)).toEqual({ dx: 0, dy: 10 });
        expect(arrowDelta("a", false)).toBeNull();
        expect(unionBoxes([null, { x: 0, y: 0, width: 1, height: 1 }, { x: 5, y: 5, width: 1, height: 1 }])).toEqual({ x: 0, y: 0, width: 6, height: 6 });
    });
});

const DOC = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080">
  <rect id="bg" lcdParts="static" x="0" y="0" width="1920" height="1080"/>
  <g id="grp" lcdParts="group">
    <rect id="ga" lcdParts="groupArea" x="10" y="10" width="300" height="200"/>
    <rect id="tb" lcdParts="textBox" x="20" y="20" width="100" height="30"/>
    <g id="gen" lcdParts="generate" genfunc="rail"><rect x="0" y="0" width="5" height="5"/></g>
  </g>
  <g id="grp2" lcdParts="group"><rect id="locked" lcdParts="static" x="500" y="500" width="10" height="10"/></g>
  <image id="img" lcdParts="static" href="data:," x="0" y="0" width="40" height="20" data-keep-ratio="true" data-natural-width="400" data-natural-height="200"/>
  <circle id="c" lcdParts="static" cx="5" cy="5" r="5"/>
  <image id="under" href="bg.png" x="0" y="0" width="1920" height="1080"/>
  <g id="tf" lcdParts="group" transform="translate(100 0) scale(2)"><polygon id="poly" lcdParts="static" points="0,0 10,0 10,10" transform="translate(5 5)"/></g>
</svg>`;

describe("動かせる要素", () => {
    it("ロック・非表示・generate・ロック中の子孫を含む入れ物を除き、子孫の重複を除く", () => {
        const { doc, id } = open(DOC);
        const locked = new Set([id("locked")]);
        const hidden = new Set([id("bg")]);
        const r = filterMovable(doc, [id("grp"), id("tb"), id("gen"), id("grp2"), id("locked"), id("bg"), id("c")], locked, hidden);
        expect(r.ids).toEqual([id("grp"), id("c")]);
        const reasons = Object.fromEntries(r.excluded.map((e) => [e.id, e.reason]));
        expect(reasons[id("gen")]).toMatch(/generate/);
        expect(reasons[id("grp2")]).toMatch(/ロック中の要素を含む/);
        expect(reasons[id("locked")]).toBe("ロック中");
        expect(reasons[id("bg")]).toBe("非表示");
        expect(filterMovable(doc, [doc.rootId], new Set(), new Set()).ids).toEqual([]);
    });

    it("縦横比を固定する要素（circle・data-keep-ratio の固定画像）", () => {
        const { doc, id } = open(DOC);
        expect(ratioLock(doc, [id("c")], false).keepRatio).toBe(true);
        expect(ratioLock(doc, [id("img")], false)).toEqual({ keepRatio: true, ratio: 2 });
        expect(ratioLock(doc, [id("tb")], false).keepRatio).toBe(false);
        expect(ratioLock(doc, [id("tb")], true).keepRatio).toBe(true);
    });

    it("要素の座標系の行列は祖先と自身の transform を含む", () => {
        const { doc, id } = open(DOC);
        const m = elementMatrix(doc.getElement(id("poly"))!)!;
        // translate(100 0) scale(2) translate(5 5) で (10, 0) → (100 + 2*(10+5), 2*(0+5))
        expect(m.a * 10 + m.c * 0 + m.e).toBe(130);
        expect(m.b * 10 + m.d * 0 + m.f).toBe(10);
    });
});

describe("重ね表示の当たり判定", () => {
    it("小さいもの → Area でない方 → 上のもの の順。下絵・generate の中身・ロック・非表示は候補にしない", () => {
        const { doc, id } = open(DOC);
        const cands = collectPickCandidates(doc, { locked: new Set([id("grp2")]), hidden: new Set() });
        const ids = cands.map((c) => c.id);
        expect(ids).not.toContain(id("under"));
        expect(ids).not.toContain(id("grp2"));
        expect(ids).not.toContain(id("locked"));
        const at = pickAt(cands, 30, 30);
        expect(at[0]).toBe(id("tb"));
        // groupArea と group は同じ範囲（generate は 0〜5 で範囲の外）… group の範囲は子の合成
        expect(at.indexOf(id("ga"))).toBeGreaterThan(at.indexOf(id("tb")));
        expect(at[at.length - 1]).toBe(id("bg"));
    });

    it("同じ大きさなら Area より入れ物、さらに後（上）のものを先に", () => {
        const { doc, id } = open(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
  <g id="g" lcdParts="group"><rect id="a" lcdParts="groupArea" x="0" y="0" width="50" height="50"/></g>
  <rect id="r1" lcdParts="static" x="60" y="0" width="10" height="10"/>
  <rect id="r2" lcdParts="static" x="60" y="0" width="10" height="10"/>
</svg>`);
        const cands = collectPickCandidates(doc);
        expect(pickAt(cands, 10, 10)).toEqual([id("g"), id("a")]);
        expect(pickAt(cands, 65, 5)).toEqual([id("r2"), id("r1")]);
        expect(pickAt(cands, 90, 90)).toEqual([]);
    });

    it("幅 0 の範囲も余裕の中なら当たる", () => {
        const { doc, id } = open(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><line id="l" lcdParts="static" x1="0" y1="10" x2="100" y2="10"/></svg>`);
        const cands = collectPickCandidates(doc);
        expect(pickAt(cands, 50, 12)).toEqual([]);
        expect(pickAt(cands, 50, 12, 3)).toEqual([id("l")]);
    });

    it("再クリックで下の要素へ順送り", () => {
        expect(cyclePick(["a", "b", "c"], null)).toBe("a");
        expect(cyclePick(["a", "b", "c"], "a")).toBe("b");
        expect(cyclePick(["a", "b", "c"], "c")).toBe("a");
        expect(cyclePick(["a", "b"], "x")).toBe("a");
        expect(cyclePick([], "a")).toBeNull();
    });
});

describe("編集表示: 選択中の要素の範囲の当たり判定（不具合1）", () => {
    const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
  <rect id="ja" lcdParts="static" x="10" y="10" width="40" height="20"/>
  <rect id="en" lcdParts="static" x="10" y="10" width="40" height="20"/>
  <rect id="far" lcdParts="static" x="70" y="70" width="10" height="10"/>
</svg>`;

    it("上に別の要素が重なっていても、選択中の要素の範囲の中なら当たる", () => {
        const { doc, id } = open(SVG);
        const none = new Set<string>();
        // 下の ja を選んでいるとき、上の en と重なった中心でも ja の範囲に当たる
        expect(selectionHitAt(doc, [id("ja")], none, none, 30, 20)).toBe(true);
        expect(selectionHitAt(doc, [id("ja")], none, none, 75, 75)).toBe(false);
        // 複数選択はどれかに当たればよい
        expect(selectionHitAt(doc, [id("ja"), id("far")], none, none, 75, 75)).toBe(true);
        // 余裕
        expect(selectionHitAt(doc, [id("ja")], none, none, 52, 20)).toBe(false);
        expect(selectionHitAt(doc, [id("ja")], none, none, 52, 20, 3)).toBe(true);
    });

    it("動かせない選択（ロック中・非表示）や空の選択では当たらない", () => {
        const { doc, id } = open(SVG);
        expect(selectionHitAt(doc, [id("ja")], new Set([id("ja")]), new Set(), 30, 20)).toBe(false);
        expect(selectionHitAt(doc, [id("ja")], new Set(), new Set([id("ja")]), 30, 20)).toBe(false);
        expect(selectionHitAt(doc, [], new Set(), new Set(), 30, 20)).toBe(false);
    });
});

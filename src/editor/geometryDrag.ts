// ============================================================
// 移動・拡大縮小のドラッグ（spec.md §6.2）。React に依存しない。
//
// 丸めの積み重ねを避けるため、毎回「ドラッグ開始時の状態からの合計の変換」で書き換える:
//   1. 開始時に文書を丸ごと複製しておく（複製は変えない。祖先の transform も複製の中で辿れる）
//   2. 動かすたびに、複製の要素に model の planAffine(要素, S) を当てて書き換え内容を求め、本物の要素へ写す
//   3. 前回書き換えたのに今回の書き換えに無い属性は、開始時の値に戻す
//   4. doc.applyPatches(…, { mergeKey }) で書く。同じ鍵なので取り消しの1項目にまとまる。end() で閉じる（doc.seal）
// S はルート座標系の変換（移動は平行移動、拡大縮小は開始時の範囲 → 新しい範囲）。
// ============================================================
import { geometry, type GeometryReport, type SvgDocument } from "@/src/model";

type Matrix = geometry.Matrix;

let sessionSeq = 0;

export class GeometryDragSession {
    /** 取り消しの1項目にまとめる鍵 */
    readonly mergeKey: string;
    /** 動かす要素（本物。他の対象の子孫は除いたもの） */
    private readonly targets: Element[];
    /** 本物 → 開始時の複製 */
    private readonly toClone = new Map<Element, Element>();
    /** 開始時の複製 → 本物 */
    private readonly toReal = new Map<Element, Element>();
    /** 前回までに書き換えた属性（本物の要素ごと） */
    private touched = new Map<Element, Set<string>>();
    private changed = false;
    /** 最後の書き換えの結果（skipped / approximated） */
    lastReport: GeometryReport = { exact: true, skipped: [], approximated: [] };

    constructor(
        private readonly doc: SvgDocument,
        ids: readonly string[],
        private readonly label: string,
    ) {
        this.mergeKey = `canvas-drag:${++sessionSeq}`;
        const els = ids.map((id) => doc.getElement(id)).filter((e): e is Element => e !== null);
        this.targets = els.filter((el) => !els.some((o) => o !== el && o.contains(el)));
        // 文書を丸ごと複製し、要素を同じ順に辿って対応を取る
        const clone = doc.xml.cloneNode(true) as Document;
        const walk = (real: Element, copy: Element) => {
            this.toClone.set(real, copy);
            this.toReal.set(copy, real);
            const rc = real.children;
            const cc = copy.children;
            for (let i = 0; i < rc.length && i < cc.length; i++) walk(rc[i], cc[i]);
        };
        if (clone.documentElement) walk(doc.xml.documentElement, clone.documentElement);
    }

    /** 動かす要素があるか */
    get isEmpty(): boolean {
        return this.targets.length === 0;
    }

    /** 1回でも文書を書き換えたか */
    get hasChanged(): boolean {
        return this.changed;
    }

    /** 開始時の状態にルート座標系の変換 s を当てた結果を書く */
    apply(s: Matrix): GeometryReport {
        const report: GeometryReport = { exact: true, skipped: [], approximated: [] };
        const patches: geometry.AttrPatch[] = [];
        const now = new Map<Element, Set<string>>();
        for (const target of this.targets) {
            const copy = this.toClone.get(target);
            if (!copy) continue;
            const plan = geometry.planAffine(copy, s);
            if (!plan.exact) report.exact = false;
            for (const p of plan.patches) {
                const real = this.toReal.get(p.el);
                if (!real) continue;
                patches.push({ el: real, name: p.name, value: p.value });
                let set = now.get(real);
                if (!set) now.set(real, (set = new Set()));
                set.add(p.name);
            }
            for (const sk of plan.skipped) report.skipped.push({ id: this.idOfClone(sk.el), reason: sk.reason });
            for (const ap of plan.approximated) report.approximated.push({ id: this.idOfClone(ap.el), reason: ap.reason });
        }
        // 前回書き換えて今回は書き換えない属性は、開始時の値へ戻す
        for (const [real, names] of this.touched) {
            const copy = this.toClone.get(real);
            for (const name of names) {
                if (now.get(real)?.has(name)) continue;
                patches.push({ el: real, name, value: copy ? copy.getAttribute(name) : null });
            }
        }
        // 戻した属性も、次の回で元に戻せるよう覚えておく
        for (const [real, names] of this.touched) {
            let set = now.get(real);
            if (!set) now.set(real, (set = new Set()));
            for (const n of names) set.add(n);
        }
        this.touched = now;
        if (patches.length > 0) {
            const before = this.doc.version;
            this.doc.applyPatches(this.label, patches, { mergeKey: this.mergeKey });
            if (this.doc.version !== before) this.changed = true;
        }
        this.lastReport = report;
        return report;
    }

    /** ドラッグの終わり（取り消しのまとめを閉じる） */
    end(): void {
        this.doc.seal();
    }

    /**
     * ドラッグを中止する（段階6。Esc）: 書き換えた分を戻し、取り消しの履歴にも残さない（doc.abandon）。
     * 戻したら true
     */
    cancel(): boolean {
        const done = this.changed ? this.doc.abandon(this.mergeKey) : false;
        this.changed = false;
        this.touched = new Map();
        return done;
    }

    private idOfClone(el: Element): string {
        const real = this.toReal.get(el);
        return real ? this.doc.idOf(real) : "";
    }
}

/** 幾何の操作の結果から、画面に出す短い知らせの文（何も無ければ null） */
export function geometryNotice(report: GeometryReport): string | null {
    const parts: string[] = [];
    if (report.skipped.length > 0) {
        const gens = report.skipped.filter((s) => s.reason.startsWith("generate")).length;
        const others = report.skipped.length - gens;
        if (gens > 0) parts.push(`generate ${gens} 個は動かずに残りました（位置は genfunc-params で指定します）`);
        if (others > 0) parts.push(`${others} 個の要素は書き換えられませんでした（${uniqueReasons(report.skipped.filter((s) => !s.reason.startsWith("generate")))}）`);
    }
    if (report.approximated.length > 0) {
        parts.push(`${report.approximated.length} 個の要素は近似で変換しました（${uniqueReasons(report.approximated)}）`);
    }
    return parts.length > 0 ? parts.join("。") : null;
}

function uniqueReasons(items: ReadonlyArray<{ reason: string }>): string {
    return Array.from(new Set(items.map((i) => i.reason))).slice(0, 2).join(" / ");
}

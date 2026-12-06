// 文書モデル（spec.md §10、§6.1・§6.2 の編集操作）。
// - SVG を DOMParser で解析した XML 文書をそのまま保持し、編集は DOM を直接書き換える（編集していない部分は触れない）。
// - 各要素にエディタ内だけの ID を振る（WeakMap で持ち、SVG には書き出さない）。
// - 編集はすべて execute() を通し、取り消し・やり直しの履歴に残す（history.ts）。
// - React / Next.js には依存しない。

import { classify, isInsideArrangeOrSlot } from "./classify";
import { Box, getBBox, BBoxResult } from "./geometry/bbox";
import { AttrPatch, GeometryPlan, planResize, planTranslate } from "./geometry/transform";
import { History, Op, Transaction } from "./history";
import { updateJsonKey } from "./jsonAttr";
import { ElementKind } from "./kinds";
import { buildTree, summarize, ElementSummary, TreeNode } from "./tree";
import {
    SerializeOptions,
    findAttr,
    hrefAttrName,
    isWhitespaceText,
    parseFragment,
    parseSvgXml,
    serializeNode,
} from "./xml";

/** 成功・失敗の結果（失敗は例外にせず値で返す） */
export type Result<T extends object = object> = ({ ok: true } & T) | { ok: false; message: string };

/** 変更の通知 */
export interface ChangeEvent {
    /** 変更のたびに 1 ずつ増える番号（React の useSyncExternalStore などに使える） */
    version: number;
    reason: "edit" | "undo" | "redo";
    /** 操作の名前（取り消しメニューの表示などに使う） */
    label: string;
}

/** コマンドの実行の指定 */
export interface ExecOptions {
    /**
     * 連続する操作を1つの履歴にまとめる鍵（例: ドラッグ中の移動は "drag:<要素ID>"）。
     * 同じ鍵の操作が続く間はまとめられ、seal() を呼ぶか別の操作をすると打ち切られる。
     */
    mergeKey?: string;
}

/**
 * 挿入・移動の位置。
 * - { parentId, index }: 親の「要素の子」の中で index 番目の前（省略・範囲外は末尾）。移動のときは、動かす要素を外した後の番号
 * - { beforeId } / { afterId }: その要素の直前・直後（同じ親）
 */
export type Position = { parentId: string; index?: number } | { beforeId: string } | { afterId: string };

/** 新規文書の既定の viewBox（spec.md §10） */
export const DEFAULT_VIEWBOX = "0 0 1920 1080";

/** 新規文書の SVG 文字列 */
export function newDocumentText(viewBox = DEFAULT_VIEWBOX): string {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}">\n    <defs/>\n</svg>\n`;
}

/** 文字列の改行の書き方（CRLF が LF 単独より多ければ CRLF） */
function detectNewline(text: string): Newline {
    const crlf = (text.match(/\r\n/g) || []).length;
    const lf = (text.match(/\n/g) || []).length - crlf;
    return crlf > lf ? "\r\n" : "\n";
}

/** 属性の一覧（順序・名前・値）を比較用の1つの文字列にする */
function attrKey(el: Element): string {
    let s = "";
    for (const a of Array.from(el.attributes)) s += a.name + "\u0000" + a.value + "\u0001";
    return s;
}

/** 改行の書き方 */
export type Newline = "\n" | "\r\n";

export class SvgDocument {
    /** 解析した XML 文書（読むのは自由。書き換えは必ずコマンドを通す） */
    readonly xml: Document;
    /** ルートより前の文字列（XML 宣言・DOCTYPE・コメント）。そのまま書き出す */
    readonly prolog: string;
    /** ルートより後の文字列 */
    readonly epilog: string;
    /** 元の改行の書き方。XML の解析で CRLF は LF に揃うので、書き出しで元に戻す */
    readonly newline: Newline;
    readonly history = new History();

    private ids = new WeakMap<Element, string>();
    private byId = new Map<string, Element>();
    private counter = 0;
    /** 読み込んだときの開始タグの文字列と、そのときの属性（属性が変わっていなければ元の書き方で書き出す） */
    private rawTags = new WeakMap<Element, { tag: string; attrs: string }>();
    private _version = 0;
    private listeners = new Set<(e: ChangeEvent) => void>();
    /** 実行中のコマンド（入れ子の execute は外側の1つにまとめる） */
    private activeTx: Transaction | null = null;

    private constructor(xml: Document, prolog: string, epilog: string, newline: Newline, startTags: string[] = []) {
        this.xml = xml;
        this.prolog = prolog;
        this.epilog = epilog;
        this.newline = newline;
        this.register(xml.documentElement);
        this.attachRawTags(startTags);
    }

    /**
     * 開始タグの文字列を要素に結び付ける（文書順で1対1）。
     * 数や要素名が合わない場合（DTD の実体参照などで対応が崩れた場合）は使わない。
     */
    private attachRawTags(startTags: string[]): void {
        const root = this.xml.documentElement;
        const els = [root, ...Array.from(root.getElementsByTagName("*"))];
        if (els.length !== startTags.length) return;
        const pairs: Array<[Element, string]> = [];
        for (let i = 0; i < els.length; i++) {
            const name = els[i].tagName;
            const t = startTags[i];
            const next = t.charAt(name.length + 1);
            if (!t.startsWith("<" + name) || !(next === ">" || next === "/" || /\s/.test(next))) return;
            pairs.push([els[i], t]);
        }
        for (const [el, tag] of pairs) this.rawTags.set(el, { tag, attrs: attrKey(el) });
    }

    /** 複製した部分木にも元の開始タグの書き方を引き継ぐ（複製元と複製は同じ形の木） */
    private copyRawTags(src: Element, dst: Element): void {
        const r = this.rawTags.get(src);
        if (r) this.rawTags.set(dst, r);
        const a = Array.from(src.children);
        const b = Array.from(dst.children);
        for (let i = 0; i < a.length && i < b.length; i++) this.copyRawTags(a[i], b[i]);
    }

    /** 書き出しの指定（属性が読み込み時のままの要素は元の開始タグを使う） */
    private serializeOptions(): SerializeOptions {
        return {
            rawStartTag: (el) => {
                const r = this.rawTags.get(el);
                return r && r.attrs === attrKey(el) ? r.tag : null;
            },
        };
    }

    // -----------------------------------------------------------------------
    // 読み込み・書き出し
    // -----------------------------------------------------------------------

    /** SVG 文字列を読み込む。解析できなければ理由を返す */
    static parse(text: string): Result<{ doc: SvgDocument }> {
        const r = parseSvgXml(text);
        if (!r.ok) return r;
        return { ok: true, doc: new SvgDocument(r.doc, r.prolog, r.epilog, detectNewline(text), r.startTags) };
    }

    /** 新規文書（viewBox と空の defs だけ） */
    static createNew(viewBox = DEFAULT_VIEWBOX): SvgDocument {
        const r = SvgDocument.parse(newDocumentText(viewBox));
        if (!r.ok) throw new Error(r.message);
        return r.doc;
    }

    /** SVG 文字列に書き出す（ID は書き出さない） */
    serialize(): string {
        let body = serializeNode(this.xml.documentElement, this.serializeOptions());
        // 生の改行はテキスト・コメント・CDATA の中にしかない（属性値の改行は &#10; で書く）ので、まとめて置き換えてよい
        if (this.newline === "\r\n") body = body.replace(/\r?\n/g, "\r\n");
        return this.prolog + body + this.epilog;
    }

    get root(): Element {
        return this.xml.documentElement;
    }

    get rootId(): string {
        return this.idOf(this.root);
    }

    /** 変更の番号 */
    get version(): number {
        return this._version;
    }

    // -----------------------------------------------------------------------
    // ID
    // -----------------------------------------------------------------------

    /** 要素の ID（無ければ振る） */
    idOf(el: Element): string {
        let id = this.ids.get(el);
        if (!id) {
            id = `e${++this.counter}`;
            this.ids.set(el, id);
            this.byId.set(id, el);
        }
        return id;
    }

    /** ID から要素を引く。文書から外れている（削除済み）なら null */
    getElement(id: string): Element | null {
        const el = this.byId.get(id);
        return el && this.root.contains(el) ? el : null;
    }

    /** 部分木の全要素に ID を振り、ID → 要素の表を最新にする */
    private register(node: Node): void {
        if (node.nodeType !== 1) return;
        const el = node as Element;
        const id = this.idOf(el);
        this.byId.set(id, el);
        for (const c of Array.from(el.children)) this.register(c);
    }

    /** 変更された（挿入・削除・戻された）ノードの ID を登録し直す */
    private registerOps(ops: readonly Op[]): void {
        // 文書の中にあるノードだけ（外れたノードを登録すると、同じ ID を引き継いだ新しい要素を上書きしてしまう）
        for (const op of ops) if (op.type !== "attr" && this.root.contains(op.node)) this.register(op.node);
    }

    private need(id: string): Element {
        const el = this.getElement(id);
        if (!el) throw new ModelError(`要素が見つかりません: ${id}`);
        return el;
    }

    // -----------------------------------------------------------------------
    // 参照
    // -----------------------------------------------------------------------

    kindOf(id: string): ElementKind | null {
        const el = this.getElement(id);
        return el ? classify(el) : null;
    }

    summaryOf(id: string): ElementSummary | null {
        const el = this.getElement(id);
        return el ? summarize(el, classify(el)) : null;
    }

    /** 文書全体のツリー */
    getTree(): TreeNode {
        return buildTree(this.root, (el) => this.idOf(el));
    }

    parentId(id: string): string | null {
        const el = this.getElement(id);
        const p = el?.parentElement;
        return p ? this.idOf(p) : null;
    }

    childIds(id: string): string[] {
        const el = this.getElement(id);
        return el ? Array.from(el.children).map((c) => this.idOf(c)) : [];
    }

    /** 属性の一覧（文書の順序のまま） */
    getAttributes(id: string): Array<{ name: string; value: string }> {
        const el = this.getElement(id);
        return el ? Array.from(el.attributes).map((a) => ({ name: a.name, value: a.value })) : [];
    }

    getAttribute(id: string, name: string): string | null {
        const el = this.getElement(id);
        if (!el) return null;
        const a = findAttr(el, name);
        return a ? a.value : null;
    }

    /** 祖先に arrange / slot があるか（置き場所の判定に使う） */
    isInsideContainer(id: string): boolean {
        const el = this.getElement(id);
        return el ? isInsideArrangeOrSlot(el) : false;
    }

    /** 要素の範囲（ルート座標系） */
    getBBox(id: string): BBoxResult | null {
        const el = this.getElement(id);
        return el ? getBBox(el) : null;
    }

    /** 要素のソース（XML）。ID は含まない */
    getSource(id: string): Result<{ source: string }> {
        const el = this.getElement(id);
        if (!el) return { ok: false, message: `要素が見つかりません: ${id}` };
        // 元の開始タグの文字列は改行が CRLF のままなので LF に揃える
        return { ok: true, source: serializeNode(el, this.serializeOptions()).replace(/\r\n/g, "\n") };
    }

    // -----------------------------------------------------------------------
    // 変更の通知と履歴
    // -----------------------------------------------------------------------

    /** 変更を購読する。戻り値は解除の関数 */
    subscribe(listener: (e: ChangeEvent) => void): () => void {
        this.listeners.add(listener);
        return () => {
            this.listeners.delete(listener);
        };
    }

    private emit(reason: ChangeEvent["reason"], label: string): void {
        this._version++;
        const e: ChangeEvent = { version: this._version, reason, label };
        for (const l of Array.from(this.listeners)) l(e);
    }

    /**
     * コマンドを実行する。fn は tx を通してだけ DOM を書き換えること。
     * fn が例外を投げたら、それまでの変更を戻して例外をそのまま投げる。
     * 実行中に別の execute を呼ぶと、外側の1つの履歴項目にまとめられる（transaction）。
     */
    execute<T>(label: string, fn: (tx: Transaction) => T, opts: ExecOptions = {}): T {
        if (this.activeTx) return fn(this.activeTx);
        const tx = new Transaction();
        this.activeTx = tx;
        let result: T;
        try {
            result = fn(tx);
        } catch (e) {
            tx.rollback();
            throw e;
        } finally {
            this.activeTx = null;
        }
        if (tx.ops.length > 0) {
            this.registerOps(tx.ops);
            this.history.push(label, tx.ops, opts.mergeKey);
            this.emit("edit", label);
        }
        return result;
    }

    /**
     * 複数の操作を1つの履歴項目にまとめる。fn の中では doc の各操作を普通に呼んでよい。
     * fn の中のどれかが失敗（ok: false）しても、それまでの変更は残る。全部を戻したいときは例外を投げる。
     */
    transaction<T>(label: string, fn: () => T, opts: ExecOptions = {}): T {
        return this.execute(label, () => fn(), opts);
    }

    /** 例外を Result にして返す共通処理 */
    private run<T extends object>(label: string, fn: (tx: Transaction) => T, opts?: ExecOptions): Result<T> {
        try {
            const r = this.execute(label, fn, opts);
            return { ok: true, ...r };
        } catch (e) {
            if (e instanceof ModelError) return { ok: false, message: e.message };
            throw e;
        }
    }

    undo(): boolean {
        if (this.activeTx) return false;
        const e = this.history.undo();
        if (!e) return false;
        this.registerOps(e.ops);
        this.emit("undo", e.label);
        return true;
    }

    redo(): boolean {
        if (this.activeTx) return false;
        const e = this.history.redo();
        if (!e) return false;
        this.registerOps(e.ops);
        this.emit("redo", e.label);
        return true;
    }

    canUndo(): boolean {
        return this.history.canUndo();
    }

    canRedo(): boolean {
        return this.history.canRedo();
    }

    /**
     * まだ閉じていない直前の操作（mergeKey が一致するもの）を戻して履歴から捨てる（段階6。ドラッグ中の Esc での中止）。
     * やり直しには残らない。戻したら true。
     */
    abandon(mergeKey: string): boolean {
        if (this.activeTx) return false;
        const e = this.history.abandon(mergeKey);
        if (!e) return false;
        this.registerOps(e.ops);
        this.emit("undo", e.label);
        return true;
    }

    /** 今の状態の番号（段階6。History.stateId。取り消しで保存時点に戻ったかの判定に使う） */
    get stateId(): number {
        return this.history.stateId();
    }

    /** まとめ（mergeKey）を打ち切る。ドラッグの終了時に呼ぶ */
    seal(): void {
        this.history.seal();
    }

    // -----------------------------------------------------------------------
    // 属性
    // -----------------------------------------------------------------------

    /** 属性を設定する。value が null なら削除 */
    setAttribute(id: string, name: string, value: string | null, opts?: ExecOptions): Result {
        return this.run(`属性 ${name}`, (tx) => {
            tx.setAttr(this.need(id), name, value);
            return {};
        }, opts);
    }

    /** 複数の属性をまとめて設定する（null は削除） */
    setAttributes(id: string, attrs: Record<string, string | null>, opts?: ExecOptions): Result {
        return this.run("属性の変更", (tx) => {
            const el = this.need(id);
            for (const [k, v] of Object.entries(attrs)) tx.setAttr(el, k, v);
            return {};
        }, opts);
    }

    /** href を設定する（既に xlink:href があればそちらを書き換える） */
    setHref(id: string, value: string, opts?: ExecOptions): Result {
        return this.run("href", (tx) => {
            const el = this.need(id);
            tx.setAttr(el, hrefAttrName(el), value);
            return {};
        }, opts);
    }

    /**
     * JSON 属性（data-style / genfunc-params）の1キーを書き換える。
     * @param value undefined ならキーを消す。キーが無くなれば属性ごと消す
     */
    setJsonKey(id: string, attr: string, key: string, value: unknown, opts?: ExecOptions): Result {
        return this.run(`${attr}.${key}`, (tx) => {
            const el = this.need(id);
            const cur = findAttr(el, attr);
            const r = updateJsonKey(cur ? cur.value : null, key, value);
            if (!r.ok) throw new ModelError(`${attr} を JSON として読めません: ${r.message}`);
            tx.setAttr(el, attr, r.value);
            return {};
        }, opts);
    }

    /** 書き換えの一覧を1つのコマンドとして適用する（幾何の計算結果など） */
    applyPatches(label: string, patches: readonly AttrPatch[], opts?: ExecOptions): Result {
        return this.run(label, (tx) => {
            for (const p of patches) tx.setAttr(p.el, p.name, p.value);
            return {};
        }, opts);
    }

    // -----------------------------------------------------------------------
    // 要素の追加・削除・複製・移動
    // -----------------------------------------------------------------------

    /** 位置指定を「親」と「この要素の前に入れる（null なら末尾）」に直す */
    private resolvePosition(pos: Position, moving?: Element): { parent: Element; ref: Element | null } {
        if ("beforeId" in pos) {
            const ref = this.need(pos.beforeId);
            if (!ref.parentElement) throw new ModelError("ルートの前には置けません");
            return { parent: ref.parentElement, ref };
        }
        if ("afterId" in pos) {
            const after = this.need(pos.afterId);
            if (!after.parentElement) throw new ModelError("ルートの後には置けません");
            let ref = after.nextElementSibling;
            if (ref === moving) ref = ref ? ref.nextElementSibling : null;
            return { parent: after.parentElement, ref };
        }
        const parent = this.need(pos.parentId);
        const elems = Array.from(parent.children).filter((c) => c !== moving);
        const index = pos.index === undefined || pos.index < 0 || pos.index >= elems.length ? elems.length : pos.index;
        return { parent, ref: elems[index] ?? null };
    }

    /**
     * XML 断片を挿入する（断片の中の要素は複数でもよい。コメントも入る）。
     * 字下げは周りの要素に合わせる。
     * @returns 挿入した要素（一番上の階層）の ID
     */
    insertXml(xml: string, pos: Position, opts?: ExecOptions): Result<{ ids: string[] }> {
        return this.run("要素の追加", (tx) => {
            const { parent, ref } = this.resolvePosition(pos);
            const frag = parseFragment(this.xml, xml);
            if (!frag.ok) throw new ModelError(`XML を読めません: ${frag.message}`);
            if (!frag.nodes.some((n) => n.nodeType === 1)) throw new ModelError("断片に要素がありません");
            this.insertFormatted(tx, parent, ref, frag.nodes);
            const ids = frag.nodes.filter((n) => n.nodeType === 1).map((n) => {
                this.register(n);
                return this.idOf(n as Element);
            });
            return { ids };
        }, opts);
    }

    /** 要素を削除する（子孫ごと）。祖先も指定されている要素は祖先と一緒に消える */
    remove(ids: string[], opts?: ExecOptions): Result {
        return this.run("要素の削除", (tx) => {
            const els = this.topLevel(ids.map((id) => this.need(id)));
            for (const el of els) {
                if (el === this.root) throw new ModelError("ルートは削除できません");
                this.removeFormatted(tx, el);
            }
            return {};
        }, opts);
    }

    /** 要素を複製して直後に置く。複製には新しい ID が振られる */
    duplicate(id: string, opts?: ExecOptions): Result<{ id: string }> {
        return this.run("要素の複製", (tx) => {
            const el = this.need(id);
            if (el === this.root || !el.parentElement) throw new ModelError("ルートは複製できません");
            const clone = el.cloneNode(true) as Element;
            this.copyRawTags(el, clone);
            this.insertFormatted(tx, el.parentElement, el.nextElementSibling, [clone]);
            this.register(clone);
            return { id: this.idOf(clone) };
        }, opts);
    }

    /** 要素を別の位置（別の親でもよい）へ動かす。ID は変わらない */
    move(id: string, pos: Position, opts?: ExecOptions): Result {
        return this.run("要素の移動", (tx) => {
            const el = this.need(id);
            if (el === this.root) throw new ModelError("ルートは動かせません");
            const { parent, ref } = this.resolvePosition(pos, el);
            if (el === parent || el.contains(parent)) throw new ModelError("要素を自分の中へは動かせません");
            if (ref === el) return {};
            this.removeFormatted(tx, el);
            this.insertFormatted(tx, parent, ref, [el]);
            return {};
        }, opts);
    }

    /** 同じ親の中での並べ替え（index は要素の子の中の番号。動かす要素を外した後で数える） */
    reorder(id: string, index: number, opts?: ExecOptions): Result {
        const p = this.parentId(id);
        if (!p) return { ok: false, message: "親がありません" };
        return this.move(id, { parentId: p, index }, opts);
    }

    /**
     * 要素をソース（XML 文字列）で置き換える。要素は1つだけ。新しい要素は元の ID を引き継ぐ。
     * 解析できなければ何も変えずに理由を返す。
     */
    replaceSource(id: string, xml: string, opts?: ExecOptions): Result<{ id: string }> {
        return this.run("ソースの編集", (tx) => {
            const el = this.need(id);
            if (el === this.root || !el.parentNode) throw new ModelError("ルートはソースで置き換えられません");
            const frag = parseFragment(this.xml, xml);
            if (!frag.ok) throw new ModelError(`XML を読めません: ${frag.message}`);
            const elems = frag.nodes.filter((n) => n.nodeType === 1);
            if (elems.length !== 1 || frag.nodes.length !== 1) throw new ModelError("要素を1つだけ書いてください");
            const next = elems[0] as Element;
            // 置き換えた要素は同じ ID のままにする（選択が外れないように）
            this.ids.set(next, id);
            tx.insertBefore(el.parentNode, next, el);
            tx.remove(el);
            this.register(next);
            return { id };
        }, opts);
    }

    // -----------------------------------------------------------------------
    // 幾何
    // -----------------------------------------------------------------------

    /** 要素を平行移動する（g 系は子孫の座標を書き換える）。祖先と子孫を両方指定しても二重には動かさない */
    translate(ids: string[], dx: number, dy: number, opts?: ExecOptions): Result<GeometryReport> {
        return this.run("移動", (tx) => {
            const report = emptyReport();
            for (const el of this.topLevel(ids.map((id) => this.need(id)))) {
                this.applyPlan(tx, planTranslate(el, dx, dy), report);
            }
            return report;
        }, opts);
    }

    /** 要素の範囲 from を to に合わせて拡大縮小する */
    resize(id: string, from: Box, to: Box, opts?: ExecOptions): Result<GeometryReport> {
        return this.run("拡大縮小", (tx) => {
            const report = emptyReport();
            this.applyPlan(tx, planResize(this.need(id), from, to), report);
            return report;
        }, opts);
    }

    private applyPlan(tx: Transaction, plan: GeometryPlan, report: GeometryReport): void {
        for (const p of plan.patches) tx.setAttr(p.el, p.name, p.value);
        if (!plan.exact) report.exact = false;
        for (const s of plan.skipped) report.skipped.push({ id: this.idOf(s.el), reason: s.reason });
        for (const s of plan.approximated) report.approximated.push({ id: this.idOf(s.el), reason: s.reason });
    }

    // -----------------------------------------------------------------------
    // 内部: 字下げを保った挿入・削除
    // -----------------------------------------------------------------------

    /** 指定の要素のうち、他の指定要素の子孫でないものだけ（重複も除く） */
    private topLevel(els: Element[]): Element[] {
        const uniq = Array.from(new Set(els));
        return uniq.filter((el) => !uniq.some((o) => o !== el && o.contains(el)));
    }

    /** 文書の字下げの単位（ルートの最初の子の字下げ。無ければ空白4つ） */
    private indentUnit(): string {
        for (const n of Array.from(this.root.childNodes)) {
            if (isWhitespaceText(n) && n.nextSibling && n.nextSibling.nodeType !== 3) {
                const m = /\n([ \t]*)$/.exec((n as Text).data);
                if (m && m[1]) return m[1];
            }
        }
        return "    ";
    }

    /** 要素の直前の空白から、その要素の字下げ（最後の改行より後）を求める */
    private indentBefore(node: Node): string | null {
        const p = node.previousSibling;
        if (!isWhitespaceText(p)) return null;
        const m = /\n([ \t]*)$/.exec((p as Text).data);
        return m ? m[1] : null;
    }

    /**
     * nodes を parent の ref の前（null なら最後の要素の後）に、周りの字下げに合わせて入れる。
     * 空白（改行＋字下げ）のテキストノードも一緒に挿入する。
     */
    private insertFormatted(tx: Transaction, parent: Element, ref: Element | null, nodes: Node[]): void {
        const doc = this.xml;
        const elems = Array.from(parent.children);
        const hasText = Array.from(parent.childNodes).some((c) => c.nodeType === 3 && !isWhitespaceText(c));
        if (hasText) {
            // 文字を含む要素の中は空白を足さない（textLine など、空白が意味を持つ場合がある）
            for (const n of nodes) tx.insertBefore(parent, n, ref);
            return;
        }
        if (elems.length === 0) {
            // 子要素がない: 親の字下げ＋1段で入れる
            const parentIndent = this.indentBefore(parent) ?? "";
            const childIndent = parentIndent + this.indentUnit();
            const only = parent.childNodes.length === 1 && isWhitespaceText(parent.firstChild) ? parent.firstChild : null;
            if (parent.childNodes.length > 0 && !only) {
                for (const n of nodes) tx.insertBefore(parent, n, null);
                return;
            }
            for (const n of nodes) {
                tx.insertBefore(parent, doc.createTextNode("\n" + childIndent), only);
                tx.insertBefore(parent, n, only);
            }
            if (!only) tx.insertBefore(parent, doc.createTextNode("\n" + parentIndent), null);
            return;
        }
        const basis = ref ?? elems[elems.length - 1];
        const indent = this.indentBefore(basis);
        if (ref) {
            // ref の前: [既存の空白] 新しい要素 [字下げ] ref
            for (const n of nodes) {
                tx.insertBefore(parent, n, ref);
                if (indent !== null) tx.insertBefore(parent, doc.createTextNode("\n" + indent), ref);
            }
        } else {
            // 最後の要素の後: 最後の要素 [字下げ] 新しい要素 [既存の末尾の空白]
            const after = elems[elems.length - 1].nextSibling;
            for (const n of nodes) {
                if (indent !== null) tx.insertBefore(parent, doc.createTextNode("\n" + indent), after);
                tx.insertBefore(parent, n, after);
            }
        }
    }

    /** 要素を外す。直前の空白テキストも一緒に外して、空行が残らないようにする */
    private removeFormatted(tx: Transaction, el: Element): void {
        const prev = el.previousSibling;
        if (isWhitespaceText(prev) && prev) tx.remove(prev);
        tx.remove(el);
    }
}

/** 幾何の操作の結果 */
export interface GeometryReport {
    exact: boolean;
    skipped: Array<{ id: string; reason: string }>;
    approximated: Array<{ id: string; reason: string }>;
}

function emptyReport(): GeometryReport {
    return { exact: true, skipped: [], approximated: [] };
}

/** 利用者の操作の誤り（Result の ok: false にする例外） */
export class ModelError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "ModelError";
    }
}

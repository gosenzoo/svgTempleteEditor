// 取り消し・やり直し（spec.md §6.2「操作はすべて取り消し・やり直しができる」）。
// 編集は DOM を直接書き換える。そのとき「元に戻すための記録（Op）」を残し、
// 1回の操作（コマンド）で残した Op の列を1つの履歴項目にする。
// ノードは削除しても捨てずに Op が持つので、取り消しで同じノード（同じ ID）が戻る。

import { AttrSnapshot, findAttr, restoreAttrs, setAttrRaw, removeAttrRaw, snapshotAttrs } from "./xml";

/** DOM への変更1件の記録 */
export type Op =
    | {
          type: "attr";
          el: Element;
          name: string;
          before: string | null;
          after: string | null;
          /** 属性を消す・戻すと順序が変わるので、その場合だけ前後の全属性の写しを持つ */
          snapBefore?: AttrSnapshot;
          snapAfter?: AttrSnapshot;
      }
    | { type: "insert"; parent: Node; node: Node; ref: Node | null }
    | { type: "remove"; parent: Node; node: Node; ref: Node | null };

/** Op を（やり直しの向きに）適用する */
export function applyOp(op: Op): void {
    switch (op.type) {
        case "attr":
            if (op.snapAfter) restoreAttrs(op.el, op.snapAfter);
            else if (op.after === null) removeAttrRaw(op.el, op.name);
            else setAttrRaw(op.el, op.name, op.after);
            return;
        case "insert":
            op.parent.insertBefore(op.node, op.ref);
            return;
        case "remove":
            op.parent.removeChild(op.node);
            return;
    }
}

/** Op を取り消しの向きに適用する */
export function revertOp(op: Op): void {
    switch (op.type) {
        case "attr":
            if (op.snapBefore) restoreAttrs(op.el, op.snapBefore);
            else if (op.before === null) removeAttrRaw(op.el, op.name);
            else setAttrRaw(op.el, op.name, op.before);
            return;
        case "insert":
            op.parent.removeChild(op.node);
            return;
        case "remove":
            op.parent.insertBefore(op.node, op.ref);
            return;
    }
}

/**
 * 1回の操作の中で DOM を変更するための窓口。
 * コマンドの関数はこれを通してだけ DOM を書き換える（直接書き換えると取り消せない）。
 */
export class Transaction {
    readonly ops: Op[] = [];
    /** 挿入されたノード（ID の割り当てに使う） */
    readonly inserted: Node[] = [];

    /** 属性を設定する。value が null なら削除。値が同じなら何もしない */
    setAttr(el: Element, name: string, value: string | null): void {
        const cur = findAttr(el, name);
        const before = cur ? cur.value : null;
        if (before === value) return;
        if (value === null) {
            // 削除: 取り消しで元の位置に戻すため写しを持つ
            const snapBefore = snapshotAttrs(el);
            removeAttrRaw(el, name);
            this.ops.push({ type: "attr", el, name, before, after: null, snapBefore, snapAfter: snapshotAttrs(el) });
        } else if (before === null) {
            // 追加: 末尾に付く。取り消しは削除でよいが、やり直しで順序を揃えるため写しを持つ
            const snapBefore = snapshotAttrs(el);
            setAttrRaw(el, name, value);
            this.ops.push({ type: "attr", el, name, before, after: value, snapBefore, snapAfter: snapshotAttrs(el) });
        } else {
            // 値の変更: 位置は変わらない
            setAttrRaw(el, name, value);
            this.ops.push({ type: "attr", el, name, before, after: value });
        }
    }

    /** node を parent の ref の前に挿入する（ref が null なら末尾）。node が別の場所にあれば先に外す */
    insertBefore(parent: Node, node: Node, ref: Node | null): void {
        if (node.parentNode) this.remove(node);
        parent.insertBefore(node, ref);
        this.ops.push({ type: "insert", parent, node, ref });
        this.inserted.push(node);
    }

    /** node を親から外す */
    remove(node: Node): void {
        const parent = node.parentNode;
        if (!parent) return;
        const ref = node.nextSibling;
        parent.removeChild(node);
        this.ops.push({ type: "remove", parent, node, ref });
    }

    /** これまでの変更をすべて戻す（コマンドの途中で失敗したとき） */
    rollback(): void {
        for (let i = this.ops.length - 1; i >= 0; i--) revertOp(this.ops[i]);
        this.ops.length = 0;
    }
}

/** 履歴の1項目 */
export interface HistoryEntry {
    label: string;
    ops: Op[];
    /** 連続するドラッグなどをまとめる鍵。同じ鍵の操作が続くと1項目にまとめる */
    mergeKey?: string;
    /** まとめるのを打ち切った（ドラッグの終了など） */
    sealed: boolean;
    /** この項目を最後に適用した後の文書の状態の番号（段階6。未保存の印の判定に使う。stateId()） */
    state: number;
}

/** 取り消し・やり直しの履歴 */
export class History {
    private undoStack: HistoryEntry[] = [];
    private redoStack: HistoryEntry[] = [];
    /** 状態の番号の連番（項目を積む・まとめるたびに増やす） */
    private stateSeq = 0;

    /** @param limit 保持する項目数の上限（古いものから捨てる） */
    constructor(private readonly limit = 500) {}

    /** 実行済みの操作を記録する。mergeKey が直前の項目と同じで、まだ閉じていなければ1つにまとめる */
    push(label: string, ops: Op[], mergeKey?: string): void {
        if (ops.length === 0) return;
        this.redoStack = [];
        const top = this.undoStack[this.undoStack.length - 1];
        if (mergeKey !== undefined && top && !top.sealed && top.mergeKey === mergeKey) {
            top.ops.push(...ops);
            // まとめた後は別の状態（保存した時点の状態とは違う）
            top.state = ++this.stateSeq;
            return;
        }
        // 新しい項目を積む前に、直前の項目はまとめの対象から外す
        if (top) top.sealed = true;
        this.undoStack.push({ label, ops, mergeKey, sealed: mergeKey === undefined, state: ++this.stateSeq });
        if (this.undoStack.length > this.limit) this.undoStack.shift();
    }

    /**
     * 今の文書の状態の番号（段階6）。取り消し・やり直しで同じ状態に戻ると同じ番号になる。
     * 何も積まれていない（最初の状態まで取り消した）ときは 0。未保存の印を「保存した時点の番号と違うか」で決めるのに使う。
     */
    stateId(): number {
        const top = this.undoStack[this.undoStack.length - 1];
        return top ? top.state : 0;
    }

    /**
     * まだ閉じていない直前の項目（mergeKey が一致するもの）を戻して捨てる（段階6。ドラッグ中の Esc での中止）。
     * やり直しの履歴には入れない。戻した項目を返す（該当しなければ null）。
     */
    abandon(mergeKey: string): HistoryEntry | null {
        const top = this.undoStack[this.undoStack.length - 1];
        if (!top || top.sealed || top.mergeKey !== mergeKey) return null;
        this.undoStack.pop();
        for (let i = top.ops.length - 1; i >= 0; i--) revertOp(top.ops[i]);
        return top;
    }

    /** 直前の項目をまとめの対象から外す（ドラッグの終了時に呼ぶ） */
    seal(): void {
        const top = this.undoStack[this.undoStack.length - 1];
        if (top) top.sealed = true;
    }

    canUndo(): boolean {
        return this.undoStack.length > 0;
    }
    canRedo(): boolean {
        return this.redoStack.length > 0;
    }
    /** 次に取り消される操作の名前 */
    undoLabel(): string | null {
        return this.undoStack.length ? this.undoStack[this.undoStack.length - 1].label : null;
    }
    redoLabel(): string | null {
        return this.redoStack.length ? this.redoStack[this.redoStack.length - 1].label : null;
    }

    /** 取り消す。戻した項目を返す（無ければ null） */
    undo(): HistoryEntry | null {
        const e = this.undoStack.pop();
        if (!e) return null;
        for (let i = e.ops.length - 1; i >= 0; i--) revertOp(e.ops[i]);
        e.sealed = true;
        this.redoStack.push(e);
        return e;
    }

    /** やり直す */
    redo(): HistoryEntry | null {
        const e = this.redoStack.pop();
        if (!e) return null;
        for (const op of e.ops) applyOp(op);
        this.undoStack.push(e);
        return e;
    }

    clear(): void {
        this.undoStack = [];
        this.redoStack = [];
    }
}

"use client";
// ============================================================
// 「選択中の入力欄」の受け口（段階4b）。変数リストのパネルから、最後に入った変数の欄へパスを入れるのに使う。
// 欄（useFieldAssist）が入ったときに登録し、別の欄に入る・欄が消えると入れ替わる。
// ============================================================
import { useSyncExternalStore } from "react";

/** 登録される欄 */
export interface ActiveField {
    /** 欄を区別するキー（要素 ID と属性名） */
    key: string;
    /** 表示名（例 "lcdText"） */
    label: string;
    /** 変数リストのパスを欄の書式に合わせて入れる（テンプレートなら #{…}） */
    insertPath(path: string): void;
}

let active: ActiveField | null = null;
const listeners = new Set<() => void>();

function emit() {
    for (const l of Array.from(listeners)) l();
}

/** 欄を登録する */
export function setActiveField(f: ActiveField): void {
    active = f;
    emit();
}

/** 欄の登録を外す（key が今の欄のときだけ） */
export function clearActiveField(key: string): void {
    if (active?.key === key) {
        active = null;
        emit();
    }
}

export function getActiveField(): ActiveField | null {
    return active;
}

/** 選択中の欄を購読する */
export function useActiveField(): ActiveField | null {
    return useSyncExternalStore(
        (l) => {
            listeners.add(l);
            return () => listeners.delete(l);
        },
        () => active,
        () => null,
    );
}

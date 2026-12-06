"use client";
// ============================================================
// エディタのストアを React から使うための部品（Context と購読のフック）。
// 購読は React 標準の useSyncExternalStore だけで行う（依存パッケージを増やさない）。
// ============================================================
import { createContext, useContext, useMemo, useSyncExternalStore, type ReactNode } from "react";
import type { TreeNode } from "@/src/model";
import type { EditorState, EditorStore } from "./store";

const StoreContext = createContext<EditorStore | null>(null);

/** ストアを子の部品へ渡す */
export function EditorStoreProvider({ store, children }: { store: EditorStore; children: ReactNode }) {
    return <StoreContext.Provider value={store}>{children}</StoreContext.Provider>;
}

/** ストアそのもの（操作を呼ぶとき） */
export function useEditorStore(): EditorStore {
    const s = useContext(StoreContext);
    if (!s) throw new Error("EditorStoreProvider の外で useEditorStore が呼ばれました");
    return s;
}

/** ストアの状態（変更のたびに再描画される） */
export function useEditorState(): EditorState {
    const store = useEditorStore();
    return useSyncExternalStore(store.subscribe, store.getState, store.getState);
}

/** 文書のツリー（文書が変わったときだけ作り直す） */
export function useDocTree(): TreeNode {
    const { doc, docVersion } = useEditorState();
    // docVersion は文書の中身が変わった合図（doc は同じオブジェクトのまま）
    // eslint-disable-next-line react-hooks/exhaustive-deps
    return useMemo(() => doc.getTree(), [doc, docVersion]);
}

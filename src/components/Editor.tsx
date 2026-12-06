"use client";
// ============================================================
// エディタ画面の本体（段階2c）。ストアを作り、画面の各領域（spec.md §6）に部品を置く。
//   上: MenuBar / 左: ElementTree / 中央: CanvasArea / 右: ParamPanel / 下: IssueList
// 起動時の処理:
//   1. サンプルの変数リスト・アイコン辞書を読み込む（利用者が読み込むまでの既定）
//   2. URL に ?sample=<サンプルID> があればそのサンプルを開く。無ければ自動の一時保存から復元する
//      （?fresh=1 で復元しない）。?mode=preview / overlay で表示方式を指定できる（確認作業用）
//   3. 自動の一時保存（IndexedDB）を始める
// キーボード: Ctrl+Z 取り消し、Ctrl+Y / Ctrl+Shift+Z やり直し、Delete 削除、Ctrl+S 保存。
//   入力欄の中ではブラウザの標準の動き（文字の取り消しなど）を優先する。
// 段階4b: 左は要素ツリーと変数リストのパネルのタブ（LeftPane）。確認（src/validate）を startValidation で繋ぐ。
// 段階3: 矢印キー（Shift で10単位）で選択中の要素を移動、頂点の編集中は Delete で頂点を削除・Esc で編集を終える（canvasKeys.ts）。
// ============================================================
import { useEffect, useRef, useState } from "react";
import { buildFieldState, createIndexedDbBackend, EditorStore, getElementContext, handleCanvasKey, isFieldVisible, parseJsonObject, saveTextFile, SVG_FILE, type CanvasMode } from "@/src/editor";
import { getAttrDefs } from "@/src/schema";
import { EditorStoreProvider } from "@/src/editor/react";
import CanvasArea from "./CanvasArea";
import EditorShell from "./EditorShell";
import LeftPane from "./LeftPane";
import { startValidation } from "@/src/editor";
import { getPresetKeys, initEngine } from "@/src/engineAdapter";
import IssueList from "./IssueList";
import MenuBar, { fetchText } from "./MenuBar";
import ParamPanel from "./params/ParamPanel";
import { SAMPLE_DRAW_PARAMS_URL, SAMPLE_ICON_LIST_URL, SAMPLE_TEMPLATES } from "./sampleCatalog";

/** 確認作業（ヘッドレスブラウザ）から状態を見るための入口 */
declare global {
    interface Window {
        __svgte?: {
            store: EditorStore;
            /** 確認作業用（段階6。scripts/e2e/kinds.mjs）: 入力欄に出るはずの属性を数える */
            debug?: { getAttrDefs: typeof getAttrDefs; getElementContext: typeof getElementContext; buildFieldState: typeof buildFieldState; isFieldVisible: typeof isFieldVisible };
        };
    }
}

/** 入力中の欄か（ブラウザ標準のキー操作を優先する） */
function isTyping(t: EventTarget | null): boolean {
    return t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
}

export default function Editor() {
    const [store] = useState(() => new EditorStore());
    const started = useRef(false);

    // 起動時の処理（StrictMode で effect が2回走っても1回だけ）
    useEffect(() => {
        if (started.current) return;
        started.current = true;
        window.__svgte = { store, debug: { getAttrDefs, getElementContext, buildFieldState, isFieldVisible } };
        const backend = createIndexedDbBackend();
        (async () => {
            const q = new URLSearchParams(window.location.search);
            const loadSampleJson = async (url: string) => {
                try {
                    const p = parseJsonObject(await fetchText(url));
                    return p.ok ? { name: url.split("/").pop()!, value: p.value, source: "sample" as const } : null;
                } catch {
                    return null;
                }
            };
            const sampleId = q.get("sample");
            const [dp, il, record] = await Promise.all([
                loadSampleJson(SAMPLE_DRAW_PARAMS_URL),
                loadSampleJson(SAMPLE_ICON_LIST_URL),
                sampleId || q.get("fresh") === "1" ? Promise.resolve(null) : backend.load().catch(() => null),
            ]);
            if (sampleId) {
                const t = SAMPLE_TEMPLATES.find((s) => s.id === sampleId);
                if (t) {
                    try {
                        store.open(await fetchText(t.url), { fileName: t.fileName, templateRole: t.role });
                    } catch (e) {
                        store.notify("error", String(e));
                    }
                } else {
                    store.notify("error", `サンプルが見つかりません: ${sampleId}`);
                }
            } else if (record && store.restore(record)) {
                store.notify("info", `前回の編集内容（${record.fileName}）を復元しました`);
            }
            // 変数リスト・アイコン辞書が無ければサンプルを既定にする
            if (!store.getState().drawParams && dp) store.setDrawParams(dp);
            if (!store.getState().iconList && il) store.setIconList(il);
            const mode = q.get("mode");
            if (mode === "preview" || mode === "overlay" || mode === "edit") store.setCanvasMode(mode as CanvasMode);
            store.startAutosave(backend);
        })();
    }, [store]);

    // 確認（段階4b）: 文書・変数リストなどが変わるたびに確認し直す。プリセットのキーはエンジンの初期化の後に入れる
    useEffect(() => {
        const runner = startValidation(store);
        let alive = true;
        void initEngine().then((r) => {
            if (alive && r.ok) runner.setPresetKeys(getPresetKeys()?.numIconPresetKeys ?? null);
        });
        return () => {
            alive = false;
            runner.stop();
        };
    }, [store]);

    // ページを離れる前に、予約中の一時保存を書き出す
    useEffect(() => {
        const onHide = () => void store.flushAutosave();
        window.addEventListener("pagehide", onHide);
        return () => window.removeEventListener("pagehide", onHide);
    }, [store]);

    // キーボードの操作
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            const mod = e.ctrlKey || e.metaKey;
            const key = e.key.toLowerCase();
            // 保存は入力中でも効かせる（ブラウザの「ページを保存」を出さない）
            if (mod && key === "s") {
                e.preventDefault();
                const s = store.getState();
                void saveTextFile(s.doc.serialize(), { suggestedName: s.fileName, kind: SVG_FILE, handle: s.fileHandle, saveAs: e.shiftKey })
                    .then((r) => {
                        if (r) {
                            store.markSaved(r.name, r.handle);
                            store.notify("info", r.downloaded ? `${r.name} をダウンロードしました` : `${r.name} に保存しました`);
                        }
                    })
                    .catch((err) => store.notify("error", String(err)));
                return;
            }
            if (isTyping(e.target)) return;
            // 段階3: キャンバスのキー操作（矢印キーの移動、頂点の編集中の Delete・Esc）
            if (handleCanvasKey(store, e)) {
                e.preventDefault();
                return;
            }
            if (mod && key === "z" && !e.shiftKey) {
                e.preventDefault();
                store.undo();
            } else if (mod && (key === "y" || (key === "z" && e.shiftKey))) {
                e.preventDefault();
                store.redo();
            } else if (e.key === "Delete") {
                e.preventDefault();
                store.removeSelected();
            } else if (e.key === "Escape") {
                store.clearSelection();
            }
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [store]);

    return (
        <EditorStoreProvider store={store}>
            <EditorShell menu={<MenuBar />} tree={<LeftPane />} canvas={<CanvasArea />} params={<ParamPanel />} warnings={<IssueList />} />
        </EditorStoreProvider>
    );
}

"use client";
// ============================================================
// 上のメニュー（spec.md §6）: 新規 / 開く / サンプルから開く / 保存 / 名前を付けて保存 /
// 変数リスト / アイコン辞書 / 重ねるSVG / ヘッダー・ボディ / 取り消し・やり直し。未保存の印。
// 段階4b: 変数リスト・アイコン辞書の読み込みは resourceActions.ts に寄せ（変数リストのパネルと共通）、
//   変数リストを外す・書き換え中の印を足した。
// 段階7: 「マニュアル」（/manual を別のタブで開く）を足した。
// ============================================================
import { useState } from "react";
import {
    guessTemplateRole,
    openTextFile,
    saveTextFile,
    SVG_FILE,
} from "@/src/editor";
import { useEditorState, useEditorStore } from "@/src/editor/react";
import { MANUAL_PAGE_PATH } from "@/src/schema";
import { SAMPLE_TEMPLATES } from "./sampleCatalog";
import { loadResourceFile, loadResourceSample, unloadResource } from "./resourceActions";

/** テキストを取得する（失敗は例外） */
export async function fetchText(url: string): Promise<string> {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`読み込めません: ${res.status} ${url}`);
    return res.text();
}

export default function MenuBar() {
    const store = useEditorStore();
    const state = useEditorState();
    const { doc, fileName, dirty, drawParams, iconList, overlay, templateRole } = state;
    const [sampleId, setSampleId] = useState("");
    const [overlaySampleId, setOverlaySampleId] = useState("");
    const canUndo = doc.canUndo();
    const canRedo = doc.canRedo();

    /** 未保存の変更を捨ててよいか確かめる */
    const confirmDiscard = () => !dirty || window.confirm("保存していない変更があります。破棄して続けますか？");

    const run = async (fn: () => Promise<void>) => {
        try {
            await fn();
        } catch (e) {
            store.notify("error", e instanceof Error ? e.message : String(e));
        }
    };

    const onNew = () => {
        if (!confirmDiscard()) return;
        store.newDocument();
        store.notify("info", "新しい文書を作りました");
    };

    const onOpen = () =>
        run(async () => {
            if (!confirmDiscard()) return;
            const f = await openTextFile(SVG_FILE);
            if (!f) return;
            if (store.open(f.text, { fileName: f.name, fileHandle: f.handle, templateRole: guessTemplateRole(f.name) })) {
                store.notify("info", `${f.name} を開きました`);
            }
        });

    const onOpenSample = (id: string) =>
        run(async () => {
            const t = SAMPLE_TEMPLATES.find((s) => s.id === id);
            if (!t || !confirmDiscard()) return;
            const text = await fetchText(t.url);
            if (store.open(text, { fileName: t.fileName, templateRole: t.role })) store.notify("info", `サンプル ${t.id} を開きました`);
        });

    const onSave = (saveAs: boolean) =>
        run(async () => {
            const r = await saveTextFile(doc.serialize(), { suggestedName: fileName, kind: SVG_FILE, handle: state.fileHandle, saveAs });
            if (!r) return;
            store.markSaved(r.name, r.handle);
            store.notify("info", r.downloaded ? `${r.name} をダウンロードしました` : `${r.name} に保存しました`);
        });

    // 変数リスト・アイコン辞書（段階4b: resourceActions.ts に寄せた）
    const onLoadJson = (which: "drawParams" | "iconList") => loadResourceFile(store, which);
    const onSampleJson = (which: "drawParams" | "iconList") => loadResourceSample(store, which);

    const onOverlayFile = () =>
        run(async () => {
            const f = await openTextFile(SVG_FILE);
            if (!f) return;
            setOverlaySampleId("");
            store.setOverlay({ name: f.name, text: f.text });
        });

    const onOverlaySample = (id: string) =>
        run(async () => {
            setOverlaySampleId(id);
            if (!id) {
                store.setOverlay(null);
                return;
            }
            const t = SAMPLE_TEMPLATES.find((s) => s.id === id);
            if (!t) return;
            store.setOverlay({ name: t.fileName, text: await fetchText(t.url) });
        });

    return (
        <div className="menu" data-testid="menu">
            <strong className="menu-title">svgTempleteEditor</strong>
            <span className="file-name" data-testid="file-name" data-dirty={dirty ? "1" : "0"} title={dirty ? "保存していない変更があります" : "保存済み"}>
                {dirty && <span className="dirty-mark">●</span>}
                {fileName}
            </span>
            <span className="menu-group">
                <button type="button" onClick={onNew} data-testid="menu-new">
                    新規
                </button>
                <button type="button" onClick={onOpen} data-testid="menu-open">
                    開く…
                </button>
                <select
                    value={sampleId}
                    onChange={(e) => {
                        setSampleId("");
                        if (e.target.value) void onOpenSample(e.target.value);
                    }}
                    data-testid="menu-sample"
                    aria-label="サンプルから開く"
                >
                    <option value="">サンプルから開く…</option>
                    {SAMPLE_TEMPLATES.map((t) => (
                        <option key={t.id} value={t.id}>
                            {t.id}
                        </option>
                    ))}
                </select>
                <button type="button" onClick={() => onSave(false)} data-testid="menu-save" title={state.fileHandle ? "上書き保存（Ctrl+S）" : "保存（Ctrl+S）"}>
                    保存
                </button>
                <button type="button" onClick={() => onSave(true)} data-testid="menu-save-as">
                    名前を付けて保存…
                </button>
            </span>
            <span className="menu-group">
                <button type="button" onClick={() => store.undo()} disabled={!canUndo} title={`取り消し（Ctrl+Z）${canUndo ? `: ${doc.history.undoLabel() ?? ""}` : ""}`} data-testid="menu-undo">
                    取り消し
                </button>
                <button type="button" onClick={() => store.redo()} disabled={!canRedo} title={`やり直し（Ctrl+Y / Ctrl+Shift+Z）${canRedo ? `: ${doc.history.redoLabel() ?? ""}` : ""}`} data-testid="menu-redo">
                    やり直し
                </button>
            </span>
            <span className="menu-group">
                <label title="プレビューで、編集中のSVGをヘッダー枠とボディ枠のどちらに入れるか">
                    役割{" "}
                    <select value={templateRole} onChange={(e) => store.setTemplateRole(e.target.value as "header" | "body")} aria-label="テンプレートの役割">
                        <option value="header">ヘッダー</option>
                        <option value="body">ボディ</option>
                    </select>
                </label>
            </span>
            <span className="menu-group">
                <button type="button" onClick={() => onLoadJson("drawParams")} title={`変数リスト: ${drawParams ? drawParams.name : "未読み込み"}`}>
                    変数リスト…
                </button>
                <span className="muted small" data-testid="draw-params-name">
                    {drawParams ? `${drawParams.name}${drawParams.source === "sample" ? "（サンプル）" : ""}${drawParams.original ? "（書き換え中）" : ""}` : "未読み込み"}
                </span>
                {drawParams && (
                    <button type="button" className="mini" onClick={() => unloadResource(store, "drawParams")} title="変数リストを外す（変数に関する確認をしない）" data-testid="menu-unload-draw-params">
                        外す
                    </button>
                )}
                {drawParams?.source !== "sample" && (
                    <button type="button" className="mini" onClick={() => onSampleJson("drawParams")} title="サンプルの変数リストに戻す">
                        既定
                    </button>
                )}
                <button type="button" onClick={() => onLoadJson("iconList")} title={`アイコン辞書: ${iconList ? iconList.name : "未読み込み"}`}>
                    アイコン辞書…
                </button>
                {iconList?.source !== "sample" && (
                    <button type="button" className="mini" onClick={() => onSampleJson("iconList")} title="サンプルのアイコン辞書に戻す">
                        既定
                    </button>
                )}
            </span>
            <span className="menu-group">
                重ねるSVG{" "}
                <select value={overlay ? overlaySampleId || "__file" : ""} onChange={(e) => (e.target.value === "__file" ? undefined : void onOverlaySample(e.target.value))} aria-label="重ねるSVG">
                    <option value="">なし</option>
                    {overlay && !overlaySampleId && <option value="__file">{overlay.name}</option>}
                    {SAMPLE_TEMPLATES.map((t) => (
                        <option key={t.id} value={t.id}>
                            {t.id}
                        </option>
                    ))}
                </select>
                <button type="button" className="mini" onClick={onOverlayFile} title="ファイルから重ねるSVGを読み込む">
                    ファイル…
                </button>
            </span>
            {/* 段階7: マニュアル（docs/manual.md）を別のタブで開く（編集中の内容はそのまま残る） */}
            <span className="menu-group">
                <a className="menu-link" href={MANUAL_PAGE_PATH} target="_blank" rel="noopener" title="マニュアルを別のタブで開く" data-testid="menu-manual">
                    マニュアル
                </a>
            </span>
        </div>
    );
}

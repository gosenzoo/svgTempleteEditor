"use client";
// ============================================================
// 変数リスト・アイコン辞書の読み込み・保存の操作（段階4b）。メニュー（MenuBar）と変数リストのパネル（VariablePanel）で共通。
// ============================================================
import { JSON_FILE, openTextFile, parseJsonObject, saveTextFile, type EditorStore } from "@/src/editor";
import { SAMPLE_DRAW_PARAMS_URL, SAMPLE_ICON_LIST_URL } from "./sampleCatalog";

export type ResourceKind = "drawParams" | "iconList";

const LABEL: Record<ResourceKind, string> = { drawParams: "変数リスト", iconList: "アイコン辞書" };

/** テキストを取得する（失敗は例外） */
async function fetchJsonText(url: string): Promise<string> {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`読み込めません: ${res.status} ${url}`);
    return res.text();
}

/** 例外をお知らせにする */
async function run(store: EditorStore, fn: () => Promise<void>): Promise<void> {
    try {
        await fn();
    } catch (e) {
        store.notify("error", e instanceof Error ? e.message : String(e));
    }
}

/** ファイルから読み込む */
export function loadResourceFile(store: EditorStore, which: ResourceKind): Promise<void> {
    return run(store, async () => {
        const f = await openTextFile(JSON_FILE);
        if (!f) return;
        const p = parseJsonObject(f.text);
        if (!p.ok) {
            store.notify("error", `${f.name} を読めません: ${p.message}`);
            return;
        }
        const v = { name: f.name, value: p.value, source: "file" as const };
        if (which === "drawParams") store.setDrawParams(v);
        else store.setIconList(v);
        store.notify("info", `${LABEL[which]} ${f.name} を読み込みました`);
    });
}

/** サンプル（既定）に戻す */
export function loadResourceSample(store: EditorStore, which: ResourceKind): Promise<void> {
    return run(store, async () => {
        const url = which === "drawParams" ? SAMPLE_DRAW_PARAMS_URL : SAMPLE_ICON_LIST_URL;
        const p = parseJsonObject(await fetchJsonText(url));
        if (!p.ok) throw new Error(p.message);
        const v = { name: url.split("/").pop()!, value: p.value, source: "sample" as const };
        if (which === "drawParams") store.setDrawParams(v);
        else store.setIconList(v);
    });
}

/** 外す（変数リストを外すと変数に関する確認をしない） */
export function unloadResource(store: EditorStore, which: ResourceKind): void {
    if (which === "drawParams") store.setDrawParams(null);
    else store.setIconList(null);
    store.notify("info", `${LABEL[which]}を外しました`);
}

/** 変数リストを JSON として保存する（一時的な書き換えを含む今の値） */
export function saveDrawParamsJson(store: EditorStore): Promise<void> {
    return run(store, async () => {
        const dp = store.getState().drawParams;
        if (!dp) return;
        const r = await saveTextFile(JSON.stringify(dp.value, null, 4) + "\n", { suggestedName: dp.name || "drawParams.json", kind: JSON_FILE, handle: null, saveAs: true });
        if (r) store.notify("info", r.downloaded ? `${r.name} をダウンロードしました` : `${r.name} に保存しました`);
    });
}

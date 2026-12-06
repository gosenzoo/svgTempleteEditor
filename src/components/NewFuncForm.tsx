"use client";
// ============================================================
// 新しい関数を作る小さな入力欄（段階5。spec.md §7「タブの追加で新しい関数を作る」）。
// 関数名（重複・空白は不可）と funcArea の初期の大きさを決める。funcArea の左上は (0, 0)。
// キャンバスのタブの「＋」と、要素ツリーの追加（関数定義・関数呼び出しで関数が無いとき）から使う。
// ============================================================
import { useState } from "react";
import { DEFAULT_FUNC_SIZE, parseSize, suggestFuncName, validateFuncName } from "@/src/editor";
import { useEditorStore } from "@/src/editor/react";

export interface NewFuncFormProps {
    /** 作った（関数の名前を渡す）。作った関数のタブは store が開く */
    onDone: (name: string | null) => void;
    /** 見出しの補足（「先に関数を作ってください」など） */
    hint?: string;
}

export default function NewFuncForm({ onDone, hint }: NewFuncFormProps) {
    const store = useEditorStore();
    const doc = store.getState().doc;
    const [name, setName] = useState(() => suggestFuncName(doc));
    const [w, setW] = useState(String(DEFAULT_FUNC_SIZE.width));
    const [h, setH] = useState(String(DEFAULT_FUNC_SIZE.height));
    const nameError = validateFuncName(doc, name.trim());
    const width = parseSize(w);
    const height = parseSize(h);
    const sizeError = width === null || height === null ? "幅と高さは正の数で入れてください" : null;
    const create = () => {
        if (nameError || sizeError || width === null || height === null) return;
        const r = store.createFunction(name.trim(), { width, height });
        if (r.ok) onDone(name.trim());
    };
    return (
        <form
            className="popover new-func-form"
            data-testid="new-func-form"
            onSubmit={(e) => {
                e.preventDefault();
                create();
            }}
            onKeyDown={(e) => {
                if (e.key === "Escape") onDone(null);
            }}
        >
            <div className="popover-title">新しい関数</div>
            {hint && <div className="note-info">{hint}</div>}
            <label className="form-row">
                関数名
                <input value={name} onChange={(e) => setName(e.target.value)} autoFocus data-testid="new-func-name" aria-label="関数名" />
            </label>
            <div className="form-row">
                funcArea の大きさ
                <input className="num" value={w} onChange={(e) => setW(e.target.value)} data-testid="new-func-width" aria-label="幅" /> ×
                <input className="num" value={h} onChange={(e) => setH(e.target.value)} data-testid="new-func-height" aria-label="高さ" />
            </div>
            <div className="muted small">funcArea の左上は (0, 0) に置きます。呼び出し側の範囲との比で中身が拡大縮小されます。</div>
            {nameError && name !== "" && <div className="note-error">{nameError}</div>}
            {sizeError && <div className="note-error">{sizeError}</div>}
            <div className="form-buttons">
                <button type="submit" disabled={!!nameError || !!sizeError} data-testid="new-func-create">
                    作る
                </button>
                <button type="button" onClick={() => onDone(null)}>
                    やめる
                </button>
            </div>
        </form>
    );
}

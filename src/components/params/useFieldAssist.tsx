"use client";
// ============================================================
// 入力欄の補助を使う仕組み（段階4b。spec.md §6.3）。属性の欄（AttrField）と JSON のキーの欄（JsonAttrEditor）で共通。
// - 入力途中の値（draft）を持ち、補助（FieldAssistProvider）に「入力途中か」と一緒に渡す
//   → 入力途中は validateAttr の結果、確定後は文書全体の確認の結果を欄に出す
// - その場の評価（evaluateAttr）を入力途中の値でも出す
// - 変数の候補を開く（「変数」ボタン・Ctrl+Space）。入力中の語（カーソルの位置）で絞り込み、選ぶと書式に合わせて入れる
// - 欄に入ると「選択中の入力欄」に登録する（変数リストのパネルからパスを入れられる）
// ============================================================
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { AttrDef } from "@/src/schema";
import { applyCandidate, insertTextForPath, tokenAtCaret, type FieldAssistProvider } from "@/src/editor";
import { clearActiveField, setActiveField } from "./activeField";
import type { DraftHooks } from "./inputs";

export interface UseFieldAssistOptions {
    elementId: string;
    /** 属性名（JSON のキーは "genfunc-params.colors.topFill" の形） */
    attr: string;
    def?: AttrDef;
    /** 確定済みの値（null は未記入） */
    value: string | null;
    provider?: FieldAssistProvider | null;
    /** 欄の文字を確定して書く（候補を入れたとき） */
    onCommitText: (text: string) => void;
    /** 表示名（選択中の入力欄の表示） */
    label: string;
    /**
     * 文書全体の確認の結果が古い（段階6。確定直後の待ち時間の間）。true のときは確定した値も補助で確かめ、
     * その結果（assist.issues）を出す（確定直後に前の確認のメッセージが残らないように）
     */
    stale?: boolean;
}

export function useFieldAssist({ elementId, attr, def, value, provider, onCommitText, label, stale = false }: UseFieldAssistOptions) {
    const inputRef = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);
    const sel = useRef({ start: (value ?? "").length, end: (value ?? "").length });
    const [draft, setDraft] = useState<string | null>(null);
    // 確定した値が変わったら入力途中の値を捨てる（描画中に合わせる。inputs.tsx の useSyncedText と同じ方法）
    const [prevValue, setPrevValue] = useState(value);
    if (value !== prevValue) {
        setPrevValue(value);
        setDraft(null);
    }
    const isDraft = draft !== null && draft !== (value ?? "");
    const text = isDraft ? draft! : value ?? "";

    const assist = useMemo(
        // 入力途中か、確認の結果が古いときは、その値を確かめた結果も返してもらう（draft: true）
        () => (provider ? provider({ elementId, attr, def, value: isDraft ? draft : value, draft: isDraft || stale }) : null),
        [provider, elementId, attr, def, isDraft, draft, value, stale],
    );
    const source = assist?.candidates;
    const [pickerOpen, setPickerOpen] = useState(false);
    // 候補の絞り込みに使う語（カーソルの位置。文字が変わるたびに計算し直す）
    const [caretTick, setCaretTick] = useState(0);
    const query = useMemo(
        () => (source ? tokenAtCaret(text, sel.current.start, source.format).query : ""),
        // caretTick はカーソルが動いた合図
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [source, text, caretTick],
    );

    /** 候補（insertText）を入れて確定し、欄にカーソルを戻す */
    const insert = (insertText: string) => {
        if (!source) return;
        const r = applyCandidate(text, sel.current.start, sel.current.end, source.format, insertText);
        onCommitText(r.text);
        setDraft(null);
        setPickerOpen(false);
        sel.current = { start: r.caret, end: r.caret };
        setTimeout(() => {
            const el = inputRef.current;
            if (!el) return;
            el.focus();
            el.setSelectionRange(r.caret, r.caret);
        }, 0);
    };

    // 変数リストのパネルから呼ばれる関数は最新の状態を使う
    const latest = useRef({ insert, source });
    latest.current = { insert, source };
    const fieldKey = `${elementId}|${attr}`;
    useEffect(() => () => clearActiveField(fieldKey), [fieldKey]);

    const hooks: DraftHooks = {
        inputRef,
        onDraftChange: (t, s, e) => {
            sel.current = { start: s, end: e };
            setDraft(t);
        },
        onSelectionChange: (s, e) => {
            if (s === sel.current.start && e === sel.current.end) return;
            sel.current = { start: s, end: e };
            if (pickerOpen) setCaretTick((n) => n + 1);
        },
        onFocusField: () => {
            if (!latest.current.source) return;
            setActiveField({
                key: fieldKey,
                label,
                insertPath: (p) => {
                    const src = latest.current.source;
                    if (src) latest.current.insert(insertTextForPath(src.format, p));
                },
            });
        },
        onKeyDownExtra: (e: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
            // Ctrl+Space で候補を開く・閉じる。候補を開いているときの Esc は候補だけを閉じる
            if (source && e.ctrlKey && (e.key === " " || e.code === "Space")) {
                e.preventDefault();
                setPickerOpen((v) => !v);
                return true;
            }
            if (pickerOpen && e.key === "Escape") {
                setPickerOpen(false);
                return true;
            }
            return false;
        },
    };

    return { hooks, assist, isDraft, text, source, pickerOpen, setPickerOpen, query, insert };
}

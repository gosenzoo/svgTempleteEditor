"use client";
// ============================================================
// 入力欄の共通部品。
// - CommitInput / CommitTextarea: 入力中は手元の状態だけを変え、確定（Enter・欄を離れる）したときに書き込む
//   （1文字ごとに文書を変えると取り消しの履歴が細かくなりすぎるため）。Esc で元に戻す
// - ColorInput: 色の選択 ＋ 文字での入力
// - FieldNotes: 欄の下に出すメッセージ（確認の結果・その場の評価結果。段階4b で中身を入れた）
// 段階4b: 入力途中の値（draft）とカーソルの位置を親へ知らせる口（onDraftChange / onSelectionChange）、
//   候補の挿入に使う要素の参照（inputRef）、キー操作の差し込み（onKeyDownExtra。Ctrl+Space で候補を開く）を足した。
// ============================================================
import { useEffect, useId, useRef, useState, type KeyboardEvent, type MutableRefObject, type SyntheticEvent } from "react";
import { applyPickedColor, colorToHex, ISSUE_LEVEL_LABELS, splitRange, type EditorIssue, type FieldAssist, type FieldEvaluation } from "@/src/editor";

/** 入力途中の値とカーソルを親に知らせる口（段階4b。候補・入力途中の確認に使う） */
export interface DraftHooks {
    /** 入力の要素（候補を入れた後にカーソルを戻す） */
    inputRef?: MutableRefObject<HTMLInputElement | HTMLTextAreaElement | null>;
    /** 文字が変わった（確定前。Esc で戻したときも呼ぶ） */
    onDraftChange?: (text: string, selStart: number, selEnd: number) => void;
    /** カーソル・選択範囲が動いた */
    onSelectionChange?: (selStart: number, selEnd: number) => void;
    /** 欄に入った */
    onFocusField?: () => void;
    /** 先に呼ぶキー操作（true を返すと既定の動きをしない） */
    onKeyDownExtra?: (e: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => boolean | void;
}

/** 選択範囲を知らせる（onSelect・クリック・キー操作の後） */
function reportSelection(e: SyntheticEvent<HTMLInputElement | HTMLTextAreaElement>, hooks: DraftHooks) {
    const el = e.currentTarget;
    hooks.onSelectionChange?.(el.selectionStart ?? el.value.length, el.selectionEnd ?? el.value.length);
}

/**
 * 手元の入力の文字。外から値が変わったら（取り消し・別の要素の選択など）表示を合わせる。
 * effect ではなく描画中に合わせる（古い値が1フレーム見えないように。React の「props から state を調整する」方法）。
 */
function useSyncedText(value: string | null): [string, (t: string) => void] {
    const [text, setText] = useState(value ?? "");
    const [prev, setPrev] = useState(value);
    if (value !== prev) {
        setPrev(value);
        setText(value ?? "");
    }
    return [text, setText];
}

interface CommitInputProps extends DraftHooks {
    /** 今の値（null は未記入） */
    value: string | null;
    /** 確定したときに呼ぶ（入力された文字列そのもの） */
    onCommit: (text: string) => void;
    placeholder?: string;
    /** 入力の候補（<datalist>） */
    suggestions?: readonly string[];
    className?: string;
    disabled?: boolean;
    testId?: string;
    ariaLabel?: string;
    /** 数値の欄（右寄せ・小さめ） */
    numeric?: boolean;
}

/** 1行の入力欄（確定したときに書き込む） */
export function CommitInput(props: CommitInputProps) {
    const { value, onCommit, placeholder, suggestions, className, disabled, testId, ariaLabel, numeric, inputRef, onDraftChange, onFocusField, onKeyDownExtra } = props;
    const [text, setText] = useSyncedText(value);
    const listId = useId();
    const commit = () => {
        if (text !== (value ?? "")) onCommit(text);
    };
    const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
        if (onKeyDownExtra?.(e)) return;
        if (e.key === "Enter") {
            e.preventDefault();
            commit();
        } else if (e.key === "Escape") {
            setText(value ?? "");
            onDraftChange?.(value ?? "", 0, 0);
        }
    };
    return (
        <>
            <input
                ref={inputRef ? (el) => void (inputRef.current = el) : undefined}
                onSelect={(e) => reportSelection(e, props)}
                onFocus={onFocusField}
                type="text"
                className={[className, numeric ? "num" : undefined].filter(Boolean).join(" ") || undefined}
                value={text}
                placeholder={placeholder}
                disabled={disabled}
                list={suggestions && suggestions.length > 0 ? listId : undefined}
                onChange={(e) => {
                    setText(e.target.value);
                    onDraftChange?.(e.target.value, e.target.selectionStart ?? e.target.value.length, e.target.selectionEnd ?? e.target.value.length);
                }}
                onBlur={commit}
                onKeyDown={onKeyDown}
                data-testid={testId}
                aria-label={ariaLabel}
                spellCheck={false}
            />
            {suggestions && suggestions.length > 0 && (
                <datalist id={listId}>
                    {suggestions.map((s) => (
                        <option key={s} value={s} />
                    ))}
                </datalist>
            )}
        </>
    );
}

interface CommitTextareaProps extends DraftHooks {
    value: string | null;
    onCommit: (text: string) => void;
    placeholder?: string;
    rows?: number;
    className?: string;
    disabled?: boolean;
    testId?: string;
    ariaLabel?: string;
}

/** 複数行の入力欄（欄を離れる・Ctrl+Enter で確定） */
export function CommitTextarea(props: CommitTextareaProps) {
    const { value, onCommit, placeholder, rows = 3, className, disabled, testId, ariaLabel, inputRef, onDraftChange, onFocusField, onKeyDownExtra } = props;
    const [text, setText] = useSyncedText(value);
    const commit = () => {
        if (text !== (value ?? "")) onCommit(text);
    };
    return (
        <textarea
            ref={inputRef ? (el) => void (inputRef.current = el) : undefined}
            onSelect={(e) => reportSelection(e, props)}
            onFocus={onFocusField}
            className={className}
            value={text}
            rows={rows}
            placeholder={placeholder}
            disabled={disabled}
            onChange={(e) => {
                setText(e.target.value);
                onDraftChange?.(e.target.value, e.target.selectionStart ?? e.target.value.length, e.target.selectionEnd ?? e.target.value.length);
            }}
            onBlur={commit}
            onKeyDown={(e) => {
                if (onKeyDownExtra?.(e)) return;
                if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                    e.preventDefault();
                    commit();
                } else if (e.key === "Escape") {
                    setText(value ?? "");
                    onDraftChange?.(value ?? "", 0, 0);
                }
            }}
            data-testid={testId}
            aria-label={ariaLabel}
            spellCheck={false}
        />
    );
}

interface ColorInputProps extends DraftHooks {
    value: string | null;
    onCommit: (text: string) => void;
    placeholder?: string;
    suggestions?: readonly string[];
    testId?: string;
    ariaLabel?: string;
}

/** 色の欄（色の選択と文字の入力。変数パスや url() も書けるように文字の欄を残す） */
export function ColorInput({ value, onCommit, placeholder, suggestions, testId, ariaLabel, ...hooks }: ColorInputProps) {
    const hex = colorToHex(value);
    const ref = useRef<HTMLInputElement>(null);
    // 最新の値と書き込み関数（ネイティブのイベントから参照する）
    const latest = useRef({ value, onCommit });
    latest.current = { value, onCommit };
    // 色の選択は選んでいる間に何度も input が来るので、選び終えたとき（ネイティブの change）に1回だけ書く
    useEffect(() => {
        const el = ref.current;
        if (!el) return;
        const onChange = () => latest.current.onCommit(applyPickedColor(latest.current.value, el.value));
        el.addEventListener("change", onChange);
        return () => el.removeEventListener("change", onChange);
    }, []);
    // 外から値が変わったら色の選択の表示を合わせる
    useEffect(() => {
        if (ref.current) ref.current.value = hex ?? "#000000";
    }, [hex]);
    return (
        <span className="color-input">
            <input
                ref={ref}
                type="color"
                defaultValue={hex ?? "#000000"}
                className={hex ? undefined : "color-unknown"}
                aria-label={ariaLabel ? `${ariaLabel}（色の選択）` : "色の選択"}
                title="色を選ぶ"
            />
            <CommitInput value={value} onCommit={onCommit} placeholder={placeholder} suggestions={suggestions} testId={testId} ariaLabel={ariaLabel} {...hooks} />
        </span>
    );
}

/** 値の中の位置（range）を前後の文字と一緒に示す（段階4b） */
export function RangeMark({ value, range }: { value: string; range: readonly [number, number] }) {
    const p = splitRange(value, range);
    if (!p) return null;
    return (
        <code className="range-mark" data-testid="range-mark" title={`値の ${range[0] + 1} 文字目から`}>
            {p.cutBefore && "…"}
            {p.before}
            <mark>{p.mark}</mark>
            {p.after}
            {p.cutAfter && "…"}
        </code>
    );
}

/** 文中アイコンの分割の表示（文字とアイコンのキーを色分け） */
function IconLines({ lines }: { lines: NonNullable<FieldEvaluation["iconLines"]> }) {
    return (
        <div className="icon-lines" data-testid="field-eval-icons">
            {lines.map((l, i) => (
                <div key={i}>
                    {l.map((u, k) =>
                        u.type === "icon" ? (
                            <span key={k} className="icon-key" title="文中アイコンのキー">
                                {u.content}
                            </span>
                        ) : (
                            <span key={k} className="icon-text">
                                {u.content}
                            </span>
                        ),
                    )}
                </div>
            ))}
        </div>
    );
}

/** その場の評価の表示 */
export function EvaluationNote({ evaluation }: { evaluation: FieldEvaluation }) {
    const cls = evaluation.level === "error" ? "note-error" : evaluation.level === "unavailable" ? "note-unavailable" : "note-eval";
    return (
        <div className={cls} data-testid="field-eval" data-level={evaluation.level ?? "info"}>
            <span className="eval-arrow">⇒ </span>
            {evaluation.text}
            {evaluation.note && <span className="muted">（{evaluation.note}）</span>}
            {evaluation.iconLines && <IconLines lines={evaluation.iconLines} />}
        </div>
    );
}

/** 確認の結果1件の表示（値の中の位置があれば示す） */
export function IssueNote({ issue, value, draft }: { issue: EditorIssue; value?: string | null; draft?: boolean }) {
    const cls = issue.level === "error" ? "note-error" : issue.level === "warning" ? "note-warning" : "note-info";
    return (
        <div className={cls} data-testid="field-issue" data-level={issue.level} data-code={issue.code} data-draft={draft ? "1" : "0"}>
            {ISSUE_LEVEL_LABELS[issue.level]}
            {draft ? "（入力中）" : ""}: {issue.message}
            {issue.range && value != null && <RangeMark value={value} range={issue.range} />}
        </div>
    );
}

/**
 * 欄の下のメッセージ（確認の結果とその場の評価結果）。
 * draft が true のときの issues は入力途中の値を確かめた結果（確定すると文書全体の結果に替わる）。
 */
export function FieldNotes({ issues, assist, value, draft }: { issues?: readonly EditorIssue[]; assist?: FieldAssist | null; value?: string | null; draft?: boolean }) {
    if ((!issues || issues.length === 0) && !assist?.evaluation) return null;
    return (
        <div className="field-notes">
            {assist?.evaluation && <EvaluationNote evaluation={assist.evaluation} />}
            {issues?.map((i, k) => <IssueNote key={k} issue={i} value={value} draft={draft} />)}
        </div>
    );
}

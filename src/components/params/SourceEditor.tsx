"use client";
// ============================================================
// 選択中の要素のソース（XML）の表示と編集（spec.md §4「ソースを直接編集」）。
// 「適用」で要素を置き換える（doc.replaceSource。ID は引き継ぐので選択は外れない）。
// 解析できなければエラーを出し、文書は変えない。ルートは編集できない。
// ============================================================
import { useState } from "react";
import type { SvgDocument } from "@/src/model";

export interface SourceEditorProps {
    doc: SvgDocument;
    elementId: string;
    /** 文書の版（変わったら表示し直す） */
    docVersion: number;
}

export default function SourceEditor({ doc, elementId, docVersion }: SourceEditorProps) {
    const isRoot = elementId === doc.rootId;
    const r = doc.getSource(elementId);
    const source = r.ok ? r.source : "";
    const [text, setText] = useState(source);
    const [edited, setEdited] = useState(false);
    const [error, setError] = useState<string | null>(null);

    // 別の要素を選んだ・文書が変わったら表示し直す（描画中に合わせ、古い内容が1フレーム見えないようにする）
    const key = `${elementId}:${docVersion}`;
    const [shownKey, setShownKey] = useState(key);
    if (key !== shownKey) {
        setShownKey(key);
        setText(source);
        setEdited(false);
        setError(null);
    }

    const apply = () => {
        const res = doc.replaceSource(elementId, text);
        if (!res.ok) {
            setError(res.message);
            return;
        }
        setError(null);
        setEdited(false);
    };

    return (
        <section className="panel-section" data-testid="source-editor">
            <h3>ソース（XML）</h3>
            {isRoot ? (
                <p className="muted small">ルート（svg）はソースで編集できません。子要素を選んでください。</p>
            ) : (
                <>
                    <textarea
                        className="code source-text"
                        value={text}
                        rows={Math.min(16, Math.max(4, text.split("\n").length + 1))}
                        onChange={(e) => {
                            setText(e.target.value);
                            setEdited(true);
                        }}
                        onKeyDown={(e) => {
                            if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                                e.preventDefault();
                                apply();
                            }
                        }}
                        spellCheck={false}
                        data-testid="source-text"
                        aria-label="要素のソース"
                    />
                    <div className="button-row">
                        <button type="button" onClick={apply} disabled={!edited} data-testid="source-apply">
                            適用（Ctrl+Enter）
                        </button>
                        <button
                            type="button"
                            disabled={!edited}
                            onClick={() => {
                                setText(source);
                                setEdited(false);
                                setError(null);
                            }}
                        >
                            元に戻す
                        </button>
                    </div>
                    {error && (
                        <div className="note-error" data-testid="source-error">
                            {error}
                        </div>
                    )}
                </>
            )}
        </section>
    );
}

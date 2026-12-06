"use client";
// ============================================================
// 「その他の属性」（spec.md §4・§6.3）: 定義表にない属性の追加・変更・削除。
// 効かない属性（表記ゆれなど）は印を付ける。
// ============================================================
import { useState } from "react";
import { isValidAttrName, type OtherAttr } from "@/src/editor";
import { CommitInput } from "./inputs";

export interface OtherAttrsProps {
    attrs: readonly OtherAttr[];
    /** 値を書く（null は削除） */
    onChange: (name: string, value: string | null) => void;
    /** 既に要素にある属性名（追加のときに上書きを知らせる） */
    existingNames: ReadonlySet<string>;
}

export default function OtherAttrs({ attrs, onChange, existingNames }: OtherAttrsProps) {
    const [name, setName] = useState("");
    const [value, setValue] = useState("");
    const [error, setError] = useState<string | null>(null);
    const add = () => {
        const n = name.trim();
        if (!isValidAttrName(n)) {
            setError("属性名として書けない名前です");
            return;
        }
        setError(null);
        onChange(n, value);
        setName("");
        setValue("");
    };
    return (
        <div className="other-attrs" data-testid="other-attrs">
            {attrs.length === 0 && <div className="muted small">定義表にない属性はありません。</div>}
            {attrs.map((a) => (
                <div key={a.name} className={`key-row other-${a.cls}`} data-attr={a.name}>
                    <code className="field-name" title={a.note ?? (a.cls === "standard" ? "標準SVGの属性" : "定義表にない属性")}>
                        {a.name}
                    </code>
                    {a.cls === "dead" && <span className="badge badge-dead">{a.note}</span>}
                    {a.cls === "unknown" && <span className="badge">未知</span>}
                    <CommitInput value={a.value} onCommit={(t) => onChange(a.name, t)} ariaLabel={a.name} testId={`other-${a.name}`} />
                    <button type="button" className="mini" onClick={() => onChange(a.name, null)} aria-label={`${a.name} を削除`}>
                        ×
                    </button>
                </div>
            ))}
            <div className="key-row">
                <input type="text" placeholder="属性名" value={name} onChange={(e) => setName(e.target.value)} aria-label="追加する属性名" data-testid="other-new-name" />
                <input
                    type="text"
                    placeholder="値"
                    value={value}
                    onChange={(e) => setValue(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && add()}
                    aria-label="追加する属性の値"
                    data-testid="other-new-value"
                />
                <button type="button" className="mini" disabled={name.trim() === ""} onClick={add} data-testid="other-add">
                    {existingNames.has(name.trim()) ? "上書き" : "追加"}
                </button>
            </div>
            {error && <div className="note-error">{error}</div>}
        </div>
    );
}

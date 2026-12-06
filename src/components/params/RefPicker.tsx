"use client";
// ============================================================
// 参照の選択（段階6。docs/design/06-finishing.md §3）。入力欄の下に、文書の中の参照先を選べる部品を出す。
// - lcd-funcCall: 関数名、mulShadow の fill・色の欄: グラデーション（url(#id)）、lcd-numKey: プリセットのキー → 選ぶと値を置き換える
// - shadowId: 乗算影の名前 → 押すたびにカンマ区切りの一覧に足す・外す（複数指定）
// 選択肢は editor/refOptions.refOptionsFor が作る（React に依存しない）。
// ============================================================
import { refOptionsFor, splitIdList, toggleInIdList } from "@/src/editor";
import type { AttrDef } from "@/src/schema";
import { useEditorState } from "@/src/editor/react";
import { getPresetKeys } from "@/src/engineAdapter";

export interface RefPickerProps {
    def: AttrDef;
    value: string | null;
    onChange: (value: string | null) => void;
}

export default function RefPicker({ def, value, onChange }: RefPickerProps) {
    const { doc } = useEditorState();
    const ro = refOptionsFor(doc, def, getPresetKeys()?.numIconPresetKeys ?? null);
    if (!ro) return null;
    if (ro.options.length === 0) {
        return (
            <div className="ref-picker muted small" data-testid={`ref-picker-${def.name}`}>
                {ro.emptyMessage}
            </div>
        );
    }
    if (ro.mode === "multi") {
        const list = splitIdList(value);
        return (
            <div className="ref-picker" data-testid={`ref-picker-${def.name}`}>
                <span className="muted small">文書の中の名前:</span>
                {ro.options.map((o) => (
                    <button
                        key={o.value}
                        type="button"
                        className={`chip${list.includes(o.value) ? " on" : ""}`}
                        aria-pressed={list.includes(o.value)}
                        onClick={() => onChange(toggleInIdList(value, o.value))}
                        title={list.includes(o.value) ? "一覧から外す" : "一覧に足す（カンマ区切り）"}
                        data-testid={`ref-option-${o.value}`}
                    >
                        {o.label}
                    </button>
                ))}
            </div>
        );
    }
    const known = ro.options.some((o) => o.value === value);
    return (
        <div className="ref-picker" data-testid={`ref-picker-${def.name}`}>
            <select
                value={known ? value ?? "" : ""}
                onChange={(e) => e.target.value !== "" && onChange(e.target.value)}
                aria-label={`${def.label} を文書の中から選ぶ`}
                data-testid={`ref-select-${def.name}`}
            >
                <option value="">{def.ref === "numPreset" ? "プリセットから選ぶ…" : def.ref === "funcName" ? "関数を選ぶ…" : "グラデーションを選ぶ…"}</option>
                {ro.options.map((o) => (
                    <option key={o.value} value={o.value}>
                        {o.label}
                        {o.note ? `（${o.note}）` : ""}
                    </option>
                ))}
            </select>
        </div>
    );
}

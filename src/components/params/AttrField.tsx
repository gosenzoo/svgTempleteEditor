"use client";
// ============================================================
// 属性1つの入力欄（spec.md §6.3）。定義表の型（AttrDef.type）に合わせて入力の部品を選ぶ。
// - 初期値のままの属性は薄く表示し、空にすると属性を削除する
// - 真偽は初期値に合わせて "true" / "false" / 削除を書く（attrValue.booleanAttrValue）
// - 必須・効かない・エディタ専用の印、値の書式（6分類）、説明のヒント
// - 差し込み口: issues（確認の結果）、assist（変数の候補・その場の評価結果）
// data-style / genfunc-params（type.kind === "json"）は JsonAttrEditor に任せる。
// 段階6: 参照の欄（関数名・乗算影・グラデーション・プリセット）は RefPicker で文書の中から選べる。
// 段階7: 説明（?）の中に、マニュアルのこの種類の節へのリンク（manualHref）を出す。
// 段階4b: 入力途中の値の確認（validateAttr）・その場の評価・変数の候補（CandidatePicker）を useFieldAssist で繋いだ。
//   確定前は入力途中の値を確かめた結果、確定後は文書全体の確認の結果（issues）を欄の下に出す。
// ============================================================
import { useState, type ReactNode } from "react";
import { VALUE_FORMAT_INFO } from "@/src/schema";
import {
    booleanAttrValue,
    isChecked,
    placeholderOf,
    textInputToAttr,
    type EditorIssue,
    type FieldAssist,
    type FieldAssistProvider,
    type FieldState,
} from "@/src/editor";
import CandidatePicker from "./CandidatePicker";
import RefPicker from "./RefPicker";
import { ColorInput, CommitInput, CommitTextarea, FieldNotes } from "./inputs";
import { useFieldAssist } from "./useFieldAssist";

export interface AttrFieldProps {
    field: FieldState;
    /** 値を書く（null は属性の削除） */
    onChange: (value: string | null) => void;
    /** この欄への確認の結果（次の段階で src/validate の結果が入る） */
    issues?: readonly EditorIssue[];
    /** 変数の候補・その場の評価結果（固定の結果を渡すとき。普通は assistProvider を渡す） */
    assist?: FieldAssist | null;
    /** 要素の ID（段階4b。assistProvider に問い合わせるとき） */
    elementId?: string;
    /** 入力欄の補助（段階4b。入力途中の値でも問い合わせる） */
    assistProvider?: FieldAssistProvider | null;
    /** 型ごとの入力の代わりに出す部品（JSON 属性など） */
    children?: ReactNode;
    /** 警告の一覧から移動してきたとき強調する */
    highlighted?: boolean;
    /** 文書全体の確認の結果が古い（段階6。確定直後。欄はその値を確かめた結果を出す） */
    stale?: boolean;
    /** 説明（?）の中に出す、マニュアルのこの種類の節へのリンク（段階7） */
    manualHref?: string;
}

/** 属性の入力欄 */
export default function AttrField({ field, onChange, issues, assist: fixedAssist, elementId, assistProvider, children, highlighted, stale, manualHref }: AttrFieldProps) {
    const { def, value } = field;
    const [showHelp, setShowHelp] = useState(false);
    const format = VALUE_FORMAT_INFO[def.format];
    const commitText = (text: string) => onChange(textInputToAttr(def, text));
    // 入力欄の補助（入力途中の値の確認・その場の評価・変数の候補）
    const fa = useFieldAssist({
        elementId: elementId ?? "",
        attr: def.name,
        def,
        value,
        provider: elementId && !fixedAssist ? assistProvider : null,
        onCommitText: commitText,
        label: def.name,
        stale: !!stale && !children,
    });
    const assist = fixedAssist ?? fa.assist;
    // 確定前は入力途中の値を確かめた結果、確定後は文書全体の結果
    // 段階6: 確定直後（文書全体の確認の結果が古い間）は、確定した値を確かめた結果を出す（前の結果を残さない）
    const shownIssues = (fa.isDraft || (stale && !children)) && assist?.issues ? assist.issues : issues;
    const classes = [
        "field",
        field.isDefault ? "is-default" : undefined,
        field.dead ? "is-dead" : undefined,
        field.missingRequired ? "is-missing" : undefined,
        highlighted ? "is-highlighted" : undefined,
        // 情報（info）は枠の色に使わない（控えめに表示する）
        shownIssues?.some((i) => i.level === "error") ? "has-error" : shownIssues?.some((i) => i.level === "warning") ? "has-warning" : undefined,
    ]
        .filter(Boolean)
        .join(" ");

    const placeholder = placeholderOf(def);
    const hooks = fa.hooks;
    const suggestions = assist?.suggestions ?? (def.type.kind === "string" ? def.type.suggestions : undefined);

    // 型ごとの入力の部品
    let input: ReactNode;
    if (children) {
        input = children;
    } else if (field.managed) {
        input = <code className="managed-value">{value ?? "（なし）"}</code>;
    } else {
        switch (def.type.kind) {
            case "boolean":
                input = (
                    <label className="check">
                        <input
                            type="checkbox"
                            checked={isChecked(field)}
                            onChange={(e) => onChange(booleanAttrValue(e.target.checked, def))}
                            data-testid={`input-${def.name}`}
                            aria-label={def.label}
                        />
                        {value !== null && value !== "true" && value !== "false" && <span className="note-warning">（値 “{value}” は偽として扱われる）</span>}
                    </label>
                );
                break;
            case "enum": {
                const opts = def.type.options;
                const known = value === null || opts.some((o) => o.value === value);
                input = (
                    <select
                        value={value ?? ""}
                        onChange={(e) => onChange(e.target.value === "" ? null : e.target.value)}
                        data-testid={`input-${def.name}`}
                        aria-label={def.label}
                    >
                        <option value="">{def.default !== null ? `（未設定: ${def.default}）` : "（未設定）"}</option>
                        {opts.map((o) => (
                            <option key={o.value} value={o.value} title={o.description}>
                                {o.value}（{o.label}）
                            </option>
                        ))}
                        {!known && <option value={value!}>{value}（選択肢にない値）</option>}
                    </select>
                );
                break;
            }
            case "color":
                input = (
                    <ColorInput
                        value={value}
                        onCommit={commitText}
                        placeholder={placeholder}
                        suggestions={suggestions}
                        testId={`input-${def.name}`}
                        ariaLabel={def.label}
                        {...hooks}
                    />
                );
                break;
            case "text":
                input = def.type.multiline ? (
                    <CommitTextarea value={value} onCommit={commitText} placeholder={placeholder} testId={`input-${def.name}`} ariaLabel={def.label} {...hooks} />
                ) : (
                    <CommitInput value={value} onCommit={commitText} placeholder={placeholder} suggestions={suggestions} testId={`input-${def.name}`} ariaLabel={def.label} {...hooks} />
                );
                break;
            case "svg":
                // path の d・points などの長い値は複数行で
                input =
                    def.type.syntax === "path" || def.type.syntax === "points" || (def.type.syntax === "href" && (value?.length ?? 0) > 200) ? (
                        <CommitTextarea value={value} onCommit={commitText} placeholder={placeholder} rows={2} testId={`input-${def.name}`} ariaLabel={def.label} {...hooks} />
                    ) : (
                        <CommitInput value={value} onCommit={commitText} placeholder={placeholder} suggestions={suggestions} testId={`input-${def.name}`} ariaLabel={def.label} {...hooks} />
                    );
                break;
            default:
                input = (
                    <CommitInput
                        value={value}
                        onCommit={commitText}
                        placeholder={placeholder}
                        suggestions={suggestions}
                        numeric={def.type.kind === "number"}
                        testId={`input-${def.name}`}
                        ariaLabel={def.label}
                        {...hooks}
                    />
                );
        }
    }

    return (
        <div className={classes} data-attr={def.name} data-testid={`field-${def.name}`}>
            <div className="field-head">
                <span className="field-label" title={def.description}>
                    {def.label}
                </span>
                <code className="field-name">{def.name}</code>
                {field.required && <span className="badge badge-required">必須</span>}
                {field.dead && <span className="badge badge-dead" title={def.caution}>効かない</span>}
                {field.editorOnly && <span className="badge badge-editor">エディタ専用</span>}
                <span className="badge badge-format" title={`${format.description}\n書ける: ${format.syntax}\n書けない: ${format.notAllowed}`}>
                    {format.label}
                </span>
                <span className="field-tools">
                    {fa.source && !field.managed && !children && (
                        <button
                            type="button"
                            className={`mini${fa.pickerOpen ? " active" : ""}`}
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => fa.setPickerOpen((v) => !v)}
                            title="変数リストから選んで入れる（Ctrl+Space）"
                            data-testid={`candidates-${def.name}`}
                        >
                            変数
                        </button>
                    )}
                    <button type="button" className="mini" onClick={() => setShowHelp((v) => !v)} aria-label={`${def.label} の説明`} title="説明">
                        ?
                    </button>
                    {value !== null && !field.managed && (
                        <button type="button" className="mini" onClick={() => onChange(null)} aria-label={`${def.name} を削除`} title="属性を削除（初期値に戻す）">
                            ×
                        </button>
                    )}
                </span>
            </div>
            <div className="field-input">{input}</div>
            {/* 段階6: 文書の中の参照先（関数・乗算影・グラデーション・プリセット）から選ぶ */}
            {!children && !field.managed && <RefPicker def={def} value={value} onChange={onChange} />}
            {fa.pickerOpen && fa.source && (
                <CandidatePicker source={fa.source} query={fa.query} onPick={(c) => fa.insert(c.insertText)} onClose={() => fa.setPickerOpen(false)} />
            )}
            {showHelp && (
                <div className="field-help">
                    <p>{def.description}</p>
                    {def.caution && <p className="note-warning">注意: {def.caution}</p>}
                    {def.conditionNote && <p>条件: {def.conditionNote}</p>}
                    {def.defaultNote && <p>初期値: {def.defaultNote}</p>}
                    {def.args && <p>$引数: {def.args === "allowed" ? "使える" : def.args === "notAllowed" ? "使えない" : "arrange・slot の中でだけ使える"}</p>}
                    <p className="muted">
                        値の書式: {format.label}（{format.syntax}）
                    </p>
                    {/* 段階7: マニュアルのこの種類の節（属性の表）を別のタブで開く */}
                    {manualHref && (
                        <p>
                            <a href={manualHref} target="_blank" rel="noopener" data-testid={`manual-link-${def.name}`}>
                                マニュアルで見る（この種類の属性の表）
                            </a>
                        </p>
                    )}
                </div>
            )}
            {field.missingRequired && <div className="note-error">必須の属性です</div>}
            <FieldNotes issues={shownIssues} assist={assist} value={fa.text} draft={fa.isDraft && !!assist?.issues} />
        </div>
    );
}

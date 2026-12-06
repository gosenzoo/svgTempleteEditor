"use client";
// ============================================================
// JSON を値に持つ属性（data-style / genfunc-params）の入力欄（spec.md §6.3）。
// 「キーごとの入力欄」と「JSON の直接編集」を切り替えられる。
// - data-style: 特別扱いの4キー・よく使う CSS（getStyleKeyDefs）＋ 任意の CSS の追加
// - genfunc-params: genfunc（rail / platform / train）の引数（getGenfuncDef）。merge が replace の入れ子はまとめて書き出す
// 壊れた JSON のときは JSON の直接編集だけを出す（02b §10）。
// 段階4b: 確認の結果のうち JSON の中のキーを指すもの（Issue.key）を、そのキーの欄の下に出す
//   （キーの欄が無いもの・JSON の直接編集のときは上にまとめて出す）。genfunc-params のキーの欄は
//   その場の評価（"#{変数}" の値）と変数の候補（useFieldAssist）を使う。
// ============================================================
import { useState } from "react";
import { getGenfuncDef, getStyleKeyDefs, type JsonKeyDef } from "@/src/schema";
import { formatJsonAttr, parseJsonAttr, type JsonObject } from "@/src/model";
import {
    describeJsonType,
    extraKeys,
    formatJsonForEditing,
    formatJsonInput,
    isJsonTextType,
    isPlainObject,
    parseJsonInput,
    updateNestedObject,
    type EditorIssue,
    type FieldAssistProvider,
} from "@/src/editor";
import CandidatePicker from "./CandidatePicker";
import { ColorInput, CommitInput, CommitTextarea, EvaluationNote, IssueNote } from "./inputs";
import { useFieldAssist } from "./useFieldAssist";

export interface JsonAttrEditorProps {
    elementId: string;
    /** "data-style" か "genfunc-params" */
    attr: string;
    schema: "dataStyle" | "genfuncParams";
    /** 今の属性値 */
    value: string | null;
    /** genfunc の値（genfunc-params のとき） */
    genfunc?: string | null;
    /** 属性値をまるごと書く（null は削除） */
    onWrite: (value: string | null) => void;
    /** 1キーを書く（undefined はキーの削除）。他のキーの順序を保つ */
    onWriteKey: (key: string, value: unknown) => void;
    assist?: FieldAssistProvider | null;
    /** この属性の確認の結果のうち、JSON の中のキーを指すもの（段階4b） */
    keyIssues?: readonly EditorIssue[];
}

/** キーの指摘を「キーの欄に出せるもの」と「上にまとめて出すもの」に分けるための、欄のあるキーの一覧 */
function renderedKeyPaths(defs: readonly JsonKeyDef[], obj: JsonObject, base = ""): Set<string> {
    const set = new Set<string>();
    for (const d of defs) {
        const p = base ? `${base}.${d.key}` : d.key;
        if (d.status === "dead" && obj[d.key] === undefined) continue;
        set.add(p);
        if (d.type.kind === "object" && d.type.keys.length > 0) {
            const child = isPlainObject(obj[d.key]) ? (obj[d.key] as JsonObject) : {};
            for (const c of Array.from(renderedKeyPaths(d.type.keys, child, p))) set.add(c);
        }
    }
    if (!base) for (const k of extraKeys(obj, defs)) set.add(k);
    return set;
}

export default function JsonAttrEditor({ elementId, attr, schema, value, genfunc, onWrite, onWriteKey, assist, keyIssues = [] }: JsonAttrEditorProps) {
    const [mode, setMode] = useState<"keys" | "json">("keys");
    const parsed = parseJsonAttr(value);
    const defs: readonly JsonKeyDef[] | null =
        schema === "dataStyle" ? getStyleKeyDefs() : genfunc ? getGenfuncDef(genfunc)?.params ?? null : null;
    const effectiveMode = parsed.ok ? mode : "json";
    // キーの欄に出せない指摘（JSON の直接編集のとき・欄の無いキー）は上にまとめる
    const rendered = effectiveMode === "keys" && defs && parsed.ok ? renderedKeyPaths(defs, parsed.value) : new Set<string>();
    const topIssues = keyIssues.filter((i) => !i.key || !rendered.has(i.key));

    return (
        <div className="json-editor" data-testid={`json-${attr}`}>
            <div className="seg-buttons" role="group" aria-label="編集の方法">
                <button type="button" className={effectiveMode === "keys" ? "active" : undefined} disabled={!parsed.ok} onClick={() => setMode("keys")}>
                    キーごと
                </button>
                <button type="button" className={effectiveMode === "json" ? "active" : undefined} onClick={() => setMode("json")}>
                    JSON
                </button>
            </div>
            {!parsed.ok && <div className="note-error">JSON として読めません: {parsed.message}（JSON を直してください）</div>}
            {topIssues.map((i, k) => (
                <IssueNote key={k} issue={{ ...i, message: i.key ? `${i.key}: ${i.message}` : i.message }} />
            ))}
            {effectiveMode === "json" ? (
                <JsonTextEditor value={value} onWrite={onWrite} />
            ) : defs === null ? (
                <div className="muted">
                    {schema === "genfuncParams" ? "genfunc（生成関数）を選ぶと引数の欄が出ます。" : ""}
                    {genfunc && !getGenfuncDef(genfunc) && <div className="note-warning">知らない genfunc: {genfunc}</div>}
                    <JsonTextEditor value={value} onWrite={onWrite} />
                </div>
            ) : (
                parsed.ok && (
                    <KeyFields
                        prefix={attr}
                        elementId={elementId}
                        defs={defs}
                        obj={parsed.value}
                        onWriteKey={onWriteKey}
                        allowExtra
                        extraLabel={schema === "dataStyle" ? "任意の CSS" : "定義にない引数"}
                        assist={assist}
                        attr={attr}
                        keyIssues={keyIssues}
                    />
                )
            )}
        </div>
    );
}

/** JSON の直接編集（「適用」で書き込む） */
function JsonTextEditor({ value, onWrite }: { value: string | null; onWrite: (value: string | null) => void }) {
    const parsed = parseJsonAttr(value);
    const shown = parsed.ok ? formatJsonForEditing(parsed.value) : value ?? "";
    const [error, setError] = useState<string | null>(null);
    return (
        <div>
            <CommitTextarea
                value={shown}
                rows={6}
                className="code"
                testId="json-text"
                ariaLabel="JSON"
                onCommit={(text) => {
                    const r = parseJsonAttr(text);
                    if (!r.ok) {
                        setError(r.message);
                        return;
                    }
                    setError(null);
                    // テンプレートの書き方（1段目は {"k": v, ...}）に揃えて書く。空なら属性ごと消す
                    onWrite(formatJsonAttr(r.value));
                }}
            />
            <div className="muted small">欄を離れるか Ctrl+Enter で書き込みます。空の {"{}"} にすると属性を削除します。</div>
            {error && <div className="note-error">JSON として読めません: {error}</div>}
        </div>
    );
}

interface KeyFieldsProps {
    prefix: string;
    elementId: string;
    defs: readonly JsonKeyDef[];
    obj: JsonObject;
    onWriteKey: (key: string, value: unknown) => void;
    allowExtra?: boolean;
    extraLabel?: string;
    assist?: FieldAssistProvider | null;
    /** 属性名（段階4b。キーの指摘の key は属性名を除いたパス） */
    attr: string;
    keyIssues: readonly EditorIssue[];
}

/** キーごとの入力欄（入れ子のオブジェクトは再帰） */
function KeyFields({ prefix, elementId, defs, obj, onWriteKey, allowExtra, extraLabel, assist, attr, keyIssues }: KeyFieldsProps) {
    const extras = extraKeys(obj, defs);
    const [newKey, setNewKey] = useState("");
    const [newValue, setNewValue] = useState("");
    return (
        <div className="key-fields">
            {defs.map((d) => {
                // 効かない引数は書かれているときだけ出す
                if (d.status === "dead" && obj[d.key] === undefined) return null;
                return (
                    <KeyField
                        key={d.key}
                        prefix={prefix}
                        elementId={elementId}
                        def={d}
                        value={obj[d.key]}
                        onWrite={(v) => onWriteKey(d.key, v)}
                        assist={assist}
                        attr={attr}
                        keyIssues={keyIssues}
                    />
                );
            })}
            {allowExtra && (
                <div className="extra-keys">
                    <div className="sub-head">{extraLabel}</div>
                    {extras.map((k) => (
                        <div key={k} className="key-row">
                            <code className="field-name">{k}</code>
                            <CommitInput
                                value={formatJsonInput({ kind: "union", options: [] }, obj[k])}
                                onCommit={(t) => {
                                    const r = parseJsonInput({ kind: "union", options: [] }, t);
                                    if (r.ok) onWriteKey(k, r.value);
                                }}
                                ariaLabel={k}
                            />
                            <button type="button" className="mini" onClick={() => onWriteKey(k, undefined)} aria-label={`${k} を削除`}>
                                ×
                            </button>
                            {keyIssues
                                .filter((i) => i.key === k)
                                .map((i, n) => (
                                    <IssueNote key={n} issue={i} />
                                ))}
                        </div>
                    ))}
                    <div className="key-row">
                        <input type="text" placeholder="キー（例: fontSize）" value={newKey} onChange={(e) => setNewKey(e.target.value)} aria-label="追加するキー" />
                        <input type="text" placeholder="値" value={newValue} onChange={(e) => setNewValue(e.target.value)} aria-label="追加する値" />
                        <button
                            type="button"
                            className="mini"
                            disabled={newKey.trim() === "" || newValue.trim() === ""}
                            onClick={() => {
                                const r = parseJsonInput({ kind: "union", options: [] }, newValue);
                                if (!r.ok) return;
                                onWriteKey(newKey.trim(), r.value);
                                setNewKey("");
                                setNewValue("");
                            }}
                        >
                            追加
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
}

interface KeyFieldProps {
    prefix: string;
    elementId: string;
    def: JsonKeyDef;
    value: unknown;
    onWrite: (value: unknown) => void;
    assist?: FieldAssistProvider | null;
    attr: string;
    keyIssues: readonly EditorIssue[];
}

/** JSON のキー1つの欄 */
function KeyField({ prefix, elementId, def, value, onWrite, assist, attr, keyIssues }: KeyFieldProps) {
    const [error, setError] = useState<string | null>(null);
    const t = def.type;
    const path = `${prefix}.${def.key}`;
    // 確認の結果の key は属性名を除いたパス（"colors.topFill"）
    const relKey = path.slice(attr.length + 1);
    const myIssues = keyIssues.filter((i) => i.key === relKey);
    const placeholder = def.default !== undefined ? `初期値: ${JSON.stringify(def.default)}` : def.defaultNote ? `初期値: ${def.defaultNote}` : "";
    const commit = (text: string) => {
        const r = parseJsonInput(t, text);
        if (!r.ok) {
            setError(r.message);
            return;
        }
        setError(null);
        onWrite(r.value);
    };
    // 入力欄の補助（genfunc-params のキーは "#{変数}" の評価と候補。段階4b）
    const shownValue = value === undefined ? null : typeof value === "string" ? value : JSON.stringify(value);
    const fa = useFieldAssist({ elementId, attr: path, value: shownValue, provider: assist, onCommitText: commit, label: path });
    const help = fa.assist;

    // 入れ子のオブジェクト（キーの定義があるもの）
    if (t.kind === "object" && t.keys.length > 0) {
        const obj = isPlainObject(value) ? value : {};
        return (
            <fieldset className={`key-field nested${value === undefined ? " is-default" : ""}`} data-key={path}>
                <legend title={def.description}>
                    {def.label} <code className="field-name">{def.key}</code>
                    {t.merge === "replace" && <span className="badge" title="1キーだけ書くと残りが未定義になるので、全キーをまとめて書き出す">まとめて書く</span>}
                    {myIssues.map((i, n) => (
                        <IssueNote key={n} issue={i} />
                    ))}
                    {value !== undefined && (
                        <button type="button" className="mini" onClick={() => onWrite(undefined)} aria-label={`${def.key} を削除`}>
                            ×
                        </button>
                    )}
                </legend>
                {t.keys.map((k) => (
                    <KeyField
                        key={k.key}
                        prefix={path}
                        elementId={elementId}
                        def={k}
                        value={obj[k.key]}
                        onWrite={(v) => onWrite(updateNestedObject(def, value, k.key, v))}
                        assist={assist}
                        attr={attr}
                        keyIssues={keyIssues}
                    />
                ))}
            </fieldset>
        );
    }

    let input;
    if (t.kind === "boolean") {
        input = (
            <select
                value={value === true ? "true" : value === false ? "false" : value === undefined ? "" : "other"}
                onChange={(e) => onWrite(e.target.value === "" ? undefined : e.target.value === "true")}
                aria-label={def.label}
            >
                <option value="">{def.default !== undefined ? `（未設定: ${String(def.default)}）` : "（未設定）"}</option>
                <option value="true">true</option>
                <option value="false">false</option>
                {typeof value !== "boolean" && value !== undefined && <option value="other">{String(value)}</option>}
            </select>
        );
    } else if (t.kind === "enum") {
        const known = value === undefined || t.options.some((o) => o.value === value);
        input = (
            <select value={value === undefined ? "" : String(value)} onChange={(e) => onWrite(e.target.value === "" ? undefined : e.target.value)} aria-label={def.label}>
                <option value="">{def.default !== undefined ? `（未設定: ${String(def.default)}）` : "（未設定）"}</option>
                {t.options.map((o) => (
                    <option key={o.value} value={o.value}>
                        {o.value}（{o.label}）
                    </option>
                ))}
                {!known && <option value={String(value)}>{String(value)}（選択肢にない値）</option>}
            </select>
        );
    } else if (t.kind === "color") {
        input = (
            <ColorInput
                value={value === undefined ? null : formatJsonInput(t, value)}
                onCommit={commit}
                placeholder={placeholder}
                suggestions={help?.suggestions}
                ariaLabel={def.label}
                {...fa.hooks}
            />
        );
    } else if (isJsonTextType(t) && typeof value === "object" && value !== null && JSON.stringify(value).length > 40) {
        input = <CommitTextarea value={formatJsonInput(t, value)} onCommit={commit} rows={2} className="code" ariaLabel={def.label} />;
    } else {
        input = (
            <CommitInput
                value={value === undefined ? null : formatJsonInput(t, value)}
                onCommit={commit}
                placeholder={placeholder}
                suggestions={help?.suggestions}
                numeric={t.kind === "number"}
                ariaLabel={def.label}
                {...fa.hooks}
            />
        );
    }

    return (
        <div className={`key-field${value === undefined ? " is-default" : ""}${def.status === "dead" ? " is-dead" : ""}`} data-key={path}>
            <div className="field-head">
                <span className="field-label" title={def.description + (def.caution ? `\n注意: ${def.caution}` : "")}>
                    {def.label}
                </span>
                <code className="field-name">{def.key}</code>
                {def.role === "special" && <span className="badge">特別扱い</span>}
                {def.status === "dead" && <span className="badge badge-dead">効かない</span>}
                <span className="muted small">{describeJsonType(t)}</span>
                <span className="field-tools">
                    {fa.source && (
                        <button
                            type="button"
                            className={`mini${fa.pickerOpen ? " active" : ""}`}
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => fa.setPickerOpen((v) => !v)}
                            title={"変数リストから選んで \"#{変数}\" を入れる（Ctrl+Space）"}
                        >
                            変数
                        </button>
                    )}
                    {value !== undefined && (
                        <button type="button" className="mini" onClick={() => onWrite(undefined)} aria-label={`${def.key} を削除`}>
                            ×
                        </button>
                    )}
                </span>
            </div>
            <div className="field-input">{input}</div>
            {fa.pickerOpen && fa.source && (
                <CandidatePicker source={fa.source} query={fa.query} onPick={(c) => fa.insert(c.insertText)} onClose={() => fa.setPickerOpen(false)} />
            )}
            {error && <div className="note-error">{error}</div>}
            {help?.evaluation && <EvaluationNote evaluation={help.evaluation} />}
            {myIssues.map((i, n) => (
                <IssueNote key={n} issue={i} />
            ))}
        </div>
    );
}

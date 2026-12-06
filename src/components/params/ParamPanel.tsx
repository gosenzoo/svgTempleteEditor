"use client";
// ============================================================
// パラメータの入力欄（spec.md §6.3）。選択中の要素について、定義表（getAttrDefs）の全属性を分類ごとに出す。
// 定義表は必ず tagName・parentKind・ancestorKinds の文脈つきで引く（attrValue.getElementContext）。
// 種類ごとの追加の欄: 固定画像（ImageSection）、頂点の一覧（VertexEditor）、グラデーション（GradientEditor）。
// 最後に「その他の属性」とソース編集。
// 確認の結果（issues）と入力欄の補助（fieldAssist）はストアから受け取る（段階4b で src/validate に繋いだ）。
// 段階4b: 警告の一覧からの移動で、JSON のキーの欄・値の中の位置（range）まで選ぶ。
//   関数定義（funcDef）を選んだときは、関数の引数の試験値（FuncArgSamples）を出す。
// 段階5: 関数呼び出し（funcCall）を選んだときは FuncCallSection（この関数を開く・引数ごとの lcd-arg・コピーされる属性の説明）。
// 段階7: 種類の説明（?）と各欄の説明に、マニュアルのこの種類の節へのリンクを出す。
// ============================================================
import { useEffect, useMemo, useRef, useState } from "react";
import { getAttrDefs, getKindInfo, manualKindHref } from "@/src/schema";
import { geometry, getNaturalSize, isKeepRatio } from "@/src/model";
import {
    buildFieldState,
    getElementContext,
    groupFields,
    isFieldVisible,
    issuesForAttrOnly,
    issuesForElement,
    issuesForField,
    ISSUE_LEVEL_LABELS,
    KIND_ICONS,
    keepRatioAttrs,
    listOtherAttrs,
    type FieldState,
} from "@/src/editor";
import { useEditorState, useEditorStore } from "@/src/editor/react";
import AttrField from "./AttrField";
import FuncArgSamples from "../FuncArgSamples";
import FuncCallSection from "./FuncCallSection";
import GradientEditor from "./GradientEditor";
import ImageSection from "./ImageSection";
import JsonAttrEditor from "./JsonAttrEditor";
import OtherAttrs from "./OtherAttrs";
import SourceEditor from "./SourceEditor";
import VertexEditor from "./VertexEditor";

export default function ParamPanel() {
    const store = useEditorStore();
    const state = useEditorState();
    const { doc, docVersion, selection, issues, fieldAssist, focus } = state;
    const id = selection.length > 0 ? selection[selection.length - 1] : null;
    const panelRef = useRef<HTMLDivElement>(null);
    const [showKindInfo, setShowKindInfo] = useState(false);
    const [highlightAttr, setHighlightAttr] = useState<string | null>(null);

    // 警告の一覧などから「この属性へ移動」が来たら、その欄までスクロールして強調する
    useEffect(() => {
        if (!focus || focus.elementId !== id || !focus.attr) return;
        setHighlightAttr(focus.attr);
        const t = setTimeout(() => {
            const field = panelRef.current?.querySelector(`[data-attr="${CSS.escape(focus.attr!)}"]`);
            // JSON のキーの欄があればそこまで（段階4b）
            const keyEl = focus.key ? field?.querySelector(`[data-key="${CSS.escape(`${focus.attr}.${focus.key}`)}"]`) : null;
            const target = keyEl ?? field;
            target?.scrollIntoView({ block: "center" });
            // 値の中の位置があれば、入力欄のその範囲を選ぶ（段階4b）
            if (focus.range && target) {
                const input = target.querySelector<HTMLInputElement | HTMLTextAreaElement>("input[type=text], textarea");
                if (input) {
                    input.focus({ preventScroll: true });
                    input.setSelectionRange(focus.range[0], Math.max(focus.range[0], focus.range[1]));
                }
            }
        }, 0);
        return () => clearTimeout(t);
    }, [focus, id]);

    // 欄の状態（文書が変わるたびに作り直す）
    const model = useMemo(() => {
        if (!id) return null;
        const ec = getElementContext(doc, id);
        const el = doc.getElement(id);
        if (!ec || !el) return null;
        const read = (name: string) => (name === "href" ? doc.getAttribute(id, "href") ?? doc.getAttribute(id, "xlink:href") : doc.getAttribute(id, name));
        const defs = getAttrDefs(ec.kind, ec.ctx);
        const fields = defs.map((d) => buildFieldState(d, read)).filter(isFieldVisible);
        const shown = new Set(fields.map((f) => f.def.name));
        // 効かない属性で値の無いものも「その他」には出さない
        for (const d of defs) shown.add(d.name);
        if (shown.has("href")) shown.add("xlink:href");
        const attrs = doc.getAttributes(id);
        return {
            ec,
            el,
            // 関数呼び出しの欄（段階5）が使う、この位置での lcd-arg の定義
            lcdArgDef: defs.find((d) => d.name === "lcd-arg"),
            groups: groupFields(fields),
            others: listOtherAttrs(attrs, shown, ec.kind, ec.ctx),
            existing: new Set(attrs.map((a) => a.name)),
        };
        // docVersion は文書の中身が変わった合図
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [doc, docVersion, id]);

    if (!id || !model) {
        return (
            <div className="param-panel empty" data-testid="param-panel">
                <p className="muted">要素を選ぶと、ここに属性の入力欄が出ます。</p>
            </div>
        );
    }

    const { ec, el } = model;
    const info = getKindInfo(ec.kind);
    const notify = (level: "info" | "warning" | "error", message: string) => store.notify(level, message);
    const check = (r: { ok: boolean; message?: string }) => {
        if (!r.ok) notify("error", r.message ?? "書き込めません");
    };

    /** 属性を書く（href は xlink:href の既存の方、固定画像の幅・高さは縦横比を保つ） */
    const writeAttr = (f: FieldState, value: string | null) => {
        const name = f.def.name;
        if (name === "href") {
            if (value === null) {
                const n = doc.getAttribute(id, "href") !== null ? "href" : "xlink:href";
                check(doc.setAttribute(id, n, null));
            } else check(doc.setHref(id, value));
            return;
        }
        if (ec.kind === "image" && (name === "width" || name === "height") && value !== null && isKeepRatio(el)) {
            const nat = getNaturalSize(el);
            const w = geometry.parseNum(doc.getAttribute(id, "width"));
            const h = geometry.parseNum(doc.getAttribute(id, "height"));
            const ratio = nat ? nat.width / nat.height : w && h ? w / h : null;
            check(doc.setAttributes(id, keepRatioAttrs(name, value, ratio, (n) => geometry.fmt(n))));
            return;
        }
        check(doc.setAttribute(id, name, value));
    };

    const elementIssues = issuesForElement(issues, id);
    // 段階6: 文書全体の確認の結果が今の版より古い（確定直後の待ち時間）。欄はその値を確かめた結果を出す
    const stale = !!state.analysis && state.analysis.internal.version !== doc.version;
    const tag = el.localName;
    // 段階7: マニュアルのこの種類の節へのリンク（種類の説明と各欄の説明に出す）
    const manualHref = manualKindHref(ec.kind);

    return (
        // key で要素ごとに作り直す（入力欄の手元の状態が前の要素の値のまま一瞬残らないように）
        <div className="param-panel" ref={panelRef} data-testid="param-panel" data-element-id={id} key={id}>
            <div className="panel-head">
                <span className={`kind-icon kind-${ec.kind}`}>{KIND_ICONS[ec.kind]}</span>
                <strong>{info.label}</strong>
                <code className="muted">&lt;{el.tagName}&gt;</code>
                <button type="button" className="mini" onClick={() => setShowKindInfo((v) => !v)} title="種類の説明">
                    ?
                </button>
            </div>
            {selection.length > 1 && <div className="muted small">{selection.length} 個を選択中（入力欄は最後に選んだ要素）</div>}
            {showKindInfo && (
                <div className="field-help">
                    <p>{info.description}</p>
                    {info.notes.map((n, i) => (
                        <p key={i} className="note-warning">
                            {n}
                        </p>
                    ))}
                    {/* 段階7: マニュアルのこの種類の節を別のタブで開く */}
                    <p>
                        <a href={manualHref} target="_blank" rel="noopener" data-testid="manual-link-kind">
                            マニュアルで見る（{info.label} の節）
                        </a>
                    </p>
                </div>
            )}
            {elementIssues.map((i, k) => (
                <div key={k} className={i.level === "error" ? "note-error" : i.level === "warning" ? "note-warning" : "note-info"} data-testid="element-issue" data-level={i.level}>
                    {ISSUE_LEVEL_LABELS[i.level]}: {i.message}
                </div>
            ))}
            {ec.kind === "funcDef" && (
                <section className="panel-section" data-category="funcArgs">
                    <h3>関数の引数の試験値</h3>
                    <FuncArgSamples funcName={doc.getAttribute(id, "lcd-funcDef") ?? ""} />
                </section>
            )}

            {ec.kind === "funcCall" && <FuncCallSection doc={doc} elementId={id} lcdArgDef={model.lcdArgDef} assistProvider={fieldAssist} />}

            {model.groups.map((g) => (
                <section key={g.category} className="panel-section" data-category={g.category}>
                    <h3>{g.label}</h3>
                    {g.fields.map((f) => {
                        if (f.def.type.kind === "json") {
                            const jsonSchema = f.def.type.schema;
                            // JSON の中のキーの指摘はキーの欄へ、属性全体の指摘は欄の下へ（段階4b）
                            const attrIssues = issuesForAttrOnly(issues, id, f.def.name);
                            const keyIssues = issuesForField(issues, id, f.def.name).filter((i) => i.key !== undefined);
                            return (
                                <AttrField
                                    key={f.def.name}
                                    field={f}
                                    onChange={(v) => writeAttr(f, v)}
                                    issues={attrIssues}
                                    elementId={id}
                                    assistProvider={fieldAssist}
                                    highlighted={highlightAttr === f.def.name}
                                    manualHref={manualHref}
                                >
                                    <JsonAttrEditor
                                        elementId={id}
                                        attr={f.def.name}
                                        schema={jsonSchema}
                                        value={f.value}
                                        genfunc={doc.getAttribute(id, "genfunc")}
                                        onWrite={(v) => writeAttr(f, v)}
                                        onWriteKey={(key, v) => check(doc.setJsonKey(id, f.def.name, key, v))}
                                        assist={fieldAssist}
                                        keyIssues={keyIssues}
                                    />
                                </AttrField>
                            );
                        }
                        return (
                            <AttrField
                                key={f.def.name}
                                field={f}
                                onChange={(v) => writeAttr(f, v)}
                                issues={issuesForField(issues, id, f.def.name)}
                                elementId={id}
                                assistProvider={fieldAssist}
                                highlighted={highlightAttr === f.def.name}
                                stale={stale}
                                manualHref={manualHref}
                            />
                        );
                    })}
                </section>
            ))}

            {(ec.kind === "image" || (ec.kind === "underlay" && tag === "image")) && <ImageSection doc={doc} elementId={id} notify={notify} />}
            {(tag === "polygon" || tag === "polyline" || tag === "path") && <VertexEditor doc={doc} elementId={id} tagName={tag} />}
            {(tag === "linearGradient" || tag === "radialGradient") && <GradientEditor doc={doc} elementId={id} onSelect={(sid) => store.focusOn(sid)} />}

            <section className="panel-section" data-category="other">
                <h3>その他の属性</h3>
                <OtherAttrs attrs={model.others} existingNames={model.existing} onChange={(name, value) => check(doc.setAttribute(id, name, value))} />
            </section>

            <SourceEditor doc={doc} elementId={id} docVersion={docVersion} />
        </div>
    );
}

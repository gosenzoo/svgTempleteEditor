"use client";
// ============================================================
// 関数呼び出し（<rect lcd-funcCall>）の入力欄の追加部分（段階5。spec.md §7、docs/design/05-functions.md §6）。
// - 呼ぶ関数（lcd-funcCall の欄は定義表の欄にあり、RefPicker で関数名を選べる）と「この関数を開く」
// - 関数が必要とする $引数 ごとの欄: この呼び出しの lcd-arg（名前:パス）で渡す・外側から受け取る・どこからも渡らない
//   （lcd-arg は1つの要素に1組だけ。2つ目以降は外側の arrange の子の lcd-arg で渡す）
// - 呼び出し側の属性が、展開された中身の一番上の要素すべてにコピーされることの説明（spec.md §7）
// - 倍率（呼び出しの width/height ÷ funcArea の width/height）
// ============================================================
import { useMemo, useState } from "react";
import {
    callArgRows,
    copiedCallAttrs,
    formatLcdArg,
    funcCallScale,
    listFuncArgInfo,
    readRectBox,
    resolveCallTarget,
    type CandidateSource,
    type FieldAssistProvider,
} from "@/src/editor";
import { useEditorState, useEditorStore } from "@/src/editor/react";
import { findFuncDef, funcArgs, geometry, type SvgDocument } from "@/src/model";
import type { AttrDef } from "@/src/schema";
import CandidatePicker from "./CandidatePicker";
import { CommitInput } from "./inputs";

export interface FuncCallSectionProps {
    doc: SvgDocument;
    elementId: string;
    /** この位置での lcd-arg の定義（効かない場所なら status が dead） */
    lcdArgDef: AttrDef | undefined;
    assistProvider: FieldAssistProvider | null;
}

export default function FuncCallSection({ doc, elementId, lcdArgDef, assistProvider }: FuncCallSectionProps) {
    const store = useEditorStore();
    const { analysis } = useEditorState();
    const [picker, setPicker] = useState<string | null>(null);
    const el = doc.getElement(elementId);
    const name = doc.getAttribute(elementId, "lcd-funcCall") ?? "";
    const lcdArg = doc.getAttribute(elementId, "lcd-arg");
    const def = name ? findFuncDef(doc, name) : null;
    // 関数が呼び出し側から受け取る $引数（確認の解析結果があれば中で呼ぶ関数の分も含む）
    const required = useMemo(() => {
        if (!def) return [];
        const info = analysis ? listFuncArgInfo(analysis).find((f) => f.name === name) : undefined;
        return info ? info.args : funcArgs(doc, def.id).external;
    }, [analysis, def, doc, name]);
    // 呼び出しの位置で有効な $引数（この呼び出し自身の lcd-arg は除く）
    const outer = useMemo(() => {
        const scope = analysis?.scopeOf(elementId);
        return scope ? scope.args.filter((a) => a.declaredBy !== elementId).map((a) => a.name) : [];
    }, [analysis, elementId]);
    const rows = callArgRows(required, lcdArg, outer);
    const copied = el ? copiedCallAttrs(el) : [];
    const target = el ? resolveCallTarget(doc, el) : null;
    const scale = el && target ? funcCallScale(readRectBox(el), target.area) : null;
    // 変数の候補（lcd-arg の欄と同じ。パスだけを使う）
    const source: CandidateSource | undefined = lcdArgDef
        ? assistProvider?.({ elementId, attr: "lcd-arg", def: lcdArgDef, value: lcdArg ?? "" })?.candidates
        : undefined;
    const lcdArgDead = lcdArgDef?.status === "dead";

    const writeArg = (argName: string, path: string) => {
        const own = lcdArg && lcdArg.includes(":") ? lcdArg.slice(0, lcdArg.indexOf(":")).trim() : null;
        const v = formatLcdArg(argName, path);
        // 別の引数の lcd-arg を置き換える場合は知らせる（1つの要素に1組だけ）
        if (v !== null && own && own !== argName) store.notify("info", `lcd-arg は1組だけなので、$${own} の指定を $${argName} に置き換えました`);
        if (v === null && own !== argName) return;
        const r = doc.setAttribute(elementId, "lcd-arg", v);
        if (!r.ok) store.notify("error", r.message);
    };

    return (
        <section className="panel-section" data-category="funcCall" data-testid="func-call-section">
            <h3>関数呼び出し</h3>
            <div className="button-row">
                <span>
                    呼ぶ関数: <code data-testid="func-call-name">{name || "（未設定）"}</code>
                </span>
                <button type="button" className="mini" disabled={!def} onClick={() => store.openFunction(name)} title="関数のタブを開く（キャンバスで呼び出しをダブルクリックしても開きます）" data-testid="func-call-open">
                    この関数を開く
                </button>
            </div>
            {name && !def && <div className="note-error">関数「{name}」の定義がありません（呼び出しは描かれません）。</div>}
            {def && !def.areaId && <div className="note-error">関数「{name}」に funcArea が無いので、エンジンに登録されず展開されません。</div>}
            {scale && (
                <div className="muted small" data-testid="func-call-scale">
                    倍率 横 {geometry.fmt(scale.sx)} × 縦 {geometry.fmt(scale.sy)}（呼び出しの幅・高さ ÷ funcArea の幅・高さ）
                    {Math.abs(scale.sx - scale.sy) > 1e-9 && "。縦横で倍率が違います（文字の大きさは高さで決まります）"}
                </div>
            )}

            {def && (
                <div className="func-call-args" data-testid="func-call-args">
                    <div className="field-label">引数（$引数）</div>
                    {rows.length === 0 && <div className="muted small">この関数は呼び出し側から受け取る $引数 を使いません。</div>}
                    {rows.map((r) => (
                        <div key={r.name} className="func-arg-row" data-arg={r.name} data-via={r.via} data-testid="func-call-arg">
                            <div className="key-row">
                                <code className="field-name">${r.name}</code>
                                <CommitInput
                                    value={r.via === "this" ? r.path ?? "" : null}
                                    onCommit={(t) => writeArg(r.name, t)}
                                    placeholder={r.via === "outer" ? "外側の lcd-arg から受け取る" : "配列のパス（例 transfers.transferList）"}
                                    ariaLabel={`$${r.name} を渡す lcd-arg のパス`}
                                    testId={`func-call-arg-${r.name}`}
                                />
                                {source && (
                                    <button type="button" className={`mini${picker === r.name ? " active" : ""}`} onClick={() => setPicker(picker === r.name ? null : r.name)} title="変数リストから選ぶ">
                                        変数
                                    </button>
                                )}
                            </div>
                            {picker === r.name && source && (
                                <CandidatePicker
                                    source={source}
                                    query=""
                                    onPick={(c) => {
                                        writeArg(r.name, c.path);
                                        setPicker(null);
                                    }}
                                    onClose={() => setPicker(null)}
                                />
                            )}
                            <div className={r.via === "missing" ? "note-warning" : "muted small"}>
                                {r.via === "this" && `この呼び出しの lcd-arg（${r.name}:${r.path}）で渡します。配列の要素ごとに中身が複製されます。`}
                                {r.via === "outer" && "外側（祖先の arrange・slot の子）の lcd-arg で宣言された値を受け取ります。"}
                                {r.via === "missing" && "どこからも渡されていません（関数の中では未定義になります）。"}
                            </div>
                        </div>
                    ))}
                    {rows.length > 1 && <div className="muted small">lcd-arg は1つの要素に1組（名前:パス）だけ書けます。2つ目以降の引数は、外側の arrange の子の lcd-arg で渡してください。</div>}
                    {lcdArgDead && (lcdArg || rows.length > 0) && (
                        <div className="note-warning">この位置では lcd-arg が働きません（展開された中身が arrange・slot の子になる場所でだけ読まれます）。</div>
                    )}
                </div>
            )}

            <div className="func-call-copy" data-testid="func-call-copy">
                <div className="field-label">中身にコピーされる属性</div>
                <p className="muted small">
                    x・y・width・height・fill・lcd-funcCall 以外の属性は、展開された中身の一番上の要素すべてにコピーされます（同じ名前の属性は上書き）。
                    id をコピーすると一番上の要素が複数あるときに重複し、transform は中身側の transform を上書きします。
                </p>
                {copied.length > 0 ? (
                    <div className="small">
                        今コピーされる属性:{" "}
                        {copied.map((n) => (
                            <code key={n} className="chip-code">
                                {n}
                            </code>
                        ))}
                    </div>
                ) : (
                    <div className="muted small">今コピーされる属性はありません。</div>
                )}
            </div>
        </section>
    );
}

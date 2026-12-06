"use client";
// ============================================================
// 関数の引数の試験値（段階4b。spec.md §7「プレビューのために、引数ごとの試験値（変数リストのパス）をエディタ上で指定できる」）。
// 関数ごとに、呼び出し側から受け取る $引数（確認の解析結果の funcIndex.externalArgs。04a §7 の 4）と、
// その試験値（変数リストのパス。パスの値がそのまま $引数 の値になる）を設定する。設定は store.funcArgSamples に入り、
// 確認（analyzeDocument の funcArgSamples）に渡る。SVG には保存しない。
// 独立した部品なので、関数のタブ（段階5）でもそのまま置ける。今は変数リストのパネルと、関数定義を選んだときの入力欄に置く。
// ============================================================
import { useMemo, useState } from "react";
import { describeSamplePath, listFuncArgInfo, type CandidateSource } from "@/src/editor";
import { useEditorState, useEditorStore } from "@/src/editor/react";
import { listVariableCandidates } from "@/src/validate";
import CandidatePicker from "./params/CandidatePicker";
import { CommitInput } from "./params/inputs";

export interface FuncArgSamplesProps {
    /** この関数だけを出す（省略すると全部の関数） */
    funcName?: string;
}

export default function FuncArgSamples({ funcName }: FuncArgSamplesProps) {
    const store = useEditorStore();
    const { analysis, funcArgSamples, drawParams } = useEditorState();
    const dp = drawParams?.value;
    const funcs = useMemo(() => (analysis ? listFuncArgInfo(analysis) : []), [analysis]);
    const shown = funcName !== undefined ? funcs.filter((f) => f.name === funcName) : funcs;
    // 試験値の候補（変数リストの全パス。開いたときだけ作る）
    const source = useMemo<CandidateSource>(() => ({ format: "any", list: () => listVariableCandidates(dp, { format: "any" }) }), [dp]);
    const [picker, setPicker] = useState<string | null>(null);

    if (!analysis) return <div className="muted small">確認の結果を待っています…</div>;
    if (shown.length === 0) return <div className="muted small">{funcName !== undefined ? "この関数の情報がありません。" : "関数定義（lcd-funcDef）はありません。"}</div>;

    return (
        <div className="func-args" data-testid="func-arg-samples">
            {shown.map((f) => (
                <div key={f.name} className="func-args-func" data-func={f.name}>
                    {funcName === undefined && (
                        <div className="func-args-name">
                            <code>{f.name}</code>
                            {!f.registered && <span className="badge badge-dead" title="funcArea が無いのでエンジンに登録されない">未登録</span>}
                        </div>
                    )}
                    {f.args.length === 0 && <div className="muted small">呼び出し側から受け取る $引数 はありません。</div>}
                    {f.args.map((a) => {
                        const v = funcArgSamples[f.name]?.[a] ?? null;
                        const desc = v ? describeSamplePath(v, dp) : null;
                        const key = `${f.name}|${a}`;
                        return (
                            <div key={a} className="func-arg-row" data-arg={a}>
                                <div className="key-row">
                                    <code className="field-name">${a}</code>
                                    <CommitInput
                                        value={v}
                                        onCommit={(t) => store.setFuncArgSample(f.name, a, t)}
                                        placeholder="変数リストのパス（例 whole.list[0]）"
                                        ariaLabel={`$${a} の試験値`}
                                        testId={`func-arg-${f.name}-${a}`}
                                    />
                                    <button type="button" className={`mini${picker === key ? " active" : ""}`} onClick={() => setPicker(picker === key ? null : key)} title="変数リストから選ぶ">
                                        変数
                                    </button>
                                    {v && (
                                        <button type="button" className="mini" onClick={() => store.setFuncArgSample(f.name, a, null)} aria-label={`$${a} の試験値を外す`}>
                                            ×
                                        </button>
                                    )}
                                </div>
                                {picker === key && (
                                    <CandidatePicker
                                        source={source}
                                        query=""
                                        onPick={(c) => {
                                            store.setFuncArgSample(f.name, a, c.path);
                                            setPicker(null);
                                        }}
                                        onClose={() => setPicker(null)}
                                    />
                                )}
                                {desc && <div className={desc.ok ? "note-eval" : "note-warning"}>⇒ {desc.text}</div>}
                                {v && !dp && <div className="muted small">変数リストが読み込まれていないので値は分かりません。</div>}
                            </div>
                        );
                    })}
                </div>
            ))}
            <div className="muted small">試験値は確認・その場の評価と、関数のタブのプレビューに使います（SVG には保存しません）。</div>
        </div>
    );
}

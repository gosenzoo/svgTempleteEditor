"use client";
// ============================================================
// 関数のタブの操作の欄（段階5。spec.md §7、docs/design/05-functions.md §3）。キャンバスの上、タブの下に出す。
// - 名前の変更（呼び出し側の lcd-funcCall も書き換える）・削除（呼び出しが残る場合は知らせる）
// - funcArea の大きさ（左上は (0, 0) を保つのが基本）。左上が (0, 0) でなければ印と「左上へ移す」
// - 呼び出しの数、関数の $引数 と試験値（FuncArgSamples）
// ============================================================
import { useState } from "react";
import { funcTabInfo, listFuncArgInfo, parseSize, validateFuncName } from "@/src/editor";
import { useEditorState, useEditorStore } from "@/src/editor/react";
import { funcArgs, geometry, listFuncCalls, moveFuncAreaToOrigin } from "@/src/model";
import FuncArgSamples from "./FuncArgSamples";
import { CommitInput } from "./params/inputs";

export default function FuncTabBar({ defId }: { defId: string }) {
    const store = useEditorStore();
    const state = useEditorState();
    const { doc, analysis, funcArgSamples } = state;
    const info = funcTabInfo(doc, defId);
    const [renaming, setRenaming] = useState<string | null>(null);
    const [showArgs, setShowArgs] = useState(false);
    if (!info) return null;
    const calls = listFuncCalls(doc).filter((c) => c.name === info.name);
    const argInfo = analysis ? listFuncArgInfo(analysis).find((f) => f.name === info.name) : undefined;
    const args = argInfo ? argInfo.args : funcArgs(doc, defId).external;
    const sampleCount = args.filter((a) => funcArgSamples[info.name]?.[a]).length;
    const renameError = renaming !== null ? validateFuncName(doc, renaming.trim(), defId) : null;

    const commitRename = () => {
        if (renaming === null) return;
        if (renaming.trim() !== info.name && !renameError) store.renameFunction(defId, renaming);
        setRenaming(null);
    };
    const onDelete = () => {
        const msg =
            calls.length > 0
                ? `関数「${info.name}」を削除しますか？\n呼び出しが ${calls.length} 個残ります（定義が無いので描かれなくなります）。`
                : `関数「${info.name}」を削除しますか？`;
        if (window.confirm(msg)) store.deleteFunction(defId);
    };
    /** funcArea の幅・高さを書く */
    const setAreaSize = (name: "width" | "height", text: string) => {
        if (!info.areaId) return;
        const v = parseSize(text);
        if (v === null) {
            store.notify("error", "幅と高さは正の数で入れてください");
            return;
        }
        const r = doc.setAttribute(info.areaId, name, geometry.fmt(v));
        if (!r.ok) store.notify("error", r.message);
    };
    const addArea = () => {
        const r = doc.insertXml('<rect lcdParts="funcArea" x="0" y="0" width="400" height="200" fill="none"/>', { parentId: defId, index: 0 });
        if (!r.ok) store.notify("error", r.message);
    };
    const toOrigin = () => {
        const r = moveFuncAreaToOrigin(doc, defId);
        if (!r.ok) store.notify("error", r.message);
        else store.notify("info", `funcArea の左上を (0, 0) へ移しました（中身ごと ${geometry.fmt(r.dx)}, ${geometry.fmt(r.dy)} 動かしました）`);
    };

    return (
        <div className="func-bar" data-testid="func-bar" data-func={info.name}>
            <span className="func-bar-name">
                <span className="kind-icon kind-funcDef">ƒ</span>
                {renaming === null ? (
                    <>
                        <code data-testid="func-bar-name">{info.name}</code>
                        <button type="button" className="mini" onClick={() => setRenaming(info.name)} title="関数の名前を変える（呼び出し側の lcd-funcCall も変わる）" data-testid="func-rename">
                            名前を変える
                        </button>
                    </>
                ) : (
                    <>
                        <input
                            value={renaming}
                            onChange={(e) => setRenaming(e.target.value)}
                            onKeyDown={(e) => {
                                if (e.key === "Enter") commitRename();
                                else if (e.key === "Escape") setRenaming(null);
                            }}
                            autoFocus
                            aria-label="新しい関数名"
                            data-testid="func-rename-input"
                        />
                        <button type="button" className="mini" onClick={commitRename} disabled={!!renameError && renaming.trim() !== info.name} data-testid="func-rename-ok">
                            決定
                        </button>
                        <button type="button" className="mini" onClick={() => setRenaming(null)}>
                            やめる
                        </button>
                        {renameError && renaming.trim() !== info.name && <span className="note-error inline">{renameError}</span>}
                    </>
                )}
            </span>
            <span className="func-bar-area" title="funcArea（関数の中身の基準の範囲）の大きさ">
                funcArea{" "}
                {info.area ? (
                    <>
                        <CommitInput value={geometry.fmt(info.area.width)} onCommit={(t) => setAreaSize("width", t)} numeric ariaLabel="funcArea の幅" testId="func-area-width" /> ×
                        <CommitInput value={geometry.fmt(info.area.height)} onCommit={(t) => setAreaSize("height", t)} numeric ariaLabel="funcArea の高さ" testId="func-area-height" />
                    </>
                ) : (
                    <button type="button" className="mini" onClick={addArea} data-testid="func-add-area">
                        funcArea を追加
                    </button>
                )}
            </span>
            {!info.atOrigin && info.area && (
                <span className="func-bar-origin note-warning" data-testid="func-off-origin">
                    左上が ({geometry.fmt(info.area.x)}, {geometry.fmt(info.area.y)})
                    <button type="button" className="mini" onClick={toOrigin} title="funcArea の左上を (0, 0) へ、中身ごと平行移動する（描画は変わらない）" data-testid="func-move-origin">
                        左上へ移す
                    </button>
                </span>
            )}
            <span className="muted small" data-testid="func-call-count">
                呼び出し {calls.length} 個
            </span>
            <button type="button" className={`mini${showArgs ? " active" : ""}`} onClick={() => setShowArgs((v) => !v)} data-testid="func-args-toggle" title="関数の $引数 とプレビュー用の試験値">
                引数と試験値（{args.length > 0 ? `${sampleCount}/${args.length}` : "なし"}）
            </button>
            <button type="button" className="mini danger" onClick={onDelete} data-testid="func-delete">
                関数を削除
            </button>
            {showArgs && (
                <div className="func-bar-args" data-testid="func-bar-args">
                    <FuncArgSamples funcName={info.name} />
                    <div className="muted small">試験値はこのタブのプレビューにも使います（値1つを $引数 として渡します）。</div>
                </div>
            )}
        </div>
    );
}

"use client";
// ============================================================
// 要素ツリー（spec.md §6.1）。
// - 種類のアイコン・名前・条件の印（isDraw / visible / lcd-arg）・警告の印
// - 選択（Ctrl で足す・外す、Shift で範囲）、開閉
// - 追加（その場所に置ける種類だけ。固定画像はファイルを選ぶ）、削除（Delete）、複製、上下の並べ替え
// - ドラッグ&ドロップで並べ替え・別の親への移動（置けない場所は不可、描かれない場所は警告）
// - 表示・非表示とロック（エディタ上だけ）
// 段階5: タブに合わせて、本体のタブでは関数定義を除いた本体、関数のタブではその関数定義の中身を出す。
//   関数定義の追加は新しい関数の入力欄、関数呼び出しの追加は呼ぶ関数を選ぶ（関数が無ければ先に作るよう促す）。
// 段階6: defs の項目はグラデーション（線形・円形）・フィルターから選ぶ。乗算影は影のグラデーションも一緒に足す。
//   下絵は画像ファイルを選んで追加する。
// ============================================================
import { useMemo, useState, type DragEvent, type MouseEvent } from "react";
import { getKindInfo, type KindId } from "@/src/schema";
import { createStaticImageXml } from "@/src/model";
import {
    addableKinds,
    DEFS_ITEM_TEMPLATES,
    funcCallXml,
    listFuncNames,
    scopeTreeForTab,
    canHaveChildren,
    checkDrop,
    conditionMarks,
    countIssuesByElement,
    dropModeAt,
    flattenTree,
    KIND_ICONS,
    pickImage,
    rangeSelect,
    resolveAddTarget,
    siblingPosition,
    treeLabel,
    type DropMode,
} from "@/src/editor";
import { useDocTree, useEditorState, useEditorStore } from "@/src/editor/react";
import NewFuncForm from "./NewFuncForm";

/** ドラッグ中の要素の ID を dataTransfer に入れるときの型 */
const DRAG_TYPE = "application/x-svgte-element";

export default function ElementTree() {
    const store = useEditorStore();
    const state = useEditorState();
    const fullTree = useDocTree();
    const { doc, selection, collapsed, hidden, locked, issues, activeTab } = state;
    // 段階5: タブに合わせたツリー（本体 = 関数定義を除く、関数 = その関数定義の中身）
    const tree = useMemo(() => scopeTreeForTab(fullTree, activeTab), [fullTree, activeTab]);
    const rows = useMemo(() => flattenTree(tree, collapsed), [tree, collapsed]);
    const scopeRootId = tree.id;
    const issueCounts = useMemo(() => countIssuesByElement(issues), [issues]);
    const [addOpen, setAddOpen] = useState(false);
    // 追加のメニューの中の小さな選択（関数呼び出しの関数・新しい関数の入力欄）
    const [addSub, setAddSub] = useState<null | "funcCall" | "newFunc" | "newFuncForCall">(null);
    const [dragId, setDragId] = useState<string | null>(null);
    const [dropHint, setDropHint] = useState<{ id: string; mode: DropMode; ok: boolean; warn: boolean } | null>(null);

    const primary = selection.length > 0 ? selection[selection.length - 1] : null;
    const target = resolveAddTarget(doc, primary, activeTab.kind === "func" ? activeTab.defId : null);
    const kinds = addableKinds(target);
    const sib = primary ? siblingPosition(doc, primary) : null;

    const onRowClick = (e: MouseEvent, id: string) => {
        if (e.shiftKey) store.selectRange(rangeSelect(rows, state.anchorId, id), id);
        else if (e.ctrlKey || e.metaKey) store.toggleSelect(id);
        else store.select([id]);
    };

    const funcNames = listFuncNames(doc);
    const closeAdd = () => {
        setAddOpen(false);
        setAddSub(null);
    };

    // 種類を追加する（固定画像・下絵はファイルを選んでデータ URL にする）
    const addKind = async (kind: KindId) => {
        // 段階5: 関数定義は新しい関数の入力欄、関数呼び出しは呼ぶ関数を選ぶ
        if (kind === "funcDef") {
            setAddSub("newFunc");
            return;
        }
        if (kind === "funcCall") {
            setAddSub(funcNames.length > 0 ? "funcCall" : "newFuncForCall");
            return;
        }
        closeAdd();
        // 段階6: 乗算影は影のグラデーションも一緒に足す
        if (kind === "mulShadow") {
            store.addMulShadow();
            return;
        }
        if (kind === "underlay") {
            try {
                const img = await pickImage();
                if (!img) return;
                store.addUnderlayImage({ dataUrl: img.dataUrl, naturalWidth: img.width, naturalHeight: img.height });
            } catch (e) {
                store.notify("error", `画像を読み込めません: ${String(e)}`);
            }
            return;
        }
        if (kind === "image") {
            try {
                const img = await pickImage();
                if (!img) return;
                store.addXml(createStaticImageXml({ dataUrl: img.dataUrl, naturalWidth: img.width, naturalHeight: img.height }), "image");
            } catch (e) {
                store.notify("error", `画像を読み込めません: ${String(e)}`);
            }
            return;
        }
        store.addKind(kind);
    };

    // ---- ドラッグ&ドロップ ----
    const onDragStart = (e: DragEvent, id: string) => {
        if (id === doc.rootId) {
            e.preventDefault();
            return;
        }
        setDragId(id);
        e.dataTransfer.setData(DRAG_TYPE, id);
        e.dataTransfer.effectAllowed = "move";
    };
    const onDragOver = (e: DragEvent, id: string) => {
        if (!dragId) return;
        const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
        const kind = doc.kindOf(id);
        const mode = dropModeAt((e.clientY - rect.top) / rect.height, !!kind && (kind === "root" || canHaveChildren(kind)));
        const c = checkDrop(doc, dragId, id, mode);
        setDropHint({ id, mode, ok: c.allowed, warn: c.placement.level === "warn" });
        if (c.allowed) {
            e.preventDefault();
            e.dataTransfer.dropEffect = "move";
        } else {
            e.dataTransfer.dropEffect = "none";
        }
    };
    const onDrop = (e: DragEvent, id: string) => {
        e.preventDefault();
        if (dragId && dropHint && dropHint.id === id && dropHint.ok) store.moveTo(dragId, id, dropHint.mode);
        setDragId(null);
        setDropHint(null);
    };
    const onDragEnd = () => {
        setDragId(null);
        setDropHint(null);
    };

    return (
        <div className="tree" data-testid="element-tree">
            <div className="tree-toolbar">
                <div className="add-wrap">
                    <button
                        type="button"
                        onClick={() => {
                            setAddOpen((v) => !v);
                            setAddSub(null);
                        }}
                        aria-expanded={addOpen}
                        data-testid="tree-add"
                        title="選んだ要素の中（入れ物）か直後に追加"
                    >
                        ＋追加
                    </button>
                    {addOpen && addSub === null && (
                        <div className="add-menu" role="menu" data-testid="add-menu">
                            <div className="muted small">
                                追加先: {target.afterId ? "選んだ要素の直後" : "選んだ要素の中"}（{getKindInfo(target.parentKind).label}）
                            </div>
                            {kinds.length === 0 && <div className="muted small">ここに置ける種類はありません</div>}
                            {kinds.map((k) =>
                                k === "defsItem" ? (
                                    // 段階6: defs の項目はグラデーション・フィルターのひな形から選ぶ
                                    DEFS_ITEM_TEMPLATES.map((t) => (
                                        <button
                                            key={t.id}
                                            type="button"
                                            role="menuitem"
                                            onClick={() => {
                                                closeAdd();
                                                store.addDefsItem(t.id);
                                            }}
                                            data-testid={`add-defs-${t.id}`}
                                            title={t.note}
                                        >
                                            <span className="kind-icon kind-defsItem">{KIND_ICONS.defsItem}</span> {t.label}
                                        </button>
                                    ))
                                ) : (
                                    <button key={k} type="button" role="menuitem" onClick={() => addKind(k)} data-testid={`add-${k}`} title={getKindInfo(k).description}>
                                        <span className={`kind-icon kind-${k}`}>{KIND_ICONS[k]}</span> {k === "underlay" ? "下絵（画像）" : getKindInfo(k).label}
                                        {(k === "image" || k === "underlay" || k === "funcCall" || k === "funcDef") && "…"}
                                    </button>
                                ),
                            )}
                            {target.parentKind === "root" && (
                                <div className="muted small">グラデーション・フィルターは defs を選んでから追加します。</div>
                            )}
                        </div>
                    )}
                    {addOpen && addSub === "funcCall" && (
                        <div className="add-menu" role="menu" data-testid="add-funccall-menu">
                            <div className="muted small">呼び出す関数を選んでください</div>
                            {funcNames.map((n) => (
                                <button
                                    key={n}
                                    type="button"
                                    role="menuitem"
                                    onClick={() => {
                                        closeAdd();
                                        store.addXml(funcCallXml(doc, n), "funcCall");
                                    }}
                                    data-testid={`add-funccall-${n}`}
                                >
                                    <span className="kind-icon kind-funcCall">{KIND_ICONS.funcCall}</span> {n}
                                </button>
                            ))}
                            <button type="button" role="menuitem" onClick={() => setAddSub("newFuncForCall")}>
                                ＋ 新しい関数を作る…
                            </button>
                            <button type="button" className="mini" onClick={() => setAddSub(null)}>
                                戻る
                            </button>
                        </div>
                    )}
                    {addOpen && (addSub === "newFunc" || addSub === "newFuncForCall") && (
                        <NewFuncForm
                            hint={
                                addSub === "newFuncForCall"
                                    ? `${funcNames.length === 0 ? "関数がまだありません。先に関数を作ってください。" : ""}作った関数のタブが開きます。中身を作ったら本体（呼び出す側）のタブに戻って、呼び出しを追加します。`
                                    : undefined
                            }
                            onDone={() => closeAdd()}
                        />
                    )}
                </div>
                <button type="button" onClick={() => store.removeSelected()} disabled={selection.length === 0 || primary === doc.rootId} title="削除（Delete）" data-testid="tree-delete">
                    削除
                </button>
                <button type="button" onClick={() => store.duplicateSelected()} disabled={!primary || primary === doc.rootId} title="複製" data-testid="tree-duplicate">
                    複製
                </button>
                <button type="button" onClick={() => primary && store.moveBy(primary, -1)} disabled={!sib || sib.index <= 0} title="1つ前へ（下に描かれる）" aria-label="1つ前へ">
                    ↑
                </button>
                <button
                    type="button"
                    onClick={() => primary && store.moveBy(primary, 1)}
                    disabled={!sib || sib.index >= sib.count - 1}
                    title="1つ後ろへ（上に描かれる）"
                    aria-label="1つ後ろへ"
                >
                    ↓
                </button>
                <button type="button" className="mini" onClick={() => store.setAllCollapsed(false)} title="すべて開く">
                    ⊞
                </button>
                <button type="button" className="mini" onClick={() => store.setAllCollapsed(true)} title="すべて閉じる">
                    ⊟
                </button>
            </div>
            <ul className="tree-rows" role="tree" aria-multiselectable="true">
                {rows.map((r) => {
                    const id = r.node.id;
                    const kind = r.node.summary.kind;
                    const marks = conditionMarks(doc, r.node);
                    const ic = issueCounts.get(id);
                    const selected = selection.includes(id);
                    const hint = dropHint && dropHint.id === id ? dropHint : null;
                    const cls = [
                        "tree-row",
                        selected ? "selected" : undefined,
                        id === primary ? "primary" : undefined,
                        hidden.has(id) ? "is-hidden" : undefined,
                        locked.has(id) ? "is-locked" : undefined,
                        hint ? `drop-${hint.mode}${hint.ok ? (hint.warn ? " drop-warn" : "") : " drop-no"}` : undefined,
                    ]
                        .filter(Boolean)
                        .join(" ");
                    return (
                        <li
                            key={id}
                            className={cls}
                            role="treeitem"
                            aria-selected={selected}
                            aria-expanded={r.hasChildren ? r.expanded : undefined}
                            data-eid={id}
                            data-kind={kind}
                            data-testid="tree-row"
                            style={{ paddingLeft: 4 + r.depth * 14 }}
                            draggable={id !== doc.rootId && id !== scopeRootId}
                            onClick={(e) => onRowClick(e, id)}
                            onDragStart={(e) => onDragStart(e, id)}
                            onDragOver={(e) => onDragOver(e, id)}
                            onDragLeave={() => setDropHint((h) => (h && h.id === id ? null : h))}
                            onDrop={(e) => onDrop(e, id)}
                            onDragEnd={onDragEnd}
                            title={r.node.summary.comment ?? undefined}
                        >
                            <span
                                className="twisty"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    if (r.hasChildren) store.toggleCollapsed(id);
                                }}
                            >
                                {r.hasChildren ? (r.expanded ? "▾" : "▸") : ""}
                            </span>
                            <span className={`kind-icon kind-${kind}`} title={getKindInfo(kind).label}>
                                {KIND_ICONS[kind]}
                            </span>
                            <span className="tree-label">{treeLabel(r.node)}</span>
                            <span className="marks">
                                {marks.isDraw && (
                                    <span className="mark mark-cond" title="isDraw あり">
                                        D
                                    </span>
                                )}
                                {marks.visible && (
                                    <span className="mark mark-cond" title="visible あり">
                                        V
                                    </span>
                                )}
                                {marks.arg && (
                                    <span className="mark mark-arg" title="lcd-arg あり（複製）">
                                        A
                                    </span>
                                )}
                                {ic && ic.errors > 0 && (
                                    <span className="mark mark-error" title={`エラー ${ic.errors} 件`}>
                                        !
                                    </span>
                                )}
                                {ic && ic.errors === 0 && ic.warnings > 0 && (
                                    <span className="mark mark-warning" title={`警告 ${ic.warnings} 件`}>
                                        ⚠
                                    </span>
                                )}
                            </span>
                            {id !== doc.rootId && (
                                <span className="row-tools">
                                    <button
                                        type="button"
                                        className={`icon-btn${hidden.has(id) ? " off" : ""}`}
                                        title={hidden.has(id) ? "表示する（エディタ上だけ）" : "隠す（エディタ上だけ）"}
                                        aria-label={hidden.has(id) ? "表示する" : "隠す"}
                                        aria-pressed={hidden.has(id)}
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            store.toggleHidden(id);
                                        }}
                                    >
                                        {hidden.has(id) ? "◌" : "◉"}
                                    </button>
                                    <button
                                        type="button"
                                        className={`icon-btn${locked.has(id) ? " on" : ""}`}
                                        title={locked.has(id) ? "ロックを外す" : "ロックする（キャンバスで選べなくする）"}
                                        aria-label={locked.has(id) ? "ロックを外す" : "ロックする"}
                                        aria-pressed={locked.has(id)}
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            store.toggleLocked(id);
                                        }}
                                    >
                                        {locked.has(id) ? "🔒" : "🔓"}
                                    </button>
                                </span>
                            )}
                        </li>
                    );
                })}
            </ul>
        </div>
    );
}


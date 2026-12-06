"use client";
// ============================================================
// 変数リストのパネル（段階4b。spec.md §8.1）。左の要素ツリーとタブで切り替えて出す（LeftPane）。
// - 読み込んだ変数リストをツリーで表示（キー・型・値）。子は開いたときに作る（大きな変数リストでも軽く）
// - 値（文字・数値・真偽・null）を押して一時的に書き換える → store.editDrawParams（プレビューと確認に反映）。元に戻す
// - JSON として保存し直す（書き換えを含む今の値）
// - パスのコピー、選択中の入力欄（最後に入った変数の欄）への挿入（書式に合わせて #{…} などで入る）
// - 検索: パスの一部で絞り込んだ一覧を出す
// - アイコン辞書の件数とキーの一覧、関数の引数の試験値（FuncArgSamples）
// 段階6: 配列の要素の追加（最後の要素の複製）・オブジェクトのキーの追加・要素とキーの削除（どれも一時的な書き換え）
// ============================================================
import { useMemo, useState, type ReactNode } from "react";
import {
    addObjectKey,
    appendArrayItem,
    filterCandidates,
    removeAtPath,
    formatEditValue,
    formatJsonPath,
    getAtPath,
    isEditedAt,
    jsonChildren,
    parseEditValue,
    setAtPath,
    VALUE_KIND_LABELS,
    type JsonPathKey,
} from "@/src/editor";
import { useEditorState, useEditorStore } from "@/src/editor/react";
import { listVariableCandidates } from "@/src/validate";
import FuncArgSamples from "./FuncArgSamples";
import { useActiveField } from "./params/activeField";
import { loadResourceFile, loadResourceSample, saveDrawParamsJson, unloadResource } from "./resourceActions";

/** 検索の結果に出す最大数 */
const SEARCH_MAX = 200;

/** 出どころの表示 */
const SOURCE_LABELS = { sample: "サンプル", file: "ファイル", autosave: "前回の続き" } as const;

export default function VariablePanel() {
    const store = useEditorStore();
    const { drawParams, iconList } = useEditorState();
    const [search, setSearch] = useState("");
    const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
    const [iconFilter, setIconFilter] = useState("");
    const active = useActiveField();
    const value = drawParams?.value;
    const original = drawParams?.original;

    // 検索用のパスの一覧（変数リストが変わったときだけ作り直す）
    const allPaths = useMemo(() => (value ? listVariableCandidates(value, { format: "any", maxDepth: 8, limit: 5000 }) : []), [value]);
    const found = useMemo(() => (search.trim() ? filterCandidates(allPaths, search, SEARCH_MAX) : []), [allPaths, search]);
    const iconKeys = useMemo(() => (iconList ? Object.keys(iconList.value) : []), [iconList]);

    const toggle = (path: string) => {
        const next = new Set(expanded);
        if (next.has(path)) next.delete(path);
        else next.add(path);
        setExpanded(next);
    };

    /** パスの値を一時的に書き換える */
    const edit = (keys: readonly JsonPathKey[], v: unknown) => {
        if (!value) return;
        store.editDrawParams(setAtPath(value, keys, v) as Record<string, unknown>);
    };

    // 段階6: 構造の書き換え（配列の要素・キーの追加と削除）
    const struct: StructOps = {
        remove: (keys) => {
            if (!value) return;
            store.editDrawParams(removeAtPath(value, keys) as Record<string, unknown>);
        },
        appendItem: (keys) => {
            if (!value) return;
            const next = appendArrayItem(value, keys);
            if (next) store.editDrawParams(next as Record<string, unknown>);
        },
        addKey: (keys) => {
            if (!value) return;
            const name = window.prompt("足すキーの名前（値は空の文字。後で書き換えられます）");
            if (name === null) return;
            const r = addObjectKey(value, keys, name);
            if (!r.ok) store.notify("warning", r.message);
            else store.editDrawParams(r.value as Record<string, unknown>);
        },
    };

    const copy = async (path: string) => {
        try {
            await navigator.clipboard.writeText(path);
            store.notify("info", `パス ${path} をコピーしました`);
        } catch {
            store.notify("warning", `コピーできませんでした（パス: ${path}）`);
        }
    };

    const tools = (path: string) => (
        <span className="var-tools">
            <button type="button" className="mini" onClick={() => void copy(path)} title="パスをコピー">
                コピー
            </button>
            <button
                type="button"
                className="mini"
                disabled={!active}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => active?.insertPath(path)}
                title={active ? `入力欄 ${active.label} に入れる` : "変数が使える入力欄に入ると、そこへ入れられます"}
                data-testid="var-insert"
            >
                挿入
            </button>
        </span>
    );

    return (
        <div className="var-panel" data-testid="variable-panel">
            <div className="var-head">
                <div className="var-title">
                    <strong>変数リスト</strong>{" "}
                    {drawParams ? (
                        <span className="muted small" data-testid="var-name">
                            {drawParams.name}（{SOURCE_LABELS[drawParams.source]}）
                        </span>
                    ) : (
                        <span className="muted small">未読み込み</span>
                    )}
                    {original && (
                        <span className="badge badge-edited" title="エディタ上で値を書き換えています（元のファイルは変わりません）" data-testid="var-edited">
                            書き換え中
                        </span>
                    )}
                </div>
                <div className="var-buttons">
                    <button type="button" className="mini" onClick={() => void loadResourceFile(store, "drawParams")}>
                        読み込み…
                    </button>
                    <button type="button" className="mini" onClick={() => void loadResourceSample(store, "drawParams")} title="サンプルの変数リストを使う">
                        サンプル
                    </button>
                    {drawParams && (
                        <>
                            <button type="button" className="mini" onClick={() => unloadResource(store, "drawParams")} title="変数リストを外す（変数に関する確認をしない）" data-testid="var-unload">
                                外す
                            </button>
                            <button type="button" className="mini" onClick={() => void saveDrawParamsJson(store)} title="今の値（書き換えを含む）を JSON として保存">
                                JSONで保存…
                            </button>
                        </>
                    )}
                    {original && (
                        <button type="button" className="mini" onClick={() => store.revertDrawParams()} title="書き換えをすべて元に戻す" data-testid="var-revert">
                            元に戻す
                        </button>
                    )}
                </div>
            </div>

            {!drawParams ? (
                <div className="note-warning var-empty">変数リストが読み込まれていません。変数に関する確認（変数の有無・その場の評価）を行っていません。</div>
            ) : (
                <>
                    <div className="var-target muted small" data-testid="var-target">
                        {active ? (
                            <>
                                挿入先: <code>{active.label}</code>
                            </>
                        ) : (
                            "変数が使える入力欄に入ると、ここからパスを挿入できます。"
                        )}
                    </div>
                    <input
                        type="text"
                        className="var-search"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="パスで探す（例 station.name）"
                        aria-label="変数を探す"
                        data-testid="var-search"
                    />
                    {search.trim() ? (
                        <ul className="var-found">
                            {found.length === 0 && <li className="muted small">見つかりません。</li>}
                            {found.map((c) => (
                                <li key={c.path} className="var-row" data-path={c.path}>
                                    <code className="var-path">{c.path}</code>
                                    <span className="var-type">{c.type === "unknown" ? "?" : VALUE_KIND_LABELS[c.type]}</span>
                                    <span className="var-summary">{c.summary}</span>
                                    {tools(c.path)}
                                </li>
                            ))}
                        </ul>
                    ) : (
                        <ul className="var-tree" role="tree">
                            <JsonNodes value={value} keys={[]} depth={0} expanded={expanded} toggle={toggle} edit={edit} original={original} tools={tools} struct={struct} />
                            <li>
                                <button type="button" className="mini" onClick={() => struct.addKey([])} title="いちばん上にキーを足す（エディタ上だけ）" data-testid="var-add-root-key">
                                    ＋キー
                                </button>
                            </li>
                        </ul>
                    )}
                </>
            )}

            <details className="var-section" data-testid="icon-list-section">
                <summary>
                    アイコン辞書: {iconList ? `${iconList.name}（${iconKeys.length} 件）` : "未読み込み"}
                </summary>
                <div className="var-buttons">
                    <button type="button" className="mini" onClick={() => void loadResourceFile(store, "iconList")}>
                        読み込み…
                    </button>
                    <button type="button" className="mini" onClick={() => void loadResourceSample(store, "iconList")}>
                        サンプル
                    </button>
                    {iconList && (
                        <button type="button" className="mini" onClick={() => unloadResource(store, "iconList")}>
                            外す
                        </button>
                    )}
                </div>
                {!iconList && <div className="muted small">アイコン辞書が無いと、文中アイコンのキーの有無を確かめません。</div>}
                {iconList && (
                    <>
                        <input type="text" value={iconFilter} onChange={(e) => setIconFilter(e.target.value)} placeholder="キーで絞り込み" aria-label="アイコンのキーの絞り込み" />
                        <div className="icon-keys">
                            {iconKeys
                                .filter((k) => k.toLowerCase().includes(iconFilter.trim().toLowerCase()))
                                .slice(0, 300)
                                .map((k) => (
                                    <code key={k} className="icon-key" title="lcdText では :キー: と書く">
                                        {k}
                                    </code>
                                ))}
                        </div>
                    </>
                )}
            </details>

            <details className="var-section" open data-testid="func-args-section">
                <summary>関数の引数の試験値</summary>
                <FuncArgSamples />
            </details>
        </div>
    );
}

/** 構造の書き換え（段階6） */
interface StructOps {
    remove: (keys: readonly JsonPathKey[]) => void;
    appendItem: (keys: readonly JsonPathKey[]) => void;
    addKey: (keys: readonly JsonPathKey[]) => void;
}

interface JsonNodesProps {
    struct: StructOps;
    value: unknown;
    keys: readonly JsonPathKey[];
    depth: number;
    expanded: ReadonlySet<string>;
    toggle: (path: string) => void;
    edit: (keys: readonly JsonPathKey[], v: unknown) => void;
    original: unknown;
    tools: (path: string) => ReactNode;
}

/** ツリーの子の行（開いている子だけ再帰する） */
function JsonNodes({ value, keys, depth, expanded, toggle, edit, original, tools, struct }: JsonNodesProps) {
    const { items, total } = jsonChildren(value);
    return (
        <>
            {items.map((c) => {
                const childKeys = [...keys, c.key];
                const path = formatJsonPath(childKeys);
                const open = expanded.has(path);
                const edited = original !== undefined && isEditedAt(original, value, [c.key]);
                return (
                    <li key={String(c.key)} role="treeitem" aria-selected={false} aria-expanded={c.expandable ? open : undefined}>
                        <div className={`var-row${edited ? " is-edited" : ""}`} style={{ paddingLeft: 4 + depth * 12 }} data-path={path} data-testid="var-row">
                            <span className="twisty" onClick={() => c.expandable && toggle(path)}>
                                {c.expandable ? (open ? "▾" : "▸") : ""}
                            </span>
                            <code className="var-key" onClick={() => c.expandable && toggle(path)}>
                                {typeof c.key === "number" ? `[${c.key}]` : c.key}
                            </code>
                            <span className="var-type">{VALUE_KIND_LABELS[c.kind]}</span>
                            {c.expandable || c.kind === "array" || c.kind === "object" ? (
                                <span className="var-summary">{c.summary}</span>
                            ) : (
                                <ValueEditor value={c.value} onCommit={(v) => edit(childKeys, v)} path={path} />
                            )}
                            {tools(path)}
                            {/* 段階6: 配列は要素を足す、オブジェクトはキーを足す、どの行も消せる（エディタ上だけ） */}
                            <span className="var-tools var-struct">
                                {c.kind === "array" && (
                                    <button type="button" className="mini" onClick={() => struct.appendItem(childKeys)} title="末尾に要素を足す（最後の要素の複製）" data-testid="var-append">
                                        ＋要素
                                    </button>
                                )}
                                {c.kind === "object" && (
                                    <button type="button" className="mini" onClick={() => struct.addKey(childKeys)} title="キーを足す" data-testid="var-add-key">
                                        ＋キー
                                    </button>
                                )}
                                <button type="button" className="mini" onClick={() => struct.remove(childKeys)} title={typeof c.key === "number" ? "この要素を消す" : "このキーを消す"} data-testid="var-remove">
                                    ×
                                </button>
                            </span>
                        </div>
                        {c.expandable && open && (
                            <ul role="group">
                                <JsonNodes
                                    value={c.value}
                                    keys={childKeys}
                                    depth={depth + 1}
                                    expanded={expanded}
                                    toggle={toggle}
                                    edit={edit}
                                    original={original === undefined ? undefined : getAtPath(original, [c.key])}
                                    tools={tools}
                                    struct={struct}
                                />
                            </ul>
                        )}
                    </li>
                );
            })}
            {total > items.length && <li className="muted small">ほか {total - items.length} 件（検索で探してください）</li>}
        </>
    );
}

/** 値（文字・数値・真偽・null）の書き換え。押すと入力欄になり、Enter で書き換え、Esc でやめる */
function ValueEditor({ value, onCommit, path }: { value: unknown; onCommit: (v: unknown) => void; path: string }) {
    const [text, setText] = useState<string | null>(null);
    if (text === null) {
        return (
            <button type="button" className="var-value" onClick={() => setText(formatEditValue(value))} title="押して書き換える（エディタ上だけ）" data-testid="var-value">
                {typeof value === "string" ? JSON.stringify(value) : String(value)}
            </button>
        );
    }
    const commit = () => {
        const v = parseEditValue(text, value);
        setText(null);
        if (v !== value) onCommit(v);
    };
    return (
        <input
            type="text"
            className="var-value-input"
            value={text}
            autoFocus
            onChange={(e) => setText(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
                if (e.key === "Enter") commit();
                else if (e.key === "Escape") setText(null);
            }}
            aria-label={`${path} の値`}
            data-testid="var-value-input"
            spellCheck={false}
        />
    );
}

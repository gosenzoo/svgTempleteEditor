"use client";
// ============================================================
// 下の欄（spec.md §6「警告の一覧（押すと該当の要素・属性へ移動）」・§8.2）。
// 確認の結果（store の issues。段階4b で src/validate の結果が入る）を出す。操作のお知らせもここに出す。
// - エラー / 警告 / 情報の件数（押すとその重さを出す・隠す）、文字での絞り込み、選択中の要素だけ
// - 同じコードの指摘をまとめて畳む（既定）。まとめを開くと1件ずつ。数百件でも重くならないよう、出す件数に上限を置く
// - 行を押すと、要素を選んで該当の入力欄（JSON のキー・値の中の位置まで）へ移る（store.focusOn）
// - 情報（info）は一覧の最後に控えめな色で出す（ツリーの印・入力欄の枠の色には使わない）
// - 変数リストが無いときは「変数に関する確認を行っていない」旨を出す（spec.md §8.1）
// - 欄の高さを広げられる（editor.css の .shell:has(.warnings.expanded)）
// ============================================================
import { useMemo, useState } from "react";
import {
    countByLevel,
    filterIssues,
    groupIssues,
    indexTree,
    ISSUE_LEVEL_LABELS,
    ISSUE_LEVELS,
    issueLocation,
    treeLabel,
    type EditorIssue,
    type IssueLevel,
} from "@/src/editor";
import { useDocTree, useEditorState, useEditorStore } from "@/src/editor/react";

/** まとめずに出すときの上限（それ以上は「さらに表示」） */
const FLAT_LIMIT = 200;
/** まとめを開いたときの上限 */
const GROUP_LIMIT = 100;
/** 合計がこれ以下なら、まとめを最初から開いておく */
const AUTO_EXPAND_TOTAL = 12;

export default function IssueList() {
    const store = useEditorStore();
    const { issues, notice, drawParams, analysis, selection } = useEditorState();
    const tree = useDocTree();
    const index = useMemo(() => indexTree(tree), [tree]);
    const [levels, setLevels] = useState<ReadonlySet<IssueLevel>>(() => new Set<IssueLevel>(["error", "warning", "info"]));
    const [text, setText] = useState("");
    const [onlySelected, setOnlySelected] = useState(false);
    const [grouped, setGrouped] = useState(true);
    const [expanded, setExpanded] = useState(false);
    const [openGroups, setOpenGroups] = useState<ReadonlySet<string>>(new Set());
    const [closedGroups, setClosedGroups] = useState<ReadonlySet<string>>(new Set());
    const [limit, setLimit] = useState(FLAT_LIMIT);

    const primary = selection.length > 0 ? selection[selection.length - 1] : null;
    const counts = useMemo(() => countByLevel(issues), [issues]);
    const labelOf = useMemo(() => {
        const cache = new Map<string, string>();
        return (id: string) => {
            let l = cache.get(id);
            if (l === undefined) {
                const node = index.get(id)?.node;
                l = node ? treeLabel(node, 28) : id;
                cache.set(id, l);
            }
            return l;
        };
    }, [index]);
    const filtered = useMemo(
        () => filterIssues(issues, { levels, text, elementId: onlySelected ? primary : null, labelOf }),
        [issues, levels, text, onlySelected, primary, labelOf],
    );
    const groups = useMemo(() => (grouped ? groupIssues(filtered) : []), [grouped, filtered]);

    const toggleLevel = (l: IssueLevel) => {
        const next = new Set(levels);
        if (next.has(l)) next.delete(l);
        else next.add(l);
        setLevels(next);
    };
    const isOpen = (key: string, size: number) => openGroups.has(key) || (!closedGroups.has(key) && (filtered.length <= AUTO_EXPAND_TOTAL || size === 1));
    const toggleGroup = (key: string, size: number) => {
        const open = isOpen(key, size);
        const o = new Set(openGroups);
        const c = new Set(closedGroups);
        if (open) {
            o.delete(key);
            c.add(key);
        } else {
            o.add(key);
            c.delete(key);
        }
        setOpenGroups(o);
        setClosedGroups(c);
    };

    const row = (i: EditorIssue, k: number, showCode: boolean) => {
        const loc = issueLocation(i);
        return (
            <li key={k} className={`issue issue-${i.level}`} data-testid="issue-row" data-level={i.level} data-code={i.code}>
                <button
                    type="button"
                    className="link"
                    onClick={() => store.focusOn(i.elementId, i.attr, { key: i.key, range: i.range })}
                    title={`${i.code ?? ""}${i.range ? `（値の ${i.range[0] + 1} 文字目から）` : ""}`}
                >
                    <span className="issue-level">{ISSUE_LEVEL_LABELS[i.level]}</span>
                    <span className="issue-where">
                        {labelOf(i.elementId)}
                        {loc && <code>{` ${loc}`}</code>}
                    </span>
                    <span className="issue-message">{i.message}</span>
                    {showCode && i.code && <code className="issue-code muted">{i.code}</code>}
                </button>
            </li>
        );
    };

    return (
        <div className={`warnings${expanded ? " expanded" : ""}`} data-testid="issue-list">
            {notice && (
                <div className={`notice notice-${notice.level}`} data-testid="notice" data-level={notice.level} key={notice.seq}>
                    {notice.message}
                </div>
            )}
            <div className="issues-head">
                <strong className="issues-title">警告の一覧</strong>
                {ISSUE_LEVELS.map((l) => (
                    <button
                        key={l}
                        type="button"
                        className={`mini level-chip level-${l}${levels.has(l) ? " on" : ""}`}
                        onClick={() => toggleLevel(l)}
                        aria-pressed={levels.has(l)}
                        title={`${ISSUE_LEVEL_LABELS[l]}を${levels.has(l) ? "隠す" : "出す"}`}
                        data-testid={`issue-count-${l}`}
                        data-count={counts[l]}
                    >
                        {ISSUE_LEVEL_LABELS[l]} {counts[l]}
                    </button>
                ))}
                <input
                    type="text"
                    className="issues-search"
                    value={text}
                    placeholder="絞り込み（文字・属性名・コード・要素名）"
                    onChange={(e) => {
                        setText(e.target.value);
                        setLimit(FLAT_LIMIT);
                    }}
                    aria-label="警告の絞り込み"
                    data-testid="issue-search"
                />
                <label className="small" title="選択中の要素の指摘だけ出す">
                    <input type="checkbox" checked={onlySelected} onChange={(e) => setOnlySelected(e.target.checked)} /> 選択中だけ
                </label>
                <label className="small" title="同じ種類（コード）の指摘をまとめる">
                    <input type="checkbox" checked={grouped} onChange={(e) => setGrouped(e.target.checked)} data-testid="issue-grouped" /> まとめる
                </label>
                <span className="muted small">
                    {filtered.length !== issues.length ? `${filtered.length} / ${issues.length} 件を表示` : ""}
                    {!analysis && " 確認中…"}
                </span>
                <button type="button" className="mini issues-expand" onClick={() => setExpanded((v) => !v)} title={expanded ? "欄を狭くする" : "欄を広げる"} data-testid="issue-expand">
                    {expanded ? "▾ 狭く" : "▴ 広く"}
                </button>
            </div>
            {!drawParams && (
                <div className="notice notice-warning" data-testid="vars-not-loaded">
                    変数リストが読み込まれていないため、変数に関する確認（変数の有無・値による確認・その場の評価）を行っていません。メニューの「変数リスト…」か左の「変数リスト」タブで読み込んでください。
                </div>
            )}
            {grouped ? (
                <ul className="issues issue-groups">
                    {groups.map((g) => {
                        const open = isOpen(g.key, g.items.length);
                        return (
                            <li key={g.key} className={`issue-group issue-${g.level}`} data-testid="issue-group" data-code={g.code} data-open={open ? "1" : "0"}>
                                <button type="button" className="link group-head" onClick={() => toggleGroup(g.key, g.items.length)} aria-expanded={open}>
                                    <span className="twisty">{open ? "▾" : "▸"}</span>
                                    <span className="issue-level">{ISSUE_LEVEL_LABELS[g.level]}</span>
                                    <span className="group-label">{g.label}</span>
                                    <span className="group-count">{g.items.length} 件</span>
                                    {g.code && <code className="issue-code muted">{g.code}</code>}
                                </button>
                                {open && (
                                    <ul className="issues">
                                        {g.items.slice(0, GROUP_LIMIT).map((i, k) => row(i, k, false))}
                                        {g.items.length > GROUP_LIMIT && <li className="muted small">ほか {g.items.length - GROUP_LIMIT} 件（絞り込みで探してください）</li>}
                                    </ul>
                                )}
                            </li>
                        );
                    })}
                </ul>
            ) : (
                <ul className="issues">
                    {filtered.slice(0, limit).map((i, k) => row(i, k, true))}
                    {filtered.length > limit && (
                        <li>
                            <button type="button" className="mini" onClick={() => setLimit(limit + FLAT_LIMIT)}>
                                さらに表示（残り {filtered.length - limit} 件）
                            </button>
                        </li>
                    )}
                </ul>
            )}
            {analysis && issues.length === 0 && <div className="muted small">確認の結果、指摘はありません。</div>}
            {analysis && issues.length > 0 && filtered.length === 0 && <div className="muted small">条件に合う指摘はありません（重さの選択・絞り込みを確かめてください）。</div>}
        </div>
    );
}

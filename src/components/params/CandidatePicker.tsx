"use client";
// ============================================================
// 変数の候補の一覧（段階4b。spec.md §6.3「変数が使える欄は、読み込んだ変数リストから候補を選べる」）。
// 欄の下に開く。欄の中のカーソルの語（query）か、一覧の上の検索欄の文字で絞り込む。
// 選ぶと onPick（欄の書式に合わせた insertText を入れる）。一覧は開いたときだけ作る（CandidateSource.list）。
// 項目は mousedown で選ぶ（欄から focus を外さない＝入力途中の値を確定させずに入れるため）。
// ============================================================
import { useMemo, useState, type KeyboardEvent } from "react";
import { filterCandidates, VALUE_KIND_LABELS, type CandidateSource } from "@/src/editor";
import type { VariableCandidate } from "@/src/validate";

/** 一度に出す候補の数 */
const SHOW_MAX = 150;

export interface CandidatePickerProps {
    source: CandidateSource;
    /** 欄の中のカーソルの語（検索欄が空のときに使う） */
    query: string;
    onPick: (c: VariableCandidate) => void;
    onClose: () => void;
}

const FORMAT_LABELS: Record<string, string> = {
    boolExpr: "論理式",
    numExpr: "数式",
    template: "テンプレート（#{…} で入る）",
    color: "色の変数パス",
    lcdArg: "配列のパス",
    jsonRef: "\"#{変数}\"",
    any: "変数パス",
};

export default function CandidatePicker({ source, query, onPick, onClose }: CandidatePickerProps) {
    const all = useMemo(() => source.list(), [source]);
    const [search, setSearch] = useState("");
    const [cursor, setCursor] = useState(0);
    const q = search !== "" ? search : query;
    const shown = useMemo(() => filterCandidates(all, q, SHOW_MAX), [all, q]);
    const cur = Math.min(cursor, Math.max(0, shown.length - 1));

    const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
        if (e.key === "ArrowDown") {
            e.preventDefault();
            setCursor(Math.min(cur + 1, shown.length - 1));
        } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setCursor(Math.max(cur - 1, 0));
        } else if (e.key === "Enter") {
            e.preventDefault();
            if (shown[cur]) onPick(shown[cur]);
        } else if (e.key === "Escape") {
            onClose();
        }
    };

    return (
        <div className="candidate-picker" data-testid="candidate-picker" role="listbox">
            <div className="candidate-head">
                <input
                    type="text"
                    value={search}
                    placeholder={query ? `絞り込み（欄の語: ${query}）` : "絞り込み（パスの一部）"}
                    onChange={(e) => {
                        setSearch(e.target.value);
                        setCursor(0);
                    }}
                    onKeyDown={onKeyDown}
                    aria-label="候補の絞り込み"
                    data-testid="candidate-search"
                    spellCheck={false}
                />
                <span className="muted small">
                    {FORMAT_LABELS[source.format] ?? source.format} {shown.length}
                    {shown.length >= SHOW_MAX ? "+" : ""}/{all.length} 件
                </span>
                <button type="button" className="mini" onMouseDown={(e) => e.preventDefault()} onClick={onClose} aria-label="候補を閉じる">
                    ×
                </button>
            </div>
            {all.length === 0 && <div className="muted small">候補がありません（変数リストが読み込まれていないか、この欄に合う変数がありません）。</div>}
            <ul className="candidate-list">
                {shown.map((c, i) => (
                    <li key={c.path}>
                        <button
                            type="button"
                            className={`candidate${i === cur ? " active" : ""}${c.isArg ? " is-arg" : ""}`}
                            // 欄から focus を外さない（外すと入力途中の値が先に確定する）
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => onPick(c)}
                            title={c.insertText}
                            data-testid="candidate"
                            data-path={c.path}
                        >
                            <code className="candidate-path">{c.path}</code>
                            <span className="candidate-type">{c.type === "unknown" ? "?" : VALUE_KIND_LABELS[c.type]}</span>
                            <span className="candidate-summary">{c.summary}</span>
                        </button>
                    </li>
                ))}
            </ul>
        </div>
    );
}

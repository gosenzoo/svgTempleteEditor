"use client";
// ============================================================
// polygon / polyline / path の頂点の一覧（spec.md §6.2「頂点の編集」の入力欄の部分）。
// 番号・種類・座標を数値で編集・追加・削除する。path は区間の種類（直線 / 曲線）と閉じる・開くも変えられる。
// 相対座標や H / V を含む path は、頂点の編集を始める前に絶対座標の命令へ直す（見た目は変わらない）。
// キャンバス上の頂点ドラッグは次の段階（同じ vertexEdit の関数を使う）。
// 段階6: キャンバスの頂点の編集（state.vertexEdit）と連動する。キャンバスで選んだ頂点の行を強調し、
//   行を押すとキャンバスでもその頂点を選ぶ。見出しの「頂点を編集」でキャンバスの頂点の編集に入る・出る。
// ============================================================
import { geometry, type SvgDocument } from "@/src/model";
import { useEditorState, useEditorStore } from "@/src/editor/react";
import {
    immovableReason,
    readVertexModel,
    addPathVertexAfter,
    addPointAfter,
    deletePathVertexAt,
    deletePointAt,
    normalizedPathString,
    pathToString,
    pointsToString,
    readPathForEditing,
    readPoints,
    setPathClosed,
    setPathSegmentType,
    setPathVertex,
    setPoint,
} from "@/src/editor";
import { CommitInput } from "./inputs";

export interface VertexEditorProps {
    doc: SvgDocument;
    elementId: string;
    tagName: string;
}

const num = (t: string): number | null => {
    const n = Number(t.trim());
    return t.trim() !== "" && Number.isFinite(n) ? n : null;
};

export default function VertexEditor({ doc, elementId, tagName }: VertexEditorProps) {
    if (tagName === "path") return <PathVertices doc={doc} elementId={elementId} />;
    return <PointList doc={doc} elementId={elementId} closed={tagName === "polygon"} />;
}

/**
 * キャンバスの頂点の編集との連動（段階6）。
 * - active: この要素の頂点の編集中か
 * - selectedIndex: キャンバスで選んでいる頂点の番号（path は区間の番号、polygon / polyline は点の番号）
 * - toggle: 頂点の編集に入る・出る（入れないときは理由を知らせる）
 * - pick: 行を押した → キャンバスでもその頂点を選ぶ（編集中でなければ編集に入って選ぶ）
 */
function useVertexLink(elementId: string) {
    const store = useEditorStore();
    const { vertexEdit } = useEditorState();
    const active = vertexEdit?.elementId === elementId;
    const selectedIndex = active && vertexEdit?.selected ? vertexEdit.selected.index : null;
    const enter = (): boolean => {
        const s = store.getState();
        const el = s.doc.getElement(elementId);
        const why = immovableReason(s.doc, elementId, s.locked, s.hidden);
        if (why) {
            store.notify("info", `頂点を編集できません（${why}）`);
            return false;
        }
        const r = el ? readVertexModel(el) : null;
        if (!r || !r.ok) {
            store.notify("warning", r && !r.ok ? r.message : "頂点を編集できません");
            return false;
        }
        if (s.canvasMode === "preview") store.setCanvasMode("edit");
        return true;
    };
    const toggle = () => {
        if (active) store.setVertexEdit(null);
        else if (enter()) store.setVertexEdit({ elementId, selected: null });
    };
    const pick = (index: number) => {
        if (!active && !enter()) return;
        store.setVertexEdit({ elementId, selected: { index, role: "end" } });
    };
    return { active, selectedIndex, toggle, pick };
}

/** 頂点の一覧の見出し（頂点の数と「頂点を編集」のボタン） */
function VertexHead({ title, link }: { title: string; link: ReturnType<typeof useVertexLink> }) {
    return (
        <h3 className="vertex-head">
            {title}
            <button
                type="button"
                className={`mini${link.active ? " active" : ""}`}
                aria-pressed={link.active}
                onClick={link.toggle}
                title="キャンバスで頂点を編集する（頂点のドラッグ・中点の印で追加・Delete で削除。Esc で終わる）"
                data-testid="panel-vertex-edit"
            >
                頂点を編集
            </button>
        </h3>
    );
}

/** polygon / polyline の頂点 */
function PointList({ doc, elementId, closed }: { doc: SvgDocument; elementId: string; closed: boolean }) {
    const pts = readPoints(doc.getAttribute(elementId, "points"));
    const write = (next: geometry.Point[]) => doc.setAttribute(elementId, "points", pointsToString(next));
    const link = useVertexLink(elementId);
    return (
        <section className="panel-section" data-testid="vertex-editor">
            <VertexHead title={`頂点（${pts.length} 個）`} link={link} />
            <table className="vertex-table">
                <thead>
                    <tr>
                        <th>#</th>
                        <th>x</th>
                        <th>y</th>
                        <th />
                    </tr>
                </thead>
                <tbody>
                    {pts.map((p, i) => (
                        <tr key={i} className={link.selectedIndex === i ? "selected" : undefined} data-testid="vertex-row" data-index={i} data-selected={link.selectedIndex === i ? "1" : undefined}>
                            <td>
                                <button type="button" className="row-pick" onClick={() => link.pick(i)} title="キャンバスでこの頂点を選ぶ">
                                    {i}
                                </button>
                            </td>
                            <td>
                                <CommitInput numeric value={geometry.fmt(p.x)} ariaLabel={`頂点${i} x`} onCommit={(t) => num(t) !== null && write(setPoint(pts, i, num(t)!, p.y))} />
                            </td>
                            <td>
                                <CommitInput numeric value={geometry.fmt(p.y)} ariaLabel={`頂点${i} y`} onCommit={(t) => num(t) !== null && write(setPoint(pts, i, p.x, num(t)!))} />
                            </td>
                            <td className="nowrap">
                                <button type="button" className="mini" title="後ろに頂点を足す" onClick={() => write(addPointAfter(pts, i, closed))}>
                                    ＋
                                </button>
                                <button type="button" className="mini" title="頂点を消す" disabled={pts.length <= 1} onClick={() => write(deletePointAt(pts, i))}>
                                    ×
                                </button>
                            </td>
                        </tr>
                    ))}
                </tbody>
            </table>
            {pts.length === 0 && (
                <button type="button" onClick={() => write([{ x: 0, y: 0 }])}>
                    頂点を足す
                </button>
            )}
        </section>
    );
}

/** path の頂点 */
function PathVertices({ doc, elementId }: { doc: SvgDocument; elementId: string }) {
    const d = doc.getAttribute(elementId, "d");
    const info = readPathForEditing(d);
    const write = (segs: geometry.PathSeg[]) => doc.setAttribute(elementId, "d", pathToString(segs));
    const link = useVertexLink(elementId);
    return (
        <section className="panel-section" data-testid="vertex-editor">
            <VertexHead title={`頂点${info.normalized ? `（${info.rows.length} 個）` : ""}`} link={link} />
            {info.error && <div className="note-error">d を途中までしか読めません: {info.error}</div>}
            {!info.normalized ? (
                <div>
                    <p className="muted small">相対座標や H / V などの命令を含むので、頂点の一覧を出す前に絶対座標の命令（M / L / C / Q / A / Z）に直します（見た目は変わりません）。</p>
                    <button type="button" onClick={() => doc.setAttribute(elementId, "d", normalizedPathString(d))} data-testid="normalize-path">
                        頂点を編集できる形に直す
                    </button>
                </div>
            ) : (
                <>
                    {info.subpaths.map((sp, k) => (
                        <label key={sp.start} className="check">
                            <input type="checkbox" checked={sp.closed} onChange={(e) => write(setPathClosed(info.segs, sp.start, e.target.checked))} />
                            部分パス {k + 1} を閉じる（Z）
                        </label>
                    ))}
                    <table className="vertex-table">
                        <thead>
                            <tr>
                                <th>#</th>
                                <th>種類</th>
                                <th>x</th>
                                <th>y</th>
                                <th />
                            </tr>
                        </thead>
                        <tbody>
                            {info.rows.map((r) => (
                                <tr
                                    key={r.segIndex}
                                    className={link.selectedIndex === r.segIndex ? "selected" : undefined}
                                    data-testid="vertex-row"
                                    data-index={r.segIndex}
                                    data-selected={link.selectedIndex === r.segIndex ? "1" : undefined}
                                >
                                    <td>
                                        <button type="button" className="row-pick" onClick={() => link.pick(r.segIndex)} title="キャンバスでこの頂点を選ぶ">
                                            {r.index}
                                        </button>
                                    </td>
                                    <td>
                                        {r.cmd === "M" ? (
                                            <span title="部分パスの始点">始点</span>
                                        ) : r.cmd === "A" ? (
                                            <select value="A" onChange={(e) => write(setPathSegmentType(info.segs, r.segIndex, e.target.value as "L" | "C"))} aria-label={`頂点${r.index} の区間の種類`}>
                                                <option value="A">円弧</option>
                                                <option value="L">直線</option>
                                                <option value="C">曲線</option>
                                            </select>
                                        ) : (
                                            <select
                                                value={r.cmd === "L" ? "L" : "C"}
                                                onChange={(e) => write(setPathSegmentType(info.segs, r.segIndex, e.target.value as "L" | "C"))}
                                                aria-label={`頂点${r.index} の区間の種類`}
                                            >
                                                <option value="L">直線</option>
                                                <option value="C">{r.cmd === "Q" ? "曲線（2次）" : "曲線"}</option>
                                            </select>
                                        )}
                                    </td>
                                    <td>
                                        <CommitInput numeric value={geometry.fmt(r.x)} ariaLabel={`頂点${r.index} x`} onCommit={(t) => num(t) !== null && write(setPathVertex(info.segs, r.segIndex, num(t)!, r.y))} />
                                    </td>
                                    <td>
                                        <CommitInput numeric value={geometry.fmt(r.y)} ariaLabel={`頂点${r.index} y`} onCommit={(t) => num(t) !== null && write(setPathVertex(info.segs, r.segIndex, r.x, num(t)!))} />
                                    </td>
                                    <td className="nowrap">
                                        <button type="button" className="mini" title="後ろに頂点を足す（曲線は形を変えずに分割）" onClick={() => write(addPathVertexAfter(info.segs, r.segIndex))}>
                                            ＋
                                        </button>
                                        <button type="button" className="mini" title="頂点を消す" onClick={() => write(deletePathVertexAt(info.segs, r.segIndex))}>
                                            ×
                                        </button>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                    <p className="muted small">円弧の半径・回転などは d を直接編集してください。</p>
                </>
            )}
        </section>
    );
}

"use client";
// ============================================================
// defs のグラデーション（linearGradient / radialGradient）の stop の編集（spec.md §4「グラデーションは入力欄で編集」）。
// stop の追加・削除・色（stop-color）・位置（offset）・不透明度（stop-opacity）。
// グラデーション自体の属性（x1 など）は定義表の欄で編集する。
// ============================================================
import type { SvgDocument } from "@/src/model";
import { CommitInput, ColorInput } from "./inputs";

export interface GradientEditorProps {
    doc: SvgDocument;
    elementId: string;
    /** stop を選んで入力欄で開く */
    onSelect: (id: string) => void;
}

export default function GradientEditor({ doc, elementId, onSelect }: GradientEditorProps) {
    const stops = doc.childIds(elementId).filter((id) => doc.getElement(id)?.localName === "stop");
    const set = (id: string, name: string, text: string) => doc.setAttribute(id, name, text.trim() === "" ? null : text.trim());
    // style に stop-color を書いている stop は、属性より style が優先される
    const styleColor = (id: string) => /stop-color\s*:/.test(doc.getAttribute(id, "style") ?? "");
    return (
        <section className="panel-section" data-testid="gradient-editor">
            <h3>グラデーションの色（stop {stops.length} 個）</h3>
            <table className="vertex-table">
                <thead>
                    <tr>
                        <th>位置</th>
                        <th>色</th>
                        <th>不透明度</th>
                        <th />
                    </tr>
                </thead>
                <tbody>
                    {stops.map((id, i) => (
                        <tr key={id}>
                            <td>
                                <CommitInput value={doc.getAttribute(id, "offset")} onCommit={(t) => set(id, "offset", t)} placeholder="0" ariaLabel={`stop${i} の位置`} />
                            </td>
                            <td>
                                <ColorInput value={doc.getAttribute(id, "stop-color")} onCommit={(t) => set(id, "stop-color", t)} placeholder="black" ariaLabel={`stop${i} の色`} />
                                {styleColor(id) && <div className="note-warning small">style の stop-color が優先されます</div>}
                            </td>
                            <td>
                                <CommitInput numeric value={doc.getAttribute(id, "stop-opacity")} onCommit={(t) => set(id, "stop-opacity", t)} placeholder="1" ariaLabel={`stop${i} の不透明度`} />
                            </td>
                            <td className="nowrap">
                                <button type="button" className="mini" title="stop を選ぶ" onClick={() => onSelect(id)}>
                                    選
                                </button>
                                <button type="button" className="mini" title="stop を消す" onClick={() => doc.remove([id])}>
                                    ×
                                </button>
                            </td>
                        </tr>
                    ))}
                </tbody>
            </table>
            <button
                type="button"
                onClick={() => doc.insertXml('<stop offset="100%" stop-color="#ffffff"/>', { parentId: elementId })}
                data-testid="add-stop"
            >
                stop を足す
            </button>
            <p className="muted small">mulShadow で使うグラデーションの stop の色は #RRGGBB・#RGB・rgb()・rgba() だけが読まれます。</p>
        </section>
    );
}

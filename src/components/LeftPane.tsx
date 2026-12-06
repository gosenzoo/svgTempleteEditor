"use client";
// ============================================================
// 左の欄（段階4b）: 要素ツリー（spec.md §6.1）と変数リストのパネル（§8.1）をタブで切り替える。
// ============================================================
import { useState } from "react";
import { useEditorState } from "@/src/editor/react";
import ElementTree from "./ElementTree";
import VariablePanel from "./VariablePanel";

export default function LeftPane() {
    const [tab, setTab] = useState<"tree" | "vars">("tree");
    const { drawParams } = useEditorState();
    return (
        <div className="left-pane">
            <div className="left-tabs" role="tablist">
                <button type="button" role="tab" aria-selected={tab === "tree"} className={tab === "tree" ? "active" : undefined} onClick={() => setTab("tree")} data-testid="left-tab-tree">
                    要素
                </button>
                <button type="button" role="tab" aria-selected={tab === "vars"} className={tab === "vars" ? "active" : undefined} onClick={() => setTab("vars")} data-testid="left-tab-vars">
                    変数リスト{!drawParams && <span className="tab-warn" title="変数リストが読み込まれていません">!</span>}
                    {drawParams?.original !== undefined && <span className="tab-edited" title="値を書き換えています">*</span>}
                </button>
            </div>
            <div className="left-body">{tab === "tree" ? <ElementTree /> : <VariablePanel />}</div>
        </div>
    );
}

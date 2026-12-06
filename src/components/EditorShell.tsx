// ============================================================
// 画面の骨組み（spec.md §6 の配置）。
//   上: メニュー / 左: 要素ツリー / 中央: キャンバス / 右: パラメータ / 下: 警告の一覧
// 段階2c から各領域に本物の部品（MenuBar / ElementTree / CanvasArea / ParamPanel / IssueList）を差し込む（Editor.tsx）。
// ============================================================
import type { ReactNode } from "react";

export interface EditorShellProps {
    /** 上のメニュー */
    menu: ReactNode;
    /** 左の要素ツリー */
    tree: ReactNode;
    /** 中央のキャンバス */
    canvas: ReactNode;
    /** 右のパラメータ入力欄 */
    params: ReactNode;
    /** 下の警告の一覧 */
    warnings: ReactNode;
}

export default function EditorShell({ menu, tree, canvas, params, warnings }: EditorShellProps) {
    return (
        <div className="shell">
            <header className="shell-menu">{menu}</header>
            <aside className="shell-tree" aria-label="要素ツリー">
                {tree}
            </aside>
            <main className="shell-canvas" aria-label="キャンバス">
                {canvas}
            </main>
            <aside className="shell-params" aria-label="パラメータ">
                {params}
            </aside>
            <footer className="shell-warnings" aria-label="警告の一覧">
                {warnings}
            </footer>
        </div>
    );
}

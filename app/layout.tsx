// ============================================================
// ルートのレイアウト。フォントの読み込みは engineAdapter が行う（Next.js に依存させないため）。
// スタイル: globals.css（骨組み）と editor.css（エディタの部品）。
// ============================================================
import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import "./editor.css";

export const metadata: Metadata = {
    title: "svgTempleteEditor",
    description: "LCD 描画機構用テンプレートSVGのエディタ",
};

export default function RootLayout({ children }: { children: ReactNode }) {
    return (
        <html lang="ja">
            <body>{children}</body>
        </html>
    );
}

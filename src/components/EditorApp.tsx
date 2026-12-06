"use client";
// ============================================================
// エディタをブラウザでだけ描く入口。文書モデルは DOMParser を使うので、サーバー側の事前描画では作らない。
// （App Router では ssr: false の dynamic はクライアント部品の中でだけ使える）
// ============================================================
import dynamic from "next/dynamic";

const Editor = dynamic(() => import("./Editor"), {
    ssr: false,
    loading: () => <div className="loading-screen">エディタを読み込み中…</div>,
});

export default function EditorApp() {
    return <Editor />;
}

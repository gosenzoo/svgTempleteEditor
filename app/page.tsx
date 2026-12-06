// ============================================================
// トップページ。エディタ画面（段階2c）を表示する。
// 文書モデル・描画機構はブラウザでしか動かないので、中身はクライアント部品（EditorApp → Editor）に置く。
// ============================================================
import EditorApp from "@/src/components/EditorApp";

export default function Page() {
    return <EditorApp />;
}

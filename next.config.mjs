/** @type {import('next').NextConfig} */
const nextConfig = {
    // サーバー側の処理は持たない（spec.md §2）。描画機構は public/engine/ から静的に配信する
    reactStrictMode: true,
    // 確認作業で2つ目の開発サーバーを動かすとき、.next を共有して壊さないよう出力先を変えられる（段階7）。
    // 例: SVGTE_DIST_DIR=.next-e2e npx next dev -p 3127
    distDir: process.env.SVGTE_DIST_DIR || ".next",
};

export default nextConfig;

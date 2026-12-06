# CLAUDE.md

LCD再現アプリ（trainLCD）の描画機構が読むテンプレートSVGを、GUIで作成・編集するアプリ。仕様は `spec.md`。

## 開発フロー

機能追加・変更・バグ修正は、必ず次の順で進める。

1. **`spec.md` を先に更新する**
2. **ユーザーに確認をとる** — 承認を得てからコード修正に進む
3. **コードを修正する** — 詳細設計は `docs/design/` に書く

## 分担

- 上位設計（`spec.md`）と受入試験（`docs/acceptance.md`）: Fable
- 詳細設計・実装・単体試験: Opus

## 守ること

- 流用元 `C:\document\dev\trainLCD_claude\trainLCD_claude` は**読み取り専用**。絶対に編集しない。
- `public/engine/` は流用元 `public/Drawer/src` のコピー。エディタの都合で書き換えない。直す場合は `public/engine/CHANGES.md` に差分と理由を記録する。
- エンジンを呼ぶのは `src/engineAdapter/` だけ。`src/schema/`・`src/model/`・`src/validate/` は React / Next.js に依存させない。
- 要素・属性の仕様は、流用元の文書ではなく `docs/survey/`（コードからの調査結果）を根拠にする。
- ソースコードには要所に**日本語**でコメントを書く。既存のコメントは、内容が変わる場合や誤りがある場合を除き改変しない。
- 属性を追加・変更したら `src/schema/` の定義表を直し、`docs/manual.md` を生成し直す。

## コマンド

```bash
npm run dev      # 開発サーバー起動
npm run build    # 本番ビルド
npm run lint     # リント
npm run test     # 単体試験
```

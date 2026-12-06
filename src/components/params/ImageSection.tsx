"use client";
// ============================================================
// 固定画像（種類 image）の操作（spec.md §9）: 画像の差し替え、元の大きさに戻す、
// 埋め込み後の大きさの表示と注意。縦横比を保つ（data-keep-ratio）は位置と大きさの欄にある
// （オンのとき width / height の片方を変えるともう片方も追従する。ParamPanel の書き込みで処理）。
// 段階6: 下絵の画像（lcdParts の無い <image>）にも使う。固定画像 ⇔ 下絵の切り替え（lcdParts="static" の付け外し）。
// ============================================================
import { estimateDataUrlBytes, geometry, getNaturalSize, isKeepRatio, naturalSizeAttrs, type SvgDocument } from "@/src/model";
import { useEffect, useState } from "react";
import { formatBytes, imageRoleToggle, LARGE_IMAGE_BYTES, pickImage, probeImage } from "@/src/editor";

export interface ImageSectionProps {
    doc: SvgDocument;
    elementId: string;
    /** 失敗などのお知らせ */
    notify: (level: "info" | "warning" | "error", message: string) => void;
}

export default function ImageSection({ doc, elementId, notify }: ImageSectionProps) {
    const el = doc.getElement(elementId);
    const hrefName = el ? (el.hasAttribute("href") ? "href" : el.getAttributeNames().find((n) => n.endsWith(":href")) ?? "href") : "href";
    const href = el?.getAttribute(hrefName) ?? "";
    // 画像を読み込めるか（受入試験の不具合3。編集表示と同じく、相対パスはこのページの URL が基準）
    const [broken, setBroken] = useState<{ href: string; failed: boolean } | null>(null);
    useEffect(() => {
        let alive = true;
        probeImage(href, document.baseURI).then((ok) => {
            if (alive) setBroken({ href, failed: !ok });
        });
        return () => {
            alive = false;
        };
    }, [href]);
    if (!el) return null;
    const loadFailed = broken !== null && broken.href === href && broken.failed;
    const bytes = href.startsWith("data:") ? estimateDataUrlBytes(href) : 0;
    const natural = getNaturalSize(el);
    const isUnderlay = doc.kindOf(elementId) === "underlay";
    const toggle = imageRoleToggle(doc, elementId);
    // 固定画像 ⇔ 下絵の切り替え（段階6）
    const switchRole = () => {
        if (toggle.to === null) {
            notify("warning", toggle.reason);
            return;
        }
        const r = doc.setAttributes(elementId, toggle.attrs);
        if (!r.ok) notify("error", r.message);
        else notify("info", toggle.to === "underlay" ? "下絵にしました（描画されません）" : "固定画像にしました（描画されます）");
    };

    // 画像を差し替える（位置は保つ。縦横比を保つ設定なら、幅を保って高さを新しい比率に合わせる）
    const replace = async () => {
        try {
            const img = await pickImage();
            if (!img) return;
            const attrs: Record<string, string | null> = {
                [hrefName]: img.dataUrl,
                "data-natural-width": geometry.fmt(img.width),
                "data-natural-height": geometry.fmt(img.height),
            };
            const w = geometry.parseNum(el.getAttribute("width"));
            if (isKeepRatio(el) && w !== null && img.width > 0) attrs.height = geometry.fmt((w * img.height) / img.width);
            const r = doc.setAttributes(elementId, attrs);
            if (!r.ok) notify("error", r.message);
        } catch (e) {
            notify("error", `画像を読み込めません: ${String(e)}`);
        }
    };

    const resetSize = () => {
        const attrs = naturalSizeAttrs(el);
        if (!attrs) {
            notify("warning", "元の大きさが分かりません（data-natural-width / height がありません）");
            return;
        }
        doc.setAttributes(elementId, attrs);
    };

    return (
        <section className="panel-section" data-testid="image-section">
            <h3>{isUnderlay ? "下絵の画像" : "固定画像"}</h3>
            {isUnderlay && <div className="muted small">下絵は描画されません。キャンバスの上の欄の「下絵」で表示の切り替えと不透明度を変えられます（エディタ上だけ）。</div>}
            <dl className="info">
                <dt>元の大きさ</dt>
                <dd>{natural ? `${natural.width} × ${natural.height}` : "不明"}</dd>
                <dt>埋め込み</dt>
                <dd>{href.startsWith("data:") ? formatBytes(bytes) : href ? "外部の参照（埋め込みではない）" : "画像なし"}</dd>
            </dl>
            {loadFailed && (
                <div className="note-warning" data-testid="image-load-failed">
                    画像を読み込めません（相対パスはこのページの URL が基準になります）
                </div>
            )}
            {bytes >= LARGE_IMAGE_BYTES && (
                <div className="note-warning">埋め込んだ画像が大きいため、SVG が {formatBytes(bytes)} 以上大きくなります。小さくした画像を使うことを勧めます。</div>
            )}
            {!href.startsWith("data:") && href && !isUnderlay && <div className="note-warning">相対パスはテンプレートの場所ではなく表示するページを基準に解決されます。埋め込みを使ってください。</div>}
            <div className="button-row">
                <button type="button" onClick={replace}>
                    画像を差し替え…
                </button>
                <button type="button" onClick={resetSize} disabled={!natural}>
                    元の大きさに戻す
                </button>
                <button
                    type="button"
                    onClick={switchRole}
                    disabled={toggle.to === null}
                    title={toggle.to === null ? toggle.reason : toggle.to === "underlay" ? "lcdParts=\"static\" を外して下絵にする（描画されない）" : "lcdParts=\"static\" を付けて固定画像にする（描画される）"}
                    data-testid="image-role-toggle"
                >
                    {isUnderlay ? "固定画像にする" : "下絵にする"}
                </button>
            </div>
        </section>
    );
}

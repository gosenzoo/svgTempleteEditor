// 読み込めない画像の枠（受入試験の不具合3）の試験
import { afterEach, describe, expect, it } from "vitest";
import {
    applyBrokenImagePlaceholder,
    BROKEN_IMAGE_ATTR,
    BROKEN_IMAGE_TEXT,
    clearBrokenImagePlaceholder,
    resetBrokenImageCache,
    watchBrokenImages,
} from "./brokenImage";

const SVG_NS = "http://www.w3.org/2000/svg";

function make(attrs: Record<string, string>) {
    const svg = document.createElementNS(SVG_NS, "svg");
    const img = document.createElementNS(SVG_NS, "image");
    for (const [k, v] of Object.entries(attrs)) img.setAttribute(k, v);
    svg.appendChild(img);
    return { svg, img };
}

afterEach(() => resetBrokenImageCache());

describe("読み込めない画像の枠", () => {
    it("画像を見えなくし（要素は残す）、直後に破線の枠と文字を入れる。2回目は何もしない", () => {
        const { svg, img } = make({ href: "./x.png", x: "10", y: "20", width: "300", height: "200", transform: "translate(5 0)" });
        applyBrokenImagePlaceholder(img);
        applyBrokenImagePlaceholder(img);
        expect(img.getAttribute("opacity")).toBe("0");
        const gs = svg.querySelectorAll(`[${BROKEN_IMAGE_ATTR}]`);
        expect(gs.length).toBe(1);
        const g = gs[0];
        expect(g.previousElementSibling).toBe(img);
        expect(g.getAttribute("pointer-events")).toBe("none");
        expect(g.getAttribute("transform")).toBe("translate(5 0)");
        const rect = g.querySelector("rect")!;
        expect([rect.getAttribute("x"), rect.getAttribute("y"), rect.getAttribute("width"), rect.getAttribute("height")]).toEqual(["10", "20", "300", "200"]);
        expect(rect.getAttribute("stroke-dasharray")).toBeTruthy();
        expect(g.querySelector("text")!.textContent).toBe(BROKEN_IMAGE_TEXT);
        clearBrokenImagePlaceholder(img);
        expect(svg.querySelector(`[${BROKEN_IMAGE_ATTR}]`)).toBeNull();
        expect(img.hasAttribute("opacity")).toBe(false);
    });

    it("非表示の画像は枠も非表示", () => {
        const { svg, img } = make({ href: "./x.png", width: "10", height: "10", display: "none" });
        applyBrokenImagePlaceholder(img);
        expect(svg.querySelector(`[${BROKEN_IMAGE_ATTR}]`)!.getAttribute("display")).toBe("none");
    });

    it("error で枠にし、同じ URL は次の複製で最初から枠にする。load で戻す（元の opacity も）", () => {
        const a = make({ href: "./missing.png", width: "10", height: "10" });
        const off = watchBrokenImages(a.svg, "http://localhost/");
        a.img.dispatchEvent(new Event("error"));
        expect(a.svg.querySelector(`[${BROKEN_IMAGE_ATTR}]`)).not.toBeNull();
        off();
        const b = make({ href: "http://localhost/missing.png", width: "10", height: "10", opacity: "0.5" });
        watchBrokenImages(b.svg, "http://localhost/");
        expect(b.svg.querySelector(`[${BROKEN_IMAGE_ATTR}]`)).not.toBeNull();
        b.img.dispatchEvent(new Event("load"));
        expect(b.svg.querySelector(`[${BROKEN_IMAGE_ATTR}]`)).toBeNull();
        expect(b.img.getAttribute("opacity")).toBe("0.5");
        // 読み込めたので次は枠にしない
        const c = make({ href: "./missing.png", width: "10", height: "10" });
        watchBrokenImages(c.svg, "http://localhost/");
        expect(c.svg.querySelector(`[${BROKEN_IMAGE_ATTR}]`)).toBeNull();
    });

    it("href の無い画像は見張らない", () => {
        const { svg, img } = make({ width: "10", height: "10" });
        watchBrokenImages(svg, "http://localhost/");
        img.dispatchEvent(new Event("error"));
        expect(svg.querySelector(`[${BROKEN_IMAGE_ATTR}]`)).toBeNull();
    });
});

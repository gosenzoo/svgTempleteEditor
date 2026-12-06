// ============================================================
// 受入試験 1・2: 全テンプレートの往復（開いて何もせず保存）と、流用元の描画との一致。
// 前提: エディタの開発サーバー（BASE 既定 3130）と refServer.mjs（REF 既定 3131）が起動していること。
// ============================================================
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

const BASE = process.env.BASE || "http://localhost:3130";
const REF = process.env.REF || "http://localhost:3131";
const EDGE = process.env.EDGE || "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const OUT = process.env.E2E_OUT || path.join(os.tmpdir(), "svgte-acceptance");
fs.mkdirSync(OUT, { recursive: true });
const BODIES = ["defaultLineSVG", "doorAnim", "infoMessage", "overLineSVG", "platform", "trainTypeChange", "transfers"];
const SAMPLES = [];
for (const kind of ["tokyu", "JR_central"]) {
    SAMPLES.push(`${kind}/header/headerSVG.svg`);
    for (const b of BODIES) SAMPLES.push(`${kind}/body/${b}.svg`);
}
let failures = 0;
const check = (c, m, extra) => { if (c) console.log("  OK  ", m); else { failures++; console.log("  FAIL", m, extra ?? ""); } };

const browser = await chromium.launch({ executablePath: EDGE, headless: true });
const ed = await browser.newPage({ viewport: { width: 1600, height: 950 } });
const ref = await browser.newPage({ viewport: { width: 1000, height: 600 } });
await ref.goto(`${REF}/harness.html`);
await ref.evaluate(() => window.refReady);
const get = async (u) => (await fetch(u)).text();
// 参照側は2回描く: 1回目の描画がきっかけで日本語のフォントが読み込まれ、文字の測定値が変わるため、読み込み後の描画で比べる
const refRender = async (args) => {
    await ref.evaluate(([t, dp, il]) => window.renderRef(t, dp, il), args);
    await ref.evaluate(() => document.fonts.ready);
    await ref.waitForTimeout(300);
    return ref.evaluate(([t, dp, il]) => window.renderRef(t, dp, il), args);
};
const drawParams = JSON.parse(await get(`${REF}/ref/Drawer/drawParams.json`));
const iconList = JSON.parse(await get(`${REF}/ref/Drawer/iconList.json`));
// 時間で変わる部分（アニメーションの途中の値など）をならす
// 描画のたびに変わる自動生成の id（_mulShadow_連番、乱数つきの grad-… など）を、出現順の番号に置き換えてそろえる
const norm = (s) => {
    // 入線アニメーションの乱数つきのクラス名（ktr…-approach）もそろえる
    let t = s.replace(/\s+/g, " ").trim().replace(/ktr[a-z0-9]{6,14}/g, "ktr@");
    const all = [...t.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
    const order = [...new Set(all)].filter((id) => /^_mulShadow_\d+$|-[a-z0-9]{8,}$/.test(id));
    const byLength = [...order].sort((x, y) => y.length - x.length);
    for (const id of byLength) t = t.split(id).join("@ID" + order.indexOf(id) + "@");
    return t;
};

for (const id of SAMPLES) {
    console.log(id);
    const original = await get(`${REF}/ref/Drawer/pageInput/${id}`); // 流用元の原本
    await ed.goto(`${BASE}/?sample=${id}&fresh=1&fsapi=0&mode=preview`, { waitUntil: "load" });
    await ed.waitForFunction((f) => window.__svgte && window.__svgte.store.getState().fileName === f, id.split("/").pop(), { timeout: 90000 });
    // 1. 往復: 何もせず書き出した文字列が原本と一致
    const saved = await ed.evaluate(() => window.__svgte.store.getState().doc.serialize());
    check(saved === original, "往復で原本と文字列が一致", saved === original ? "" : `長さ ${saved.length} / ${original.length}`);
    // 2. プレビューが流用元の描画と一致
    await ed.waitForSelector('[data-testid="preview-status"][data-state="ok"]', { timeout: 60000 });
    // フォントの読み込みが済み、読み込み後の描き直しが終わるのを待つ
    await ed.evaluate(() => document.fonts.ready);
    await ed.waitForTimeout(1200);
    await ed.waitForSelector('[data-testid="preview-status"][data-state="ok"]', { timeout: 60000 });
    const edHtml = await ed.evaluate(() => document.querySelector('[data-testid="preview-svg"]').innerHTML);
    const refHtml = await refRender([original, drawParams, iconList]);
    const same = norm(edHtml) === norm(refHtml);
    check(same, `描画結果が流用元と一致（${refHtml.length} 文字）`);
    if (!same) {
        const a = norm(edHtml), b = norm(refHtml);
        let i = 0; while (i < a.length && a[i] === b[i]) i++;
        console.log("     最初の違い @" + i + "\n     ED : " + a.slice(Math.max(0, i - 80), i + 120) + "\n     REF: " + b.slice(Math.max(0, i - 80), i + 120));
    }
    const name = id.replace(/[\/.]/g, "_");
    await ed.locator('[data-testid="preview-svg"]').screenshot({ path: path.join(OUT, `ed_${name}.png`) });
    await ref.locator("#out").screenshot({ path: path.join(OUT, `ref_${name}.png`) });
}
await browser.close();
console.log(failures ? `失敗 ${failures} 件` : "すべて合格", "スクリーンショット:", OUT);
process.exit(failures ? 1 : 0);

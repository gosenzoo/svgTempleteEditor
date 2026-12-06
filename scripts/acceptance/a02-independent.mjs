// ============================================================
// 受入試験 4・5・6・8・9 の独立した確認（実装担当の e2e とは別に、受入担当が書いたもの）。
// 前提: エディタの開発サーバー（BASE 既定 3130）と refServer.mjs（REF 既定 3131）。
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
let failures = 0;
const check = (c, m, extra) => {
    if (c) console.log("  OK  ", m);
    else {
        failures++;
        console.log("  FAIL", m, extra !== undefined ? JSON.stringify(extra) : "");
    }
};

const browser = await chromium.launch({ executablePath: EDGE, headless: true });
const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("dialog", (d) => void d.accept());
const ref = await browser.newPage();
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
// 描画のたびに変わる自動生成の id と乱数つきのクラス名をそろえる
const norm = (s) => {
    let t = s.replace(/\s+/g, " ").trim().replace(/ktr[a-z0-9]{6,14}/g, "ktr@");
    const all = [...t.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
    const order = [...new Set(all)].filter((id) => /^_mulShadow_\d+$|-[a-z0-9]{8,}$/.test(id));
    for (const id of [...order].sort((x, y) => y.length - x.length)) t = t.split(id).join("@ID" + order.indexOf(id) + "@");
    return t;
};

const st = (fn, arg) => page.evaluate(fn, arg);
const attr = (id, n) => st(([i, n]) => window.__svgte.store.getState().doc.getAttribute(i, n), [id, n]);
const selectId = (id) => st((i) => window.__svgte.store.select([i]), id);
const openSample = async (id, mode = "") => {
    await page.goto(`${BASE}/?sample=${id}&fresh=1&fsapi=0${mode ? "&mode=" + mode : ""}`, { waitUntil: "load" });
    await page.waitForFunction((f) => window.__svgte && window.__svgte.store.getState().fileName === f, id.split("/").pop(), { timeout: 90000 });
    await page.waitForFunction(() => window.__svgte.store.getState().analysis && window.__svgte.store.getState().drawParams, null, { timeout: 30000 });
};
const setField = async (name, value) => {
    const loc = page.locator(`[data-testid="input-${name}"]`).first();
    await loc.fill(value);
    await loc.press("Enter");
    await page.waitForTimeout(60);
};
const waitPreview = async () => {
    await page.waitForFunction(() => {
        const e = document.querySelector('[data-testid="preview-status"]');
        return e && (e.getAttribute("data-state") === "ok" || e.getAttribute("data-state") === "error") && e.getAttribute("data-version") === String(window.__svgte.store.getState().docVersion);
    }, null, { timeout: 30000 });
    await page.waitForTimeout(200);
};
const issueCodes = async (id) => {
    await page.waitForTimeout(700); // 確認は 250ms 待ってから走る
    return st((i) => window.__svgte.store.getState().issues.filter((x) => x.elementId === i).map((x) => `${x.level}:${x.code}:${x.attr ?? ""}`), id);
};
/** 条件（el を受け取る式の文字列）に合う最初の要素の ID */
const findId = (pred) =>
    st((src) => {
        const d = window.__svgte.store.getState().doc;
        const f = new Function("el", "return " + src);
        const el = Array.from(d.root.querySelectorAll("*")).find((e) => f(e));
        return el ? d.idOf(el) : null;
    }, pred);

// ---------- 4. 全種類・全属性の欄 ----------
console.log("4. 入力欄に定義表の全属性の欄が出る（サンプルの要素を 種類×要素名×親の種類 ごとに2つずつ）");
let fieldTotal = 0;
let elemTotal = 0;
const kindsSeen = new Set();
for (const sample of ["tokyu/header/headerSVG.svg", "tokyu/body/defaultLineSVG.svg", "tokyu/body/platform.svg", "tokyu/body/trainTypeChange.svg", "tokyu/body/transfers.svg"]) {
    await openSample(sample);
    const targets = await st(() => {
        const { store, debug } = window.__svgte;
        const d = store.getState().doc;
        const seen = {};
        const out = [];
        for (const el of [d.root, ...d.root.querySelectorAll("*")]) {
            const id = d.idOf(el);
            if (!id) continue;
            const ec = debug.getElementContext(d, id);
            const key = ec.kind + "/" + el.tagName + "/" + (ec.ctx.parentKind ?? "");
            seen[key] = (seen[key] ?? 0) + 1;
            if (seen[key] <= 2) out.push({ id, key, kind: ec.kind });
        }
        return out;
    });
    const bad = [];
    for (const t of targets) {
        kindsSeen.add(t.kind);
        await selectId(t.id);
        try {
            await page.waitForSelector(`[data-testid="param-panel"][data-element-id="${t.id}"]`, { timeout: 5000 });
        } catch {
            bad.push({ key: t.key, missing: "panel" });
            continue;
        }
        const expected = await st((i) => {
            const { store, debug } = window.__svgte;
            const doc = store.getState().doc;
            const ec = debug.getElementContext(doc, i);
            const read = (n) => (n === "href" ? doc.getAttribute(i, "href") ?? doc.getAttribute(i, "xlink:href") : doc.getAttribute(i, n));
            return Array.from(new Set(debug.getAttrDefs(ec.kind, ec.ctx).map((d) => debug.buildFieldState(d, read)).filter(debug.isFieldVisible).map((f) => f.def.name)));
        }, t.id);
        const shown = await page.locator('[data-testid="param-panel"] .field[data-attr]').evaluateAll((els) => els.map((e) => e.getAttribute("data-attr")));
        const missing = expected.filter((n) => !shown.includes(n));
        fieldTotal += expected.length;
        elemTotal++;
        if (missing.length) bad.push({ key: t.key, missing });
    }
    check(bad.length === 0, `${sample}: ${targets.length} 要素で全属性の欄が出る`, bad.slice(0, 5));
}
console.log(`     確かめた要素 ${elemTotal} 個・欄 ${fieldTotal} 個・種類 ${[...kindsSeen].sort().join(", ")}`);

// ---------- 4・5. 入力欄とドラッグで値が書き出される ----------
console.log("4・5. 入力欄とドラッグの値が SVG に書き出される");
await openSample("tokyu/header/headerSVG.svg");
const original = await get(`${REF}/ref/Drawer/pageInput/tokyu/header/headerSVG.svg`);
const tb = await findId(`el.getAttribute("lcdParts")==="textBox" && !el.closest('[lcdParts="arrange"],[lcdParts="slot"],[lcd-funcDef]')`);
await selectId(tb);
await page.waitForSelector(`[data-testid="param-panel"][data-element-id="${tb}"]`);
const before = { x: Number(await attr(tb, "x")), y: Number(await attr(tb, "y")), w: Number(await attr(tb, "width")) };
await setField("x", String(before.x + 13));
check(Number(await attr(tb, "x")) === before.x + 13, "入力欄で x を変えると属性が変わる");
check((await st(() => window.__svgte.store.getState().doc.serialize())).includes(`x="${before.x + 13}"`), "書き出した SVG に入る");
// マウスでドラッグ（画面上の実際の操作）
const box = await page.locator(`[data-testid="edit-layer"] [data-eid="${tb}"]`).first().boundingBox();
const scale = box.width / before.w; // 画面の px ÷ 文書の単位
const cx = box.x + box.width / 2;
const cy = box.y + box.height / 2;
await page.mouse.move(cx, cy);
await page.mouse.down();
await page.mouse.move(cx + 20 * scale, cy + 10 * scale, { steps: 6 });
await page.mouse.up();
const after = { x: Number(await attr(tb, "x")), y: Number(await attr(tb, "y")) };
check(Math.abs(after.x - (before.x + 13 + 20)) <= 1 && Math.abs(after.y - (before.y + 10)) <= 1, "ドラッグで移動した量が属性に入る", { before, after });
check((await page.locator('[data-testid="input-x"]').first().inputValue()) === String(after.x), "入力欄の値がドラッグ後の属性と一致");
await page.keyboard.press("Control+z");
check(Number(await attr(tb, "x")) === before.x + 13 && Number(await attr(tb, "y")) === before.y, "取り消しでドラッグ1回分が戻る");
await page.keyboard.press("Control+z");
check(Number(await attr(tb, "x")) === before.x, "もう1回の取り消しで入力欄の変更が戻る");
check((await st(() => window.__svgte.store.getState().doc.serialize())) === original, "全部取り消すと原本と同じ文字列に戻る");
await page.keyboard.press("Control+y");
await page.keyboard.press("Control+y");
check(Number(await attr(tb, "x")) === after.x, "やり直しで戻る");
await page.keyboard.press("Control+z");
await page.keyboard.press("Control+z");

// ---------- 6. 確認（無効で出る・有効で出ない） ----------
console.log("6. 変数・式の確認（無効な入力で出る・有効な入力で出ない）");
const cases = [
    ["isDraw", "isStopping ==", "error", true],
    ["isDraw", "isStopping == true", null, false],
    ["isDraw", "whole.carNumber + 1 == 4", "error", true],
    ["isDraw", "noSuchVar", "warning:var-missing", true],
    ["isDraw", "whole.nowStation.numIcon.isDraw and !isTerminal", null, false],
    ["visible", "langId == 'a'", "error", true],
    ["visible", "langId == 0 or langId == 1", null, false],
    ["lcdText", "次は#{whole.nowStation.name", "error:template-unclosed", true],
    ["lcdText", "次は#{whole.nowStation.name}です", null, false],
    ["lcdText", "12:30発", "error", true],
    ["lcdText", "#{whole.noSuch}", "warning:var-missing", true],
    ["lcd-color", "red", "error:color-literal-name", true],
    ["lcd-color", "#ff0000", null, false],
    ["lcd-color", "whole.destination.numIcon.color", null, false],
];
const origAttr = {};
for (const [name, value, expect, shouldHave] of cases) {
    if (!(name in origAttr)) origAttr[name] = await attr(tb, name);
    await st(([i, n, v]) => window.__svgte.store.getState().doc.setAttribute(i, n, v), [tb, name, value]);
    const codes = (await issueCodes(tb)).filter((c) => c.endsWith(":" + name));
    const serious = codes.filter((c) => !c.startsWith("info"));
    if (shouldHave) check(serious.some((c) => c.startsWith(expect)), `${name}="${value}" → ${expect}`, codes);
    else check(serious.length === 0, `${name}="${value}" → 何も出ない`, codes);
    await st(([i, n, v]) => window.__svgte.store.getState().doc.setAttribute(i, n, v), [tb, name, origAttr[name]]);
}
// 変数リストを外すと変数の有無は確かめない
await st(([i]) => window.__svgte.store.getState().doc.setAttribute(i, "isDraw", "noSuchVar"), [tb]);
check((await issueCodes(tb)).some((c) => c.includes("var-missing")), "変数リストありでは var-missing が出る");
await page.locator("button", { hasText: "外す" }).first().click();
check(!(await issueCodes(tb)).some((c) => c.includes("var-missing")), "変数リストを外すと var-missing が出ない");
check(await st(() => window.__svgte.store.getState().issues.some((x) => x.code === "vars-not-loaded")), "変数の確認をしていない旨が出る");

// ---------- 8. 固定画像（PNG 300×200） ----------
console.log("8. 固定画像");
await openSample("tokyu/header/headerSVG.svg");
const pngPath = path.join(OUT, "acc-300x200.png");
const dataUrl = await st(() => {
    const c = document.createElement("canvas");
    c.width = 300;
    c.height = 200;
    const g = c.getContext("2d");
    g.fillStyle = "#00aa77";
    g.fillRect(0, 0, 300, 200);
    g.fillStyle = "#ffffff";
    g.fillRect(20, 20, 100, 60);
    return c.toDataURL("image/png");
});
fs.writeFileSync(pngPath, Buffer.from(dataUrl.split(",")[1], "base64"));
await st(() => window.__svgte.store.clearSelection());
await page.locator('[data-testid="tree-add"]').click();
const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.locator('[data-testid="add-image"]').click()]);
await chooser.setFiles(pngPath);
const isPng = `el.tagName==="image" && (el.getAttribute("href")||"").startsWith("data:image/png")`;
await page.waitForFunction((src) => {
    const d = window.__svgte.store.getState().doc;
    const f = new Function("el", "return " + src);
    return Array.from(d.root.querySelectorAll("*")).some((e) => f(e));
}, isPng, { timeout: 10000 });
const img = await findId(isPng);
const g4 = async () => [await attr(img, "x"), await attr(img, "y"), await attr(img, "width"), await attr(img, "height")].join(",");
check((await g4()) === "0,0,300,200", "初期の範囲は (0,0) と元画像の大きさ 300×200", await g4());
check((await attr(img, "lcdParts")) === "static" && (await attr(img, "preserveAspectRatio")) === "none", "lcdParts=static・preserveAspectRatio=none（範囲に合わせて変形）");
check((await attr(img, "href")).startsWith("data:image/png;base64,"), "base64 で埋め込み");
await selectId(img);
await page.waitForSelector('[data-testid="image-section"]');
await setField("width", "600");
check((await g4()) === "0,0,600,400", "縦横比を保つ: 幅 600 → 高さ 400", await g4());
await setField("height", "100");
check((await g4()) === "0,0,150,100", "縦横比を保つ: 高さ 100 → 幅 150", await g4());
// 比率固定を外す
const keep = page.locator('[data-testid="field-data-keep-ratio"] input[type="checkbox"]').first();
await keep.uncheck();
await setField("width", "500");
check((await g4()) === "0,0,500,100", "縦横比を保たない: 幅だけ変わる", await g4());
await keep.check();
await page.locator('[data-testid="image-section"] button', { hasText: "元の大きさに戻す" }).click();
check((await attr(img, "width")) === "300" && (await attr(img, "height")) === "200", "元の大きさに戻す");
await setField("x", "700");
await setField("y", "20");
// 右下のハンドルを斜めでなく横へドラッグしても比率 3:2 を保つ
const hb = await page.locator('[data-testid="handle-se"]').boundingBox();
if (hb) {
    await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
    await page.mouse.down();
    await page.mouse.move(hb.x + 80, hb.y + 4, { steps: 6 });
    await page.mouse.up();
    const w = Number(await attr(img, "width"));
    const h = Number(await attr(img, "height"));
    check(w !== 300 && Math.abs(w / h - 1.5) < 0.02, "ハンドルのドラッグでも縦横比 3:2 を保つ", { w, h });
    await page.keyboard.press("Control+z");
} else check(false, "右下のハンドルが見つからない");
// プレビューに描かれる
await page.locator('[data-testid="mode-preview"]').click();
await waitPreview();
const pv = await st(() => Array.from(document.querySelectorAll('[data-testid="preview-svg"] image')).map((e) => ({ href: (e.getAttribute("href") || "").slice(0, 22), w: e.getAttribute("width"), h: e.getAttribute("height"), par: e.getAttribute("preserveAspectRatio") })));
check(pv.some((p) => p.href === "data:image/png;base64," && p.w === "300" && p.h === "200" && p.par === "none"), "プレビュー（エンジンの出力）に固定画像が描かれる", pv);
await page.screenshot({ path: path.join(OUT, "a08-image-preview.png") });

// ---------- 9. エディタで保存した SVG を流用元の描画機構で描く ----------
console.log("9. 保存した SVG を流用元のエンジンで描く");
const saved = await st(() => window.__svgte.store.getState().doc.serialize());
fs.writeFileSync(path.join(OUT, "a09-saved-header.svg"), saved);
await st(() => document.fonts.ready);
await page.waitForTimeout(1200);
await waitPreview();
const edHtml = await st(() => document.querySelector('[data-testid="preview-svg"]').innerHTML);
let refHtml = "";
let refErr = null;
try {
    refHtml = await refRender([saved, drawParams, iconList]);
} catch (e) {
    refErr = String(e);
}
check(!refErr && refHtml.includes("data:image/png;base64,"), "流用元のエンジンでエラーなく描け、固定画像も出る", refErr);
check(norm(edHtml) === norm(refHtml), "エディタのプレビューと同じ描画結果");
if (norm(edHtml) !== norm(refHtml)) {
    const a = norm(edHtml);
    const b = norm(refHtml);
    let i = 0;
    while (i < a.length && a[i] === b[i]) i++;
    console.log("     最初の違い @" + i + " / " + a.length + " / " + b.length + "\n     ED : " + a.slice(Math.max(0, i - 100), i + 140) + "\n     REF: " + b.slice(Math.max(0, i - 100), i + 140));
    console.log("     変数リスト:", await st(() => { const s = window.__svgte.store.getState(); return s.drawParams ? s.drawParams.source : null; }));
}
await ref.locator("#out").screenshot({ path: path.join(OUT, "a09-ref-render.png") });
// e2e（kinds.mjs）が画面の操作だけで作ったテンプレートがあれば、それも流用元のエンジンで描く
const kh = process.env.KINDS_HEADER;
if (kh && fs.existsSync(kh)) {
    const t = fs.readFileSync(kh, "utf8");
    let err = null;
    let html = "";
    try {
        html = await refRender([t, drawParams, iconList]);
    } catch (e) {
        err = String(e);
    }
    check(!err && html.length > 500 && /<image/.test(html) && /<text/.test(html), "新規から画面の操作で作ったテンプレート（関数・arrange・固定画像）が流用元のエンジンで描ける", err ?? html.length);
    await ref.locator("#out").screenshot({ path: path.join(OUT, "a09-ref-kinds-header.png") });
}
check(errors.length === 0, "ページのエラーなし", errors.slice(0, 3));
await browser.close();
console.log(failures ? `失敗 ${failures} 件` : "すべて合格");
process.exit(failures ? 1 : 0);

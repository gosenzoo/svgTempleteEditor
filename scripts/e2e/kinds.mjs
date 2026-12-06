// ============================================================
// 段階6（spec.md §4 の全種類の仕上げ）の操作確認。ヘッドレスの Edge で実際に操作して確かめる。
// docs/design/06-finishing.md §7 の表（種類 × ①追加 ②入力欄 ③編集表示 ④プレビュー）を作る。
//
// 使い方:
//   1. 開発サーバーを起動する（例: npx next dev -p 3126）
//   2. node scripts/e2e/kinds.mjs
//      環境変数: BASE（既定 http://localhost:3126）、EDGE、E2E_OUT（スクリーンショットと保存したSVGの置き場所）
// 終了コード: 失敗が1つでもあれば 1。
// 確かめること:
//   K. 新規の文書に、ツリーの「＋追加」で全種類を置き（置ける場所でだけ候補に出る）、入力欄に定義表の全属性の欄が出ること、
//      編集表示で見える・選べる・（対象なら）ドラッグで動く、プレビューに描かれる（下絵は描かれない）
//   R. 参照の選択（乗算影の名前・グラデーション・プリセット・関数名）、固定画像 ⇔ 下絵、固定画像の項目（spec §9）
//   V. 頂点の一覧とキャンバスの頂点の連動、入力欄の「頂点を編集」、ドラッグ中の Esc
//   M. 未保存の印（取り消しで保存時点に戻ると消える）、変数リストの配列の要素・キーの追加と削除、非表示はプレビューに効かない旨
//   H. 新規 → 画面の操作だけでヘッダー風のテンプレートを作り、保存（ダウンロード）→ 開き直し → プレビュー
// ============================================================
import { chromium } from "playwright-core";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = process.env.BASE || "http://localhost:3126";
const EDGE = process.env.EDGE || "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const OUT = process.env.E2E_OUT || path.join(os.tmpdir(), "svgte-e2e");
fs.mkdirSync(OUT, { recursive: true });

let failures = 0;
const check = (cond, msg, extra) => {
    if (cond) console.log("  OK  ", msg);
    else {
        failures++;
        console.log("  FAIL", msg, extra !== undefined ? JSON.stringify(extra).slice(0, 300) : "");
    }
    return !!cond;
};

// 試験用の画像（200×100 の SVG と 120×60 の SVG）
const IMG_FILE = path.join(OUT, "kinds-img.svg");
fs.writeFileSync(IMG_FILE, '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><rect width="200" height="100" fill="#3c9"/><circle cx="100" cy="50" r="40" fill="#fff"/></svg>');
const IMG_FILE2 = path.join(OUT, "kinds-img2.svg");
fs.writeFileSync(IMG_FILE2, '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="60"><rect width="120" height="60" fill="#c39"/></svg>');

const browser = await chromium.launch({ executablePath: EDGE, headless: true });
const context = await browser.newContext({ viewport: { width: 1600, height: 950 }, acceptDownloads: true });
const page = await context.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => {
    if (m.type() === "error" && !/Failed to load resource|404/.test(m.text())) errors.push("console: " + m.text());
});
page.on("dialog", (d) => void (d.type() === "prompt" ? d.accept(globalThis.__promptAnswer ?? "") : d.accept()));

// ---- 補助 ----
const st = (fn, arg) => page.evaluate(fn, arg);
const shot = (name) => page.screenshot({ path: path.join(OUT, name) });
const sel = () => st(() => window.__svgte.store.getState().selection);
const primary = async () => (await sel()).slice(-1)[0] ?? null;
const kindOf = (id) => st((i) => window.__svgte.store.getState().doc.kindOf(i), id);
const attr = (id, n) => st(([i, n]) => window.__svgte.store.getState().doc.getAttribute(i, n), [id, n]);
const setMode = (m) => page.locator(`[data-testid="mode-${m}"]`).click();
const clearSel = () => st(() => window.__svgte.store.clearSelection());
const selectId = (id) => st((i) => window.__svgte.store.select([i]), id);
const waitPreview = async () => {
    await page.waitForFunction(() => {
        const e = document.querySelector('[data-testid="preview-status"]');
        return e && (e.getAttribute("data-state") === "ok" || e.getAttribute("data-state") === "error") && e.getAttribute("data-version") === String(window.__svgte.store.getState().docVersion);
    }, null, { timeout: 30000 });
    await page.waitForTimeout(150);
};
/** ツリーの「＋追加」のメニューに出る種類（data-testid の add- の後ろ） */
const addMenuKinds = async () => {
    await page.locator('[data-testid="tree-add"]').click();
    const ids = await page.locator('[data-testid="add-menu"] [data-testid^="add-"]').evaluateAll((els) => els.map((e) => e.getAttribute("data-testid").slice(4)));
    await page.locator('[data-testid="tree-add"]').click();
    return ids;
};
/** ツリーの「＋追加」から種類を足す（画像はファイルを選ぶ）。足した要素の ID */
const add = async (kind, file) => {
    await page.locator('[data-testid="tree-add"]').click();
    if (file) {
        const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.locator(`[data-testid="add-${kind}"]`).click()]);
        await chooser.setFiles(file);
        await page.waitForFunction((k) => {
            const s = window.__svgte.store.getState();
            const id = s.selection[s.selection.length - 1];
            return id && (s.doc.kindOf(id) === k || (k === "underlay" && s.doc.kindOf(id) === "underlay"));
        }, kind === "image" ? "image" : kind, { timeout: 10000 });
    } else {
        await page.locator(`[data-testid="add-${kind}"]`).click();
    }
    await page.waitForTimeout(80);
    return primary();
};
/** 入力欄の文字の欄に書いて確定する */
const setField = async (name, value) => {
    const loc = page.locator(`[data-testid="input-${name}"]`).first();
    await loc.fill(value);
    await loc.press("Enter");
    await page.waitForTimeout(40);
};
/** ② 入力欄に定義表の全属性の欄が出ているか（効かない属性で値の無いものは出さない決まり） */
const fieldsOk = async (id) => {
    await page.waitForSelector(`[data-testid="param-panel"][data-element-id="${id}"]`, { timeout: 5000 });
    const expected = await st((i) => {
        const { store, debug } = window.__svgte;
        const doc = store.getState().doc;
        const ec = debug.getElementContext(doc, i);
        const read = (n) => (n === "href" ? doc.getAttribute(i, "href") ?? doc.getAttribute(i, "xlink:href") : doc.getAttribute(i, n));
        return Array.from(new Set(debug.getAttrDefs(ec.kind, ec.ctx).map((d) => debug.buildFieldState(d, read)).filter(debug.isFieldVisible).map((f) => f.def.name))).sort();
    }, id);
    const shown = await page.locator('[data-testid="param-panel"] .field[data-attr]').evaluateAll((els) => Array.from(new Set(els.map((e) => e.getAttribute("data-attr")))).sort());
    const missing = expected.filter((n) => !shown.includes(n));
    return { ok: missing.length === 0 && expected.length > 0, missing, count: expected.length };
};
/** ③ 編集表示で見えるか（範囲が 0 でない。生成部品は目印） */
const visibleInEdit = (id) =>
    st((i) => {
        const el = document.querySelector(`[data-testid="edit-layer"] [data-eid="${i}"]`);
        if (!el) return false;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && getComputedStyle(el).display !== "none";
    }, id);
/** 要素の中心（画面の座標。編集表示の要素の範囲） */
const centerOf = (id, fx = 0.5, fy = 0.5) =>
    st(([i, fx, fy]) => {
        const el = document.querySelector(`[data-testid="edit-layer"] [data-eid="${i}"]`);
        const r = el.getBoundingClientRect();
        return { x: r.left + r.width * fx, y: r.top + r.height * fy };
    }, [id, fx, fy]);
/** ③ キャンバスで選べるか。編集表示で押す → 選ばれなければ重ね表示で同じ所を押し直して順送り */
const selectableOnCanvas = async (id, fx = 0.5, fy = 0.5) => {
    await clearSel();
    const p = await centerOf(id, fx, fy);
    await page.mouse.click(p.x, p.y);
    await page.waitForTimeout(60);
    if ((await sel()).includes(id)) return "edit";
    await setMode("overlay");
    for (let k = 0; k < 6; k++) {
        await page.mouse.click(p.x, p.y);
        await page.waitForTimeout(60);
        if ((await sel()).includes(id)) {
            await setMode("edit");
            return "overlay";
        }
    }
    await setMode("edit");
    return null;
};
/** ③ ドラッグで動くか（選んでから中心を 40px 右へ）。動いた量（文書の単位）を返し、取り消す */
const dragMoves = async (id, fx = 0.5, fy = 0.5) => {
    await selectId(id);
    const before = await st((i) => window.__svgte.store.getState().doc.getBBox(i)?.box ?? null, id);
    const p = await centerOf(id, fx, fy);
    await page.mouse.move(p.x, p.y);
    await page.mouse.down();
    await page.mouse.move(p.x + 20, p.y, { steps: 3 });
    await page.mouse.move(p.x + 40, p.y, { steps: 3 });
    await page.mouse.up();
    await page.waitForTimeout(60);
    const after = await st((i) => window.__svgte.store.getState().doc.getBBox(i)?.box ?? null, id);
    const dx = before && after ? after.x - before.x : 0;
    if (dx !== 0) await page.keyboard.press("Control+z");
    return dx;
};

const table = [];
const row = (kind, r) => table.push({ kind, ...r });

// ============================================================
console.log("K. 全種類の追加・入力欄・編集表示・プレビュー");
await page.goto(`${BASE}/?fresh=1&fsapi=0`, { waitUntil: "load" });
await page.waitForFunction(() => window.__svgte && window.__svgte.store.getState().drawParams, null, { timeout: 90000 });
await page.waitForFunction(() => window.__svgte.store.getState().analysis, null, { timeout: 30000 });

// ① 置ける場所でだけ候補に出る
const rootKinds = await addMenuKinds();
check(
    ["static", "image", "textBox", "text", "numbering", "group", "arrange", "slot", "generate", "funcCall", "mulShadow", "funcDef", "defs", "underlay"].every((k) => rootKinds.includes(k)) &&
        !rootKinds.some((k) => ["textArea", "textLine", "groupArea", "arrangeArea", "slotArea", "funcArea", "defsItem"].includes(k) || k.startsWith("defs-")),
    "svg 直下の候補",
    rootKinds,
);

// 図形（static）
const rStatic = await add("static");
await setField("x", "40");
await setField("y", "40");
await setField("fill", "#3366cc");
row("図形（static）", { add: (await kindOf(rStatic)) === "static", fields: await fieldsOk(rStatic) });
// defs と グラデーション・フィルター
await clearSel();
const rDefs = await add("defs");
row("定義（defs）", { add: (await kindOf(rDefs)) === "defs", fields: await fieldsOk(rDefs) });
const defsKinds = await addMenuKinds();
check(defsKinds.join(",") === "defs-linearGradient,defs-radialGradient,defs-filter", "defs の中の候補はグラデーション・フィルターだけ", defsKinds);
await page.locator('[data-testid="tree-add"]').click();
await page.locator('[data-testid="add-defs-linearGradient"]').click();
const rLin = await primary();
check((await page.locator('[data-testid="gradient-editor"]').count()) === 1, "線形グラデーションの stop を入力欄で編集できる");
row("defs: linearGradient", { add: (await attr(rLin, "id")) === "gradient1", fields: await fieldsOk(rLin) });
await selectId(rDefs);
await page.locator('[data-testid="tree-add"]').click();
await page.locator('[data-testid="add-defs-radialGradient"]').click();
const rRad = await primary();
row("defs: radialGradient", { add: (await st((i) => window.__svgte.store.getState().doc.getElement(i).localName, rRad)) === "radialGradient", fields: await fieldsOk(rRad) });
await selectId(rDefs);
await page.locator('[data-testid="tree-add"]').click();
await page.locator('[data-testid="add-defs-filter"]').click();
const rFil = await primary();
check((await page.locator('[data-testid="source-text"]').inputValue()).includes("<filter"), "フィルターはソース編集で中身を書ける");
row("defs: filter", { add: (await attr(rFil, "id")) === "filter1", fields: await fieldsOk(rFil) });
// 図形の fill にグラデーションを選ぶ（参照の選択）
await selectId(rStatic);
await page.locator('[data-testid="ref-select-fill"]').selectOption("url(#gradient1)");
check((await attr(rStatic, "fill")) === "url(#gradient1)", "色の欄で url(#id) をグラデーションから選べる");
await setField("fill", "#3366cc");
// 2つ目の図形にフィルター
await clearSel();
const rStatic2 = await add("static");
await setField("x", "300");
await setField("y", "40");
await setField("fill", "#aa0010");
await setField("filter", "url(#filter1)").catch(() => {});
if ((await attr(rStatic2, "filter")) === null) await st((i) => window.__svgte.store.getState().doc.setAttribute(i, "filter", "url(#filter1)"), rStatic2);

// 乗算影（グラデーションも足す）
await clearSel();
const rShadow = await add("mulShadow");
const shName = await attr(rShadow, "shadowId");
row("乗算影（mulShadow）", { add: (await kindOf(rShadow)) === "mulShadow" && !!shName, fields: await fieldsOk(rShadow) });
await setField("x", "1000");
await setField("y", "900");
// 図形の shadowId を文書の中の名前から選ぶ（カンマ区切りの複数）
await selectId(rStatic);
await page.locator(`[data-testid="ref-picker-shadowId"] [data-testid="ref-option-${shName}"]`).click();
check((await attr(rStatic, "shadowId")) === shName, "shadowId を文書の中の影の名前から選べる");

// 固定画像
await clearSel();
const rImg = await add("image", IMG_FILE);
const imgBox = [await attr(rImg, "x"), await attr(rImg, "y"), await attr(rImg, "width"), await attr(rImg, "height")].join(",");
check(imgBox === "0,0,200,100", "固定画像の初期の範囲は (0,0) と元の大きさ", imgBox);
check((await attr(rImg, "preserveAspectRatio")) === "none" && (await attr(rImg, "href")).startsWith("data:image/svg+xml;base64,"), "base64 で埋め込み・preserveAspectRatio=none");
row("固定画像", { add: (await kindOf(rImg)) === "image", fields: await fieldsOk(rImg) });
await setField("x", "600");
await setField("y", "40");

// 文字枠（textBox）
await clearSel();
const rTb = await add("textBox");
await setField("lcdText", "KTB#{whole.nowStation.name}");
await setField("x", "40");
await setField("y", "200");
row("文字枠（textBox）", { add: (await kindOf(rTb)) === "textBox", fields: await fieldsOk(rTb) });

// 複数行の文字（text + textArea + textLine）
await clearSel();
const rText = await add("text");
await page.locator('[data-testid="input-lcdText"]').fill("ML1\nML2");
await page.locator('[data-testid="input-lcdText"]').blur();
await page.waitForTimeout(60);
row("複数行の文字（text）", { add: (await kindOf(rText)) === "text", fields: await fieldsOk(rText) });
const textKinds = await addMenuKinds();
check(textKinds.join(",") === "textArea,textLine", "text の中の候補は textArea・textLine だけ", textKinds);
const tChildren = await st((i) => window.__svgte.store.getState().doc.childIds(i), rText);
row("textArea", { add: (await kindOf(tChildren[0])) === "textArea", fields: await fieldsOk((await selectId(tChildren[0]), tChildren[0])) });
row("textLine", { add: (await kindOf(tChildren[1])) === "textLine", fields: await fieldsOk((await selectId(tChildren[1]), tChildren[1])) });
// 位置を動かす（text はまとめて動く）
await selectId(rText);
// 他の要素と重ならない所（y 700〜900）へ矢印キーで動かす
for (let k = 0; k < 70; k++) await page.keyboard.press("Shift+ArrowDown");

// ナンバリング（プリセットを選ぶ）
await clearSel();
const rNum = await add("numbering");
await page.waitForFunction(() => document.querySelectorAll('[data-testid="ref-select-lcd-numKey"] option').length > 3, null, { timeout: 30000 }).catch(() => {});
const presetCount = await page.locator('[data-testid="ref-select-lcd-numKey"] option').count();
check(presetCount > 3, "ナンバリングのプリセットを選択肢から選べる", presetCount);
await page.locator('[data-testid="ref-select-lcd-numKey"]').selectOption("N_tokyu").catch(() => {});
check((await attr(rNum, "lcd-numKey")) === "N_tokyu", "lcd-numKey にプリセットのキーが入る");
await setField("x", "900");
await setField("y", "40");
row("ナンバリング（numbering）", { add: (await kindOf(rNum)) === "numbering", fields: await fieldsOk(rNum) });

// グループ（group + groupArea）の中に図形
await clearSel();
const rGroup = await add("group");
row("グループ（group）", { add: (await kindOf(rGroup)) === "group", fields: await fieldsOk(rGroup) });
const rGA = (await st((i) => window.__svgte.store.getState().doc.childIds(i), rGroup))[0];
row("groupArea", { add: (await kindOf(rGA)) === "groupArea", fields: await fieldsOk((await selectId(rGA), rGA)) });
await setField("x", "1100");
await setField("y", "40");
await selectId(rGroup);
await add("static");
await setField("fill", "#aa0001");
await setField("x", "1100");
await setField("y", "40");
await setField("width", "100");

// 整列（arrange）+ lcd-arg の複製
await clearSel();
const rArr = await add("arrange");
row("整列（arrange）", { add: (await kindOf(rArr)) === "arrange", fields: await fieldsOk(rArr) });
const arrKinds = await addMenuKinds();
check(
    ["arrange", "slot", "textBox", "numbering", "static", "group", "funcCall", "image"].every((k) => arrKinds.includes(k)) && !arrKinds.includes("text") && !arrKinds.includes("generate"),
    "arrange の中の候補（text・generate は出ない）",
    arrKinds,
);
const rAA = (await st((i) => window.__svgte.store.getState().doc.childIds(i), rArr))[0];
row("arrangeArea", { add: (await kindOf(rAA)) === "arrangeArea", fields: await fieldsOk((await selectId(rAA), rAA)) });
await setField("y", "400");
await setField("width", "1800");
await selectId(rArr);
await add("textBox");
await setField("lcdText", "ROW#{$row[0].name}");
await setField("y", "400");
await setField("lcd-arg", "row:transfers.transferList");
await selectId(rArr);
await add("numbering");
await setField("y", "400");

// スロット（slot + slotArea、子は groupArea 付きの group と slotPoint）
await clearSel();
const rSlot = await add("slot");
row("スロット（slot）", { add: (await kindOf(rSlot)) === "slot", fields: await fieldsOk(rSlot) });
const slotKinds = await addMenuKinds();
check(!slotKinds.includes("static") && !slotKinds.includes("image") && !slotKinds.includes("text") && !slotKinds.includes("generate") && slotKinds.includes("group"), "slot の中の候補（static・image・text・generate は出ない）", slotKinds);
const rSA = (await st((i) => window.__svgte.store.getState().doc.childIds(i), rSlot))[0];
row("slotArea", { add: (await kindOf(rSA)) === "slotArea", fields: await fieldsOk((await selectId(rSA), rSA)) });
await setField("y", "600");
await setField("width", "900");
await selectId(rSlot);
const rSG = await add("group");
await setField("slotPoint", "1");
check((await attr(rSG, "slotPoint")) === "1", "slot の子に slotPoint を設定できる");
const rSGA = (await st((i) => window.__svgte.store.getState().doc.childIds(i), rSG))[0];
await selectId(rSGA);
await setField("y", "600");
await selectId(rSG);
await add("static");
await setField("fill", "#aa0002");
await setField("y", "600");

// 生成部品（3種類）
const genCount = {};
for (const g of ["rail", "platform", "train"]) {
    await clearSel();
    const id = await add("generate");
    await page.locator('[data-testid="input-genfunc"]').selectOption(g);
    if (g === "train") await st((i) => window.__svgte.store.getState().doc.setAttribute(i, "genfunc-params", '{"cars": 4, "baseX": 1700, "baseY": 1000}'), id);
    genCount[g] = id;
    row(`生成部品（generate: ${g}）`, { add: (await attr(id, "genfunc")) === g, fields: await fieldsOk(id) });
}

// 関数が1つも無いときに呼び出しを足そうとすると、先に関数を作るよう促す
await clearSel();
await page.locator('[data-testid="tree-add"]').click();
await page.locator('[data-testid="add-funcCall"]').click();
check(((await page.locator('[data-testid="new-func-form"]').textContent().catch(() => "")) || "").includes("先に関数を作って"), "関数が無いと呼び出しの追加で先に関数を作るよう促す");
await page.locator('[data-testid="tree-add"]').click();
// 関数定義と呼び出し
await clearSel();
await page.locator('[data-testid="tree-add"]').click();
await page.locator('[data-testid="add-funcDef"]').click();
await page.locator('[data-testid="new-func-name"]').fill("kf");
await page.locator('[data-testid="new-func-create"]').click();
const rFD = await st(() => window.__svgte.store.getState().activeTab.defId);
row("関数定義（funcDef）", { add: (await kindOf(rFD)) === "funcDef", fields: await fieldsOk((await selectId(rFD), rFD)) });
const rFA = (await st((i) => window.__svgte.store.getState().doc.childIds(i), rFD))[0];
row("funcArea", { add: (await kindOf(rFA)) === "funcArea", fields: await fieldsOk((await selectId(rFA), rFA)) });
await clearSel();
const rFS = await add("static");
await setField("fill", "#aa0003");
await page.locator('[data-testid="tab-main"]').click();
await clearSel();
await page.locator('[data-testid="tree-add"]').click();
await page.locator('[data-testid="add-funcCall"]').click();
await page.locator('[data-testid="add-funccall-kf"]').click();
const rCall = await primary();
await setField("x", "1300");
await setField("y", "600");
row("関数呼び出し（funcCall）", { add: (await kindOf(rCall)) === "funcCall", fields: await fieldsOk(rCall) });

// 下絵（画像ファイル）
await clearSel();
const rUnder = await add("underlay", IMG_FILE2);
row("下絵", { add: (await kindOf(rUnder)) === "underlay" && (await attr(rUnder, "lcdParts")) === null, fields: await fieldsOk(rUnder) });
await setField("x", "1500");
await setField("y", "800");
await shot("k01-all-kinds-edit.png");

// ③ 編集表示で見える・選べる・ドラッグできる
const edits = [
    ["図形（static）", rStatic, true],
    ["固定画像", rImg, true],
    ["文字枠（textBox）", rTb, true],
    ["複数行の文字（text）", rText, true, 0.5, 0.5, tChildren[0]],
    ["textArea", tChildren[0], true],
    ["textLine", tChildren[1], true, 0.5, 0.5],
    ["ナンバリング（numbering）", rNum, true],
    ["グループ（group）", rGroup, true, 0.75, 0.5, rGA],
    ["groupArea", rGA, true, 0.9, 0.9],
    ["整列（arrange）", rArr, true, 0.98, 0.5, rAA],
    ["arrangeArea", rAA, true, 0.98, 0.5],
    ["スロット（slot）", rSlot, true, 0.95, 0.5, rSA],
    ["slotArea", rSA, true, 0.95, 0.5],
    ["乗算影（mulShadow）", rShadow, true, 0.9, 0.9],
    ["関数呼び出し（funcCall）", rCall, true],
    ["下絵", rUnder, true],
];
for (const [name, id, movable, fx = 0.5, fy = 0.5, visId] of edits) {
    const vis = await visibleInEdit(visId ?? id);
    const how = await selectableOnCanvas(id, fx, fy);
    const dx = movable ? await dragMoves(id, fx, fy) : 0;
    const r = table.find((t) => t.kind === name);
    if (r) Object.assign(r, { edit: { visible: vis, select: how, drag: dx } });
}
// 生成部品: 目印で見える・押すと選べる・ドラッグでは動かない（spec §6.2）
for (const g of ["rail", "platform", "train"]) {
    const id = genCount[g];
    const vis = await st((i) => !!document.querySelector(`[data-testid="edit-layer"] [data-eid="${i}"] [data-editor-generate]`), id);
    await clearSel();
    const b = await page.locator(`[data-testid="edit-layer"] [data-eid="${id}"] [data-editor-generate] rect`).boundingBox().catch(() => null);
    let selected = false;
    if (b) {
        await page.mouse.click(b.x + 5, b.y + b.height / 2);
        await page.waitForTimeout(60);
        selected = (await sel()).includes(id);
    }
    const r = table.find((t) => t.kind === `生成部品（generate: ${g}）`);
    if (r) Object.assign(r, { edit: { visible: vis, select: selected ? "edit（目印）" : null, drag: "対象外" } });
}
// defs・関数定義・funcArea
Object.assign(table.find((t) => t.kind === "定義（defs）"), { edit: { visible: "形なし", select: "ツリー", drag: "対象外" } });
for (const k of ["defs: linearGradient", "defs: radialGradient", "defs: filter"]) Object.assign(table.find((t) => t.kind === k), { edit: { visible: "形なし", select: "ツリー", drag: "対象外" } });
await page.locator(`[data-testid="tab-func"][data-func="kf"]`).click();
await page.waitForTimeout(150);
{
    const vis = await visibleInEdit(rFA);
    const how = await selectableOnCanvas(rFA, 0.95, 0.95);
    const r = table.find((t) => t.kind === "funcArea");
    Object.assign(r, { edit: { visible: vis, select: how, drag: "右・下・右下のハンドル" } });
    Object.assign(table.find((t) => t.kind === "関数定義（funcDef）"), { edit: { visible: "関数のタブ", select: "ツリー", drag: "対象外（中身を動かす）" } });
    const fsVis = await visibleInEdit(rFS);
    const fsDx = await dragMoves(rFS);
    check(fsVis && fsDx !== 0, "関数の中の図形も見える・ドラッグできる", { fsVis, fsDx });
}
await page.locator('[data-testid="tab-main"]').click();

// ④ プレビュー
await clearSel();
await setMode("preview");
await waitPreview();
await shot("k02-all-kinds-preview.png");
const pv = await st(() => {
    const svg = document.querySelector('[data-testid="preview-svg"]');
    const all = Array.from(svg.querySelectorAll("*"));
    return {
        text: svg.textContent,
        fills: Array.from(new Set(all.map((e) => e.getAttribute("fill")).filter(Boolean))),
        images: all.filter((e) => e.localName === "image").map((e) => (e.getAttribute("href") || e.getAttribute("xlink:href") || "").slice(0, 40)),
        defs: Array.from(svg.querySelectorAll("defs > *")).map((e) => e.localName + "#" + e.getAttribute("id")),
        count: all.length,
        filters: all.filter((e) => (e.getAttribute("filter") || "").includes("filter1")).length,
    };
});
const hasFill = (c) => pv.fills.some((f) => f.toLowerCase() === c);
const pvOf = {
    "図形（static）": pv.fills.some((f) => f.startsWith("url(#_mulShadow")) || hasFill("#3366cc"),
    "定義（defs）": pv.defs.length > 0,
    "defs: linearGradient": pv.defs.includes("linearGradient#gradient1"),
    "defs: radialGradient": pv.defs.includes("radialGradient#gradient2"),
    "defs: filter": pv.defs.includes("filter#filter1") && pv.filters > 0,
    "乗算影（mulShadow）": pv.fills.some((f) => f.startsWith("url(#_mulShadow")),
    固定画像: pv.images.some((h) => h.startsWith("data:image/svg+xml")),
    "文字枠（textBox）": pv.text.includes("KTB"),
    "複数行の文字（text）": pv.text.includes("ML1") && pv.text.includes("ML2"),
    textArea: pv.text.includes("ML1"),
    textLine: pv.text.includes("ML2"),
    "ナンバリング（numbering）": pv.text.includes("TY"),
    "グループ（group）": hasFill("#aa0001"),
    groupArea: hasFill("#aa0001"),
    "整列（arrange）": pv.text.includes("ROW田園都市線") && pv.text.includes("ROW東急線"),
    arrangeArea: pv.text.includes("ROW"),
    "スロット（slot）": hasFill("#aa0002"),
    slotArea: hasFill("#aa0002"),
    "関数定義（funcDef）": hasFill("#aa0003"),
    funcArea: hasFill("#aa0003"),
    "関数呼び出し（funcCall）": hasFill("#aa0003"),
    下絵: pv.images.length === 1,
};
check(pv.text.split("ROW").length - 1 === 3, "arrange の lcd-arg で子が配列の要素の数（3）だけ複製される", pv.text);
// 生成部品は、消したときとの要素の数の差で確かめる
for (const g of ["rail", "platform", "train"]) {
    const id = genCount[g];
    await st((i) => window.__svgte.store.getState().doc.setAttribute(i, "isDraw", "false"), id);
    await waitPreview();
    const c = await st(() => document.querySelectorAll('[data-testid="preview-svg"] *').length);
    await page.keyboard.press("Control+z");
    await waitPreview();
    pvOf[`生成部品（generate: ${g}）`] = pv.count - c > 3;
}
for (const t of table) t.preview = pvOf[t.kind] ?? null;
await setMode("edit");

// 表の結果
console.log("\n種類 | ①追加 | ②入力欄（属性の数） | ③見える/選べる/ドラッグ | ④プレビュー");
for (const t of table) {
    const e = t.edit ?? {};
    const drag = typeof e.drag === "number" ? (e.drag !== 0 ? "動く" : "動かない") : e.drag;
    console.log(`${t.kind} | ${t.add ? "○" : "×"} | ${t.fields?.ok ? "○" : "×"}（${t.fields?.count ?? "-"}${t.fields?.missing?.length ? " 欠け:" + t.fields.missing.join(",") : ""}） | ${e.visible === true ? "○" : e.visible || "×"} / ${e.select || "×"} / ${drag ?? "-"} | ${t.preview === true ? "○" : t.preview === false ? "×" : "-"}`);
    check(t.add, `${t.kind}: ① 追加できる`);
    check(t.fields?.ok, `${t.kind}: ② 入力欄に全属性の欄`, t.fields);
    if (e.visible !== undefined) check(e.visible !== false && e.select, `${t.kind}: ③ 見える・選べる`, e);
    if (typeof e.drag === "number") check(e.drag !== 0, `${t.kind}: ③ ドラッグで動く`, e);
    check(t.kind === "下絵" ? t.preview === true : t.preview !== false, `${t.kind}: ④ プレビュー${t.kind === "下絵" ? "（描かれない = 画像は固定画像の1枚だけ）" : ""}`);
}
fs.writeFileSync(path.join(OUT, "kinds-table.json"), JSON.stringify(table, null, 1));

// ============================================================
console.log("\nR. 固定画像の項目・固定画像 ⇔ 下絵");
await selectId(rImg);
await page.waitForSelector('[data-testid="image-section"]');
check(((await page.locator('[data-testid="image-section"]').textContent()) || "").includes("200 × 100"), "元の大きさと埋め込みの大きさが出る");
// 縦横比を保つ: 幅を変えると高さも変わる
await setField("width", "400");
check((await attr(rImg, "height")) === "200", "縦横比を保つ（入力欄で幅を変えると高さも追従）", await attr(rImg, "height"));
// 差し替え（120×60）→ 幅を保って高さを新しい比率に
const [ch] = await Promise.all([page.waitForEvent("filechooser"), page.locator('[data-testid="image-section"] button', { hasText: "差し替え" }).click()]);
await ch.setFiles(IMG_FILE2);
await page.waitForFunction((i) => window.__svgte.store.getState().doc.getAttribute(i, "data-natural-width") === "120", rImg, { timeout: 5000 }).catch(() => {});
check((await attr(rImg, "height")) === "200" && (await attr(rImg, "data-natural-width")) === "120", "差し替えで元の大きさが変わり、幅を保って高さを合わせる", [await attr(rImg, "width"), await attr(rImg, "height")]);
await page.locator('[data-testid="image-section"] button', { hasText: "元の大きさに戻す" }).click();
check((await attr(rImg, "width")) === "120" && (await attr(rImg, "height")) === "60", "元の大きさに戻す");
await page.locator('[data-testid="image-role-toggle"]').click();
check((await kindOf(rImg)) === "underlay", "固定画像 → 下絵（lcdParts を外す）");
await page.locator('[data-testid="image-role-toggle"]').click();
check((await kindOf(rImg)) === "image" && (await attr(rImg, "lcdParts")) === "static", "下絵 → 固定画像（lcdParts=static を付ける）");
// 下絵の表示の切り替え・不透明度（編集表示だけ）
await page.locator('[data-testid="underlay-toggle"]').uncheck();
check(!(await visibleInEdit(rUnder)), "下絵を隠せる");
await page.locator('[data-testid="underlay-toggle"]').check();
await page.locator('[data-testid="underlay-opacity"]').fill("0.3");
check((await st((i) => document.querySelector(`[data-testid="edit-layer"] [data-eid="${i}"]`).getAttribute("opacity"), rUnder)) === "0.3", "下絵の不透明度を変えられる");

// ============================================================
console.log("\nV. 頂点の一覧とキャンバスの連動");
await clearSel();
await add("static");
await page.locator('[data-testid="source-text"]').fill('<polygon lcdParts="static" points="100,700 300,700 300,900 100,900" fill="#fa4"/>');
await page.locator('[data-testid="source-apply"]').click();
await page.waitForTimeout(100);
const polyId = await primary();
check((await st((i) => window.__svgte.store.getState().doc.getElement(i).localName, polyId)) === "polygon", "ソース編集で polygon に変えられる");
await page.locator('[data-testid="panel-vertex-edit"]').click();
check((await st(() => window.__svgte.store.getState().vertexEdit?.elementId)) === polyId, "入力欄の「頂点を編集」でキャンバスの頂点の編集に入る");
await page.locator('[data-testid="vertex-row"][data-index="2"] .row-pick').click();
check((await page.locator('[data-testid="vertex-handle"][data-index="2"][data-selected="1"]').count()) === 1, "一覧の行を押すとキャンバスでもその頂点が選ばれる");
await page.locator('[data-testid="vertex-handle"][data-index="1"]').click();
await page.waitForTimeout(60);
check((await page.locator('[data-testid="vertex-row"][data-index="1"][data-selected="1"]').count()) === 1, "キャンバスで選んだ頂点の行が強調される");
// 頂点のドラッグ中の Esc で元に戻る
const pts0 = await attr(polyId, "points");
const vb = await page.locator('[data-testid="vertex-handle"][data-index="1"]').boundingBox();
await page.mouse.move(vb.x + vb.width / 2, vb.y + vb.height / 2);
await page.mouse.down();
await page.mouse.move(vb.x + 40, vb.y + 40, { steps: 4 });
check((await attr(polyId, "points")) !== pts0, "頂点のドラッグ中は points が変わる");
await page.keyboard.press("Escape");
await page.mouse.up();
check((await attr(polyId, "points")) === pts0, "頂点のドラッグ中の Esc で元に戻る");
check((await st(() => window.__svgte.store.getState().vertexEdit?.elementId)) === polyId, "Esc はドラッグの中止だけ（頂点の編集は続く）");
// 移動のドラッグ中の Esc
await page.keyboard.press("Escape");
const box0 = await st((i) => window.__svgte.store.getState().doc.getBBox(i).box, polyId);
const pc = await centerOf(polyId);
await page.mouse.move(pc.x, pc.y);
await page.mouse.down();
await page.mouse.move(pc.x + 50, pc.y + 10, { steps: 4 });
await page.keyboard.press("Escape");
await page.mouse.up();
const box1 = await st((i) => window.__svgte.store.getState().doc.getBBox(i).box, polyId);
check(box0.x === box1.x && box0.y === box1.y && (await sel()).includes(polyId), "移動のドラッグ中の Esc で元の位置に戻る（選択は残る）");

// ============================================================
console.log("\nM. 未保存の印・変数リストの構造・非表示の扱い");
await st(() => window.__svgte.store.markSaved("k.svg", null));
check((await page.getAttribute('[data-testid="file-name"]', "data-dirty")) === "0", "保存すると未保存の印が消える");
await selectId(rStatic);
await setField("x", "41");
check((await page.getAttribute('[data-testid="file-name"]', "data-dirty")) === "1", "変更すると未保存の印が付く");
await page.keyboard.press("Control+z").catch(() => {});
await clearSel();
await page.keyboard.press("Control+z");
await page.waitForTimeout(80);
check((await page.getAttribute('[data-testid="file-name"]', "data-dirty")) === "0", "取り消しで保存時点に戻ると未保存の印が消える", await attr(rStatic, "x"));
await page.keyboard.press("Control+y");
// 変数リスト: 配列の要素・キーの追加と削除
await page.locator('[data-testid="left-tab-vars"]').click();
await page.locator('[data-testid="var-row"][data-path="transfers"] .twisty').click();
const len0 = await st(() => window.__svgte.store.getState().drawParams.value.transfers.transferList.length);
await page.locator('[data-testid="var-row"][data-path="transfers.transferList"]').hover();
await page.locator('[data-testid="var-row"][data-path="transfers.transferList"] [data-testid="var-append"]').click();
const len1 = await st(() => window.__svgte.store.getState().drawParams.value.transfers.transferList.length);
check(len1 === len0 + 1, "配列に要素を足せる（最後の要素の複製）", { len0, len1 });
await page.locator('[data-testid="var-row"][data-path="transfers.transferList"] .twisty').click();
await page.locator(`[data-testid="var-row"][data-path="transfers.transferList[${len1 - 1}]"]`).hover();
await page.locator(`[data-testid="var-row"][data-path="transfers.transferList[${len1 - 1}]"] [data-testid="var-remove"]`).click();
check((await st(() => window.__svgte.store.getState().drawParams.value.transfers.transferList.length)) === len0, "配列の要素を消せる");
globalThis.__promptAnswer = "newKey";
await page.locator('[data-testid="var-row"][data-path="transfers"]').hover();
await page.locator('[data-testid="var-row"][data-path="transfers"] [data-testid="var-add-key"]').click();
check((await st(() => window.__svgte.store.getState().drawParams.value.transfers.newKey)) === "", "オブジェクトにキーを足せる");
await page.locator('[data-testid="var-row"][data-path="transfers.newKey"]').hover();
await page.locator('[data-testid="var-row"][data-path="transfers.newKey"] [data-testid="var-remove"]').click();
check((await st(() => "newKey" in window.__svgte.store.getState().drawParams.value.transfers)) === false, "キーを消せる");
await page.locator('[data-testid="var-revert"]').click();
await page.locator('[data-testid="left-tab-tree"]').click();
// 非表示（エディタ上だけ）はプレビューに効かない旨を出す
await st((i) => window.__svgte.store.toggleHidden(i), rTb);
await setMode("preview");
await waitPreview();
check((await page.locator('[data-testid="preview-hidden-note"]').count()) === 1 && (await st(() => document.querySelector('[data-testid="preview-svg"]').textContent)).includes("KTB"), "非表示はプレビューに効かず、その旨を出す");
await st((i) => window.__svgte.store.toggleHidden(i), rTb);
await setMode("edit");

// ============================================================
console.log("\nH. 新規 → 画面の操作だけでヘッダー風のテンプレート → 保存 → 開き直し → プレビュー");
await page.locator('[data-testid="menu-new"]').click();
await page.waitForFunction(() => window.__svgte.store.getState().doc.root.children.length === 1, null, { timeout: 5000 });
// 背景の rect
const hBg = await add("static");
await setField("width", "1920");
await setField("height", "200");
await setField("fill", "#003366");
// 行先の textBox（白い文字）
await clearSel();
await add("textBox");
await setField("lcdText", "東京ゆき");
await setField("x", "400");
await setField("y", "40");
await setField("width", "800");
await setField("height", "110");
// arrange の中に textBox と numbering
await clearSel();
const hArr = await add("arrange");
const hAA = (await st((i) => window.__svgte.store.getState().doc.childIds(i), hArr))[0];
await selectId(hAA);
await setField("x", "1250");
await setField("y", "50");
await setField("width", "500");
await setField("height", "100");
await selectId(hArr);
await add("textBox");
await setField("lcdText", "次は#{whole.nowStation.name}");
await setField("x", "1250");
await setField("y", "50");
await setField("height", "100");
await selectId(hArr);
await add("numbering");
await page.locator('[data-testid="ref-select-lcd-numKey"]').selectOption("N_tokyu");
await setField("x", "1250");
await setField("y", "50");
// 関数1つとその呼び出し
await page.locator('[data-testid="tab-add"]').click();
await page.locator('[data-testid="new-func-name"]').fill("mark");
await page.locator('[data-testid="new-func-width"]').fill("100");
await page.locator('[data-testid="new-func-height"]').fill("100");
await page.locator('[data-testid="new-func-create"]').click();
await clearSel();
await add("static");
await setField("width", "100");
await setField("height", "100");
await setField("fill", "#ff9900");
await page.locator('[data-testid="tab-main"]').click();
await clearSel();
await page.locator('[data-testid="tree-add"]').click();
await page.locator('[data-testid="add-funcCall"]').click();
await page.locator('[data-testid="add-funccall-mark"]').click();
await setField("x", "60");
await setField("y", "50");
// 固定画像
await clearSel();
await add("image", IMG_FILE);
await setField("x", "1780");
await setField("y", "50");
await shot("k10-header-edit.png");
// 保存（ダウンロード）
const [dl] = await Promise.all([page.waitForEvent("download"), page.locator('[data-testid="menu-save"]').click()]);
const savedPath = path.join(OUT, "kinds-header.svg");
await dl.saveAs(savedPath);
const savedText = fs.readFileSync(savedPath, "utf8");
check(savedText.includes('lcd-funcDef="mark"') && savedText.includes('lcd-funcCall="mark"') && savedText.includes('lcdParts="arrange"') && savedText.includes("data:image/svg+xml;base64"), "保存したSVGに関数・呼び出し・arrange・固定画像が入る");
check((await page.getAttribute('[data-testid="file-name"]', "data-dirty")) === "0", "保存すると未保存の印が消える");
// 開き直す（新規 → 開く）
await page.locator('[data-testid="menu-new"]').click();
const [fc] = await Promise.all([page.waitForEvent("filechooser"), page.locator('[data-testid="menu-open"]').click()]);
await fc.setFiles(savedPath);
await page.waitForFunction(() => window.__svgte.store.getState().doc.root.querySelector("[lcd-funcDef]"), null, { timeout: 10000 });
check((await st(() => window.__svgte.store.getState().doc.serialize())) === savedText, "開き直した文書を保存すると同じ文字列");
await setMode("preview");
await waitPreview();
const hp = await st(() => {
    const svg = document.querySelector('[data-testid="preview-svg"]');
    const all = Array.from(svg.querySelectorAll("*"));
    return { text: svg.textContent, fills: all.map((e) => (e.getAttribute("fill") || "").toLowerCase()), images: all.filter((e) => e.localName === "image").length, state: document.querySelector('[data-testid="preview-status"]').getAttribute("data-state") };
});
check(hp.state === "ok", "開き直したテンプレートのプレビューが描ける");
check(hp.fills.includes("#003366") && hp.fills.includes("#ff9900"), "背景と関数の中身が描かれる");
check(hp.text.includes("東京ゆき") && hp.text.includes("次は") && hp.text.includes("TY"), "textBox と arrange の中の textBox・numbering が描かれる", hp.text);
check(hp.images >= 1, "固定画像が描かれる");
await shot("k11-header-preview.png");
void hBg;

console.log("ページのエラー:", errors.length ? errors : "なし");
check(errors.length === 0, "ページのエラーが無い", errors);
await browser.close();
console.log(failures === 0 ? "すべて OK" : `失敗 ${failures} 件`);
process.exit(failures === 0 ? 0 : 1);

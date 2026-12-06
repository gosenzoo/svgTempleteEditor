// ============================================================
// 段階5（関数のキャンバスと関数呼び出し）の操作確認。ヘッドレスの Edge で実際に操作して確かめる。
// docs/design/05-functions.md §8。後の受入試験（docs/acceptance.md の 7 番）でも使う。
//
// 使い方:
//   1. 開発サーバーを起動する（例: npx next dev -p 3126）
//   2. node scripts/e2e/functions.mjs
//      環境変数: BASE（既定 http://localhost:3126）、EDGE（Edge の実行ファイル）、E2E_OUT（スクリーンショットの保存先）
// 終了コード: 失敗が1つでもあれば 1。
// 確かめること:
//   1. transfers.svg: 関数ごとのタブ（左上が (0,0) でない印）、関数のタブのツリー・編集表示・当たり判定、本体のタブのツリー
//   2. 関数のタブで編集すると本体のプレビューが変わる
//   3. 関数のプレビュー（試験値なしの知らせ → 試験値を入れると描ける）
//   4. 左上へ移す・名前の変更（呼び出しも）・funcArea のハンドル（右・下・右下だけ）
//   5. 新しい関数を作り、中に textBox を足し、本体から呼び出してプレビューに描ける。入力欄の「この関数を開く」・ダブルクリック
//   6. 保存した SVG で関数定義が svg 直下・funcArea の左上 (0,0)
//   7. defaultLineSVG.svg: 関数のタブ・関数のプレビュー（試験値）・呼び出しの薄い表示
//   8. 循環した呼び出しの警告、警告の一覧から別のタブの要素へ移動するとタブが切り替わる、関数の削除（残った呼び出しの知らせ）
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
        console.log("  FAIL", msg, extra !== undefined ? JSON.stringify(extra) : "");
    }
};

const browser = await chromium.launch({ executablePath: EDGE, headless: true });
const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => {
    if (m.type() === "error" && !/Failed to load resource|404/.test(m.text())) errors.push("console: " + m.text());
});
page.on("dialog", (d) => void d.accept());

// ---- 補助 ----
const st = (fn, arg) => page.evaluate(fn, arg);
const shot = (name) => page.screenshot({ path: path.join(OUT, name) });
const S = () => st(() => {
    const s = window.__svgte.store.getState();
    return { tab: s.activeTab, sel: s.selection, dirty: s.dirty, notice: s.notice?.message ?? null };
});
const funcDefId = (name) => st((n) => {
    const d = window.__svgte.store.getState().doc;
    const el = Array.from(d.root.children).find((c) => c.getAttribute("lcd-funcDef") === n);
    return el ? d.idOf(el) : null;
}, name);
const openSample = async (id) => {
    await page.goto(`${BASE}/?sample=${id}&fresh=1&fsapi=0`, { waitUntil: "load" });
    await page.waitForFunction((f) => window.__svgte && window.__svgte.store.getState().fileName === f, id.split("/").pop(), { timeout: 90000 });
    await page.waitForFunction(() => window.__svgte.store.getState().analysis && window.__svgte.store.getState().drawParams, null, { timeout: 30000 });
};
/** 表示中の要素（編集表示の data-eid）の中心を押す */
const clickEid = async (eid, opts = {}) => {
    const b = await page.locator(`[data-testid="edit-layer"] [data-eid="${eid}"]`).first().boundingBox();
    if (!b) throw new Error("見つからない " + eid);
    const x = b.x + (opts.fx ?? 0.5) * b.width;
    const y = b.y + (opts.fy ?? 0.5) * b.height;
    if (opts.dbl) await page.mouse.dblclick(x, y);
    else await page.mouse.click(x, y);
};
const waitPreview = async () => {
    await page.waitForFunction(() => {
        const e = document.querySelector('[data-testid="preview-status"]');
        return e && (e.getAttribute("data-state") === "ok" || e.getAttribute("data-state") === "error") && e.getAttribute("data-version") === String(window.__svgte.store.getState().docVersion);
    }, null, { timeout: 30000 });
    await page.waitForTimeout(150);
};
const previewText = () => st(() => document.querySelector('[data-testid="preview-svg"]')?.textContent ?? "");
const setMode = (m) => page.locator(`[data-testid="mode-${m}"]`).click();
const clickTab = (name) => (name === "本体" ? page.locator('[data-testid="tab-main"]').click() : page.locator(`[data-testid="tab-func"][data-func="${name}"]`).click());
const treeLabels = () => page.locator('[data-testid="tree-row"] .tree-label').allTextContents();

// ============================================================
console.log("1. transfers.svg のタブ・ツリー・編集表示");
await openSample("tokyu/body/transfers.svg");
const tabTexts = await page.locator('[data-testid="tab-func"]').allTextContents();
check(tabTexts.length === 3 && tabTexts[0].includes("transferBox"), "関数ごとのタブが出る", tabTexts);
check((await page.locator('[data-testid="tab-func"] [data-testid="tab-warn"]').count()) === 3, "funcArea の左上が (0,0) でない印が3つ");
const mainLabels = await treeLabels();
check(!mainLabels.some((l) => l.includes("関数")), "本体のタブのツリーに関数定義が出ない", mainLabels.slice(0, 5));
// 本体のタブでは呼び出しの中に関数の中身が薄く出る
check((await page.locator('[data-testid="edit-layer"] [data-editor-ghost="1"]').count()) >= 1, "本体のタブで呼び出しの枠の中に関数の中身が薄く出る");
// 呼び出しの入力欄: 関数が必要とする引数ごとの欄（この呼び出しの lcd-arg で渡す）
const firstCall = await st(() => {
    const d = window.__svgte.store.getState().doc;
    return d.idOf(d.root.querySelector('[lcd-funcCall="transferBox"][lcd-arg="transfer:transfers.transferList[0]"]'));
});
await st((id) => window.__svgte.store.select([id]), firstCall);
await page.waitForSelector('[data-testid="func-call-section"]');
check((await page.locator('[data-testid="func-call-arg"][data-arg="transfer"][data-via="this"]').count()) === 1, "呼び出しの入力欄に引数ごとの欄（lcd-arg で渡す）が出る");
await page.locator('[data-testid="func-call-arg-transfer"]').fill("transfers.transferList[1]");
await page.locator('[data-testid="func-call-arg-transfer"]').press("Enter");
check((await st((id) => window.__svgte.store.getState().doc.getAttribute(id, "lcd-arg"), firstCall)) === "transfer:transfers.transferList[1]", "引数の欄で lcd-arg（名前:パス）を書ける");
await page.keyboard.press("Control+z");
// 外側の lcd-arg（arrange の子の lcd-arg）から受け取る引数は「外側から」と出る
const innerCall = await st(() => {
    const d = window.__svgte.store.getState().doc;
    return d.idOf(d.root.querySelector('[lcd-funcCall="transferBox"][lcd-arg="transfer:$transfers"]'));
});
await st((id) => window.__svgte.store.select([id]), innerCall);
await page.waitForTimeout(100);
check((await page.locator('[data-testid="func-call-arg"][data-arg="transfer"]').count()) === 1, "入れ子の arrange の中の呼び出しでも引数の欄が出る");
await st(() => window.__svgte.store.clearSelection());
await clickTab("transferLineBox");
const lineBoxId = await funcDefId("transferLineBox");
check((await S()).tab.defId === lineBoxId, "関数のタブに切り替わる");
const fLabels = await treeLabels();
check(fLabels[0].includes("transferLineBox") && fLabels.length >= 1 && !fLabels.some((l) => l.includes("のりかえ")), "関数のタブのツリーはその関数の中身だけ", fLabels.slice(0, 4));
check((await page.locator('[data-testid="func-bar"]').count()) === 1, "関数の操作の欄が出る");
check(await st(() => document.querySelector('[data-testid="edit-layer"] #background')?.getAttribute("display") === "none"), "関数のタブでは本体の要素を表示しない");
await shot("f01-func-tab.png");

console.log("2. 関数のタブで編集すると本体のプレビューが変わる");
// 関数の中の textBox（路線名）を押して選び、lcdText を書き換える
const nameTb = await st(() => {
    const d = window.__svgte.store.getState().doc;
    return d.idOf(Array.from(d.root.querySelectorAll('[lcdParts="textBox"]')).find((e) => e.getAttribute("lcdText") === "#{$transfer.name}"));
});
await clickEid(nameTb);
check((await S()).sel.includes(nameTb), "関数のキャンバスで中身を押して選べる");
const lcd = page.locator('[data-testid="input-lcdText"]');
await lcd.fill("ZQ#{$transfer.name}");
await lcd.press("Enter");
await clickTab("本体");
check((await S()).sel.length === 0, "本体のタブに戻ると関数の中の選択は外れる");
await setMode("preview");
await waitPreview();
const mainPrev = await previewText();
check(mainPrev.includes("ZQ"), "本体のプレビューに関数の変更が出る", mainPrev.slice(0, 80));
await shot("f02-main-preview.png");

console.log("3. 関数のプレビュー");
await clickTab("transferBox");
await waitPreview();
check((await page.locator('[data-testid="preview-notice"]').textContent().catch(() => "")).includes("$transfer"), "試験値の無い引数の知らせが出る");
await page.locator('[data-testid="func-args-toggle"]').click();
const argInput = page.locator('[data-testid="func-arg-transferBox-transfer"]');
await argInput.fill("transfers.transferList[0][0]");
await argInput.press("Enter");
await page.waitForFunction(() => !document.querySelector('[data-testid="preview-notice"]'), null, { timeout: 10000 }).catch(() => {});
await page.waitForTimeout(700);
await waitPreview();
const fPrev = await previewText();
check(fPrev.includes("田園都市線") && fPrev.includes("ZQ"), "関数のプレビューが試験値で描ける", fPrev.slice(0, 80));
check((await page.locator('[data-testid="preview-notice"]').count()) === 0, "試験値を入れると知らせが消える");
await shot("f03-func-preview.png");
await page.locator('[data-testid="func-args-toggle"]').click();

console.log("4. 左上へ移す・名前の変更・funcArea のハンドル");
await setMode("edit");
const boxId = await funcDefId("transferBox");
await page.locator('[data-testid="func-move-origin"]').click();
const area0 = await st((id) => {
    const d = window.__svgte.store.getState().doc;
    const a = Array.from(d.getElement(id).children).find((c) => c.getAttribute("lcdParts") === "funcArea");
    return [a.getAttribute("x"), a.getAttribute("y")];
}, boxId);
check(area0[0] === "0" && area0[1] === "0", "左上へ移すと funcArea が (0,0)", area0);
check((await page.locator('[data-testid="func-off-origin"]').count()) === 0, "左上の印が消える");
check((await page.locator(`[data-testid="tab-func"][data-func="transferBox"] [data-testid="tab-warn"]`).count()) === 0, "タブの印も消える");
await page.locator('[data-testid="func-rename"]').click();
await page.locator('[data-testid="func-rename-input"]').fill("transferLineBox");
check(await page.locator('[data-testid="func-rename-ok"]').isDisabled(), "重複する名前には変えられない");
await page.locator('[data-testid="func-rename-input"]').fill("tBox");
await page.locator('[data-testid="func-rename-input"]').press("Enter");
const calls = await st(() => Array.from(window.__svgte.store.getState().doc.root.querySelectorAll("[lcd-funcCall]")).map((e) => e.getAttribute("lcd-funcCall")));
check(calls.filter((c) => c === "tBox").length === 4 && !calls.includes("transferBox"), "名前を変えると呼び出し側も変わる", calls);
// funcArea を選ぶと右・下・右下のハンドルだけ
const areaId = await st((id) => {
    const d = window.__svgte.store.getState().doc;
    return d.idOf(Array.from(d.getElement(id).children).find((c) => c.getAttribute("lcdParts") === "funcArea"));
}, boxId);
await st((id) => window.__svgte.store.select([id]), areaId);
await page.waitForTimeout(100);
check((await page.locator('[data-testid="handle-nw"]').count()) === 0 && (await page.locator('[data-testid="handle-se"]').count()) === 1, "funcArea のハンドルは右・下・右下だけ");
const w0 = Number(await st((id) => window.__svgte.store.getState().doc.getAttribute(id, "width"), areaId));
const hb = await page.locator('[data-testid="handle-e"]').boundingBox();
await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
await page.mouse.down();
await page.mouse.move(hb.x + 40, hb.y + hb.height / 2, { steps: 5 });
await page.mouse.move(hb.x + 80, hb.y + hb.height / 2, { steps: 5 });
await page.mouse.up();
const w1 = Number(await st((id) => window.__svgte.store.getState().doc.getAttribute(id, "width"), areaId));
const x1 = await st((id) => window.__svgte.store.getState().doc.getAttribute(id, "x"), areaId);
check(w1 > w0 + 50 && x1 === "0", "右のハンドルで funcArea を広げられる（左上は (0,0) のまま）", { w0, w1, x1 });
// Esc でドラッグを中止できる
const hb2 = await page.locator('[data-testid="handle-e"]').boundingBox();
await page.mouse.move(hb2.x + hb2.width / 2, hb2.y + hb2.height / 2);
await page.mouse.down();
await page.mouse.move(hb2.x + 60, hb2.y + hb2.height / 2, { steps: 5 });
await page.keyboard.press("Escape");
await page.mouse.up();
const w2 = Number(await st((id) => window.__svgte.store.getState().doc.getAttribute(id, "width"), areaId));
check(w2 === w1, "ドラッグ中の Esc で開始時の大きさに戻る", { w1, w2 });
check((await S()).sel.includes(areaId), "Esc の中止で選択は外れない");
await page.keyboard.press("Control+z");
const w3 = Number(await st((id) => window.__svgte.store.getState().doc.getAttribute(id, "width"), areaId));
check(w3 === w0, "取り消しは中止の前の操作（広げた分）を戻す", { w0, w3 });
await shot("f04-func-area.png");

console.log("5. 新しい関数を作り、本体から呼び出す");
await page.locator('[data-testid="tab-add"]').click();
await page.locator('[data-testid="new-func-name"]').fill("tBox");
check(await page.locator('[data-testid="new-func-create"]').isDisabled(), "重複する名前では作れない");
await page.locator('[data-testid="new-func-name"]').fill("myFunc");
await page.locator('[data-testid="new-func-width"]').fill("300");
await page.locator('[data-testid="new-func-height"]').fill("80");
await page.locator('[data-testid="new-func-create"]').click();
const myId = await funcDefId("myFunc");
check(myId && (await S()).tab.defId === myId, "新しい関数のタブが開く");
// 何も選ばずにツリーから textBox を追加 → 関数の中へ
await st(() => window.__svgte.store.clearSelection());
await page.locator('[data-testid="tree-add"]').click();
await page.locator('[data-testid="add-textBox"]').click();
const tbNew = (await S()).sel[0];
check(await st(([t, f]) => window.__svgte.store.getState().doc.parentId(t) === f, [tbNew, myId]), "関数のタブで追加した要素は関数の中に入る");
await page.locator('[data-testid="input-lcdText"]').fill("関数の文字");
await page.locator('[data-testid="input-lcdText"]').press("Enter");
await page.locator('[data-testid="input-width"]').fill("300");
await page.locator('[data-testid="input-width"]').press("Enter");
// 本体へ戻って呼び出しを追加
await clickTab("本体");
await st(() => window.__svgte.store.clearSelection());
await page.locator('[data-testid="tree-add"]').click();
await page.locator('[data-testid="add-funcCall"]').click();
check((await page.locator('[data-testid="add-funccall-myFunc"]').count()) === 1, "呼び出しの追加で関数を選べる");
await page.locator('[data-testid="add-funccall-myFunc"]').click();
const callId = (await S()).sel[0];
const callAttrs = await st((id) => {
    const d = window.__svgte.store.getState().doc;
    return ["lcd-funcCall", "x", "y", "width", "height"].map((n) => d.getAttribute(id, n));
}, callId);
check(callAttrs.join(",") === "myFunc,0,0,300,80", "呼び出しは funcArea と同じ大きさで追加される", callAttrs);
await page.locator('[data-testid="input-x"]').fill("600");
await page.locator('[data-testid="input-x"]').press("Enter");
await page.locator('[data-testid="input-y"]').fill("1000");
await page.locator('[data-testid="input-y"]').press("Enter");
check((await page.locator('[data-testid="func-call-section"]').count()) === 1, "呼び出しの入力欄に関数呼び出しの欄が出る");
check(((await page.locator('[data-testid="func-call-copy"]').textContent()) || "").includes("一番上の要素すべてにコピー"), "コピーされる属性の説明が出る");
check((await page.locator('[data-testid="ref-select-lcd-funcCall"] option').count()) >= 5, "lcd-funcCall の欄で関数を選べる");
await shot("f05-call-panel.png");
await setMode("preview");
await waitPreview();
check((await previewText()).includes("関数の文字"), "本体のプレビューに新しい関数の呼び出しが描かれる");
await shot("f05-call-preview.png");
await setMode("edit");
await page.locator('[data-testid="func-call-open"]').click();
check((await S()).tab.defId === myId, "「この関数を開く」で関数のタブへ移る");
await clickTab("本体");
await page.waitForTimeout(150);
await clickEid(callId, { dbl: true });
await page.waitForTimeout(150);
check((await S()).tab.defId === myId, "呼び出しのダブルクリックで関数のタブを開く");

console.log("6. 保存した SVG");
const saved = await st(() => window.__svgte.store.getState().doc.serialize());
const re = await st((text) => {
    const doc = new DOMParser().parseFromString(text, "image/svg+xml");
    const root = doc.documentElement;
    const defs = Array.from(root.children).filter((c) => c.getAttribute("lcd-funcDef"));
    return defs.map((d) => {
        const a = Array.from(d.children).find((c) => c.getAttribute("lcdParts") === "funcArea");
        return { name: d.getAttribute("lcd-funcDef"), rootChild: d.parentNode === root, x: a?.getAttribute("x"), y: a?.getAttribute("y") };
    });
}, saved);
const my = re.find((r) => r.name === "myFunc");
const tb = re.find((r) => r.name === "tBox");
check(my && my.rootChild && my.x === "0" && my.y === "0", "新しい関数は svg 直下・funcArea の左上 (0,0)", my);
check(tb && tb.rootChild && tb.x === "0" && tb.y === "0", "左上へ移した関数も (0,0)", tb);
// 開き直してもタブとプレビューが同じ
await st((text) => window.__svgte.store.open(text, { fileName: "reopen.svg", templateRole: "body" }), saved);
await page.waitForTimeout(300);
check((await page.locator('[data-testid="tab-func"]').count()) === 4, "開き直すと関数のタブが4つ");
await setMode("preview");
await waitPreview();
check((await previewText()).includes("関数の文字"), "開き直してもプレビューに描ける");
await setMode("edit");

console.log("7. defaultLineSVG.svg");
await openSample("tokyu/body/defaultLineSVG.svg");
const dlTabs = await page.locator('[data-testid="tab-func"]').allTextContents();
check(dlTabs.some((t) => t.includes("stationInfo")) && dlTabs.some((t) => t.includes("stationContent")), "stationInfo / stationContent のタブ", dlTabs);
check((await page.locator('[data-testid="edit-layer"] [data-editor-ghost="2"]').count()) >= 1, "入れ子の呼び出しも薄く出る（2段）");
await clickTab("stationInfo");
await setMode("preview");
await waitPreview();
await page.locator('[data-testid="func-args-toggle"]').click();
const a2 = page.locator('[data-testid="func-arg-stationInfo-dispStation"]');
await a2.fill("defaultLine.dispStationList[0]");
await a2.press("Enter");
await page.waitForTimeout(800);
await waitPreview();
const st0 = await page.getAttribute('[data-testid="preview-status"]', "data-state");
const cnt = Number((await page.locator('[data-testid="element-count"]').textContent().catch(() => "0")) || 0);
check(st0 === "ok" && cnt > 5, "stationInfo の関数のプレビューが描ける（試験値）", { st0, cnt });
await shot("f07-stationinfo-preview.png");
await setMode("edit");
await clickTab("stationInfo");
await shot("f07-stationinfo-edit.png");

console.log("8. 循環・警告からの移動・削除");
// stationContent の中から stationInfo を呼ぶ（循環）
await clickTab("stationContent");
await st(() => window.__svgte.store.clearSelection());
await page.locator('[data-testid="tree-add"]').click();
await page.locator('[data-testid="add-funcCall"]').click();
await page.locator('[data-testid="add-funccall-stationInfo"]').click();
await page.waitForFunction(() => window.__svgte.store.getState().issues.some((i) => i.code === "func-cycle"), null, { timeout: 10000 }).catch(() => {});
const cyc = await st(() => window.__svgte.store.getState().issues.filter((i) => i.code === "func-cycle").map((i) => i.elementId));
check(cyc.length > 0, "循環した呼び出しの警告が出る");
check((await page.locator('[data-testid="edit-layer"] [data-editor-ghost]').count()) > 0, "循環しても薄い表示は止まる（画面が固まらない）");
await clickTab("本体");
// 警告の一覧の行（func-cycle）を押すと関数のタブへ移る
await page.locator('[data-testid="issue-filter"]').fill("func-cycle").catch(() => {});
await st((id) => window.__svgte.store.focusOn(id), cyc[0]);
await page.waitForTimeout(150);
check((await S()).tab.kind === "func", "別のタブの要素へ移動するとタブが切り替わる");
await page.keyboard.press("Control+z");
// stationContent を削除（呼び出しが残る知らせ）
await clickTab("stationContent");
await page.locator('[data-testid="func-delete"]').click();
await page.waitForTimeout(150);
const after = await S();
check(after.tab.kind === "main" && /呼び出しが \d+ 個残っています/.test(after.notice || ""), "関数を削除すると本体に戻り、残った呼び出しを知らせる", after);
await page.keyboard.press("Control+z");
check((await page.locator('[data-testid="tab-func"]').count()) === 2, "取り消しで関数が戻る");

console.log("ページのエラー:", errors.length ? errors : "なし");
check(errors.length === 0, "ページのエラーが無い", errors);
await browser.close();
console.log(failures === 0 ? "すべて OK" : `失敗 ${failures} 件`);
process.exit(failures === 0 ? 0 : 1);

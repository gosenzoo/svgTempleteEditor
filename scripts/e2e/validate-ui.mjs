// ============================================================
// 段階4b の画面の確認（ヘッドレスの Edge で操作する）: 確認の結果・その場の評価・変数の候補・変数リストのパネル。
// 使い方: 開発サーバーを起動してから  BASE=http://localhost:3125 node scripts/e2e/validate-ui.mjs
//   スクリーンショットは OUT（既定は OS の一時フォルダの svgte-validate-ui/）に書く。
// 確かめること（docs/design/04b-validate-ui.md §9）:
//   1. doorAnim.svg を開くと警告の一覧に件数が出る（error 1件: url(#backGradient の閉じ括弧なし）
//   2. 一覧の行を押すと要素が選ばれ、入力欄（fill）へ移る
//   3. isDraw に構文の誤った式を入れると欄にエラー（入力中）が出て、直すと消える
//   4. 存在しない変数で警告（確定後、文書全体の確認）
//   5. lcdText に #{…} を入れると展開結果が出る
//   6. 候補から選んで挿入できる（Ctrl+Space・絞り込み）
//   7. 変数リストの値を書き換えると評価結果とプレビューが変わる。元に戻せる
//   8. 変数リストを外すと「変数に関する確認を行っていない」旨が出る
// ============================================================
import { chromium } from "playwright-core";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = process.env.BASE || "http://localhost:3125";
const OUT = process.env.OUT || path.join(os.tmpdir(), "svgte-validate-ui");
const EDGE = process.env.EDGE || "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";

let failures = 0;
const log = (...a) => console.log(...a);
const check = (cond, msg) => {
    if (cond) log("  OK  ", msg);
    else {
        failures++;
        log("  FAIL", msg);
    }
};

(async () => {
    fs.mkdirSync(OUT, { recursive: true });
    const browser = await chromium.launch({ executablePath: EDGE, headless: true });
    const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    page.on("console", (m) => {
        if (m.type() === "error" && !/404|Failed to load resource/.test(m.text())) errors.push("console: " + m.text());
    });
    const shot = (name) => page.screenshot({ path: path.join(OUT, name) });
    const state = (fn, arg) => page.evaluate(fn, arg);

    // 1. doorAnim.svg を開く → 警告の一覧の件数
    log("1. doorAnim.svg を開く");
    await page.goto(`${BASE}/?sample=tokyu/body/doorAnim.svg&fresh=1&fsapi=0`, { waitUntil: "load" });
    await page.waitForFunction(() => window.__svgte && window.__svgte.store.getState().fileName === "doorAnim.svg", null, { timeout: 60000 });
    await page.waitForFunction(() => window.__svgte.store.getState().analysis && window.__svgte.store.getState().drawParams, null, { timeout: 30000 });
    await page.waitForFunction(() => document.querySelector('[data-testid="issue-count-error"]')?.getAttribute("data-count") === "1", null, { timeout: 10000 }).catch(() => {});
    const errCount = await page.getAttribute('[data-testid="issue-count-error"]', "data-count");
    const warnCount = await page.getAttribute('[data-testid="issue-count-warning"]', "data-count");
    check(errCount === "1", `エラーの件数が 1（${errCount}）`);
    check(Number(warnCount) > 0, `警告の件数が出る（${warnCount}）`);
    const errRow = page.locator('[data-testid="issue-row"][data-level="error"]');
    check((await errRow.count()) === 1, "エラーの行が1つ（まとめが1件なので開いている）");
    check(((await errRow.textContent()) || "").includes("backGradient"), "エラーの行に url(#backGradient の内容が出る");
    await shot("v01-issues.png");

    // 2. 行を押す → 要素と入力欄へ移動
    log("2. 一覧から移動");
    await errRow.locator("button").click();
    await page.waitForSelector('[data-testid="field-fill"].is-highlighted', { timeout: 5000 }).catch(() => {});
    const sel = await state(() => {
        const s = window.__svgte.store.getState();
        const id = s.selection[s.selection.length - 1];
        return { id, fill: id ? s.doc.getAttribute(id, "fill") : null, focus: s.focus };
    });
    check(sel.fill && sel.fill.includes("url(#backGradient"), `誤りのある要素が選ばれる（fill=${sel.fill}）`);
    check((await page.locator('[data-testid="field-fill"].is-highlighted').count()) === 1, "fill の入力欄が強調される");
    check((await page.locator('[data-testid="field-fill"] [data-testid="field-issue"][data-level="error"]').count()) >= 1, "fill の欄の下にエラーが出る");
    await shot("v02-focus.png");

    // 3. isDraw に構文の誤った式 → 入力中のエラー、直すと消える
    log("3. isDraw の入力中の確認");
    const tb = await state(() => {
        const s = window.__svgte.store.getState();
        // 種類が textBox と判定される要素（static の中などは除く）
        const el = Array.from(s.doc.root.querySelectorAll('[lcdParts="textBox"]')).find((e) => s.doc.kindOf(s.doc.idOf(e)) === "textBox");
        return s.doc.idOf(el);
    });
    await state((id) => window.__svgte.store.focusOn(id), tb);
    await page.waitForSelector(`[data-testid="param-panel"][data-element-id="${tb}"]`);
    const isDraw = page.locator('[data-testid="input-isDraw"]');
    await isDraw.click();
    await isDraw.fill("isStopping ==");
    await page.waitForSelector('[data-testid="field-isDraw"] [data-testid="field-issue"][data-level="error"][data-draft="1"]', { timeout: 5000 }).catch(() => {});
    check((await page.locator('[data-testid="field-isDraw"] [data-testid="field-issue"][data-level="error"][data-draft="1"]').count()) >= 1, "構文の誤った式で欄にエラー（入力中）が出る");
    check((await page.locator('[data-testid="field-isDraw"] [data-testid="range-mark"]').count()) >= 1, "誤りの位置が示される");
    await shot("v03-isdraw-error.png");
    await isDraw.fill("isStopping == false");
    await page.waitForTimeout(100);
    check((await page.locator('[data-testid="field-isDraw"] [data-testid="field-issue"][data-level="error"]').count()) === 0, "直すとエラーが消える");
    const evalTxt = await page.locator('[data-testid="field-isDraw"] [data-testid="field-eval"]').textContent().catch(() => "");
    check(/真|偽/.test(evalTxt || ""), `その場の評価で真偽が出る（${(evalTxt || "").trim()}）`);

    // 4. 存在しない変数 → 確定後に警告
    log("4. 存在しない変数");
    await isDraw.fill("whole.noSuchFlag");
    await isDraw.press("Enter");
    await page.waitForSelector('[data-testid="field-isDraw"] [data-testid="field-issue"][data-code="var-missing"][data-draft="0"]', { timeout: 5000 }).catch(() => {});
    check((await page.locator('[data-testid="field-isDraw"] [data-testid="field-issue"][data-code="var-missing"][data-draft="0"]').count()) === 1, "確定後、文書全体の確認で var-missing の警告が出る");
    // 段階6: 確定直後は欄がその値を確かめた結果を先に出す（文書全体の確認は待ち時間の後）ので、一覧に入るのを待つ
    await page.waitForFunction(() => window.__svgte.store.getState().issues.some((i) => i.code === "var-missing" && i.attr === "isDraw"), null, { timeout: 5000 }).catch(() => {});
    check(await state(() => window.__svgte.store.getState().issues.some((i) => i.code === "var-missing" && i.attr === "isDraw")), "警告の一覧にも入る");
    await shot("v04-var-missing.png");
    // 後の確認（プレビュー）のために isDraw を消しておく（未定義の変数では描かれない）
    await isDraw.fill("");
    await isDraw.press("Enter");

    // 5. lcdText に #{…} → 展開結果
    log("5. lcdText の展開");
    const lcd = page.locator('[data-testid="input-lcdText"]');
    await lcd.click();
    await lcd.fill("次は#{whole.nowStation.name}です");
    await page.waitForTimeout(100);
    const lcdEval = (await page.locator('[data-testid="field-lcdText"] [data-testid="field-eval"]').textContent().catch(() => "")) || "";
    check(lcdEval.includes("次は金月洞です"), `入力中に展開結果が出る（${lcdEval.trim()}）`);
    await lcd.press("Enter");

    // 6. 候補から選んで挿入
    log("6. 候補");
    await lcd.click();
    await lcd.fill("種別は#{whole.trainT");
    await lcd.press("Control+Space");
    await page.waitForSelector('[data-testid="candidate-picker"]', { timeout: 5000 }).catch(() => {});
    const cands = page.locator('[data-testid="candidate"]');
    const firstPath = await cands.first().getAttribute("data-path").catch(() => null);
    check(firstPath === "whole.trainType", `入力中の語で候補が絞り込まれる（先頭 ${firstPath}）`);
    await shot("v05-candidates.png");
    await cands.first().click();
    await page.waitForTimeout(200);
    const lcdAttr = await state((id) => window.__svgte.store.getState().doc.getAttribute(id, "lcdText"), tb);
    check(lcdAttr === "種別は#{whole.trainType}", `選ぶと #{…} で入り確定する（${lcdAttr}）`);
    const ev2 = (await page.locator('[data-testid="field-lcdText"] [data-testid="field-eval"]').textContent().catch(() => "")) || "";
    check(ev2.includes("急行"), `評価に値が出る（${ev2.trim()}）`);

    // 7. 変数リストの値を書き換える → 評価・プレビューが変わる
    log("7. 変数リストのパネル");
    await page.click('[data-testid="left-tab-vars"]');
    await page.waitForSelector('[data-testid="variable-panel"]');
    await page.fill('[data-testid="var-search"]', "whole.trainType");
    check((await page.locator('.var-found [data-path="whole.trainType"]').count()) === 1, "検索でパスが見つかる");
    // 挿入先（最後に入った lcdText の欄）が出る
    check(((await page.textContent('[data-testid="var-target"]')) || "").includes("lcdText"), "挿入先に lcdText が出る");
    await page.fill('[data-testid="var-search"]', "");
    await page.locator('[data-testid="var-row"][data-path="whole"] .twisty').click();
    const valueBtn = page.locator('[data-testid="var-row"][data-path="whole.trainType"] [data-testid="var-value"]');
    await valueBtn.click();
    await page.fill('[data-testid="var-value-input"]', "各停");
    await page.press('[data-testid="var-value-input"]', "Enter");
    await page.waitForTimeout(400);
    check(await state(() => !!window.__svgte.store.getState().drawParams.original), "書き換え中の状態になる（元の値を残す）");
    const ev3 = (await page.locator('[data-testid="field-lcdText"] [data-testid="field-eval"]').textContent().catch(() => "")) || "";
    check(ev3.includes("各停"), `評価結果が書き換えた値になる（${ev3.trim()}）`);
    // プレビュー（重ね）にも反映される
    await state(() => window.__svgte.store.setCanvasMode("preview"));
    await page.waitForFunction(() => document.querySelector('[data-testid="preview-status"]')?.getAttribute("data-state") === "ok", null, { timeout: 30000 }).catch(() => {});
    const previewHasNew = await page.evaluate(() => (document.querySelector(".preview-layer")?.innerHTML || "").includes("各停"));
    check(previewHasNew, "プレビューに書き換えた値が描かれる");
    await shot("v06-var-edit-preview.png");
    await page.click('[data-testid="var-revert"]');
    await page.waitForTimeout(400);
    check(await state(() => window.__svgte.store.getState().drawParams.original === undefined), "元に戻すと書き換えが消える");
    const ev4 = (await page.locator('[data-testid="field-lcdText"] [data-testid="field-eval"]').textContent().catch(() => "")) || "";
    check(ev4.includes("急行"), `評価結果が元の値に戻る（${ev4.trim()}）`);
    await state(() => window.__svgte.store.setCanvasMode("edit"));

    // 8. 変数リストを外す
    log("8. 変数リストを外す");
    await page.click('[data-testid="var-unload"]');
    await page.waitForSelector('[data-testid="vars-not-loaded"]', { timeout: 5000 }).catch(() => {});
    check((await page.locator('[data-testid="vars-not-loaded"]').count()) === 1, "警告の一覧に「変数に関する確認を行っていない」旨が出る");
    await page.waitForFunction(() => window.__svgte.store.getState().issues.some((i) => i.code === "vars-not-loaded"), null, { timeout: 5000 }).catch(() => {});
    check(await state(() => window.__svgte.store.getState().issues.some((i) => i.code === "vars-not-loaded" && i.level === "info")), "情報 vars-not-loaded が入る");
    check(await state(() => !window.__svgte.store.getState().issues.some((i) => i.code === "var-missing")), "変数の有無の警告は出なくなる");
    const ev5 = (await page.locator('[data-testid="field-lcdText"] [data-testid="field-eval"]').textContent().catch(() => "")) || "";
    check(ev5.includes("変数リスト"), `その場の評価は「変数リストが読み込まれていない」（${ev5.trim()}）`);
    await shot("v07-vars-unloaded.png");

    // 9. 一覧の絞り込み・まとめ（サンプルで数百件のファイル）
    log("9. 件数の多いファイル");
    await page.goto(`${BASE}/?sample=tokyu/body/trainTypeChange.svg&fresh=1&fsapi=0`, { waitUntil: "load" });
    await page.waitForFunction(() => window.__svgte && window.__svgte.store.getState().analysis && window.__svgte.store.getState().drawParams, null, { timeout: 60000 });
    await page.waitForFunction(() => window.__svgte.store.getState().issues.length > 20, null, { timeout: 10000 }).catch(() => {});
    const total = await state(() => window.__svgte.store.getState().issues.length);
    const groups = await page.locator('[data-testid="issue-group"]').count();
    check(groups > 0 && groups < total, `同じコードがまとまる（${total} 件 → ${groups} まとめ）`);
    await page.click('[data-testid="issue-expand"]');
    const g = page.locator('[data-testid="issue-group"][data-code="var-missing"] .group-head');
    if ((await g.count()) > 0) await g.click();
    await page.fill('[data-testid="issue-search"]', "trainTypeChange");
    await page.waitForTimeout(100);
    check((await page.locator('[data-testid="issue-row"]').count()) > 0, "絞り込みとまとめを開くと行が出る");
    await shot("v08-many.png");

    // 10. 関数の引数の試験値（transfers.svg の関数）
    log("10. 関数の引数の試験値");
    await page.goto(`${BASE}/?sample=tokyu/body/transfers.svg&fresh=1&fsapi=0`, { waitUntil: "load" });
    await page.waitForFunction(() => window.__svgte && window.__svgte.store.getState().analysis && window.__svgte.store.getState().drawParams, null, { timeout: 60000 });
    await page.click('[data-testid="left-tab-vars"]');
    await page.waitForSelector('[data-testid="func-arg-samples"]', { timeout: 10000 }).catch(() => {});
    const argInput = page.locator('[data-testid="func-arg-samples"] input[data-testid^="func-arg-"]').first();
    const argTestId = await argInput.getAttribute("data-testid").catch(() => null);
    check(!!argTestId, `関数の引数の欄が出る（${argTestId}）`);
    if (argTestId) {
        const [, fn, arg] = /^func-arg-(.+)-([^-]+)$/.exec(argTestId) || [];
        await argInput.fill("transfers.transferList[0][0]");
        await argInput.press("Enter");
        await page.waitForTimeout(400);
        const samples = await state(() => window.__svgte.store.getState().funcArgSamples);
        check(samples[fn] && samples[fn][arg] === "transfers.transferList[0][0]", `試験値が store に入る（${JSON.stringify(samples)}）`);
        const bound = await state(
            ([f, a]) => {
                const s = window.__svgte.store.getState();
                const def = Array.from(s.doc.root.children).find((c) => c.getAttribute("lcd-funcDef") === f);
                const inner = def && Array.from(def.children).find((c) => c.getAttribute("lcdParts") !== "funcArea");
                const sc = inner && s.analysis.scopeOf(s.doc.idOf(inner));
                return !!sc && sc.args.some((b) => b.name === a && b.origin === "sample");
            },
            [fn, arg],
        );
        check(bound, "確認の解析で試験値が $引数 に束縛される");
        check((await page.locator('[data-testid="func-arg-samples"] .note-eval').count()) >= 1, "試験値の値の要約が出る");
        await shot("v09-func-args.png");
    }

    check(errors.length === 0, `ページのエラーが無い${errors.length ? ": " + errors.slice(0, 3).join(" / ") : ""}`);
    await browser.close();
    log(failures === 0 ? "\nすべて OK" : `\n失敗 ${failures} 件`);
    process.exit(failures === 0 ? 0 : 1);
})().catch((e) => {
    console.error(e);
    process.exit(1);
});

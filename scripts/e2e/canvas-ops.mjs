// ============================================================
// 段階3（キャンバスのドラッグ操作）の操作確認。受入試験の不具合1（重なった要素）・不具合3（読み込めない画像）の確認も含む。ヘッドレスの Edge でマウス・キーを実際に操作して確かめる。
// 後の受入試験（docs/acceptance.md の 5 番）でも使う。
//
// 使い方:
//   1. 開発サーバーを起動する（例: npx next dev -p 3124）
//   2. node scripts/e2e/canvas-ops.mjs
//      環境変数: BASE（既定 http://localhost:3124）、EDGE（Edge の実行ファイル）、E2E_OUT（スクリーンショットの保存先）
// 終了コード: 失敗が1つでもあれば 1。
// 確認作業用の入口 window.__svgte.store（Editor.tsx）で文書の状態を読む。
// ============================================================
import { chromium } from "playwright-core";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = process.env.BASE || "http://localhost:3124";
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
const near = (a, b, tol = 1.01) => Math.abs(Number(a) - b) <= tol;

// 試験用のテンプレート（各種類の図形・固定画像・group・頂点の編集の対象・ロックする要素・textBox）
const IMG = "data:image/svg+xml;base64," + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><rect width="200" height="100" fill="#c6f"/></svg>').toString("base64");
const TEST_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080">
  <defs/>
  <rect id="r1" lcdParts="static" x="100" y="100" width="200" height="100" fill="#48f"/>
  <image id="img" lcdParts="static" href="${IMG}" x="400" y="100" width="200" height="100" preserveAspectRatio="none" data-keep-ratio="true" data-natural-width="200" data-natural-height="100"/>
  <line id="ln" lcdParts="static" x1="100" y1="400" x2="400" y2="400" stroke="#000" stroke-width="12"/>
  <g id="grp" lcdParts="group">
    <rect id="ga" lcdParts="groupArea" x="700" y="100" width="300" height="200" fill="none"/>
    <rect id="g1" lcdParts="static" x="720" y="120" width="60" height="60" fill="#e33"/>
    <circle id="g2" lcdParts="static" cx="900" cy="200" r="40" fill="#3a3"/>
  </g>
  <polygon id="pg" lcdParts="static" points="100,600 300,600 300,800 100,800" fill="#fa4"/>
  <path id="pt" lcdParts="static" d="m500 600 c0 -100 200 -100 200 0 l0 200 h-200 z" fill="#8c8"/>
  <rect id="lk" lcdParts="static" x="1200" y="100" width="200" height="200" fill="#999"/>
  <rect id="tb" lcdParts="textBox" lcdText="#{station.name}" x="1200" y="500" width="300" height="60" fill="#eef"/>
</svg>`;

const browser = await chromium.launch({ executablePath: EDGE, headless: true });
const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => {
    if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push("console: " + m.text());
});

// ---- 補助 ----
const st = (fn, arg) => page.evaluate(fn, arg);
const attr = (id, name) => st(([i, n]) => window.__svgte.store.getState().doc.root.querySelector("#" + i)?.getAttribute(n) ?? null, [id, name]);
const eid = (id) => st((i) => {
    const d = window.__svgte.store.getState().doc;
    return d.idOf(d.root.querySelector("#" + i));
}, id);
const selection = () => st(() => window.__svgte.store.getState().selection);
const undo = () => page.keyboard.press("Control+z");
/** 文書の座標 → 画面の座標（ステージの位置と大きさから） */
const toScreen = (x, y) =>
    st(([x, y]) => {
        const stage = document.querySelector(".canvas-stage");
        const r = stage.getBoundingClientRect();
        const vb = window.__svgte.store.getState().doc.root.getAttribute("viewBox").split(/[\s,]+/).map(Number);
        return { x: r.left + ((x - vb[0]) * r.width) / vb[2], y: r.top + ((y - vb[1]) * r.height) / vb[3] };
    }, [x, y]);
/** 要素の中心（画面の座標）。locator の中心 */
const centerOf = async (selector) => {
    const b = await page.locator(selector).first().boundingBox();
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};
/** 画面の座標でドラッグする */
async function dragScreen(from, to, { shift = false } = {}) {
    await page.mouse.move(from.x, from.y);
    if (shift) await page.keyboard.down("Shift");
    await page.mouse.down();
    await page.mouse.move(from.x + (to.x - from.x) / 3, from.y + (to.y - from.y) / 3, { steps: 3 });
    await page.mouse.move(to.x, to.y, { steps: 6 });
    await page.mouse.up();
    if (shift) await page.keyboard.up("Shift");
    await page.waitForTimeout(60);
}
/** 文書の座標で (dx, dy) だけドラッグする */
async function dragDoc(fromDoc, dx, dy, opts) {
    const a = await toScreen(fromDoc.x, fromDoc.y);
    const b = await toScreen(fromDoc.x + dx, fromDoc.y + dy);
    await dragScreen(a, b, opts);
}
async function clickDoc(x, y, opts) {
    const p = await toScreen(x, y);
    await page.mouse.click(p.x, p.y, opts);
    await page.waitForTimeout(40);
}

// ---- 1. 試験用の文書を開く ----
await page.goto(`${BASE}/?fresh=1&fsapi=0`, { waitUntil: "load" });
await page.waitForFunction(() => window.__svgte && window.__svgte.store, null, { timeout: 60000 });
await st((t) => window.__svgte.store.open(t, { fileName: "canvas-ops.svg" }), TEST_SVG);
await page.waitForSelector('[data-testid="edit-layer"] svg [data-eid]', { state: "attached" });
await page.waitForTimeout(400); // 全体表示が落ち着くまで
console.log("1. 編集表示");
check((await page.locator('[data-testid="edit-layer"] [data-editor-label]').count()) === 1, "textBox の枠の中に lcdText を表示する");
check(((await page.locator('[data-testid="edit-layer"] [data-editor-label]').textContent()) ?? "").includes("#{station.name}"), "表示する文字は lcdText のまま");
check(((await page.locator('[data-testid="edit-layer"] #ga').getAttribute("style")) ?? "").includes("stroke-dasharray"), "groupArea は色の破線の枠");
check(!(await st(() => window.__svgte.store.getState().doc.serialize())).includes("data-editor-label"), "飾りは SVG に保存しない");

// ---- 2. rect の選択と移動 ----
console.log("2. rect の移動");
await clickDoc(200, 150);
check((await selection()).join() === (await eid("r1")), "クリックで rect を選ぶ");
check((await page.locator('[data-testid^="handle-"]').count()) === 8, "8方向のハンドルが出る");
await page.screenshot({ path: path.join(OUT, "01-select.png") });
// しきい値未満の動きは移動にしない
{
    const p = await toScreen(200, 150);
    await page.mouse.move(p.x, p.y);
    await page.mouse.down();
    await page.mouse.move(p.x + 1, p.y + 1);
    await page.mouse.up();
    check((await attr("r1", "x")) === "100" && (await attr("r1", "y")) === "100", "少し動かしただけのクリックは移動にしない");
}
await dragDoc({ x: 200, y: 150 }, 50, 30);
const rx = await attr("r1", "x");
const ry = await attr("r1", "y");
check(near(rx, 150, 2) && near(ry, 130, 2), `ドラッグで移動する（x=${rx}, y=${ry}）`);
check(Number.isInteger(Number(rx)) && Number.isInteger(Number(ry)), "整数に丸める（既定）");
await undo();
check((await attr("r1", "x")) === "100" && (await attr("r1", "y")) === "100", "取り消し1回でドラッグ全体が戻る");
await page.keyboard.press("Control+y");
check((await attr("r1", "x")) === rx, "やり直しで戻る");
await undo();

// ---- 3. 拡大縮小 ----
console.log("3. 拡大縮小");
await clickDoc(200, 150);
await dragScreen(await centerOf('[data-testid="handle-se"]'), await toScreen(400, 250));
let w = Number(await attr("r1", "width"));
let h = Number(await attr("r1", "height"));
check(near(w, 300, 2) && near(h, 150, 2) && (await attr("r1", "x")) === "100", `右下のハンドル: 左上は動かず大きさが変わる（${w}×${h}）`);
await undo();
await dragScreen(await centerOf('[data-testid="handle-nw"]'), await toScreen(50, 80));
check(near(await attr("r1", "x"), 50, 2) && near(await attr("r1", "y"), 80, 2) && near(await attr("r1", "width"), 250, 2) && near(await attr("r1", "height"), 120, 2), "左上のハンドル: 右下は動かない");
await undo();
await dragScreen(await centerOf('[data-testid="handle-n"]'), await toScreen(300, 60));
check((await attr("r1", "x")) === "100" && (await attr("r1", "width")) === "200" && near(await attr("r1", "y"), 60, 2), "上の辺のハンドル: 横は変わらない");
await undo();
await dragScreen(await centerOf('[data-testid="handle-e"]'), await toScreen(-200, 150));
check(Number(await attr("r1", "width")) >= 1, `左へ行き過ぎても幅は 1 以上（${await attr("r1", "width")}）`);
await undo();
await dragScreen(await centerOf('[data-testid="handle-se"]'), await toScreen(500, 160), { shift: true });
w = Number(await attr("r1", "width"));
h = Number(await attr("r1", "height"));
check(Math.abs(w / h - 2) < 0.02 && w > 350, `Shift で縦横比を固定（${w}×${h}）`);
await undo();
check((await attr("r1", "width")) === "200" && (await attr("r1", "height")) === "100", "取り消しで元の大きさ");

// ---- 4. 固定画像の比率固定 ----
console.log("4. 固定画像");
await clickDoc(500, 150);
check((await selection()).join() === (await eid("img")), "固定画像を選ぶ");
await dragScreen(await centerOf('[data-testid="handle-e"]'), await toScreen(700, 150));
w = Number(await attr("img", "width"));
h = Number(await attr("img", "height"));
check(near(w, 300, 2) && Math.abs(w / h - 2) < 0.01, `data-keep-ratio の画像は常に比率を保つ（${w}×${h}）`);
check(near(Number(await attr("img", "y")) + h / 2, 150, 1), "辺のハンドルは縦の中心を保つ");
await page.screenshot({ path: path.join(OUT, "02-image.png") });
await undo();

// ---- 5. line の端の点 ----
console.log("5. line");
await clickDoc(250, 400);
check((await selection()).join() === (await eid("ln")), "line を選ぶ");
check((await page.locator('[data-testid="line-end"]').count()) === 2, "両端の点のハンドルが出る");
await dragScreen(await centerOf('[data-testid="line-end"][data-index="1"]'), await toScreen(500, 450));
check(near(await attr("ln", "x2"), 500, 2) && near(await attr("ln", "y2"), 450, 2) && (await attr("ln", "x1")) === "100", "端の点だけが動く");
// 端を動かした後の線の中点（300, 425）を押して動かす
await dragDoc({ x: 300, y: 425 }, 0, 100);
check(near(await attr("ln", "y1"), 500, 2) && near(await attr("ln", "y2"), 550, 2), "線の本体のドラッグで全体が動く");
await undo();
await undo();
check((await attr("ln", "x2")) === "400", "取り消しで1操作ずつ戻る");

// ---- 6. group の移動（子孫の座標がすべて動く） ----
console.log("6. group");
await page.locator(`[data-testid="tree-row"][data-eid="${await eid("grp")}"]`).click();
check((await selection()).join() === (await eid("grp")), "ツリーで group を選ぶ");
await dragDoc({ x: 750, y: 150 }, 50, 0);
check(near(await attr("ga", "x"), 750, 2) && near(await attr("g1", "x"), 770, 2) && near(await attr("g2", "cx"), 950, 2), "group の中の要素（Area・rect・circle）がすべて動く");
check((await selection()).join() === (await eid("grp")), "選択した group の中身を押してドラッグしても group のまま");
await undo();
await page.locator(`[data-testid="tree-row"][data-eid="${await eid("grp")}"]`).click();
await dragScreen(await centerOf('[data-testid="handle-se"]'), await toScreen(1300, 400));
// 横 2 倍・縦 1.5 倍: circle の半径は小さい方の倍率（近似）になり、知らせが出る
check(near(await attr("ga", "width"), 600, 3) && near(await attr("ga", "height"), 300, 3) && near(await attr("g1", "width"), 120, 2) && near(await attr("g2", "r"), 60, 2), `group の拡大縮小で子孫も拡大する（ga=${await attr("ga", "width")}×${await attr("ga", "height")}, g2.r=${await attr("g2", "r")}）`);
check(/近似/.test(await st(() => window.__svgte.store.getState().notice?.message ?? "")), "縦横別の倍率で circle を近似したことを知らせる");
await undo();

// ---- 7. 矢印キー ----
console.log("7. 矢印キー");
await clickDoc(200, 150);
await page.keyboard.press("ArrowRight");
await page.keyboard.press("Shift+ArrowDown");
check((await attr("r1", "x")) === "101" && (await attr("r1", "y")) === "110", "矢印で1単位、Shift+矢印で10単位");
await undo();
check((await attr("r1", "y")) === "100" && (await attr("r1", "x")) === "101", "取り消しは1回の押下ずつ");
await undo();

// ---- 8. polygon の頂点の編集 ----
console.log("8. polygon の頂点");
const pgCenter = await toScreen(200, 700);
await page.mouse.dblclick(pgCenter.x, pgCenter.y);
await page.waitForTimeout(80);
check((await st(() => window.__svgte.store.getState().vertexEdit?.elementId)) === (await eid("pg")), "ダブルクリックで頂点の編集に入る");
check((await page.locator('[data-testid="vertex-handle"]').count()) === 4, "頂点のハンドルが4つ");
check((await page.locator('[data-testid="mid-marker"]').count()) === 4, "辺の中点の印が4つ（最後の辺を含む）");
await page.screenshot({ path: path.join(OUT, "03-polygon-vertex.png") });
await dragScreen(await centerOf('[data-testid="vertex-handle"][data-index="1"]'), await toScreen(350, 580));
check((await attr("pg", "points")) === "100,600 350,580 300,800 100,800", `頂点をドラッグで動かす（${await attr("pg", "points")}）`);
await page.locator('[data-testid="mid-marker"][data-edge="3"]').click();
check((await attr("pg", "points")) === "100,600 350,580 300,800 100,800 100,700", `中点の印のクリックで頂点を足す（${await attr("pg", "points")}）`);
await page.locator('[data-testid="vertex-handle"][data-index="2"]').click();
check((await page.locator('[data-testid="vertex-handle"][data-selected="1"]').getAttribute("data-index")) === "2", "頂点をクリックで選ぶ");
await page.keyboard.press("Delete");
check((await attr("pg", "points")) === "100,600 350,580 100,800 100,700", "Delete で選んだ頂点を消す（要素は消さない）");
// 中点の印をドラッグして足す
await dragScreen(await centerOf('[data-testid="mid-marker"][data-edge="0"]'), await toScreen(220, 540));
check((await attr("pg", "points")) === "100,600 220,540 350,580 100,800 100,700", `中点の印のドラッグで頂点を足して動かす（${await attr("pg", "points")}）`);
await undo();
check((await attr("pg", "points")) === "100,600 350,580 100,800 100,700", "取り消し1回で「足して動かす」が戻る");
await undo();
await undo();
await undo();
check((await attr("pg", "points")) === "100,600 300,600 300,800 100,800", "取り消しで1操作ずつ元に戻る");
await page.keyboard.press("Escape");
check((await st(() => window.__svgte.store.getState().vertexEdit)) === null, "Esc で頂点の編集を終える");
check((await selection()).join() === (await eid("pg")), "Esc で頂点の編集を終えても選択は残る");

// ---- 9. path の頂点と制御点 ----
console.log("9. path の頂点と制御点");
await clickDoc(600, 700);
await page.locator('[data-testid="vertex-edit-toggle"]').click();
check((await st(() => window.__svgte.store.getState().vertexEdit?.elementId)) === (await eid("pt")), "ボタンで頂点の編集に入る");
check((await attr("pt", "d")) === "m500 600 c0 -100 200 -100 200 0 l0 200 h-200 z", "編集に入っただけでは d を書き換えない");
check((await page.locator('[data-testid="vertex-handle"][data-role="c1"]').count()) === 1 && (await page.locator('[data-testid="vertex-handle"][data-role="c2"]').count()) === 1, "曲線の制御点のハンドルが出る");
await page.screenshot({ path: path.join(OUT, "04-path-vertex.png") });
await dragScreen(await centerOf('[data-testid="vertex-handle"][data-index="1"][data-role="c1"]'), await toScreen(450, 480));
check((await attr("pt", "d")) === "M500 600 C450 480 700 500 700 600 L700 800 L500 800 Z", `制御点をドラッグ（絶対座標へ正規化される）: ${await attr("pt", "d")}`);
await dragScreen(await centerOf('[data-testid="vertex-handle"][data-index="2"][data-role="end"]'), await toScreen(750, 820));
check((await attr("pt", "d")) === "M500 600 C450 480 700 500 700 600 L750 820 L500 800 Z", `頂点をドラッグ: ${await attr("pt", "d")}`);
await page.locator('[data-testid="mid-marker"][data-edge="1"]').click();
const split = await attr("pt", "d");
check(/^M500 600 C[^C]+C[^C]+L750 820/.test(split), `曲線の区間の中点で形を変えずに分割する: ${split}`);
await page.locator('[data-testid="vertex-handle"][data-index="3"][data-role="end"]').click();
await page.keyboard.press("Delete");
check((await attr("pt", "d")) !== split && !(await attr("pt", "d")).includes("750 820"), `頂点を消す: ${await attr("pt", "d")}`);
await undo();
await undo();
await undo();
await undo();
check((await attr("pt", "d")) === "m500 600 c0 -100 200 -100 200 0 l0 200 h-200 z", "取り消しで正規化も含めて元の d に戻る");
await page.keyboard.press("Escape");

// ---- 10. ロックした要素は動かない ----
console.log("10. ロック");
await page.locator(`[data-testid="tree-row"][data-eid="${await eid("lk")}"] button[aria-label="ロックする"]`).click();
await dragDoc({ x: 1300, y: 200 }, 80, 80);
check((await attr("lk", "x")) === "1200" && (await attr("lk", "y")) === "100", "ロックした要素はドラッグで動かない");
check(!(await selection()).includes(await eid("lk")), "ロックした要素はクリックで選ばれない");
await page.locator(`[data-testid="tree-row"][data-eid="${await eid("lk")}"]`).click();
await page.keyboard.press("ArrowRight");
check((await attr("lk", "x")) === "1200", "ロックした要素は矢印キーでも動かない");

// ---- 11. 重ね表示での操作 ----
console.log("11. 重ね表示");
await page.click('[data-testid="mode-overlay"]');
await page.waitForFunction(() => document.querySelector('[data-testid="preview-status"]')?.getAttribute("data-state") === "ok", null, { timeout: 60000 });
await page.waitForTimeout(200);
await clickDoc(200, 150);
check((await selection()).join() === (await eid("r1")), "重ね表示でクリックした要素を選ぶ（範囲の当たり判定）");
check((await page.locator('[data-testid^="handle-"]').count()) === 8, "重ね表示にもハンドルが出る");
await dragDoc({ x: 200, y: 150 }, 40, 20);
check(near(await attr("r1", "x"), 140, 2) && near(await attr("r1", "y"), 120, 2), "重ね表示でドラッグして移動");
await dragScreen(await centerOf('[data-testid="handle-se"]'), await toScreen(400, 260));
check(near(await attr("r1", "width"), 260, 2), "重ね表示でハンドルの拡大縮小");
await page.waitForFunction(() => document.querySelector('[data-testid="preview-status"]')?.getAttribute("data-state") === "ok", null, { timeout: 30000 });
await page.screenshot({ path: path.join(OUT, "05-overlay.png") });
await undo();
await undo();
// 同じ場所の再クリックで下の要素へ順送り（g1 → group → groupArea → g1）
await clickDoc(750, 150);
const order = [(await selection()).join()];
for (let i = 0; i < 3; i++) {
    await clickDoc(750, 150);
    order.push((await selection()).join());
}
const [g1, grp, ga] = [await eid("g1"), await eid("grp"), await eid("ga")];
check(JSON.stringify(order) === JSON.stringify([g1, grp, ga, g1]), "再クリックで下の要素へ順送り（小さいもの → 入れ物 → Area → 最初へ）", order);
// 重ね表示での頂点の編集
const pg2 = await toScreen(200, 700);
await page.mouse.dblclick(pg2.x, pg2.y);
await page.waitForTimeout(80);
check((await page.locator('[data-testid="vertex-handle"]').count()) === 4, "重ね表示でもダブルクリックで頂点の編集");
await dragScreen(await centerOf('[data-testid="vertex-handle"][data-index="0"]'), await toScreen(80, 580));
check((await attr("pg", "points")).startsWith("80,580 "), `重ね表示で頂点を動かす（${await attr("pg", "points")}）`);
await undo();
await page.keyboard.press("Escape");
await page.click('[data-testid="mode-edit"]');

// ---- 11b. 編集表示: 重なった要素のうち選択中の方が動く（受入試験の不具合1） ----
console.log("11b. 編集表示で重なった要素");
await st(
    (t) => window.__svgte.store.open(t, { fileName: "overlap.svg" }),
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080">
  <rect id="lo" lcdParts="static" x="100" y="100" width="200" height="100" fill="#48f"/>
  <rect id="hi" lcdParts="static" x="100" y="100" width="200" height="100" fill="#f84"/>
</svg>`,
);
await page.waitForSelector('[data-testid="edit-layer"] svg #hi', { state: "attached" });
await page.waitForTimeout(300);
const [loId, hiId] = [await eid("lo"), await eid("hi")];
await page.locator(`[data-testid="tree-row"][data-eid="${loId}"]`).click();
check((await selection()).join() === loId, "ツリーで下の要素を選ぶ");
await dragDoc({ x: 200, y: 150 }, 50, 30);
check((await attr("lo", "x")) === "150" && (await attr("lo", "y")) === "130", `選択中の下の要素がドラッグで動く（x ${await attr("lo", "x")}, y ${await attr("lo", "y")}）`);
check((await attr("hi", "x")) === "100" && (await attr("hi", "y")) === "100", "上に重なった要素は動かない");
check((await selection()).join() === loId, "ドラッグの後も選択は下の要素のまま");
await undo();
// 動かさずに離した（クリック）ときは、今までどおり押した位置の要素（上の要素）を選ぶ
await clickDoc(200, 150);
check((await selection()).join() === hiId, "クリックは押した位置の（上の）要素を選ぶ");
// ハンドルの動きは変わらない
await page.locator(`[data-testid="tree-row"][data-eid="${loId}"]`).click();
await dragScreen(await centerOf('[data-testid="handle-se"]'), await toScreen(340, 240));
check(near(await attr("lo", "width"), 240, 2) && (await attr("hi", "width")) === "200", "ハンドルで選択中の要素を拡大縮小できる");
await undo();
// 選択中の要素の範囲の外は、従来どおり押した位置の要素（無ければ選択の解除）
await clickDoc(600, 600);
check((await selection()).length === 0, "範囲の外の何も無い所のクリックで選択を外す");

// ---- 12. サンプルのテンプレートで（generate を含む group の移動の知らせ・見た目） ----
console.log("12. サンプル");
await page.goto(`${BASE}/?sample=tokyu/body/platform.svg&fsapi=0`, { waitUntil: "load" });
await page.waitForFunction(() => window.__svgte && window.__svgte.store.getState().fileName === "platform.svg", null, { timeout: 60000 });
await page.waitForSelector('[data-testid="edit-layer"] svg [data-eid]', { state: "attached" });
await page.waitForTimeout(400);
check((await page.locator('[data-testid="edit-layer"] [data-editor-label]').count()) > 0, "サンプルの textBox に文字が表示される");
await page.screenshot({ path: path.join(OUT, "06-sample-edit.png") });
const genInfo = await st(() => {
    const s = window.__svgte.store;
    const d = s.getState().doc;
    const gen = d.root.querySelector('[lcdParts="generate"]');
    if (!gen) return null;
    let p = gen.parentElement;
    while (p && p !== d.root && p.getAttribute("lcdParts") !== "group") p = p.parentElement;
    return { gen: d.idOf(gen), parent: p && p !== d.root ? d.idOf(p) : null };
});
if (genInfo) {
    await st((id) => window.__svgte.store.select([id]), genInfo.gen);
    const before = await st(() => window.__svgte.store.getState().doc.version);
    await page.keyboard.press("ArrowRight");
    check((await st(() => window.__svgte.store.getState().doc.version)) === before, "generate は矢印キーで動かない");
    check(/generate/.test(await st(() => window.__svgte.store.getState().notice?.message ?? "")), "generate を動かそうとすると知らせが出る");
    if (genInfo.parent) {
        await st((id) => window.__svgte.store.select([id]), genInfo.parent);
        await page.keyboard.press("ArrowRight");
        check(/動かずに残りました/.test(await st(() => window.__svgte.store.getState().notice?.message ?? "")), "generate を含む group を動かすと「動かずに残った」の知らせ");
        await undo();
    }
} else {
    console.log("  --   サンプルに generate が無いため省略");
}
// 読み込めない下絵の画像（受入試験の不具合3）: 壊れた画像の印の代わりに破線の枠と文字
const brokenSel = '[data-testid="edit-layer"] [data-editor-broken-image]';
const hasBrokenImg = await st(() => !!window.__svgte.store.getState().doc.root.querySelector("image[href*='tokyu-platform.png']"));
if (hasBrokenImg) {
    await page.waitForSelector(brokenSel, { state: "attached", timeout: 15000 }).catch(() => {});
    check((await page.locator(brokenSel).count()) > 0, "読み込めない画像は破線の枠になる");
    check(((await page.locator(brokenSel).first().textContent()) ?? "").includes("画像を読み込めません"), "枠に「画像を読み込めません」と出る");
    check((await page.locator(`${brokenSel} rect`).first().getAttribute("stroke-dasharray")) !== null, "枠は破線");
    const imgInfo = await st(() => {
        const img = document.querySelector('[data-testid="edit-layer"] image[href*="tokyu-platform.png"]');
        const r = img.getBoundingClientRect();
        const hits = document.elementsFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return { opacity: img.getAttribute("opacity"), hit: hits.includes(img), eid: img.getAttribute("data-eid") };
    });
    check(imgInfo.opacity === "0", "壊れた画像の印は見えない（画像は残る）");
    check(imgInfo.hit, "画像の範囲は当たり判定に残る（選べる）");
    check(!(await st(() => window.__svgte.store.getState().doc.serialize())).includes("data-editor-broken-image"), "枠は SVG に保存しない");
    await st((id) => window.__svgte.store.select([id]), imgInfo.eid);
    await page.waitForSelector('[data-testid="image-load-failed"]', { timeout: 10000 }).catch(() => {});
    check(((await page.locator('[data-testid="image-load-failed"]').textContent().catch(() => "")) ?? "").includes("相対パスはこのページの URL が基準"), "入力欄に「画像を読み込めません」の注意が出る");
    await page.screenshot({ path: path.join(OUT, "07-broken-image.png") });
    await st(() => window.__svgte.store.clearSelection());
} else console.log("  --   読み込めない下絵が無いため省略");
// 下絵の表示の切り替え
const underlays = await page.locator('[data-testid="edit-layer"] svg > image:not([lcdParts])').count();
if (underlays > 0) {
    await page.locator('[data-testid="underlay-toggle"]').uncheck();
    check((await page.locator('[data-testid="edit-layer"] svg > image:not([lcdParts])').first().getAttribute("display")) === "none", "下絵を隠せる");
    await page.locator('[data-testid="underlay-toggle"]').check();
} else console.log("  --   下絵が無いため切り替えの確認は省略");

// ---- 13. サンプル tokyu/header/headerSVG.svg: 言語ごとに重なった textBox のうち選択中の方が動く（不具合1の再現手順） ----
console.log("13. サンプルの重なった textBox");
await page.goto(`${BASE}/?sample=tokyu/header/headerSVG.svg&fresh=1&fsapi=0`, { waitUntil: "load" });
await page.waitForFunction(() => window.__svgte && window.__svgte.store.getState().fileName === "headerSVG.svg", null, { timeout: 60000 });
await page.waitForSelector('[data-testid="edit-layer"] svg [data-eid]', { state: "attached" });
await page.waitForTimeout(400);
const tbInfo = await st(() => {
    const d = window.__svgte.store.getState().doc;
    const inside = (el) => {
        for (let p = el.parentElement; p && p !== d.root; p = p.parentElement) {
            const k = p.getAttribute("lcdParts");
            if (k === "arrange" || k === "slot" || p.hasAttribute("lcd-funcDef")) return true;
        }
        return false;
    };
    const tb = [...d.root.querySelectorAll('[lcdParts="textBox"]')].find((e) => !inside(e));
    return { id: d.idOf(tb), x: Number(tb.getAttribute("x")), y: Number(tb.getAttribute("y")), w: Number(tb.getAttribute("width")), h: Number(tb.getAttribute("height")) };
});
// ツリーで選ぶのと同じ（折りたたまれた行を開いて選ぶ）
await st((id) => {
    window.__svgte.store.select([id]);
    window.__svgte.store.reveal(id);
}, tbInfo.id);
await page.locator(`[data-testid="tree-row"][data-eid="${tbInfo.id}"]`).click();
const topBefore = await st(([x, y]) => {
    const d = window.__svgte.store.getState().doc;
    // 同じ場所に重なった、選択中でない textBox（ドラッグで動いてはいけない）
    return [...d.root.querySelectorAll('[lcdParts="textBox"]')]
        .filter((e) => Number(e.getAttribute("x")) === x && Number(e.getAttribute("y")) === y)
        .map((e) => ({ id: d.idOf(e), x: e.getAttribute("x") }));
}, [tbInfo.x, tbInfo.y]);
const tbAttr = () => st((id) => window.__svgte.store.getState().doc.getAttribute(id, "x"), tbInfo.id);
await dragDoc({ x: tbInfo.x + tbInfo.w / 2, y: tbInfo.y + tbInfo.h / 2 }, 30, 20);
check(near(await tbAttr(), tbInfo.x + 30, 1.5), `選択中の textBox が中心からのドラッグで動く（x ${await tbAttr()}）`);
check((await selection()).join() === tbInfo.id, "選択は変わらない");
const othersMoved = await st((list) => list.filter((o) => window.__svgte.store.getState().doc.getAttribute(o.id, "x") !== o.x).length, topBefore.filter((o) => o.id !== tbInfo.id));
check(topBefore.length > 1 && othersMoved === 0, `重なった別の textBox（${topBefore.length - 1} 個）は動かない`);
await page.screenshot({ path: path.join(OUT, "08-overlap-sample.png") });

check(errors.length === 0, "ページのエラーが無い", errors);
await browser.close();
console.log(failures === 0 ? "\n全項目 OK" : `\n失敗 ${failures} 件`);
console.log(`スクリーンショット: ${OUT}`);
process.exit(failures === 0 ? 0 : 1);

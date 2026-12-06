// 受入試験: 見た目の確認用のスクリーンショット（重ね表示のエディタとマニュアル）
import { chromium } from "playwright-core";
import path from "node:path";
const BASE = process.env.BASE || "http://localhost:3130";
const OUT = process.env.E2E_OUT || ".";
const b = await chromium.launch({ executablePath: "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", headless: true });
const p = await b.newPage({ viewport: { width: 1600, height: 950 } });
await p.goto(`${BASE}/?sample=tokyu/body/defaultLineSVG.svg&fresh=1&fsapi=0&mode=overlay`);
await p.waitForSelector('[data-testid="preview-status"][data-state="ok"]', { timeout: 90000 });
await p.evaluate(() => document.fonts.ready);
await p.waitForTimeout(1500);
await p.evaluate(() => { const s = window.__svgte.store; const d = s.getState().doc; const el = Array.from(d.root.querySelectorAll('[lcdParts="textBox"]'))[3]; s.select([d.idOf(el)]); });
await p.waitForTimeout(500);
await p.screenshot({ path: path.join(OUT, "final-editor-overlay.png") });
await p.goto(`${BASE}/manual#文字枠textboxtextbox`);
await p.waitForTimeout(1500);
await p.screenshot({ path: path.join(OUT, "final-manual.png") });
await b.close();

// ============================================================
// 受入試験用: 流用元（読み取り専用）の描画機構をそのまま読み込んで描く参照サーバー。
// 流用元の public/ を /ref/ として配信するだけで、流用元には一切書き込まない。
// 使い方: node scripts/acceptance/refServer.mjs   （ポート 3131）
//   環境変数 SRC_PUBLIC: 流用元の public フォルダ
// ============================================================
import http from "node:http";
import fs from "node:fs";
import path from "node:path";

const SRC = process.env.SRC_PUBLIC || "C:/document/dev/trainLCD_claude/trainLCD_claude/public";
const PORT = Number(process.env.REF_PORT || 3131);
const TYPES = { ".js": "text/javascript", ".svg": "image/svg+xml", ".json": "application/json", ".html": "text/html", ".woff2": "font/woff2", ".png": "image/png", ".css": "text/css" };

// 流用元 display.html:37-60 と同じ読み込み順
const SCRIPTS = ["utility/Animator.js","utility/TextDrawer.js","utility/NumIconDrawer.js","utility/IconDrawer.js","utility/ExprParser.js","utility/MulShadowUtil.js","objects/LcdPartsObj.js","objects/GObj.js","objects/StaticObj.js","objects/GroupObj.js","objects/TextBoxObj.js","objects/TextBlockObj.js","objects/ArrangeObj.js","objects/SlotObj.js","objects/GenerateObj.js","generators/colorChanger.js","generators/createRail.js","generators/createPlatform.js","generators/createTrain.js","generators/TransferWidget.js","generators/generators.js","objects/NumIconObj.js","main/Drawer.js"];

const harness = () => {
    const presets = fs.readdirSync(path.join(SRC, "iconPresets")).filter((f) => /^[NI]_.*\.svg$/.test(f)).map((f) => f.replace(/\.svg$/, ""));
    return `<!doctype html><html><head><meta charset="utf-8">
<link href="https://fonts.googleapis.com/css2?family=BIZ+UDGothic:wght@400;700&family=M+PLUS+1:wght@100;200;300;400;500;600;700;800;900&display=swap" rel="stylesheet">
<style>@font-face{font-family:"Overused Grotesk";src:url("/ref/fonts/OverusedGrotesk-SemiBold.woff2") format("woff2");font-weight:600;}</style>
${SCRIPTS.map((s) => `<script src="/ref/Drawer/src/${s}"></script>`).join("\n")}
</head><body><svg id="out" xmlns="http://www.w3.org/2000/svg" width="960" height="540"></svg>
<script>
const PRESETS = ${JSON.stringify(presets)};
let presetCache = null;
async function loadPresets() {
  if (presetCache) return presetCache;
  const num = {}, icon = {};
  for (const k of PRESETS) {
    const t = await (await fetch("/ref/iconPresets/" + k + ".svg")).text();
    const el = new DOMParser().parseFromString(t, "image/svg+xml").documentElement;
    (k.startsWith("N_") ? num : icon)[k] = el;
  }
  return (presetCache = { num, icon });
}
window.refReady = (async () => {
  await Promise.allSettled(['400 16px "BIZ UDGothic"','700 16px "BIZ UDGothic"','400 16px "M PLUS 1"','700 16px "M PLUS 1"','600 16px "Overused Grotesk"'].map((s) => document.fonts.load(s)));
  await document.fonts.ready;
  window.lcdAnimator = new LcdAnimator();
  await loadPresets();
  return true;
})();
// テンプレートの文字列をヘッダー枠に渡して単独で描く（エディタのプレビューと同じ条件）
window.renderRef = async (templateText, drawParams, iconList) => {
  await window.refReady;
  const p = await loadPresets();
  const svg = new DOMParser().parseFromString(templateText, "image/svg+xml").documentElement;
  const dp = structuredClone(drawParams); delete dp.page;
  const drawer = new Drawer();
  drawer.load(dp, iconList, p.num, p.icon, svg, new Map());
  const frag = drawer.draw(dp);
  const out = document.getElementById("out");
  out.setAttribute("viewBox", svg.getAttribute("viewBox") || "0 0 1920 1080");
  out.replaceChildren(frag);
  return out.innerHTML;
};
</script></body></html>`;
};

http.createServer((req, res) => {
    const url = new URL(req.url, "http://x");
    if (url.pathname === "/harness.html") { res.writeHead(200, { "content-type": "text/html" }); res.end(harness()); return; }
    if (url.pathname.startsWith("/ref/")) {
        const rel = decodeURIComponent(url.pathname.slice(5));
        const file = path.normalize(path.join(SRC, rel));
        if (!file.startsWith(path.normalize(SRC)) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
        res.writeHead(200, { "content-type": TYPES[path.extname(file)] || "application/octet-stream", "access-control-allow-origin": "*" });
        fs.createReadStream(file).pipe(res); return;
    }
    res.writeHead(404); res.end();
}).listen(PORT, () => console.log("ref server on " + PORT));

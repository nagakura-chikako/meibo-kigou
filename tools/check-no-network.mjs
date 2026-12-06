// 外部に送信するコードが入っていないことを静的に確かめる（依存パッケージなし）
// 使い方: node tools/check-no-network.mjs
//  1. 自作のソース（src/）に、通信に使う API や外部 URL が書かれていないこと
//  2. 組み立てた meibo-kigou.html に、通信を禁じる Content-Security-Policy が入っていること
// 同梱の JSZip（vendor/）は 2 の CSP によって、仮に通信しようとしてもブラウザが止める。
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const FORBIDDEN = [
  /\bfetch\s*\(/, /XMLHttpRequest/, /WebSocket/, /EventSource/, /sendBeacon/, /RTCPeerConnection/,
  /\bimport\s*\(/, /new\s+(Shared)?Worker\s*\(/, /serviceWorker/, /\.src\s*=/, /window\.open\s*\(/,
  /<(img|iframe|link|script)[^>]+(src|href)\s*=\s*["']?https?:/i, /<form[^>]+action/i,
];
// XML 名前空間と規格の識別子だけは URL の形をしているが、通信ではない
const ALLOWED_URL = /^https?:\/\/(schemas\.openxmlformats\.org|www\.w3\.org|purl\.org)\//;
let problems = 0;
for (const f of readdirSync(join(root, "src"))) {
  const text = readFileSync(join(root, "src", f), "utf8");
  text.split("\n").forEach((line, i) => {
    for (const rx of FORBIDDEN) if (rx.test(line)) { console.error(`NG src/${f}:${i + 1}  ${rx}  ${line.trim()}`); problems++; }
    for (const m of line.matchAll(/https?:\/\/[^\s"'`<>)]+/g)) if (!ALLOWED_URL.test(m[0])) { console.error(`NG src/${f}:${i + 1}  外部URL ${m[0]}`); problems++; }
  });
}
const html = readFileSync(join(root, "meibo-kigou.html"), "utf8");
const csp = (html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/) || [])[1] || "";
for (const need of ["default-src 'none'", "connect-src 'none'", "form-action 'none'"]) {
  if (!csp.includes(need)) { console.error(`NG meibo-kigou.html: CSP に ${need} がありません`); problems++; }
}
if (/script-src[^;]*https?:/.test(csp)) { console.error("NG CSP が外部スクリプトを許しています"); problems++; }
if (problems) { console.error(`\n${problems} 件の問題があります。`); process.exit(1); }
console.log("OK: 通信に使う API も外部 URL もありません。CSP は通信を禁止しています。");

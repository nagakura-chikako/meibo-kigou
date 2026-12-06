// 単一ファイルの meibo-kigou.html を組み立てる（依存パッケージなし）
// 使い方: node tools/build.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const shell = readFileSync(join(root, "src/shell.html"), "utf8");
const html = shell.replace(/\/\*@include ([\w./-]+)\*\//g, (_, p) =>
  readFileSync(join(root, p), "utf8").replace(/<\/script/gi, "<\\/script"));
if (/@include/.test(html)) throw new Error("include not resolved");
writeFileSync(join(root, "meibo-kigou.html"), html);
console.log(`meibo-kigou.html: ${(html.length / 1024).toFixed(0)} KB`);

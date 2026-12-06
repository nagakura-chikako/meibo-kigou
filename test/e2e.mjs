// 画面を通した端から端までの試験（架空データ使用）
// 必要なもの: npm install（playwright）と npx playwright install chromium
// 実行: npm run e2e
//
// 確かめること
//  - 架空名簿の登録 → AI 用書き出し（番人の停止と解除）→ 実名に戻す → 対応表の保存と読み込み
//  - AI 用ファイルに、学生番号・名前・カナ・メール・IP・教員名が残っていないこと
//  - ページが file: / blob: / data: 以外へ一度も通信しないこと
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import assert from "node:assert/strict";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const K = require("../src/core.js");
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const demo = (f) => join(root, "demo", f);

const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
const context = await browser.newContext({ acceptDownloads: true });
const outside = [];
context.on("request", (r) => { if (!/^(file|blob|data):/.test(r.url())) outside.push(r.url()); });
const page = await context.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("dialog", (d) => d.accept());
const step = (s) => console.log("・" + s);

async function grab(click) {
  const [dl] = await Promise.all([page.waitForEvent("download"), click()]);
  return { name: dl.suggestedFilename(), text: readFileSync(await dl.path(), "utf8") };
}
const tab = (id) => page.locator("#" + id);
// ファイルの読み込みは非同期なので、表示が変わるまで待つ
async function waitText(id, rx, pg = page, ms = 8000) {
  const end = Date.now() + ms; let t = "";
  while (Date.now() < end) { t = await pg.locator("#" + id).innerText(); if (rx.test(t)) return t; await pg.waitForTimeout(100); }
  assert.match(t, rx);
}
const keepAll = async (id) => { const b = tab(id).getByRole("button", { name: "中身を確認した。未確認の列をすべて「残す」にする" }); if (await b.count()) await b.click(); };

await page.goto(pathToFileURL(join(root, "meibo-kigou.html")).href);

step("クラスを作る");
await page.getByRole("button", { name: "＋ 新しいクラス" }).click();
const dlg = page.locator("dialog");
await dlg.locator("input").nth(0).fill("デモ_オペラ史_2026秋");
await dlg.locator("input").nth(1).fill("オ");
await dlg.locator("textarea").nth(0).fill("見本 花子");
await dlg.locator("textarea").nth(1).fill("遅刻＝出席扱い、閲覧済み＝80%以上視聴");
await dlg.getByRole("button", { name: "決定" }).click();

step("名簿を登録する（人数の食い違いを警告する）");
await tab("tab-register").locator("input[type=file]").setInputFiles(demo("01_roster.xlsx"));
await waitText("tab-register", /「14名」とありますが、学生番号のある行は 15 行/);
await tab("tab-register").getByLabel("番号の振り方").selectOption("id"); // 試験では順番を固定（画面の既定はシャッフル）
await tab("tab-register").getByRole("button", { name: "15 人に記号を割り当てる" }).click();
assert.match(await tab("tab-register").innerText(), /登録済み 15 人/);
const regText = await tab("tab-register").innerText();
assert.match(regText, /オ009\s+9026100024\s+高橋　翔太/);
assert.match(regText, /オ010\s+9026100033\s+髙橋　翔太/);

step("出席（CSV）：追加の学生を登録し、IP は自動で消え、メールは番人が止める");
await page.getByRole("button", { name: "② AI用に書き出す" }).click();
await tab("tab-convert").locator("input[type=file]").setInputFiles(demo("02_attendance.csv"));
await waitText("tab-convert", /対応表にない学生が 1 人/);
await tab("tab-convert").getByRole("button", { name: "決定（チェックした学生を登録し" }).click();
await keepAll("tab-convert");
assert.match(await tab("tab-convert").innerText(), /メールアドレス/);
await tab("tab-convert").getByRole("button", { name: "該当するセルを空欄にして点検し直す" }).click();
const att = await grab(() => tab("tab-convert").getByRole("button", { name: "CSV で保存" }).click());
assert.ok(att.text.startsWith("\uFEFF【AI用・記号化済み】"));
const key = { students: (await page.evaluate(() => JSON.parse(localStorage.getItem("meibo-kigou-v1")))).classes["デモ_オペラ史_2026秋"].students };
assert.equal(key.students.length, 16);
for (const s of key.students) {
  assert.ok(!att.text.includes(s.id), "学生番号が残っている: " + s.id);
  assert.ok(!att.text.includes(s.name), "名前が残っている: " + s.name);
}
assert.ok(!/192\.0\.2\.|2001:db8|@example\.com|見本/.test(att.text), "IP・メール・教員名が残っている");
assert.ok(att.text.includes("記号,出席,遅刻,欠席,出席日時,学生コメント"));
assert.ok(att.text.includes("凡例：遅刻＝出席扱い"));
assert.ok(att.text.includes(",'=1+1"), "数式のように見える入力が無害化されていない");
assert.match(att.text, /照合タグ [A-Z2-9]{6}/);
const fsMod = await import("node:fs");
const attPath = join(root, "test", ".tmp-ai.csv"); fsMod.writeFileSync(attPath, att.text);

step("ファイル名に学生の名前を入れると、番人が止める");
const label = tab("tab-convert").getByLabel("ファイル名に入れる語");
await label.fill("林みどり_出席"); await label.press("Tab");
await waitText("tab-convert", /ファイル名：名前/);
assert.equal(await tab("tab-convert").getByRole("button", { name: "CSV で保存" }).count(), 0);
await tab("tab-convert").getByLabel("ファイル名に入れる語").fill("出席"); await tab("tab-convert").getByLabel("ファイル名に入れる語").press("Tab");
await waitText("tab-convert", /点検済み/);

step("閲覧状況（Excel）：日付を読める形にする");
await tab("tab-convert").locator("input[type=file]").setInputFiles(demo("03_viewing.xlsx"));
await waitText("tab-convert", /03_viewing\.xlsx/);
await keepAll("tab-convert");
const view = await grab(() => tab("tab-convert").getByRole("button", { name: "CSV で保存" }).click());
assert.match(view.text, /オ001,閲覧済み\(100%\)|オ001,\(0%\)|オ001,閲覧済み\(96%\)|オ001,\(3%\)/);
assert.match(view.text, /2026\/10\/05 13:\d\d/);
assert.ok(!/ハヤシ|法,|所属/.test(view.text));

step("名簿の備考：他の学生の名前を番人が止める");
await tab("tab-convert").locator("input[type=file]").setInputFiles(demo("01_roster.xlsx"));
await waitText("tab-convert", /01_roster\.xlsx/);
await keepAll("tab-convert");
const convText = await waitText("tab-convert", /書き出しを止めました/);
assert.match(convText, /書き出しを止めました/);
assert.match(convText, /「備考」：名前/);

step("一度決めた列の扱いは覚えている");
await tab("tab-convert").locator("input[type=file]").setInputFiles(demo("02_attendance.csv"));
await waitText("tab-convert", /02_attendance\.csv/);
assert.doesNotMatch(await tab("tab-convert").innerText(), /初めて見る列/);

step("AI の返答（Markdown）を実名に戻す");
await page.getByRole("button", { name: "③ 元に戻す" }).click();
await tab("tab-restore").locator("textarea").fill(readFileSync(demo("04_ai-answer.md"), "utf8"));
await tab("tab-restore").getByRole("button", { name: "貼り付けた表を使う" }).click();
const restText = await waitText("tab-restore", /対応表にない記号があります：オ099/);
assert.match(restText, /照合タグがない/);
assert.ok(await tab("tab-restore").getByRole("button", { name: "CSV で保存" }).isDisabled(), "確認前に保存できてしまう");
await tab("tab-restore").getByRole("checkbox").check();
const back = await grab(() => tab("tab-restore").getByRole("button", { name: "CSV で保存" }).click());
assert.ok(back.text.includes("記号,学生番号,名前,出席"));
assert.ok(back.text.includes("オ016,9026100150,森下　奏"));

step("照合タグ付きの結果は確認なしで戻せる／重複した記号を知らせる");
const withDup = att.text.replace(/\r\n(オ001,[^\r]*)/, "\r\n$1\r\n$1");
fsMod.writeFileSync(attPath, withDup);
await tab("tab-restore").locator("input[type=file]").setInputFiles(attPath);
await waitText("tab-restore", /照合タグ [A-Z2-9]{6} がこのクラスと一致/);
await waitText("tab-restore", /同じ記号が2回以上出てきます.*オ001（2回）/);
assert.ok(!(await tab("tab-restore").getByRole("button", { name: "CSV で保存" }).isDisabled()));

step("記号の重複したクラスは作れない／新しいクラスに前の作業を持ち越さない");
await page.getByRole("button", { name: "① 名簿を登録" }).click();
await tab("tab-register").locator("input[type=file]").setInputFiles(demo("01_roster.xlsx"));
await waitText("tab-register", /01_roster\.xlsx/);
await page.getByRole("button", { name: "＋ 新しいクラス" }).click();
await dlg.locator("input").nth(0).fill("別クラス"); await dlg.locator("input").nth(1).fill("オ");
await dlg.getByRole("button", { name: "決定" }).click();
assert.equal(await page.locator("#classbar select option", { hasText: "別クラス" }).count(), 0, "同じ記号のクラスができてしまった");
await dlg.locator("input").nth(1).fill("フ"); await dlg.getByRole("button", { name: "決定" }).click();
await waitText("classbar", /記号「フ」/);
assert.doesNotMatch(await tab("tab-register").innerText(), /01_roster\.xlsx/, "前のクラスの名簿が残っている");

step("別のクラスでは、AI 用ファイルの結果を戻せない");
await page.getByRole("button", { name: "③ 元に戻す" }).click();
await tab("tab-restore").locator("input[type=file]").setInputFiles(attPath);
await waitText("tab-restore", /記号の列が見つかりません|別のクラスのもの/);
// 記号の規則が同じ別クラス（旧版の対応表など）でも、照合タグで止まることを確かめる
const keyA = JSON.parse(await page.evaluate(() => localStorage.getItem("meibo-kigou-v1"))).classes["デモ_オペラ史_2026秋"];
const twin = { ...keyA, name: "旧版の同記号クラス", created: "2025-04-01T00:00:00.000Z" };
fsMod.writeFileSync(join(root, "test", ".tmp-twin.json"), K.serializeKey(twin));
await page.locator("#classbar input[type=file]").setInputFiles(join(root, "test", ".tmp-twin.json"));
await waitText("classbar", /旧版の同記号クラス/);
fsMod.unlinkSync(join(root, "test", ".tmp-twin.json")); // 読み込みが終わってから消す
await tab("tab-restore").locator("input[type=file]").setInputFiles(attPath);
await waitText("tab-restore", /別のクラスのもの.*「デモ_オペラ史_2026秋」を選んでから/);
fsMod.unlinkSync(attPath);
await page.locator("#classbar select").selectOption("デモ_オペラ史_2026秋");

step("対応表を保存し、別のブラウザ（空の状態）で読み込み直す");
const keyFile = await grab(() => page.getByRole("button", { name: "対応表を保存（バックアップ）" }).click());
const parsed = K.parseKey(keyFile.text);
assert.equal(parsed.students.length, 16);
const page2 = await (await browser.newContext()).newPage();
page2.on("dialog", (d) => d.accept());
page2.context().on("request", (r) => { if (!/^(file|blob|data):/.test(r.url())) outside.push(r.url()); });
await page2.goto(pathToFileURL(join(root, "meibo-kigou.html")).href);
const tmp = join(root, "test", ".tmp-key.json");
(await import("node:fs")).writeFileSync(tmp, keyFile.text);
await page2.locator("#classbar input[type=file]").setInputFiles(tmp);
await waitText("classbar", /登録 16人/, page2);
(await import("node:fs")).unlinkSync(tmp);

step("通信の有無");
assert.deepEqual(outside, [], "外部への通信がありました: " + outside.join(", "));
assert.deepEqual(errors, []);
await browser.close();
console.log("\nOK: すべての確認に合格しました。外部への通信は 0 件でした。");

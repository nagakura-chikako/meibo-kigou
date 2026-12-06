// 中核ロジックの単体テスト（Node 18 以上、依存パッケージなし）
// 実行: node --test test/
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const K = createRequire(import.meta.url)("../src/core.js");

const roster = [
  ["教員名: 見本 花子", null, null, "合計: 3名"],
  ["学生番号", "学部", "氏名", "カナ", "備考"],
  ["9026100024", "法", "高橋　翔太", "タカハシ ショウタ", null],
  ["9026100033", "法", "髙橋　翔太", "タカハシ ショウタ", "林みどりさんと同じ班"],
  ["9026100013", "法", "林　みどり", "ハヤシ ミドリ", null],
  ["9026100022", "法", "林　翠", "ハヤシ ミドリ", null],
  [],
  ["※作成日時: 2026/04/10"],
];
function setup() {
  const cls = K.newClass({ name: "テスト_2026秋", prefix: "オ", digits: 3, banWords: ["見本 花子"] });
  const an = K.analyze(roster, cls);
  const ex = K.extractStudents(an);
  K.assignCodes(cls, ex.out, { order: "id", date: "20261205" });
  return { cls, an, ex };
}

test("見出しから役割を推測する（自動で決めるのは消す方向だけ）", () => {
  assert.equal(K.guessRole("学生番号"), "id");
  assert.equal(K.guessRole("学籍番号"), "id");
  assert.equal(K.guessRole("氏名"), "name");
  assert.equal(K.guessRole("カナ氏名"), "kana");
  assert.equal(K.guessRole("IPアドレス"), "drop");
  assert.equal(K.guessRole("所属"), "drop");
  assert.equal(K.guessRole("閲覧状況"), "pending");
  assert.equal(K.guessRole("小テスト1"), "pending");
  assert.equal(K.guessRole("Participation"), "pending"); // "ip" を含むが IP ではない
  assert.equal(K.guessRole(""), "pending");
});

test("見出し行と、ファイルに書かれた人数を見つける", () => {
  const an = K.analyze(roster);
  assert.equal(an.hdr, 1);
  assert.equal(an.declared, 3);
  const ex = K.extractStudents(an);
  assert.equal(ex.out.length, 4);
  assert.deepEqual(ex.skipped, [8]); // 作成日時の行
});

test("記号は学生番号で決まり、字体違いの同名は別人のまま", () => {
  const { cls } = setup();
  const by = Object.fromEntries(cls.students.map((s) => [s.id, s.code]));
  assert.equal(by["9026100013"], "オ001");
  assert.equal(by["9026100022"], "オ002");
  assert.equal(by["9026100024"], "オ003");
  assert.equal(by["9026100033"], "オ004");
  assert.notEqual(by["9026100024"], by["9026100033"]);
});

test("追加は追記のみ。既存の記号は変わらず、番号は使い回さない", () => {
  const { cls } = setup();
  const before = JSON.stringify(cls.students);
  K.assignCodes(cls, [{ id: "9026100150", name: "森下　奏" }, { id: "9026100013", name: "林　みどり" }], { date: "20261205" });
  assert.equal(cls.students.length, 5);
  assert.equal(cls.students[4].code, "オ005");
  assert.ok(JSON.stringify(cls.students).startsWith(before.slice(0, -1)));
});

test("桁数が足りなければ止める", () => {
  const cls = K.newClass({ name: "x", prefix: "A", digits: 2 });
  const many = Array.from({ length: 100 }, (_, i) => ({ id: "S" + String(i).padStart(4, "0") }));
  assert.throws(() => K.assignCodes(cls, many), /足りません/);
});

test("シャッフルは渡された乱数源だけを使う（同じ種なら同じ結果）", () => {
  const seeded = (seed) => () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const list = Array.from({ length: 20 }, (_, i) => ({ id: "9" + String(i).padStart(9, "0") }));
  const a = K.newClass({ name: "a", prefix: "S" }), b = K.newClass({ name: "b", prefix: "S" });
  K.assignCodes(a, list, { order: "shuffle", random: seeded(7) });
  K.assignCodes(b, list, { order: "shuffle", random: seeded(7) });
  assert.deepEqual(a.students.map((s) => s.id), b.students.map((s) => s.id));
  assert.throws(() => K.assignCodes(K.newClass({ name: "c", prefix: "S" }), list, { order: "shuffle" }));
});

test("未確認の列があれば書き出さない", () => {
  const { cls, an, ex } = setup();
  const res = K.buildAiTable(cls, an, ex);
  assert.equal(res.blocked, "pending");
  assert.deepEqual(res.pending.map((c) => c.label), ["備考"]);
});

test("番人：自由記述の名前を見つけ、空欄にすれば通す", () => {
  const { cls, an, ex } = setup();
  an.cols.find((c) => c.label === "備考").role = "keep";
  const res = K.buildAiTable(cls, an, ex, { date: "20261205" });
  assert.equal(res.hits.length, 1);
  assert.equal(res.hits[0].why, "名前");
  const res2 = K.buildAiTable(cls, an, ex, { date: "20261205", cleared: new Set(res.hits.map((h) => `${h.row}:${h.col}`)) });
  assert.equal(res2.hits.length, 0);
  const flat = JSON.stringify(res2.out);
  for (const s of cls.students) { assert.ok(!flat.includes(s.id)); assert.ok(!flat.includes(s.name)); }
  assert.ok(!flat.includes("学部"));
});

test("番人：学生番号・メール・IPv4・IPv6・消すべき語を止め、時刻や点数は通す", () => {
  const { cls, ex } = setup();
  const g = K.buildGuard(cls, ex);
  assert.equal(g("9026100024"), "学生番号");
  assert.equal(g("9026999999"), "学生番号に似た数字");
  assert.equal(g("連絡は a.b@example.com"), "メールアドレス");
  assert.equal(g("192.0.2.15"), "IPアドレス");
  assert.equal(g("2001:db8::15"), "IPアドレス（IPv6）");
  assert.equal(g("担当：見本花子"), "消すべき語");
  assert.equal(g("たかはし しょうた"), "カナ");
  assert.equal(g("2026/10/12 13:27:12"), null);
  assert.equal(g(18.5), null);
  assert.equal(g("閲覧済み(96%)"), null);
});

test("元に戻す：Markdown の表から、不明な記号と欠けた学生を報告する", () => {
  const { cls } = setup();
  const rows = K.parseDelimited("| 記号 | 評価 |\n|---|---|\n| オ001 | A |\n| オ004 | B |\n| オ099 | C |\n");
  const res = K.restoreTable(cls, rows);
  assert.equal(res.restored, 3);
  assert.deepEqual(res.unknown, ["オ099"]);
  assert.deepEqual(res.missing, ["オ002", "オ003"]);
  assert.deepEqual(res.out[0], ["記号", "学生番号", "名前", "評価"]);
  assert.deepEqual(res.out[2], ["オ004", "9026100033", "髙橋　翔太", "B"]);
});

test("対応表ファイルの往復と、壊れた対応表の拒否", () => {
  const { cls } = setup();
  const back = K.parseKey(K.serializeKey(cls));
  assert.deepEqual(back.students, cls.students);
  const broken = JSON.parse(K.serializeKey(cls)); broken.students[1].code = broken.students[0].code;
  assert.throws(() => K.parseKey(JSON.stringify(broken)), /重複/);
  assert.throws(() => K.parseKey('{"app":"other","students":[]}'));
});

test("CSV：先頭に BOM、先頭ゼロの番号は文字列のまま", () => {
  assert.ok(K.toCsv([["a", "b,c"]]).startsWith("﻿a,\"b,c\""));
  const rows = K.parseDelimited("番号,点\n024,18.5\n");
  assert.deepEqual(rows[1], ["024", 18.5]);
});

/* ---------- カルピジ殿の点検による回帰テスト ---------- */

test("回帰①：クラス名・凡例に学生の名前があれば止める（例外なし）", () => {
  const { an, ex } = setup();
  const cls = K.newClass({ name: "林　翠", prefix: "文" });
  K.assignCodes(cls, ex.out, { order: "id" });
  an.cols.find((c) => c.label === "備考").role = "drop";
  let res = K.buildAiTable(cls, an, ex, { date: "20261205" });
  assert.ok(res.hits.some((h) => h.row === 0 && h.why === "名前"));
  const cls2 = K.newClass({ name: "テスト", prefix: "文", legend: "髙橋翔太は欠席扱い" });
  K.assignCodes(cls2, ex.out, { order: "id" });
  res = K.buildAiTable(cls2, an, ex, { date: "20261205" });
  assert.ok(res.hits.some((h) => h.row === 1 && h.why === "名前"));
});

test("回帰①：ファイル名に学生の名前や番号があれば止める", () => {
  const { cls, an, ex } = setup();
  an.cols.find((c) => c.label === "備考").role = "drop";
  let res = K.buildAiTable(cls, an, ex, { date: "20261205", fileLabel: "林みどり_小テスト" });
  assert.deepEqual(res.hits.map((h) => h.label), ["ファイル名"]);
  res = K.buildAiTable(cls, an, ex, { date: "20261205", fileLabel: "9026100013" });
  assert.equal(res.hits[0].label, "ファイル名");
  res = K.buildAiTable(cls, an, ex, { date: "20261205", fileLabel: "小テスト" });
  assert.equal(res.hits.length, 0);
  assert.equal(res.fileName, "【AI用】テスト_2026秋_小テスト_20261205");
});

test("回帰②：CSV で数式として実行されうる文字列を無害化し、数値や普通の文字列は変えない", () => {
  const csv = K.toCsv([["=1+1", "+SUM(A1)", "-cmd", "@x", "\tA", 18.5, -3, "-3", "2026/10/05 13:21", "a=b", "閲覧済み(96%)"]]);
  assert.equal(csv, "﻿'=1+1,'+SUM(A1),'-cmd,'@x,'\tA,18.5,-3,-3,2026/10/05 13:21,a=b,閲覧済み(96%)\r\n");
});

test("回帰③：照合タグで別クラスの結果を取り違えない", () => {
  const { an, ex } = setup();
  const a = K.newClass({ name: "フランス語A", prefix: "文" }); a.created = "2026-04-01T00:00:00.000Z";
  const b = K.newClass({ name: "フランス語B", prefix: "文" }); b.created = "2026-04-01T00:00:01.000Z";
  K.assignCodes(a, ex.out, { order: "id" }); K.assignCodes(b, ex.out, { order: "id" });
  assert.notEqual(K.classTag(a), K.classTag(b));
  an.cols.find((c) => c.label === "備考").role = "drop";
  const aiA = K.buildAiTable(a, an, ex, { date: "20261205" }).out;
  assert.equal(K.restoreTable(a, aiA).tag.matches, true);
  assert.equal(K.restoreTable(b, aiA).tag.matches, false);
  const pasted = K.parseDelimited("| 記号 | 点 |\n|---|---|\n| 文001 | 10 |\n");
  assert.equal(K.restoreTable(a, pasted).tag.matches, null); // タグなし：人間が確かめる
  // 同じ対応表なら、別のパソコンでも同じタグ（保存と読み込みで変わらない）
  assert.equal(K.classTag(K.parseKey(K.serializeKey(a))), K.classTag(a));
});

test("回帰④：復元時の重複した記号を知らせ、行は消さない", () => {
  const { cls } = setup();
  const res = K.restoreTable(cls, K.parseDelimited("記号,点\nオ001,10\nオ001,20\nオ002,5\n"));
  assert.deepEqual(res.duplicates, [{ code: "オ001", count: 2 }]);
  assert.equal(res.out.length, 4);
});

/* ---------- 再点検（2回目）による回帰テスト ---------- */

test("回帰②'：改行・空白・全角記号・マイナス記号で始まる数式も無害化する", () => {
  const cells = ["\n=1+1", "\r\n=1+1", " =1+1", "　=1+1", "＝SUM(A1)", "＋1", "－cmd", "＠x", "−1+1"];
  const line = K.toCsv([cells]).slice(1).replace(/\r\n$/, "");
  // 各セルが ' で始まる（引用符で囲まれたセルは中身の先頭を見る）
  const parsed = K.parseDelimited(line)[0].map(String);
  parsed.forEach((v, i) => assert.ok(v.startsWith("'"), `無害化されていない: ${JSON.stringify(cells[i])}`));
  // 数値の形と普通の文字列は変えない
  assert.equal(K.toCsv([[" 12", "-3.5", "ー（長音）", "a＝b"]]), "﻿ 12,-3.5,ー（長音）,a＝b\r\n");
});

test("回帰③'：異なる照合タグが混ざっていれば矛盾として戻さない（後のタグで上書きしない）", () => {
  const { cls } = setup();
  const t = K.classTag(cls);
  const other = t === "AAAAAA" ? "BBBBBB" : "AAAAAA";
  let res = K.restoreTable(cls, [[`［照合タグ ${t}］`], [`［照合タグ ${other}］`], ["記号", "点"], ["オ001", 1]]);
  assert.equal(res.tag.conflict, true);
  assert.equal(res.tag.matches, false);
  res = K.restoreTable(cls, [[`［照合タグ ${other}］`], [`［照合タグ ${t}］`], ["記号", "点"], ["オ001", 1]]);
  assert.equal(res.tag.matches, false); // 順番を変えても同じ
  res = K.restoreTable(cls, [[`［照合タグ ${t}］ 再掲：照合タグ ${t}`], ["記号", "点"], ["オ001", 1]]);
  assert.equal(res.tag.matches, true); // 同じタグが何度出ても問題なし
});

/*
 * meibo-kigou core — 名簿記号化の中核（考えない機械）
 *
 * - DOM にもネットワークにも触れない、決定論的な処理だけを置く。
 * - ブラウザでは globalThis.KigouCore、Node では require()/import で使える。
 * - 乱数を使うのは「シャッフルして番号を振る」ときだけで、乱数源は呼び出し側が渡す。
 *
 * SPDX-License-Identifier: MIT
 */
(function (root) {
  "use strict";

  const KEY_APP = "meibo-kigou";
  const KEY_VERSION = 1;

  /* ---------- 正規化 ---------- */
  // 異体字の対応は「検出」にだけ使う。照合（同じ学生かどうか）には使わない。
  const VARIANTS = { "髙": "高", "﨑": "崎", "嵜": "崎", "德": "徳", "邊": "辺", "邉": "辺", "濵": "浜", "濱": "浜", "澤": "沢", "齋": "斎", "齊": "斉", "櫻": "桜", "廣": "広", "國": "国", "眞": "真", "惠": "恵", "實": "実", "壽": "寿", "團": "団", "藏": "蔵", "冨": "富", "槇": "槙", "瀨": "瀬", "黑": "黒", "條": "条", "淺": "浅", "增": "増", "驒": "騨" };
  const normId = (v) => (v == null ? "" : String(v).normalize("NFKC").replace(/\s+/g, ""));
  const normSpace = normId;
  function normLoose(v) {
    let s = normSpace(v);
    s = s.replace(/[\u3041-\u3096]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) + 0x60));
    return s.replace(/./gu, (ch) => VARIANTS[ch] || ch);
  }
  const isBlank = (v) => v == null || String(v).trim() === "";
  const colLetter = (i) => { let s = ""; i++; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
  const escRx = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const ymd = (d = new Date()) => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;

  /* ---------- クラス（＝科目×学期ごとの対応表） ---------- */
  function newClass({ name, prefix, digits = 3, banWords = [], legend = "" }) {
    validateClassSettings({ name, prefix, digits });
    return { name, prefix, digits, banWords, legend, students: [], nextNo: 1, approved: {}, created: new Date().toISOString() };
  }
  function validateClassSettings({ name, prefix, digits }) {
    if (!name || !String(name).trim()) throw new Error("クラス名が空です。");
    if (!prefix || !String(prefix).trim()) throw new Error("記号が空です。");
    if (/\d/.test(prefix)) throw new Error("記号に数字は使えません。");
    if (!(digits >= 2 && digits <= 4)) throw new Error("桁数は2〜4にしてください。");
  }
  /**
   * クラスの照合タグ（6文字）。クラス名・記号・桁数・作成日時から決まるので、
   * 同じ対応表ならどのパソコンでも同じタグになる（既存の対応表もそのまま使える）。
   * 個人情報は含まない。AI 用ファイルに書き込み、復元時に別クラスの取り違えを防ぐ。
   */
  function classTag(cls) {
    let h = 0x811c9dc5;
    for (const ch of `${cls.name}|${cls.prefix}|${cls.digits}|${cls.created || ""}`) { h ^= ch.codePointAt(0); h = Math.imul(h, 0x01000193) >>> 0; }
    const A = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let t = "";
    for (let i = 0; i < 6; i++) { t += A[h % 32]; h = Math.floor(h / 32); }
    return t;
  }
  const TAG_RX = /照合タグ\s*([A-HJ-NP-Z2-9]{6})/;
  const codeOf = (cls, n) => cls.prefix + String(n).padStart(cls.digits, "0");
  const codePattern = (cls) => new RegExp("^" + escRx(cls.prefix) + "\\d{" + cls.digits + "}$");

  /**
   * 新しい学生に記号を割り当てる（追記のみ。番号の再利用はしない）。
   * @param list  [{id, name, kana}]
   * @param opts  {order: "id"|"shuffle", random: () => number in [0,1), date: "YYYYMMDD"}
   */
  function assignCodes(cls, list, opts = {}) {
    const known = new Set(cls.students.map((s) => s.id));
    let fresh = list.filter((s, i, a) => s.id && !known.has(s.id) && a.findIndex((t) => t.id === s.id) === i);
    if (opts.order === "shuffle") {
      if (typeof opts.random !== "function") throw new Error("シャッフルには乱数源が必要です。");
      fresh = fresh.slice();
      for (let i = fresh.length - 1; i > 0; i--) { const j = Math.floor(opts.random() * (i + 1)); [fresh[i], fresh[j]] = [fresh[j], fresh[i]]; }
    } else {
      fresh = fresh.slice().sort((a, b) => a.id.localeCompare(b.id, "ja", { numeric: true }));
    }
    if (cls.nextNo + fresh.length - 1 >= 10 ** cls.digits) throw new Error(`${cls.digits}桁では足りません。`);
    const added = [];
    for (const s of fresh) {
      const st = { code: codeOf(cls, cls.nextNo++), id: s.id, name: s.name || "", kana: s.kana || "", added: opts.date || ymd() };
      cls.students.push(st); added.push(st);
    }
    return added;
  }

  /* ---------- 表（2次元配列）の読み書き ---------- */
  function cellVal(s) {
    if (s === "") return null;
    if (/^-?\d+(\.\d+)?$/.test(s) && !/^-?0\d/.test(s)) return Number(s);
    return s;
  }
  /** CSV / TSV / Markdown の表を 2 次元配列にする */
  function parseDelimited(text) {
    text = String(text).replace(/^\uFEFF/, "");
    const lines = text.split(/\r?\n/);
    const pipeLines = lines.filter((l) => /^\s*\|.*\|\s*$/.test(l));
    if (pipeLines.length >= 2 && pipeLines.length >= lines.filter((l) => l.trim()).length * 0.5) {
      return pipeLines.filter((l) => !/^\s*\|[\s:\-|]+\|\s*$/.test(l))
        .map((l) => l.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((s) => cellVal(s.trim())));
    }
    const delim = (text.match(/\t/g) || []).length > (text.match(/,/g) || []).length ? "\t" : ",";
    const rows = []; let row = [], f = "", q = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) {
        if (ch === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; }
        else f += ch;
      } else if (ch === '"' && f === "") q = true;
      else if (ch === delim) { row.push(cellVal(f)); f = ""; }
      else if (ch === "\n" || ch === "\r") {
        if (ch === "\r" && text[i + 1] === "\n") i++;
        row.push(cellVal(f)); rows.push(row); row = []; f = "";
      } else f += ch;
    }
    if (f !== "" || row.length) { row.push(cellVal(f)); rows.push(row); }
    return rows;
  }
  function toCsv(rows) {
    const esc = (v) => {
      if (v == null) return "";
      let s = String(v);
      // 表計算ソフトが数式として実行しないよう、数式の記号で始まる文字列の先頭に ' を付ける。
      // 全角（＝＋－＠）やマイナス記号（−）も、先頭の空白・改行を飛ばした位置も見る（ソフトによって解釈が違うため広めに取る）。
      // 数値と、数値の形の文字列はそのまま。
      if (typeof v === "string") {
        const head = s.normalize("NFKC").replace(/^[\s\u3000]+/, "");
        const formulaLike = /^[\t\r\n]/.test(s) || /^[=+\-@\u2212]/.test(head);
        if (formulaLike && !/^[+-]?\d+(\.\d+)?$/.test(s.trim())) s = "'" + s;
      }
      return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
    return "\uFEFF" + rows.map((r) => r.map(esc).join(",")).join("\r\n") + "\r\n";
  }
  const toTsv = (rows) => rows.map((r) => r.map((v) => (v == null ? "" : String(v).replace(/[\t\r\n]+/g, " "))).join("\t")).join("\n");

  /* ---------- 列の役割 ---------- */
  // pending: 未確認（人間が決めるまで書き出せない） / keep: AI に渡す
  // id: 照合に使って消す / name, kana: 確認に使って消す / drop: 消す
  const ROLES = ["pending", "id", "name", "kana", "drop", "keep"];
  const RX = {
    id: /学生番号|学籍番号|学生ID|学籍|student.?(id|number|no)/i,
    kana: /カナ|かな|ｶﾅ|フリガナ|ふりがな|ﾌﾘｶﾞﾅ|よみ|ヨミ|kana|furigana/i,
    name: /氏名|名前|学生名|^name$|full.?name|student.?name/i,
    drop: /学部|学科|学年|^組$|クラス|^番号$|出席番号|メール|mail|所属|専攻|性別|電話|住所|コース|\bID\b|\bIP\b|アドレス|address|端末|ホスト|host|位置|緯度|経度|GPS|ブラウザ|user.?agent|phone|faculty|department|gender/i,
  };
  /** 見出しから役割を推測する。機械が自動で決めてよいのは「消す」方向だけ。 */
  function guessRole(h) {
    const s = normSpace(h);
    if (!s) return "pending";
    if (RX.id.test(s)) return "id";
    if (RX.kana.test(s)) return "kana";
    if (RX.name.test(s)) return "name";
    if (RX.drop.test(s)) return "drop";
    return "pending";
  }
  /**
   * 表を解析する：見出し行の位置、列ごとの役割、ファイルに書かれた人数。
   * @param cls 省略可。cls.approved（人間が決めた扱い）を見出し名で引き継ぐ。
   */
  function analyze(rows, cls) {
    let hdr = -1;
    for (let i = 0; i < Math.min(rows.length, 20) && hdr < 0; i++) if ((rows[i] || []).some((v) => RX.id.test(normSpace(v)))) hdr = i;
    for (let i = 0; i < Math.min(rows.length, 20) && hdr < 0; i++) if ((rows[i] || []).some((v) => RX.name.test(normSpace(v)))) hdr = i;
    if (hdr < 0) hdr = 0;
    const width = Math.max(0, ...rows.map((r) => (r || []).length));
    const header = rows[hdr] || [];
    const approved = (cls && cls.approved) || {};
    const legacy = (cls && cls.roleByHeader) || {}; // 旧版の記憶：消す方向だけ引き継ぐ
    const cols = [];
    for (let c = 0; c < width; c++) {
      const used = !isBlank(header[c]) || rows.slice(hdr + 1).some((r) => r && !isBlank(r[c]));
      if (!used) continue;
      const label = isBlank(header[c]) ? `（${colLetter(c)}列）` : String(header[c]);
      const old = legacy[label] && legacy[label] !== "keep" ? legacy[label] : null;
      cols.push({ idx: c, label, role: approved[label] || old || guessRole(header[c]) });
    }
    let declared = null;
    for (const r of rows.slice(0, hdr)) for (const v of r || []) { const m = normSpace(v).match(/(\d+)名/); if (m) declared = Number(m[1]); }
    return { rows, hdr, cols, declared };
  }
  /** 人間が決めた扱いを覚える（未確認は覚えない） */
  function rememberRoles(cls, an) {
    cls.approved = cls.approved || {};
    for (const col of an.cols) if (col.role !== "pending") cls.approved[col.label] = col.role;
  }
  /** 学生番号のある行を取り出す */
  function extractStudents(an) {
    const idCol = an.cols.find((c) => c.role === "id");
    const nameCol = an.cols.find((c) => c.role === "name");
    const kanaCol = an.cols.find((c) => c.role === "kana");
    const out = [], skipped = [], dup = [];
    const seen = new Set();
    an.rows.forEach((r, i) => {
      if (i <= an.hdr || !r) return;
      const id = idCol ? normId(r[idCol.idx]) : "";
      // 学生番号は英数字（とハイフン）だけ。「※作成日時…」「合計」のような行は学生として扱わない。
      if (!id || !/^[0-9A-Za-z-]+$/.test(id) || !/\d/.test(id)) { if (r.some((v) => !isBlank(v))) skipped.push(i + 1); return; }
      if (seen.has(id)) dup.push(id);
      seen.add(id);
      out.push({ row: i, id, name: nameCol && !isBlank(r[nameCol.idx]) ? String(r[nameCol.idx]).trim() : "", kana: kanaCol && !isBlank(r[kanaCol.idx]) ? String(r[kanaCol.idx]).trim() : "" });
    });
    return { idCol, out, skipped, dup: [...new Set(dup)] };
  }

  /* ---------- 出口の番人 ---------- */
  /**
   * セルの値を受け取り、個人を特定できそうなものがあれば理由を、なければ null を返す関数を作る。
   * 名簿そのもの（対応表＋今回のファイル）を辞書にして探す。
   */
  function buildGuard(cls, extracted) {
    const ids = new Set(cls.students.map((s) => s.id));
    const extra = (extracted && extracted.out) || [];
    extra.forEach((s) => ids.add(s.id));
    const shapes = new Set();
    // 学生番号の「形」（例：数字10桁）。1文字ずつ置き換える。
    for (const id of ids) shapes.add([...id].map((ch) => (/\d/.test(ch) ? "\\d" : /[A-Za-z]/.test(ch) ? "[A-Za-z]" : escRx(ch))).join(""));
    const shapeRx = [...shapes].filter((s) => (s.match(/\\d/g) || []).length >= 5).map((s) => new RegExp(`(?<![0-9A-Za-z])${s}(?![0-9A-Za-z])`));
    const words = [];
    const add = (w, why) => { const n = normLoose(w); if (n.length >= 2) words.push([n, why]); };
    for (const s of cls.students.concat(extra)) { add(s.name, "名前"); add(s.kana, "カナ"); }
    for (const w of cls.banWords || []) add(w, "消すべき語");
    return (v) => {
      if (isBlank(v)) return null;
      const raw = normId(v), loose = normLoose(v);
      for (const id of ids) if (id.length >= 4 && raw.includes(id)) return "学生番号";
      for (const rx of shapeRx) if (rx.test(raw)) return "学生番号に似た数字";
      if (/[\w.+-]+@[\w-]+\.[\w.-]+/.test(raw)) return "メールアドレス";
      if (/(?<![\d.])(?:\d{1,3}\.){3}\d{1,3}(?![\d.])/.test(raw)) return "IPアドレス";
      if (/(?<![0-9a-f:])(?:[0-9a-f]{0,4}:){3,7}[0-9a-f]{1,4}(?![0-9a-f:])/i.test(raw)) return "IPアドレス（IPv6）";
      for (const [w, why] of words) if (loose.includes(w)) return why;
      return null;
    };
  }

  /**
   * AI に渡す表を組み立て、番人に点検させる。
   * 戻り値の hits が空のときだけ書き出してよい。
   * @param opts {cleared: Set<"row:col">, date: "YYYYMMDD"}
   */
  function buildAiTable(cls, an, extracted, opts = {}) {
    const pending = an.cols.filter((c) => c.role === "pending");
    if (pending.length) return { blocked: "pending", pending };
    const byId = new Map(cls.students.map((s) => [s.id, s]));
    const keep = an.cols.filter((c) => c.role === "keep");
    const date = opts.date || ymd();
    const preamble = [[`【AI用・記号化済み】${cls.name}（${date}作成）［照合タグ ${classTag(cls)}］`]];
    if (cls.legend) preamble.push([`凡例：${cls.legend}`]);
    const header = ["記号", ...keep.map((k) => k.label)];
    const body = extracted.out.filter((s) => byId.has(s.id))
      .map((s) => [byId.get(s.id).code, ...keep.map((k) => { const v = an.rows[s.row][k.idx]; return v == null ? null : v; })])
      .sort((a, b) => String(a[0]).localeCompare(String(b[0]), "ja", { numeric: true }));
    const out = [...preamble, header, ...body];
    for (const key of opts.cleared || []) { const [r, c] = String(key).split(":").map(Number); if (out[r]) out[r][c] = null; }
    const guard = buildGuard(cls, extracted);
    const hits = [];
    // クラス名・凡例・見出し・記号を含め、AI 側に出るものは全部点検する（例外なし）
    out.forEach((r, ri) => r.forEach((v, ci) => {
      const why = guard(v);
      if (why) hits.push({ row: ri, col: ci, why, value: v, label: ri < preamble.length ? "先頭のメモ（クラス名・凡例）" : (header[ci] || colLetter(ci) + "列") });
    }));
    // ファイル名も AI 側に出る
    const fileLabel = opts.fileLabel == null ? "" : String(opts.fileLabel).trim();
    const fileName = ["【AI用】" + cls.name, fileLabel, date].filter(Boolean).join("_").replace(/[\\/:*?"<>|]/g, "_");
    const fileWhy = guard(fileName);
    if (fileWhy) hits.push({ row: -1, col: -1, why: fileWhy, value: fileName, label: "ファイル名" });
    return { out, preambleLength: preamble.length, header, bodyCount: body.length, keepCount: keep.length, hits, fileName, tag: classTag(cls) };
  }

  /* ---------- 実名に戻す ---------- */
  function restoreTable(cls, rows) {
    const rx = codePattern(cls);
    rows = rows.map((r) => (r || []).map((v) => (typeof v === "string" ? v.trim() : v)));
    const width = Math.max(0, ...rows.map((r) => r.length));
    let best = -1, bestN = 0;
    for (let ci = 0; ci < width; ci++) { const n = rows.filter((r) => rx.test(normSpace(r[ci]))).length; if (n > bestN) { bestN = n; best = ci; } }
    if (best < 0) return { error: "nocode" };
    const byCode = new Map(cls.students.map((s) => [s.code, s]));
    const first = rows.findIndex((r) => rx.test(normSpace(r[best])));
    const unknown = [];
    const out = rows.map((r, ri) => {
      const r2 = r.slice(); while (r2.length <= best) r2.push(null);
      const code = normSpace(r[best]);
      let ins = [null, null];
      if (rx.test(code)) { const s = byCode.get(code); if (s) ins = [s.id, s.name]; else { ins = ["（不明）", null]; unknown.push(code); } }
      else if (ri === first - 1) ins = ["学生番号", "名前"];
      r2.splice(best + 1, 0, ...ins);
      return r2.map((v) => (typeof v === "string" && v.includes("【AI用") ? v.replace("【AI用・記号化済み】", "【学内用・個人情報あり】").replace("【AI用】", "【学内用】") : v));
    });
    const seen = new Set(rows.map((r) => normSpace(r[best])));
    const missing = cls.students.filter((s) => !seen.has(s.code)).map((s) => s.code);
    // 同じ記号が2回以上（AI の結果は正しいとは限らない）。消さずに知らせるだけ。
    const count = new Map();
    for (const r of rows) { const c = normSpace(r[best]); if (rx.test(c)) count.set(c, (count.get(c) || 0) + 1); }
    const duplicates = [...count].filter(([, n]) => n > 1).map(([c, n]) => ({ code: c, count: n }));
    // 照合タグ：AI 用ファイル由来の表なら、別クラスの結果でないかを確かめられる
    // 照合タグは誤操作を防ぐ目印であって、真正性の証明ではない。
    // 表の中のタグを全部集め、1種類でもこのクラスと違うもの（矛盾）があれば戻さない。
    const tags = new Set();
    for (const r of rows) for (const v of r) if (typeof v === "string") for (const m of v.matchAll(new RegExp(TAG_RX.source, "g"))) tags.add(m[1]);
    const expected = classTag(cls);
    const all = [...tags];
    const found = all.length === 0 ? null : all.length === 1 ? all[0] : all.join(",");
    const tag = { expected, found, all, conflict: all.length > 1, matches: all.length === 0 ? null : all.length === 1 && all[0] === expected };
    return { out, codeColumn: best, restored: bestN, unknown: [...new Set(unknown)], missing, duplicates, tag };
  }

  /* ---------- 対応表ファイル ---------- */
  function serializeKey(cls) {
    const data = { app: KEY_APP, version: KEY_VERSION, ...cls };
    delete data.dirty;
    return JSON.stringify(data, null, 1);
  }
  function parseKey(text) {
    const d = JSON.parse(text);
    if (d.app !== KEY_APP || !Array.isArray(d.students)) throw new Error("このアプリの対応表ファイルではありません。");
    if (d.version > KEY_VERSION) throw new Error("新しい版のアプリで作られた対応表です。");
    delete d.app; delete d.version;
    validateClassSettings(d);
    const codes = new Set(), ids = new Set();
    for (const s of d.students) {
      if (codes.has(s.code) || ids.has(s.id)) throw new Error("対応表に重複があります：" + (codes.has(s.code) ? s.code : s.id));
      codes.add(s.code); ids.add(s.id);
    }
    d.approved = d.approved || {};
    return d;
  }

  const api = {
    VERSION: "0.1.0",
    ROLES, normId, normSpace, normLoose, isBlank, colLetter, ymd,
    newClass, validateClassSettings, classTag, findTag: (text) => { const m = String(text).match(TAG_RX); return m ? m[1] : null; }, codeOf, codePattern, assignCodes,
    parseDelimited, toCsv, toTsv,
    guessRole, analyze, rememberRoles, extractStudents,
    buildGuard, buildAiTable, restoreTable,
    serializeKey, parseKey,
  };
  root.KigouCore = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);

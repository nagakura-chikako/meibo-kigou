/*
 * meibo-kigou app — 画面（ブラウザ専用）
 * 中核の処理はすべて KigouCore / KigouXlsx にあり、ここは画面と保存だけを受け持つ。
 * このファイルにはネットワークを使うコードを書かない（tools/check-no-network.mjs で検査）。
 *
 * SPDX-License-Identifier: MIT
 */
(function () {
  "use strict";
  const K = window.KigouCore, X = window.KigouXlsx;
  const LS_KEY = "meibo-kigou-v1";

  /* ---------- 小道具 ---------- */
  const $ = (s, r = document) => r.querySelector(s);
  const el = (tag, attrs = {}, ...kids) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === "class") e.className = v;
      else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
      else if (v === true) e.setAttribute(k, "");
      else if (v !== false && v != null) e.setAttribute(k, v);
    }
    for (const k of kids.flat()) if (k != null) e.append(k instanceof Node ? k : String(k));
    return e;
  };
  const msg = (kind, ...kids) => el("div", { class: "msg " + kind }, ...kids);
  const safeName = (s) => String(s).replace(/[\\/:*?"<>|]/g, "_");
  function download(blob, filename) {
    const a = el("a", { href: URL.createObjectURL(blob), download: filename });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  }
  function fileInput(label, accept, onFile) {
    const inp = el("input", { type: "file", accept, onchange: async (e) => { const f = e.target.files[0]; if (f) await onFile(f); e.target.value = ""; } });
    return el("label", { class: "filebtn" }, label, inp);
  }
  function decodeText(buf) {
    try { return new TextDecoder("utf-8", { fatal: true }).decode(buf); }
    catch (e) { return new TextDecoder("shift_jis").decode(buf); }
  }
  async function readTable(file) {
    const name = file.name.toLowerCase();
    if (name.endsWith(".xls")) throw new Error("古い形式（.xls）は読めません。Excelで「.xlsx」として保存し直してください。");
    if (name.endsWith(".xlsx") || name.endsWith(".xlsm")) return X.readXlsx(await file.arrayBuffer());
    return { sheets: [{ name: "CSV", rows: K.parseDelimited(decodeText(await file.arrayBuffer())) }] };
  }
  function previewBlock(title, rows, headLen, state) {
    const all = state.showAll;
    const shown = all ? rows : rows.slice(0, headLen + 10);
    return el("div", {},
      el("div", { class: "row" }, el("h3", {}, all ? `${title}（全 ${rows.length} 行）` : `${title}（はじめの10行）`),
        rows.length > headLen + 10 ? el("button", { onclick: (e) => { state.showAll = !all; e.target.closest("section").dispatchEvent(new Event("rerender")); } }, all ? "はじめの10行だけ表示" : `全 ${rows.length} 行を表示`) : null),
      previewTable(shown));
  }
  function previewTable(rows) {
    const w = Math.max(1, ...rows.map((r) => r.length));
    return el("div", { class: "scroll" }, el("table", { class: "grid small" }, el("tbody", {}, rows.map((r) => el("tr", {}, Array.from({ length: w }, (_, i) => el("td", {}, r[i] == null ? "" : String(r[i]))))))));
  }

  /* ---------- 状態（このブラウザの中だけ） ---------- */
  let store = { classes: {}, current: null };
  try { const s = JSON.parse(localStorage.getItem(LS_KEY) || "null"); if (s && s.classes) store = s; } catch (e) {}
  function persist() { try { localStorage.setItem(LS_KEY, JSON.stringify(store)); } catch (e) {} renderTop(); }
  const cur = () => (store.current ? store.classes[store.current] : null);
  function markDirty() { const c = cur(); if (c) { c.dirty = true; c.updated = new Date().toISOString(); } persist(); }

  /* ---------- 列の扱いの表 ---------- */
  const ROLE_LABEL = { pending: "未確認（決めてください）", id: "学生番号（照合に使い、消す）", name: "名前（確認に使い、消す）", kana: "カナ（確認に使い、消す）", drop: "消す", keep: "残す（AIに渡す）" };
  function roleTable(an, onChange) {
    const tb = el("tbody");
    for (const col of an.cols) {
      const sample = an.rows.slice(an.hdr + 1).map((r) => r && r[col.idx]).filter((v) => !K.isBlank(v)).slice(0, 3).join("、");
      const sel = el("select", { "aria-label": col.label + " の扱い", onchange: (e) => { col.role = e.target.value; onChange && onChange(); } },
        K.ROLES.map((k) => el("option", { value: k, selected: col.role === k }, ROLE_LABEL[k])));
      const warn = /備考|メモ|コメント|感想|自由/.test(col.label) && col.role === "keep" ? el("span", { class: "tag warn" }, "自由記述：番人が名前を探します") : null;
      tb.append(el("tr", { class: "role-" + col.role }, el("td", {}, col.label), el("td", {}, sel, warn), el("td", { class: "muted small" }, sample.length > 40 ? sample.slice(0, 40) + "…" : sample)));
    }
    const table = el("table", { class: "grid" }, el("thead", {}, el("tr", {}, el("th", {}, "列"), el("th", {}, "扱い"), el("th", {}, "中身の例"))), tb);
    const pend = an.cols.filter((c) => c.role === "pending");
    if (!pend.length) return table;
    return el("div", {}, table, msg("warn",
      `初めて見る列が ${pend.length} 列あります。AI に渡してよいかどうか、上の表で1列ずつ決めてください。決めた扱いは次回から覚えておきます。`,
      el("p", { class: "small" }, "未確認の列：" + pend.map((c) => "「" + c.label + "」").join("")),
      el("button", { onclick: () => { pend.forEach((c) => (c.role = "keep")); onChange && onChange(); } }, "中身を確認した。未確認の列をすべて「残す」にする"),
      " ",
      el("button", { onclick: () => { pend.forEach((c) => (c.role = "drop")); onChange && onChange(); } }, "未確認の列をすべて「消す」にする")));
  }
  function sheetPicker(state, rerender) {
    if (state.sheets.length < 2) return null;
    return el("label", {}, "シート：", el("select", { onchange: (e) => { state.an = K.analyze(state.sheets[e.target.value].rows, cur()); state.cleared = new Set(); rerender(); } },
      state.sheets.map((s, i) => el("option", { value: i, selected: state.an.rows === s.rows }, s.name))));
  }

  /* ---------- 上部：クラス ---------- */
  function renderTop() {
    const box = $("#classbar"); box.innerHTML = "";
    const names = Object.keys(store.classes);
    const sel = el("select", { "aria-label": "クラス", onchange: (e) => { store.current = e.target.value || null; regState = convState = restState = null; persist(); renderAll(); } },
      el("option", { value: "" }, names.length ? "― クラスを選ぶ ―" : "（まだクラスがありません）"),
      names.map((n) => el("option", { value: n, selected: n === store.current }, n)));
    box.append(el("div", { class: "row" }, el("strong", {}, "クラス："), sel,
      el("button", { onclick: () => showSettings(true) }, "＋ 新しいクラス"),
      fileInput("対応表を読み込む", ".json", loadKeyFile)));
    const c = cur();
    if (c) {
      box.append(el("div", { class: "row small" },
        `記号「${c.prefix}」・${c.digits}桁・登録 ${c.students.length}人`,
        el("button", { class: "link", onclick: () => showSettings(false) }, "設定"),
        el("button", { class: "primary", onclick: saveKeyFile }, "対応表を保存（バックアップ）"),
        el("button", { class: "link danger", onclick: deleteClass }, "このクラスを消す")));
      if (c.dirty && c.students.length) box.append(msg("warn", "対応表に未バックアップの変更があります。「対応表を保存」で手元に保存しておいてください（この対応表は AI に渡しません）。"));
    }
  }
  function showSettings(isNew) {
    const c = isNew ? null : cur();
    const locked = !!(c && c.students.length);
    const dlg = $("#settings"); dlg.innerHTML = "";
    const f = {
      name: el("input", { value: c ? c.name : "", placeholder: "例：オペラ史_2026秋", disabled: !isNew }),
      prefix: el("input", { value: c ? c.prefix : "", placeholder: "例：オ", maxlength: 4, disabled: locked }),
      digits: el("input", { type: "number", min: 2, max: 4, value: c ? c.digits : 3, disabled: locked }),
      ban: el("textarea", { rows: 2, placeholder: "教員名など、AI用ファイルに残ってはいけない語（改行区切り）" }, c ? (c.banWords || []).join("\n") : ""),
      legend: el("textarea", { rows: 2, placeholder: "例：病＝病欠（欠席扱いにしない）、忌＝忌引、遅刻＝出席扱い" }, c ? c.legend || "" : ""),
    };
    dlg.append(el("h3", {}, isNew ? "新しいクラス" : "クラスの設定"),
      el("label", {}, "クラス名（科目と学期。ファイル名に使います。学生の名前は入れないでください）", f.name),
      el("label", {}, "記号（例：オ → オ001, オ002 …）", f.prefix),
      el("label", {}, "番号の桁数（100人以上なら3）", f.digits),
      locked ? el("p", { class: "muted small" }, "学生を登録したあとは、記号と桁数は変えられません（学期中ずっと同じ規則にするため）。") : null,
      el("label", {}, "消すべき語", f.ban),
      el("label", {}, "凡例（AI用ファイルの先頭に入れるメモ。空欄でも可）", f.legend),
      el("div", { class: "row" },
        el("button", { class: "primary", onclick: () => {
          const name = f.name.value.trim(), prefix = f.prefix.value.trim(), digits = Number(f.digits.value);
          const banWords = f.ban.value.split(/\n/).map((s) => s.trim()).filter(Boolean), legend = f.legend.value.trim();
          try {
            if (isNew) {
              if (store.classes[name]) throw new Error("同じ名前のクラスがあります。");
              const same = Object.values(store.classes).find((x) => x.prefix === prefix);
              if (same) throw new Error(`記号「${prefix}」は「${same.name}」で使っています。別のクラスの結果を取り違えないよう、クラスごとに違う記号にしてください。`);
              const k = K.newClass({ name, prefix, digits, banWords, legend });
              store.classes[name] = k; store.current = name;
              regState = convState = restState = null;
            } else {
              if (!locked) {
                K.validateClassSettings({ name: c.name, prefix, digits });
                const same = Object.values(store.classes).find((x) => x !== c && x.prefix === prefix);
                if (same) throw new Error(`記号「${prefix}」は「${same.name}」で使っています。`);
                c.prefix = prefix; c.digits = digits;
              }
              c.banWords = banWords; c.legend = legend;
            }
          } catch (e) { return alert(e.message); }
          markDirty(); dlg.close(); renderAll();
        } }, "決定"),
        el("button", { onclick: () => dlg.close() }, "やめる")));
    dlg.showModal();
  }
  function saveKeyFile() {
    const c = cur(); if (!c) return;
    download(new Blob([K.serializeKey(c)], { type: "application/json" }), safeName(`【対応表・AIに渡さない】${c.name}_${K.ymd()}.json`));
    c.dirty = false; persist();
  }
  async function loadKeyFile(file) {
    let d;
    try { d = K.parseKey(await file.text()); } catch (e) { return alert("読み込めませんでした：" + e.message); }
    if (store.classes[d.name] && !confirm(`「${d.name}」はすでにあります。読み込んだ対応表で置き換えますか？`)) return;
    const same = Object.values(store.classes).find((x) => x.name !== d.name && x.prefix === d.prefix);
    if (same) alert(`記号「${d.prefix}」は「${same.name}」でも使われています。復元のときは照合タグで取り違えを防ぎますが、結果ファイルの扱いに注意してください。`);
    d.dirty = false; store.classes[d.name] = d; store.current = d.name; regState = convState = restState = null; persist(); renderAll();
  }
  function deleteClass() {
    const c = cur(); if (!c) return;
    if (!confirm(`「${c.name}」をこのブラウザから消します。保存した対応表ファイルがあれば、あとで読み込み直せます。消しますか？`)) return;
    delete store.classes[c.name]; store.current = null; regState = convState = restState = null; persist(); renderAll();
  }

  /* ---------- ① 名簿を登録 ---------- */
  let regState = null;
  function renderRegister() {
    const p = $("#tab-register"); p.innerHTML = "";
    const c = cur();
    if (!c) return p.append(msg("info", "まず上の「＋ 新しいクラス」でクラスを作ってください。"));
    p.append(el("p", {}, "大学からダウンロードした名簿（原本のままでかまいません）を読み込むと、学生に記号を割り当てます。原本はこのページの外には出ません。"));
    p.append(fileInput("名簿ファイルを選ぶ（.xlsx / .csv）", ".xlsx,.xlsm,.csv,.txt", async (f) => {
      try { const t = await readTable(f); regState = { an: K.analyze(t.sheets[0].rows, c), sheets: t.sheets, file: f.name }; renderRegister(); }
      catch (e) { alert(e.message || "読み込めませんでした。"); }
    }));
    if (regState) {
      const box = el("div", { class: "card" });
      const sp1 = sheetPicker(regState, renderRegister); if (sp1) box.append(sp1);
      box.append(el("p", { class: "small" }, `「${regState.file}」 見出しは ${regState.an.hdr + 1} 行目と判断しました。登録に使うのは「学生番号」「名前」「カナ」の列だけです。`));
      box.append(roleTable(regState.an, renderRegister));
      const ex = K.extractStudents(regState.an);
      if (!ex.idCol) box.append(msg("error", "「学生番号」の列を選んでください。"));
      else {
        const known = new Set(c.students.map((s) => s.id));
        const fresh = ex.out.filter((s) => !known.has(s.id));
        box.append(msg("info", `学生 ${ex.out.length} 人を見つけました（うち新規 ${fresh.length} 人）。`));
        if (regState.an.declared != null && regState.an.declared !== ex.out.length) box.append(msg("warn", `ファイルには「${regState.an.declared}名」とありますが、学生番号のある行は ${ex.out.length} 行です。`));
        if (ex.dup.length) box.append(msg("warn", "同じ学生番号が2回以上出てきます：" + ex.dup.join("、")));
        if (ex.skipped.length) box.append(msg("info", `学生番号のない行（${ex.skipped.join("、")} 行目）は使いません。`));
        const order = el("select", { "aria-label": "番号の振り方" }, el("option", { value: "shuffle" }, "シャッフルして番号を振る（おすすめ）"), el("option", { value: "id" }, "学生番号順に番号を振る"));
        if (fresh.length) box.append(el("div", { class: "row" }, order, el("button", { class: "primary", onclick: () => {
          const random = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;
          try { K.assignCodes(c, fresh, { order: order.value, random }); } catch (e) { return alert(e.message); }
          K.rememberRoles(c, regState.an); regState = null; markDirty(); renderAll();
        } }, `${fresh.length} 人に記号を割り当てる`)));
      }
      p.append(box);
    }
    if (c.students.length) {
      const q = el("input", { placeholder: "絞り込み（記号・学生番号・名前）", "aria-label": "絞り込み", oninput: () => fill() });
      const tb = el("tbody");
      const fill = () => {
        tb.innerHTML = ""; const k = K.normLoose(q.value);
        for (const s of c.students) if (!k || K.normLoose(s.code + s.id + s.name + s.kana).includes(k))
          tb.append(el("tr", {}, el("td", { class: "code" }, s.code), el("td", {}, s.id), el("td", {}, s.name), el("td", {}, s.kana), el("td", { class: "muted small" }, s.added || "")));
      };
      fill();
      p.append(el("h3", {}, `登録済み ${c.students.length} 人`), q,
        el("div", { class: "scroll" }, el("table", { class: "grid" }, el("thead", {}, el("tr", {}, ["記号", "学生番号", "名前", "カナ", "登録日"].map((h) => el("th", {}, h)))), tb)));
    }
  }

  /* ---------- ② AI用に書き出す ---------- */
  let convState = null;
  function renderConvert() {
    const p = $("#tab-convert"); p.innerHTML = "";
    const c = cur();
    if (!c) return p.append(msg("info", "まずクラスを選ぶか作ってください。"));
    if (!c.students.length) return p.append(msg("info", "まず「① 名簿を登録」で学生を登録してください。"));
    p.append(el("p", {}, "成績のファイル（出席、小テスト、レポートなど。原本のままでかまいません）を読み込むと、AI に渡してよい形に変換します。書き出す直前に「番人」が中身を全部点検します。"));
    p.append(fileInput("成績ファイルを選ぶ（.xlsx / .csv）", ".xlsx,.xlsm,.csv,.txt", async (f) => {
      try { const t = await readTable(f); convState = { an: K.analyze(t.sheets[0].rows, c), sheets: t.sheets, file: f.name, label: f.name.replace(/\.[^.]+$/, ""), addNew: {}, cleared: new Set(), excluded: new Set() }; renderConvert(); }
      catch (e) { alert(e.message || "読み込めませんでした。"); }
    }));
    if (!convState) return;
    const st = convState, an = st.an;
    const box = el("div", { class: "card" });
    const sp2 = sheetPicker(st, renderConvert); if (sp2) box.append(sp2);
    box.append(el("p", { class: "small" }, `「${st.file}」 見出しは ${an.hdr + 1} 行目と判断しました。それより上の行（教員名など）と、学生番号のない行は書き出しません。`));
    box.append(roleTable(an, () => { st.cleared = new Set(); renderConvert(); }));
    p.append(box);
    const ex = K.extractStudents(an);
    if (!ex.idCol) return p.append(msg("error", "「学生番号」の列を選んでください。原本には学生番号が入っているはずです。"));
    const byId = new Map(c.students.map((s) => [s.id, s]));
    const unknown = ex.out.filter((s) => !byId.has(s.id) && !st.excluded.has(s.id));
    const info = el("div", { class: "card" });
    info.append(msg("info", `学生 ${ex.out.length} 人分の行があります。`));
    if (an.declared != null && an.declared !== ex.out.length) info.append(msg("warn", `ファイルには「${an.declared}名」とありますが、学生番号のある行は ${ex.out.length} 行です。`));
    if (ex.dup.length) info.append(msg("warn", "同じ学生番号が2回以上出てきます：" + ex.dup.join("、")));
    if (ex.skipped.length) info.append(msg("info", `学生番号のない行（${ex.skipped.join("、")} 行目）は書き出しません。`));
    if (st.excluded.size) info.append(msg("info", `対応表に登録しなかった ${st.excluded.size} 人は書き出しません。`));
    const mism = ex.out.filter((s) => byId.has(s.id) && s.name && byId.get(s.id).name && K.normSpace(s.name) !== K.normSpace(byId.get(s.id).name));
    if (mism.length) info.append(msg("warn", "学生番号は一致したのに名前の書き方が違う学生がいます（同じ学生として扱います。念のため確認してください）：",
      el("ul", {}, mism.map((s) => el("li", {}, `${byId.get(s.id).code}（${s.id}）：対応表「${byId.get(s.id).name}」／このファイル「${s.name}」`)))));
    if (unknown.length) {
      const ul = el("ul", { class: "plain" });
      for (const s of unknown) {
        if (!(s.id in st.addNew)) st.addNew[s.id] = true;
        ul.append(el("li", {}, el("label", {}, el("input", { type: "checkbox", checked: st.addNew[s.id], onchange: (e) => { st.addNew[s.id] = e.target.checked; } }), ` ${s.id} ${s.name}`)));
      }
      info.append(msg("warn", `対応表にない学生が ${unknown.length} 人います（履修の追加など）。チェックした学生には新しい記号を割り当てます。チェックを外した学生は書き出しません。`, ul,
        el("button", { class: "primary", onclick: () => {
          const add = unknown.filter((s) => st.addNew[s.id]);
          try { K.assignCodes(c, add, { order: "id" }); } catch (e) { return alert(e.message); }
          for (const s of unknown) if (!st.addNew[s.id]) st.excluded.add(s.id);
          markDirty(); renderAll();
        } }, "決定（チェックした学生を登録し、外した学生は書き出さない）")));
      p.append(info);
      return p.append(msg("info", "対応表にない学生の扱いを決めると、書き出せるようになります。"));
    }
    p.append(info);

    const res = K.buildAiTable(c, an, ex, { cleared: st.cleared, fileLabel: st.label });
    if (res.blocked === "pending") return p.append(msg("error", `扱いが未確認の列が ${res.pending.length} 列あります。すべて決めるまで書き出せません。`));
    const approve = () => { K.rememberRoles(c, an); persist(); };
    const gbox = el("div", { class: "card guard" }, el("h3", {}, "出口の番人"));
    const labelInput = el("input", { value: st.label, "aria-label": "ファイル名に入れる語", onchange: (e) => { st.label = e.target.value; renderConvert(); } });
    gbox.append(el("label", {}, "ファイル名に入れる語（元のファイル名から作りました。学生の名前などが入っていれば直してください）", labelInput),
      el("p", { class: "small muted" }, "書き出すファイル名：" + res.fileName + "（.xlsx / .csv）"));
    if (res.hits.length) {
      const cellHits = res.hits.filter((h) => h.row >= 0);
      gbox.append(msg("error", `書き出しを止めました。個人を特定できそうなものが ${res.hits.length} か所に残っています。`,
        el("ul", {}, res.hits.map((h) => el("li", {}, h.row < 0 ? `ファイル名：${h.why}（${String(h.value).slice(0, 40)}）` : `${h.row + 1}行目「${h.label}」：${h.why}（${String(h.value).slice(0, 30)}）`))),
        el("p", { class: "small" }, "列の扱いを「消す」に変えるか、下のボタンで該当するセルだけを空欄にしてください。クラス名・凡例・ファイル名に当たった場合は、それぞれを直してください。"),
        cellHits.length ? el("button", { onclick: () => { cellHits.forEach((h) => st.cleared.add(`${h.row}:${h.col}`)); renderConvert(); } }, "該当するセルを空欄にして点検し直す") : null));
      return p.append(gbox);
    }
    gbox.append(msg("ok", `点検済み：ファイル名を含め、学生番号・名前・カナ・メールアドレス・IPアドレス・消すべき語は見つかりませんでした（${res.bodyCount}人、${res.keepCount}列）。AI に渡す前に、下の内容を確認してください。`));
    const base = res.fileName;
    gbox.append(el("div", { class: "row" },
      el("button", { class: "primary", onclick: async () => { approve(); download(await X.writeXlsx(res.out, "AI用"), base + ".xlsx"); } }, "Excel で保存"),
      el("button", { class: "primary", onclick: () => { approve(); download(new Blob([K.toCsv(res.out)], { type: "text/csv" }), base + ".csv"); } }, "CSV で保存"),
      el("button", { onclick: async (e) => { approve(); try { await navigator.clipboard.writeText(K.toTsv(res.out)); e.target.textContent = "コピーしました"; } catch (er) { alert("コピーできませんでした。保存ボタンを使ってください。"); } } }, "表をコピー（AIに貼り付ける用）")));
    if (st.cleared.size) gbox.append(el("p", { class: "small muted" }, `番人の指摘で ${st.cleared.size} か所を空欄にしています。`));
    p.append(gbox, previewBlock("AI に渡す内容", res.out, res.preambleLength + 1, st));
  }

  /* ---------- ③ 元に戻す ---------- */
  let restState = null;
  function renderRestore() {
    const p = $("#tab-restore"); p.innerHTML = "";
    const c = cur();
    if (!c) return p.append(msg("info", "まずクラスを選ぶか作ってください。"));
    p.append(el("p", {}, `AI が作った結果（「${K.codeOf(c, 1)}」のような記号の入った表）を読み込むと、学生番号と名前を戻します。ファイルでも、AI の返答の表を貼り付けても大丈夫です。`));
    const ta = el("textarea", { rows: 5, placeholder: "AI の返答の表をここに貼り付け（Markdown の表・タブ区切り・CSV）", "aria-label": "貼り付け欄" });
    p.append(el("div", { class: "row" }, fileInput("結果ファイルを選ぶ（.xlsx / .csv）", ".xlsx,.xlsm,.csv,.txt,.md", async (f) => {
      try { const t = await readTable(f); restState = { rows: t.sheets[0].rows, file: f.name.replace(/\.[^.]+$/, "") }; renderRestore(); }
      catch (e) { alert(e.message || "読み込めませんでした。"); }
    })), ta, el("button", { onclick: () => { if (ta.value.trim()) { restState = { rows: K.parseDelimited(ta.value), file: "貼り付け" }; renderRestore(); } } }, "貼り付けた表を使う"));
    if (!restState) return;
    const res = K.restoreTable(c, restState.rows);
    if (res.error) return p.append(msg("error", `「${K.codeOf(c, 1)}」のような記号の列が見つかりません。`));
    if (res.tag.conflict) return p.append(msg("error", `この結果には、異なる照合タグが混ざっています（${res.tag.all.join("、")}）。複数のクラスの結果が混ざっている可能性があるので、戻しません。クラスごとに分けてから戻してください。`));
    if (res.tag.matches === false) {
      const owner = Object.values(store.classes).find((x) => K.classTag(x) === res.tag.found);
      return p.append(msg("error", `この結果は別のクラスのものです（照合タグ ${res.tag.found}、このクラスは ${res.tag.expected}）。` + (owner ? `「${owner.name}」を選んでから戻してください。` : "正しいクラスの対応表を読み込んでから戻してください。")));
    }
    const box = el("div", { class: "card" });
    box.append(msg("ok", `${res.restored} 行の記号を戻しました。` + (res.tag.matches ? `照合タグ ${res.tag.found} がこのクラスと一致しました。` : "")));
    if (res.duplicates.length) box.append(msg("warn", "同じ記号が2回以上出てきます（消さずに残しています。AI の結果を確認してください）：" + res.duplicates.map((d) => `${d.code}（${d.count}回）`).join("、")));
    if (res.missing.length) box.append(msg("warn", `結果に出てこない学生が ${res.missing.length} 人います：` + res.missing.join("、")));
    if (res.unknown.length) box.append(msg("error", "対応表にない記号があります：" + res.unknown.join("、")));
    const base = safeName(`【学内用】${c.name}_${restState.file}_${K.ymd()}`);
    // 照合タグのない結果（AI の返答の貼り付けなど）は、どのクラスの結果かを人間が確かめる
    const ok = res.tag.matches === true || restState.confirmed;
    if (res.tag.found === null) box.append(msg("warn", "この結果には照合タグがないので、どのクラスの結果かを機械では確かめられません。",
      el("label", {}, el("input", { type: "checkbox", checked: !!restState.confirmed, onchange: (e) => { restState.confirmed = e.target.checked; renderRestore(); } }), ` これは「${c.name}」の AI 用ファイルから作られた結果です`)));
    box.append(el("div", { class: "row" },
      el("button", { class: "primary", disabled: !ok, onclick: async () => download(await X.writeXlsx(res.out, "学内用"), base + ".xlsx") }, "Excel で保存"),
      el("button", { class: "primary", disabled: !ok, onclick: () => download(new Blob([K.toCsv(res.out)], { type: "text/csv" }), base + ".csv") }, "CSV で保存")));
    box.append(msg("warn", "このファイルには個人情報が入っています。AI には渡さないでください。"));
    p.append(box, previewBlock("戻した結果", res.out, 1, restState));
  }

  /* ---------- タブ ---------- */
  function renderAll() { renderTop(); renderRegister(); renderConvert(); renderRestore(); }
  $("#tab-convert").addEventListener("rerender", () => renderConvert());
  $("#tab-restore").addEventListener("rerender", () => renderRestore());
  document.querySelectorAll("nav button").forEach((b) => b.addEventListener("click", () => {
    document.querySelectorAll("nav button").forEach((x) => x.classList.toggle("on", x === b));
    document.querySelectorAll("section.tab").forEach((s) => (s.hidden = s.id !== b.dataset.tab));
  }));
  $("#version").textContent = "v" + K.VERSION;
  renderAll();
})();

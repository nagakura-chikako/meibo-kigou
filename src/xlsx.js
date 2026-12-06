/*
 * meibo-kigou xlsx — Excel (.xlsx) の読み書き
 * 読み込み：ブラウザの DOMParser を使う（ふりがな情報は捨て、日付の書式は「YYYY/MM/DD hh:mm」に直す）。
 * 書き出し：作成者などの文書プロパティを持たない、最小構成の新しいファイルを作る。
 * 依存：JSZip（vendor/jszip.min.js）, KigouCore
 *
 * SPDX-License-Identifier: MIT
 */
(function (root) {
  "use strict";
  const JSZip = root.JSZip || (typeof require === "function" ? require("jszip") : null);
  const KigouCore = root.KigouCore || (typeof require === "function" ? require("./core.js") : null);

  async function readXlsx(buf) {
    const zip = await JSZip.loadAsync(buf);
    const xml = async (p) => { const f = zip.file(p); return f ? new DOMParser().parseFromString(await f.async("string"), "application/xml") : null; };
    const kids = (n, name) => Array.from(n.childNodes).filter((c) => c.nodeType === 1 && c.localName === name);
    const desc = (n, name) => Array.from(n.getElementsByTagNameNS("*", name));
    const textOf = (si) => { // ふりがな（rPh）は除外
      let s = "";
      for (const c of Array.from(si.childNodes)) {
        if (c.nodeType !== 1) continue;
        if (c.localName === "t") s += c.textContent;
        else if (c.localName === "r") for (const t of kids(c, "t")) s += t.textContent;
      }
      return s;
    };
    const shared = [];
    const ss = await xml("xl/sharedStrings.xml");
    if (ss) for (const si of desc(ss, "si")) shared.push(textOf(si));
    // 日付の書式を見分ける
    const dateStyle = []; // index → "date" | "datetime" | "time" | null
    const st = await xml("xl/styles.xml");
    if (st) {
      const custom = {};
      for (const nf of desc(st, "numFmt")) custom[nf.getAttribute("numFmtId")] = nf.getAttribute("formatCode") || "";
      const cx = desc(st, "cellXfs")[0];
      if (cx) for (const xf of kids(cx, "xf")) {
        const id = Number(xf.getAttribute("numFmtId") || 0);
        let kind = null;
        if ((id >= 14 && id <= 17) || (id >= 27 && id <= 31) || (id >= 34 && id <= 36) || (id >= 50 && id <= 58)) kind = "date";
        else if (id === 22) kind = "datetime";
        else if ((id >= 18 && id <= 21) || id === 32 || id === 33 || (id >= 45 && id <= 47)) kind = "time";
        else if (custom[id] != null) {
          const code = custom[id].replace(/"[^"]*"/g, "").replace(/\\./g, "").replace(/\[[^\]]*\]/g, "");
          const c2 = code.replace(/General/gi, "").split(";")[0];
          const hasT = /[hs]/i.test(c2);
          const hasD = /[ydeg]/i.test(c2) || (/m/i.test(c2) && !hasT);
          kind = hasD && hasT ? "datetime" : hasD ? "date" : hasT ? "time" : null;
        }
        dateStyle.push(kind);
      }
    }
    const fmtDate = (serial, kind) => {
      const d = new Date(Math.round((serial - 25569) * 86400) * 1000);
      const p2 = (n) => String(n).padStart(2, "0");
      const ds = `${d.getUTCFullYear()}/${p2(d.getUTCMonth() + 1)}/${p2(d.getUTCDate())}`;
      const ts = `${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}`;
      return kind === "date" ? ds : kind === "time" ? ts : ds + " " + ts;
    };
    const wb = await xml("xl/workbook.xml");
    const rels = await xml("xl/_rels/workbook.xml.rels");
    const relMap = {};
    if (rels) for (const r of desc(rels, "Relationship")) relMap[r.getAttribute("Id")] = r.getAttribute("Target");
    const sheets = [];
    for (const sh of desc(wb, "sheet")) {
      const rid = sh.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id") || sh.getAttribute("r:id");
      let target = relMap[rid]; if (!target) continue;
      target = target.startsWith("/") ? target.slice(1) : "xl/" + target.replace(/^\.\//, "");
      const doc = await xml(target); if (!doc) continue;
      const rows = [];
      for (const r of desc(doc, "row")) {
        const ri = Number(r.getAttribute("r")) - 1;
        const arr = rows[ri] = rows[ri] || [];
        let ci = 0;
        for (const c of kids(r, "c")) {
          const ref = c.getAttribute("r");
          if (ref) { const m = ref.match(/^([A-Z]+)/); ci = 0; for (const ch of m[1]) ci = ci * 26 + ch.charCodeAt(0) - 64; ci--; }
          const t = c.getAttribute("t"); const v = kids(c, "v")[0]; let val = null;
          if (t === "s") val = v ? shared[Number(v.textContent)] : null;
          else if (t === "inlineStr") { const is = kids(c, "is")[0]; val = is ? textOf(is) : null; }
          else if (t === "str" || t === "e") val = v ? v.textContent : null;
          else if (t === "b") val = v ? (v.textContent === "1" ? "TRUE" : "FALSE") : null;
          else if (v) {
            const n = Number(v.textContent); val = isNaN(n) ? v.textContent : n;
            const kind = dateStyle[Number(c.getAttribute("s") || 0)];
            if (kind && typeof val === "number" && val > 0) val = fmtDate(val, kind);
          }
          arr[ci] = val === "" ? null : val; ci++;
        }
      }
      for (let i = 0; i < rows.length; i++) if (!rows[i]) rows[i] = [];
      sheets.push({ name: sh.getAttribute("name"), rows });
    }
    return { sheets };
  }

  async function writeXlsx(rows, sheetName, type = "blob") {
    const x = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, "");
    let sd = "";
    rows.forEach((r, ri) => {
      sd += `<row r="${ri + 1}">`;
      r.forEach((v, ci) => {
        if (v == null || v === "") return;
        const ref = KigouCore.colLetter(ci) + (ri + 1);
        if (typeof v === "number" && isFinite(v)) sd += `<c r="${ref}"><v>${v}</v></c>`;
        else sd += `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${x(v)}</t></is></c>`;
      });
      sd += "</row>";
    });
    const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
    const zip = new JSZip();
    zip.file("[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`);
    zip.file("_rels/.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`);
    zip.file("xl/workbook.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook ${NS} xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${x(sheetName)}" sheetId="1" r:id="rId1"/></sheets></workbook>`);
    zip.file("xl/_rels/workbook.xml.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`);
    zip.file("xl/styles.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet ${NS}><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs></styleSheet>`);
    zip.file("xl/worksheets/sheet1.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet ${NS}><sheetData>${sd}</sheetData></worksheet>`);
    return zip.generateAsync({ type, mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  }

  const api = { readXlsx, writeXlsx };
  root.KigouXlsx = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);

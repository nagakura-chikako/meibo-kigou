# Specification (v0.1.0)

[日本語](SPEC.ja.md)

## Design principles

1. **A machine that does not think**: substitution, matching, checking and restoration follow fixed rules only. No AI, no guessing.
2. **Match by student ID only**: names and class numbers are never used for matching. Names serve only for confirmation and as the guard's dictionary.
3. **The machine may only decide to remove**: whether a column is exported (kept) is always a human decision, column by column.
4. **A guard that stops**: anything that looks identifying blocks the export. There is no "export anyway" button.
5. **No network**: no networking features, restricted by CSP, verified (within what was tested) by a static check and a browser test.
6. **Do not trust AI output**: restoration input comes from an AI, so duplicated codes, unknown codes and results from another class are checked.

## Terms

- **Class**: the unit of pseudonymization, intended as course × term. Each class has its own code rule and key.
- **Code**: `prefix + zero-padded number` (e.g. `オ001`). The prefix may not contain digits. 2–4 digits. The UI refuses a new class whose prefix is already used by another class in the same browser.
- **Class tag**: 6 characters (A–Z without I/O, 2–9) derived with FNV-1a from class name, prefix, digits and creation time, so the same key yields the same tag anywhere. Contains no personal data.
- **Key**: the mapping between codes and student ID, name and kana, saved as a JSON file.

## Key file (JSON)

Fields: `app` (`"meibo-kigou"`), `version` (1), `name`, `prefix`, `digits`, `banWords`, `legend`, `students` (`code`, `id`, `name`, `kana`, `added`), `nextNo`, `approved` (column header → role decided by a human), `created`.

- `students` is append-only. Codes and IDs are each unique (checked on load).
- `nextNo` is never decremented; codes of withdrawn students are not reused.

## Reading tables

- Formats: `.xlsx`/`.xlsm`, CSV (UTF-8 or Shift_JIS, auto-detected), TSV, Markdown tables. `.xls` is not supported.
- Excel: phonetic runs (`rPh`) are discarded. Date/time-formatted cells become `YYYY/MM/DD hh:mm` (or date-only / time-only).
- Numbers with a leading zero in CSV (`024`) stay strings.
- **Header row**: the first row among the first 20 containing an ID-like header (学生番号, 学籍番号, Student ID…); else a name-like header; else row 1.
- Rows above the header (teacher name, totals) are never exported. A declared count ("N名") is compared with the number of student rows.
- **Student rows**: the ID cell, after removing whitespace, consists only of ASCII letters, digits and hyphens and contains at least one digit. Other rows are ignored and reported.
- Duplicate IDs are reported.

## Column roles

| Role | Meaning | Assigned automatically to headers like |
|---|---|---|
| `id` | match, then remove | 学生番号, 学籍番号, Student ID |
| `name` | confirm + guard dictionary, then remove | 氏名, 名前, Name |
| `kana` | confirm + guard dictionary, then remove | カナ, フリガナ |
| `drop` | remove | faculty, year, class, number, e-mail, IP address, device, location… |
| `keep` | export to AI | (never automatic) |
| `pending` | unconfirmed; blocks export | anything else |

## Assigning codes

Only IDs not yet in the key receive codes, starting at `nextNo`, shuffled (UI default, recommended) or in ascending ID order (numeric-aware; the `assignCodes` default). ID order can reveal identities through roster order. The caller supplies the random source (the UI uses `crypto.getRandomValues`). Assignment stops if the digits would overflow.

## AI table

```
【AI用・記号化済み】<class name>（YYYYMMDD作成）［照合タグ XXXXXX］
凡例：…                       (only if a legend is set)
記号, kept column 1, kept column 2, …
オ001, …
```

Rows are sorted by code so the roster order is not passed on. Excel output is a newly written workbook without document properties, strings stored as strings. CSV is UTF-8 with BOM; a string gets a leading `'` if it starts with a tab or line break, or if—after skipping leading whitespace (including full-width space and line breaks) and NFKC normalization—it starts with `=`, `+`, `-`, `@` or `−` (numbers and number-like strings are untouched). The file name is `【AI用】<class>_<label>_YYYYMMDD`, where the label starts from the source file name and can be edited.

## Exit guard

Everything that goes to the AI side is checked, with no exceptions: every cell (class-name/tag line, legend, header, codes) and the output file name. Any hit blocks export.

| Detects | Rule |
|---|---|
| Student ID | contains any ID (≥ 4 chars) from the key or the current file |
| ID-shaped number | same shape as an ID (e.g. 10 digits), not adjacent to letters/digits (shapes with ≥ 5 digits only) |
| E-mail | `x@y.z` |
| IP address | dotted IPv4; IPv6 with ≥ 3 colons |
| Name / kana | any name or kana (≥ 2 chars) from the key or the current file |
| Forbidden words | the class's `banWords` |

For names, text is compared after removing whitespace, folding hiragana to katakana and variant kanji to common forms (髙→高, 﨑→崎…). This folding is **for detection only**, never for matching.

## Restoration

The column with the most cells matching `^prefix\d{digits}$` is the code column. Student ID and name columns are inserted to its right. The row just above the first code row is treated as the header. Unknown codes become `（不明）` and are listed; registered students absent from the result are listed too. Duplicated codes are reported (rows kept). All "照合タグ XXXXXX" occurrences are collected: two or more different tags are a conflict and restoration is refused; a single tag must match the class's tag; without a tag, the UI requires the user to confirm the class before saving. The tag prevents mix-ups; it does not prove authenticity.

## Core API (`src/core.js`)

Available as `globalThis.KigouCore` in browsers and via `require("./src/core.js")` in Node. No DOM, no network.

`newClass`, `classTag`, `assignCodes`, `parseDelimited`, `analyze`, `extractStudents`, `rememberRoles`, `buildGuard`, `buildAiTable`, `restoreTable`, `serializeKey`, `parseKey`, `toCsv`, `toTsv`. See the Japanese spec for signatures.

`src/xlsx.js` (`KigouXlsx`): `readXlsx(arrayBuffer)` is browser-only (uses DOMParser); `writeXlsx(rows, sheetName, type)` also runs in Node with JSZip.

## Possible next steps (not implemented)

Check characters for handwritten codes; printable code cards; a command-line interface; an English UI.

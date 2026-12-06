# meibo-kigou — Roster Pseudonymizer

**Replace student names and IDs with per-course codes such as `オ001` before you hand grade files to an AI, then restore the real names on your own computer.**

[日本語の README](README.md)

- A single HTML file that runs in your browser. No installation, no account.
- **It has no networking features**, and the page's Content-Security-Policy tells the browser to block network requests. In our tests the page made zero outbound requests. Rosters and the key file are processed on your own computer.
- Pseudonymization, key management and re-identification are deterministic. No AI is involved in any of them.
- Codes are independent **per course and per term**. The same student gets a different code in another course.

> Pseudonymized data is not anonymous. Anyone holding the key file can re-identify it, so treat coded data as personal data. See [SECURITY.md](SECURITY.md).

The user interface is currently in Japanese. This README describes each step so that the buttons can be found.

## Why

Grades are built from many files in different formats (attendance, quizzes, video-viewing logs, response papers…). An AI can merge them quickly, but not without seeing your students' personal data. This tool splits the work:

1. Replace names and IDs with codes before anything goes to the AI.
2. Let the AI work only with codes and scores.
3. Restore real names locally.

The app is designed to be used on its own and also to be built into larger systems. Pseudonymization and restoration are left to a "machine that does not think" in order to separate information the AI has no need to see from work that calls for advanced reasoning. Such deterministic boundaries could, in the future, be combined with access control, routing, verification, human approval, and AI that works only where it is needed, to grow into a way for organizations such as universities and companies to use AI safely. This repository is also a small working component for thinking about, and discussing, the design and social implementation of such systems.

## Usage

1. Download `meibo-kigou.html` and open it in Chrome, Edge, Safari or Firefox.
2. **Create a class** (`＋ 新しいクラス`): a class name (course + term), a code prefix (e.g. `オ`), and the number of digits (3 for 100+ students). Optionally list *words that must never be exported* (e.g. the teacher's name) and a *legend* line for the AI (e.g. "late = present").
   Within one browser, each class must use a different prefix, so results from different classes cannot be confused.
3. **① Register the roster** (`① 名簿を登録`): load the roster as downloaded (.xlsx / .csv). Codes are assigned **by student ID only**, so look-alike names (高橋 / 髙橋) are never merged. **Shuffled numbering is recommended** (the default): numbering in ID order can let someone infer identities from the roster order. Then press `対応表を保存` to save the key file `【対応表・AIに渡さない】….json`. Keep it safe and never give it to an AI.
4. **② Export for AI** (`② AI用に書き出す`): load any grade file as downloaded.
   - ID, name, kana, faculty, class, IP-address columns and similar are dropped automatically.
   - **Columns the tool has never seen start as "unconfirmed"**. Nothing can be exported until a human marks each one keep or drop. Decisions are remembered by column header.
   - Students missing from the key get the next free code after you confirm. Codes are never reused.
   - Just before export, the **exit guard** scans everything that leaves for the AI side: every cell, the class name, the legend and the **file name**. It looks for student IDs (exact and same shape), names and kana from the roster, e-mail addresses, IPv4/IPv6 addresses, and the forbidden words. Any hit blocks the export. There is no override button: drop the column, blank those cells, or fix the class name, legend or file name.
   - The output `【AI用】…xlsx/csv` is a freshly written file with no author metadata. Its first line carries a **class tag** (6 characters, no personal data) identifying the class.
   - In CSV output, strings that a spreadsheet could run as formulas (starting with `=`, `+`, `-`, `@`, including full-width forms and after leading spaces or line breaks) get a leading `'`.
   - You can **show all rows** to review the content before export.
5. **③ Restore** (`③ 元に戻す`): load the AI's result, or paste its table (Markdown, TSV or CSV). Student ID and name columns are inserted next to the codes in `【学内用】…`.
   - If the result carries a class tag, the tool checks it and refuses results from another class or with conflicting tags. The tag guards against mix-ups; it does not prove authenticity.
   - Without a tag (e.g. a pasted AI reply), saving stays disabled until a person confirms which class the result belongs to.
   - Unknown codes, missing students and **duplicated codes** are reported. Duplicates are kept, not deleted, because AI output is not always right.

**Only `【AI用】` files go to the AI**, and only within what your institution permits, after you have reviewed their content.

## Demo

`demo/` contains fictional rosters and grade files with the traps found in real data: look-alike names, a head count that does not match, IP addresses, an e-mail address, and a classmate's name in a free-text note. See [demo/README.md](demo/README.md).

## For developers

```sh
node tools/build.mjs          # assemble meibo-kigou.html from src/
npm test                      # unit tests + static no-network check
npm install && npx playwright install chromium
npm run e2e                   # browser test on fictional data; asserts zero outbound requests
```

`src/core.js` has no DOM or network dependencies and loads in both browsers and Node, so it can serve as a "machine that does not think" inside a larger system. The API is listed in [docs/SPEC.en.md](docs/SPEC.en.md).

## Credits

- Concept and design decisions: Chikako Nagakura
- Implementation: Claude Opus (Anthropic; nicknamed Michizane)
- Code review: ChatGPT (OpenAI; nicknamed Calpigi)

The review was an AI code review, not a formal security audit by independent experts. Who proposed what, what was missed, and which finding changed what are recorded in [docs/REVIEW.ja.md](docs/REVIEW.ja.md) (Japanese).

## License

[MIT](LICENSE). Bundles JSZip under the MIT license ([vendor/JSZIP-LICENSE.markdown](vendor/JSZIP-LICENSE.markdown)).

No warranty. Check your institution's rules on personal data before use.

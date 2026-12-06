# セキュリティと個人情報についての注意 / Security notes

[English below](#english)

## このアプリが保証すること

- **通信する機能を持たない。** アプリのコードに通信の機能はありません。さらに、ページには通信を制限する Content-Security-Policy（`default-src 'none'; connect-src 'none'; form-action 'none'`）が入っていて、対応しているブラウザはこれに従って通信を止めます。
- 自作のソース（`src/`）に通信用の API や外部 URL がないことを、`tools/check-no-network.mjs` で検査しています。
- 架空データを使った画面の試験（`npm run e2e`）で、ページが `file:` / `blob:` / `data:` 以外に一度も通信しないことを確かめています。これは「試験した範囲で」の確認です。ブラウザの拡張機能など、ページの外のソフトウェアの動作までは保証できません。
- 出口の番人は、表のセルだけでなく、クラス名・凡例・ファイル名も含めて点検します。
- CSV の書き出しでは、数式として実行されうる文字列（`=` `+` `-` `@` で始まるもの。全角の記号、マイナス記号、先頭の空白・改行のあとに来るものも含む）を無害化します。表計算ソフトによって解釈が違うため広めに取っていますが、すべてのソフトでの安全を保証するものではありません。
- 復元のときは照合タグで別のクラスの結果を取り違えないようにし、タグのない結果は人間の確認を求めます。異なるタグが混ざっていれば戻しません。
- **照合タグは誤操作を防ぐための目印であって、データの真正性（改ざんされていないこと、本当にそのクラスから作られたこと）を証明するものではありません。** タグは対応表から計算でき、ファイルに書き写すこともできます。
- 置き換えと復元は決まった手順どおりの処理で、AI も乱数も使いません（シャッフルを選んだときだけ、ブラウザの暗号用乱数を使います）。

自分で確かめたい場合は、ブラウザの開発者ツールの「ネットワーク」タブを開いたまま操作してください。通信は 1 件も表示されません。

## このアプリが保証しないこと

- **仮名化は匿名化ではありません。** 対応表があれば誰のデータか分かります。記号化したデータも、所属機関の規程に従って個人情報として扱ってください。
- **番人が見つけられるのは、名簿にある情報と決まった形の情報だけです。** あだ名、姓だけ、名前の一部、手書き画像の中の名前、名前以外で本人が分かる記述（部活、出身地、休学の事情など）は見つけられないことがあります。書き出し前のプレビューで中身を確認してください。
- **少人数のクラスでは、記号化しても本人が推測できる場合があります。** 学部や学年のような列は、AI の作業に不要なら消してください（既定で「消す」になっています）。
- **番号を学生番号順に振ると、名簿の並び順から本人を推測できる場合があります。** シャッフル（画面の既定）をおすすめします。
- AI に渡したデータが AI の提供者側でどう扱われるかは、このアプリの範囲外です。利用する AI サービスの規約と、所属機関の方針を確認してください。

## 運用上の注意

- **【AI用】ファイルであっても、所属機関が生成 AI の利用を認めている範囲で、全行の中身を確認してから渡してください。**
- **対応表（`【対応表・AIに渡さない】…json`）は AI に渡さず、人と共有しないでください。** 保存期間と廃棄の方法は、所属機関の規程に従ってください。
- アプリはこのブラウザの保存領域（localStorage）にも対応表を保持します。共用のパソコンでは使わないか、作業後に「このクラスを消す」で消してください。ブラウザのデータを消すと、こちらも消えます（保存した対応表ファイルから読み込み直せます）。
- 【学内用】ファイルには実名が入っています。AI に渡さないでください。
- アプリ本体は、公式のリポジトリまたは Releases から入手してください。改変されたファイルは CSP が外されている可能性があります。ファイルの冒頭近くに `connect-src 'none'` があることを確認できます。

## 脆弱性の報告

GitHub の Security タブにある「Report a vulnerability」（非公開の報告）からお知らせください。実在の学生データは添付しないでください。

---

## English

**What the app guarantees**

- **No networking features.** The app's code does not communicate, and the page ships a Content-Security-Policy (`default-src 'none'; connect-src 'none'; form-action 'none'`) that supporting browsers enforce by blocking network requests.
- `tools/check-no-network.mjs` statically checks that `src/` contains no networking APIs or external URLs.
- The browser test (`npm run e2e`) runs the whole workflow on fictional data and asserts that the page makes no request outside `file:`, `blob:` and `data:`. This holds for what was tested; software outside the page, such as browser extensions, is beyond its reach.
- The exit guard checks the class name, legend and file name as well as every cell.
- CSV output neutralizes strings that spreadsheets could run as formulas (starting with `=`, `+`, `-`, `@`, including full-width forms, the minus sign, and after leading spaces or line breaks). Spreadsheets differ, so this is deliberately broad, but it is not a guarantee for every program.
- Restoration checks a class tag to avoid mixing up classes, asks a person to confirm when no tag is present, and refuses results containing conflicting tags.
- **The class tag is a guard against mistakes, not proof of authenticity.** It can be computed from the key and copied into any file.
- Pseudonymization and restoration are deterministic. No AI is used, and no randomness is used except the browser's cryptographic RNG when you choose shuffled numbering.

You can verify this yourself: keep the Network tab of your browser's developer tools open while you work. It stays empty.

**What it does not guarantee**

- **Pseudonymized data is not anonymous.** The key file re-identifies it. Treat coded data as personal data.
- **The exit guard only finds what is in the roster or has a known shape.** Nicknames, surnames alone, partial names, names inside handwritten images, and indirect identifiers (clubs, hometowns, reasons for leave) can slip through. Review the preview before export.
- **In small classes, individuals may be inferable** even after coding. Drop columns the AI does not need (faculty, year, etc. are dropped by default).
- **Numbering in student-ID order can reveal identities** through roster order. Shuffled numbering (the default) is recommended.
- How the AI provider handles data you send is outside this tool. Check the provider's terms and your institution's policy.

**Operational advice**

- Send even `【AI用】` files to an AI only within what your institution permits, after reviewing every row.
- Never give the key file (`【対応表・AIに渡さない】….json`) to an AI or share it. Keep and dispose of it according to your institution's retention rules.
- The app also keeps the key in browser storage (localStorage). Avoid shared computers, or press `このクラスを消す` after work.
- `【学内用】` files contain real names. Do not send them to an AI.
- Get the app from the official repository or Releases. A modified copy might lack the CSP. You can check that `connect-src 'none'` appears near the top of the file.

**Reporting a vulnerability**

Use GitHub's private "Report a vulnerability" in the Security tab. Do not attach real student data.

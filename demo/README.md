# デモ（架空データ） / Demo with fictional data

ここにあるファイルの名前・学生番号・メールアドレス・IPアドレスは、すべて架空です。IPアドレスは説明用に予約された範囲（192.0.2.0/24、2001:db8::/32）、メールアドレスは example.com を使っています。

All names, IDs, e-mail addresses and IP addresses here are fictional. IPs are from documentation ranges; e-mail uses example.com.

| ファイル | 中身 | 試せること |
|---|---|---|
| `01_roster.xlsx` | 名簿（15人） | 見出しが2行目にある／「合計: 14名」と実際の人数の食い違い／高橋と髙橋、宮崎と宮﨑（別人）／備考欄に他の学生の名前 |
| `02_attendance.csv` | 出席（UTF-8 の CSV） | IPアドレスの列は自動で消える／コメント欄のメールアドレスを番人が止める／名簿にない学生（履修追加）の登録／数式のように見える入力（`=1+1`）を CSV で無害化 |
| `03_viewing.xlsx` | 動画の閲覧状況 | 学部・学年・組・番号の列は自動で消える／Excel の日付を読める形にする |
| `04_ai-answer.md` | AI の返答の例 | ③「元に戻す」に貼り付けて、実名に戻す／対応表にない記号（オ099）の報告 |

## 手順 / Walkthrough

1. `meibo-kigou.html` を開き、「＋ 新しいクラス」で、クラス名 `デモ_2026秋`、記号 `オ`、桁数 `3`、消すべき語 `見本 花子` を入れます。
2. 「① 名簿を登録」で `01_roster.xlsx` を読み込みます。人数の食い違いの警告が出ます。「15 人に記号を割り当てる」を押します。
3. 「② AI用に書き出す」で `02_attendance.csv` を読み込みます。
   - 名簿にない学生（森下 奏）を登録します（オ016）。
   - 初めて見る列が「未確認」になるので、中身を確かめて「残す」にします。
   - 番人がコメント欄のメールアドレスで止めます。「該当するセルを空欄にして点検し直す」を押すと書き出せます。
4. `03_viewing.xlsx` も同じように書き出します。
5. 試しに `01_roster.xlsx` を「② AI用に書き出す」に読み込み、備考の列を「残す」にすると、番人が「林みどりさんと同じ班」で止めます。
6. 「③ 元に戻す」で `04_ai-answer.md` の表を貼り付けます。照合タグがないので、「これは『デモ_2026秋』の…結果です」にチェックを入れると保存できます。対応表にない記号（オ099）を知らせます。
7. 手順3で書き出した【AI用】の CSV を「③ 元に戻す」に読み込むと、照合タグが一致するので確認なしで戻せます。別のクラスを選んで読み込むと、戻さずに止まります。

English: create a class (prefix `オ`, 3 digits, forbidden word `見本 花子`), register `01_roster.xlsx`, export `02_attendance.csv` and `03_viewing.xlsx` (confirm new columns, let the guard block the e-mail and blank it), then paste the table from `04_ai-answer.md` into ③ to restore names (confirm the class, since a pasted reply has no class tag). Loading an exported `【AI用】` CSV into ③ restores without confirmation thanks to its class tag, and is refused in any other class.

この一連の流れは `npm run e2e` で自動的に試験しています。 / The same flow is covered by `npm run e2e`.

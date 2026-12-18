# Architecture and Implementation Plan

Companion to [`PROJECT_PRINCIPLES.md`](../PROJECT_PRINCIPLES.md). The principles say *what must be true*; this file says *how*. If they disagree, the principles win and this file gets fixed.

**Status (2026-12-17):** Phases A (Mac app shell), B (encrypted storage, lock and unlock), C (encrypted backup and restore), D (PDF statement import and review), E1 (see and sort) and E2 (the month dashboard) are implemented, as are category rules management with keyword rules (§9c), the household's own categories with icons and type switching (§9d), the app bar (§9e), the transaction register (§9a) and inline dashboard detail (§9b). The integrated build (branch `claude/household-integrated-review`) is tested on synthetic data and has not yet been tried on the household Mac. Anything not marked *done* is still a plan. Where this file describes a check, §11 says which ones CI actually runs.

## 1. Shape of the app

```
 ┌─────── Household Money.app (macOS App Sandbox; outgoing connections permitted, not used) ───────┐
 │                                                                                                 │
 │  App window (Apple WebKit)                       Rust core (small)                              │
 │  ┌───────────────────────────────┐   IPC only    ┌──────────────────────────────────────────┐   │
 │  │ Existing Preact UI            │ ◄───────────► │ unlock / lock / save / load              │   │
 │  │ src/domain (calculations,     │               │ encrypt & decrypt (age)                  │   │
 │  │   dedupe, transfers, refunds) │               │ atomic file writes, one-writer lock      │   │
 │  │ pdf.js (reads chosen PDFs)    │               │ backup create / restore                  │   │
 │  │ CSP: no network               │               └──────────────────┬───────────────────────┘   │
 │  └───────────────────────────────┘                                  │                           │
 └─────────────────────────────────────────────────────────────────────┼───────────────────────────┘
                                                                       ▼
            ~/Library/Containers/<app id>/…/ledger.age (+ previous)     Backups: wherever you save them
```

- The UI and all financial logic stay in TypeScript, unchanged.
- The Rust side does only what a web page cannot do safely: hold the passphrase in memory, encrypt, and write files atomically.
- PDFs are read in the window through a normal file picker or drag-and-drop. They never pass through Rust and are never stored.

## 2. Main choices

| Choice | Decision | Why |
|---|---|---|
| Platform | Tauri 2, macOS 12 Monterey or later; one universal app (Intel + Apple Silicon) | Uses the Mac's own WebKit, which only macOS updates patch (see PROJECT_PRINCIPLES §16, item 11). The app is small and the native code is minimal. |
| UI | Existing Preact + Vite build | Reuse what exists; it already ships no network code and a strict CSP |
| Logic | Existing `src/domain` (TypeScript) | Already tested; runs unchanged in the app window |
| Storage | One encrypted file, plus the previous version | Simple and atomic, and Time Machine backs it up (encrypted) |
| Encryption | `age` format via its Rust crate (recommended, §5) | No custom cryptography; backups expected to be recoverable with an independent tool, because they use the standard format (untested and unverified, §11) |
| Updates | Manual: install a newer build | No network code at all |
| Getting it onto the Mac | Built in GitHub Actions on macOS; download and open (§12) | No paid signing; no toolchain needed on your Mac |

**Retired:** GitHub Pages hosting and its deploy workflow, the dedicated-origin plan (D1), IndexedDB, and the earlier browser-side Argon2 (`@noble/hashes`) recommendation. The Pages deploy workflow was deleted in Phase A; `.github/workflows/ci.yml` is the only workflow.

## 3. What is reused

- **Unchanged** (at the time of Phase A):
  - `src/domain/*` and its unit tests;
  - the Preact UI and styles;
  - `index.html` with its CSP;
  - the source guard, build-output and repo-hygiene checks;
  - the Playwright network tests, which keep testing the UI build.
- **Added:**
  - `src-tauri/` (Rust core, config, entitlements);
  - a small `src/storage/` interface in TypeScript that calls the Rust commands, with an in-memory version for tests;
  - macOS jobs in CI.

## 4. Permissions (least privilege)

**macOS App Sandbox entitlements:**
- `com.apple.security.app-sandbox` = true.
- `com.apple.security.network.client` = true. **Required:** Apple's WebKit will not display even the app's own bundled page in a sandboxed app without it (Phase A finding below). This means **macOS permits outgoing connections from the app.** The app is built not to make any (no networking code, CSP, navigation lock); the OS does not block them.
- **No** `network.server`: no incoming connections.
- `com.apple.security.files.user-selected.read-write` = true (Phase C): the app may read or write only a file you pick in a save or open panel, which today means backups. Nothing else outside its own container.
- No camera, microphone, contacts, location, or automation.

**Tauri:**
- **Native commands (*done*):** exactly nine: `vault_status`, `vault_create`, `vault_unlock`, `vault_save`, `vault_lock` (Phase B), plus `backup_create`, `restore_open`, `restore_commit` and `restore_cancel` (Phase C), all in `src-tauri/src/commands.rs`. The list is enforced by `check-desktop-config.mjs`. They touch only the encrypted files in the app's own container, and the backup file you pick. No Tauri core or plugin permissions are granted to the window.
- **One plugin: dialog** (Phase C), used only from Rust for the backup save and open panels. It isn't reachable from the window. It pulls in `tauri-plugin-fs` as a library, which is never registered; this is checked. No `fs`, `http`, `shell`, `opener`, `updater` or `process` plugins.
- **CSP:** unchanged and identical to `index.html`, with `connect-src 'none'` still in place. Tauri's IPC therefore uses its built-in fallback message channel instead of its `ipc://` fetch channel; verified working inside the sandboxed app in Phase B. No IPC exception was added to the policy.
- **`freezePrototype` is off.** Preact copies its virtual-DOM nodes when re-rendering, and with `Object.prototype` frozen that copy throws, so the screen could never update (found in Phase B). The option defends against untrusted scripts, which this app never loads. The CSP and the navigation lock remain the boundary.
- **Navigation:** navigation away from the app's bundled pages and new windows are refused in Rust. This closes the browser-era gap where a page could navigate away with data in the URL.
- **Single window,** with developer tools disabled in release builds.

*To verify in Phase A:* that Tauri's window works under App Sandbox with an ad-hoc signature (no paid certificate), and exactly which CSP entries Tauri's IPC needs. If the sandbox cannot be made to work, I will stop and report back rather than quietly dropping it.

**Phase A finding (2026-10-29, macOS 15 CI runner, WebKit 20621):** under the App Sandbox **without** `com.apple.security.network.client`, Apple's WebKit never starts loading the app's own bundled page. The window opens but stays empty. The same build loads normally with no sandbox, and also with sandbox plus `network.client`.

This was shown by re-signing copies of one CI-only smoke build with each entitlement set; the one-off diagnostic script has since been removed. So "sandbox with no network entitlement" is not achievable with a WebKit window. Decided by the household user: keep the sandbox and add `network.client` only.

**Second Phase A finding:** WebKit can report "page loaded" before the app's script has drawn the screen. The in-window smoke check therefore waits up to 10 seconds for the welcome screen before judging it.

## 5. Encryption (D3): options and recommendation

**What we need:**
- encrypt one data file and backup files with a passphrase;
- a memory-hard key derivation, to slow offline guessing;
- authenticated encryption, so tampering and truncation are detected;
- **no cryptography designed by us**;
- maintained code;
- backups we can recover even if the app breaks.

| Option | What *we* would design | Assurance (stated honestly) | Dependency weight | Recover a backup without the app |
|---|---|---|---|---|
| **`age` 0.12.1 (Rust)**, standard age-v1 format: scrypt + ChaCha20-Poly1305, chunked | **Nothing.** We call encrypt or decrypt on a whole file. | Format by Filippo Valsorda and Ben Cox with a public spec and an independent Go reference implementation. The cipher crate it uses (`chacha20poly1305`) had one NCC Group audit. **I found no independent audit of the `age` crate itself or of `scrypt`.** Released July 2026. | Heavier: about 24 direct crates, including unused post-quantum and translation crates. Pre-1.0 version number. | **Expected, not verified:** the standard format should open with the `age` command-line tool (`brew install age`); this is untested (§7, §11) |
| RustCrypto `argon2` + `chacha20poly1305` / `aes-gcm` | Our own file format: headers, nonces, key handling | Ciphers NCC-audited once; `argon2` makes no audit claim | Small | Only with our documented recipe |
| Apple WebCrypto in the window (AES-GCM + PBKDF2) | Our own format, in JavaScript | Apple's built-in cryptography; very mature. PBKDF2 is **not** memory-hard. | None | Recipe only |
| `@noble/hashes` Argon2id + WebCrypto (previous plan) | Our own format | The library is audited, but its **Argon2 module is outside that audit** | 1 | Recipe only |
| libsodium (C, via `libsodium-sys-stable`) | Our own format | Long, strong track record | C library to build | Recipe only |

**Recommendation: `age`.**
- In small projects the realistic danger is mistakes in *combining* primitives, such as nonce handling, header binding, and truncation. `age` removes that whole class: we write no cryptographic construction.
- Its passphrase mode is memory-hard (scrypt, which targets about 1 second of work).
- Because backups use the standard format, they are expected to open with a well-known independent tool, which would be the strongest recovery story available. This is untested and unverified: neither CI nor the household has decrypted a backup with that tool yet (§7, §11, go-live checklist §14).

**Trade-offs and mitigations:**
- **No confirmed audit of the `age` crate.** The format and the Go implementation are widely used and reviewed by the community, but that is not an audit. Interoperability tests would show the formats match, not prove security; none are run yet (§11).
- **Larger dependency tree.** Mitigations: pin the exact version (enforced by `check-desktop-config.mjs`), record it in §13, enable no optional features, and check for networking crates in CI. A RustSec advisory check in CI was planned but is **not run today** (§11).

If you prefer the smallest dependency set, the RustCrypto option is the alternative, but then we would own a file format.

**Decision (2026-10-29): `age` passphrase mode, for both the data file and backups.** This is the simplest suitable approach: one library call to encrypt, one to decrypt, and no keys of our own to manage.

**Verified by reading the `age` 0.12.1 source** (not by running it yet):
- **Key derivation:** passphrase files use scrypt with a random 16-byte salt.
- **Work factor:** calibrated on the device that creates the file, to about 1 second (log₂N measured at encrypt time; default 18 if timing fails).
- **Decryption ceiling:** decryption refuses files that demand more than about 16× that device's own target (`ExcessiveWork`). This guards against malicious files that would take hours.
  - *Consequence:* a backup made on a much faster Mac could be refused on a much slower one.
  - Phase B therefore sets an explicit, documented ceiling for opening backups.
- **One passphrase per file:** a passphrase must be the only recipient of a file. It cannot be combined with keys or with a second passphrase. That is fine for us: one household passphrase for the data file, and one typed passphrase per backup.
- **Passphrase handling:** the library keeps the passphrase in a `SecretString`, which is wiped from memory when dropped.

**Limitations to state plainly:**
- `age` does not hide a file's approximate size.
- `age` has no notion of "who made this file": anyone with the passphrase can create a valid one.
- No independent audit of the crate was found. The Rust tests check that files start with the standard age header; they do not decrypt with an independent implementation, and that would show format compatibility, not security.

**How it is used (*done*, Phase B; `src-tauri/src/vault.rs`, `src-tauri/src/commands.rs`):**
- **Data file:** `ledger.age` holds the whole ledger as one JSON document, encrypted with the household passphrase.
  - Encrypting and decrypting each take about 1 second (age calibrates scrypt per device).
  - Files live in the app's sandbox container: `~/Library/Containers/io.github.jmaser54.householdmoney/Data/Library/Application Support/io.github.jmaser54.householdmoney/`.
  - Nothing key-related is ever written to disk.
- **Passphrase in memory:** after unlocking, the passphrase is held only in Rust memory, in age's `SecretString`, which is wiped when dropped, so saves can re-encrypt.
- **Locking:** by the Lock button, after 15 minutes without keyboard, mouse or touch activity, and by quitting. Locking drops the passphrase in Rust and reloads the window, which discards the decrypted ledger from the page.
- **Passphrase rule:** at least 12 characters, not all spaces. This is enforced in Rust; the UI checks the same rule for friendlier messages. The setup screen says plainly that a forgotten passphrase cannot be recovered.
- **Not yet built:** changing the passphrase, an adjustable auto-lock time, and a "suggest a passphrase" helper.

## 6. Saving safely and handling errors

**Save sequence (*done*):**
1. Validate the ledger in TypeScript (schema version, unique ids, references, whole cents, split sums). An invalid ledger is never saved.
2. Encrypt and write `ledger.age.tmp`, then flush it to disk (`sync_all`, which Rust implements with `F_FULLFSYNC` on macOS).
3. Keep the previous version: hard-link `ledger.age` to a temporary name, then atomically rename it to `ledger.previous.age`. There is no moment without a complete `ledger.age`.
4. Atomically rename `ledger.age.tmp` to `ledger.age`.
5. Flush the folder.

A crash at any step leaves a readable `ledger.age`, old or new. This is tested by stopping a save at each step.

**Opening (*done*):**
1. Try `ledger.age`.
2. If it can't be read, try `ledger.previous.age`. If that works, the app opens it and says so plainly. The next save then does **not** copy the unreadable file over the good previous version.
3. If data files exist but can't be opened, the app reports it and **never** offers to start a new, empty household over them.
4. If a file decrypts but isn't a valid ledger (for example, a newer schema), the app locks again at once, so nothing can be saved over it.

**One writer (*done*):** an exclusive lock on `household.lock`. A second copy of the app shows "Household Money is already open".

**Errors (*done*):**
- Rust returns fixed codes: `wrong_passphrase`, `data_damaged`, `excessive_work`, `weak_passphrase`, `vault_exists`, `write_failed`, `read_failed`, `too_large`, `invalid_text`, `locked` and `already_open`. Ledger validation adds `newer_version`, `invalid_shape`, `broken_reference` and `not_json`. The UI maps each code to a friendly message.
- Any unknown error becomes a generic message, so error text from elsewhere is never shown.
- A wrong passphrase and a damaged key section of the file cannot be told apart; the message covers both.
- No error text contains data, and nothing is logged.
- After a failed save, the in-memory data is kept and the save can be retried.

**Import commit:** one save. A cancelled or failed import changes nothing.

## 7. Backup and restore (*done*, Phase C)

**What a backup is:** one file, `Household Money Backup YYYY-MM-DD.hmbackup`, saved wherever you choose (for example a USB drive). It holds the whole ledger: accounts, statements, transactions, categories, rules, settings and schema version. It is encrypted with the **household passphrase** in the same standard age format as the data file. There is no separate backup passphrase, and nothing unencrypted is ever written.

**Make a backup** (`backup_create`):
1. The app records the backup time in the ledger.
2. You choose where to save the file in the macOS save panel.
3. The app encrypts the ledger and writes the file.
4. **It reads the file back and decrypts it**; the backup only counts as saved if the result matches exactly.
5. "Last backup" is updated on the welcome screen.

- *Why not write to a temporary file and rename?* The App Sandbox lets the app write only the exact file you picked, not a temporary file next to it. If writing is interrupted, the file at that spot may be incomplete. The read-back check reports this as "couldn't be checked, try again". The household data itself is never touched by making a backup (tested).
- Cancelling the save panel does nothing and records no backup time.

**Restore** (`restore_open`, then `restore_commit`):
1. Enter the household passphrase that was in use when the backup was made, and choose the file in the open panel.
2. The app reads and decrypts it, refusing:
   - wrong passphrases;
   - damaged or truncated files, and files that aren't backups;
   - files over 65 MB;
   - files demanding excessive unlocking work (above scrypt 2^21, about 2 GiB; a fixed ceiling, so a backup from a faster Mac still opens on the 2017 MacBook Air).
3. The window checks the contents with the same ledger validation used for the data file. A backup from a newer app version, or with damaged or inconsistent contents, is refused and forgotten.
4. You see a summary (accounts, transactions, date range, backup date) and must confirm. When data already exists, the confirmation clearly says it will replace all household data on this Mac.
5. The app copies the current data file, whatever its state, to `ledger.before-restore.age`, still encrypted with the old passphrase. It then saves the restored ledger with the normal atomic save, so the previous version is kept too.
6. After a restore, the household passphrase is the one used for the restore. The app says so if it differs from the one used to unlock.

**Safety rules:**
- Rust restores exactly the backup it decrypted and holds; the window cannot substitute other data.
- `restore_commit` without a just-opened backup is refused.
- Existing data can only be replaced from an unlocked household. A locked household can't be overwritten by a restore.
- A restore interrupted at any step leaves either the old data or the restored data, never neither or a mixture (tested at every step).
- Cancelling at either step changes nothing.
- Restore is also offered from the passphrase setup screen, for a new Mac.

**File panels:** they come from Tauri's dialog plugin, called **only from Rust**; the window has no dialog permission. The sandbox's `files.user-selected.read-write` entitlement lets the app touch only the file picked in a panel.

**Not yet built, or not verified:**
- **No in-app way to reopen `ledger.before-restore.age`.** It's kept so the replaced data isn't lost, but getting it back currently needs manual steps.
- **Decrypting a backup with the standalone `age` tool** (`age -d file.hmbackup`) is expected to work, since it's the standard format, but **it has not been tested.** That tool asks for the passphrase interactively, which CI can't provide.
- **The real save and open panels can't be clicked in CI.** The CI-only smoke build uses a fixed file in the container in their place. The panels themselves are first exercised on your Mac.
- Time Machine also copies the encrypted data file. That is a bonus, not the backup plan.

## 8. Data model (schema v4)

The types live in `src/domain/types.ts` and the taxonomy in `src/domain/categories.ts`.

- **Main records:**
  - accounts (with only the last four digits);
  - statements (period, balances, PDF SHA-256, validation results);
  - transactions (signed integer cents, an immutable original description, an editable merchant, kind, classification with confidence and reasons, optional splits, transfer and refund links);
  - categories (`Category`: id, name, kind, optional parent, `builtIn`, `hidden`; since v3 an optional `icon` from `src/domain/icons.ts` and, on built-ins, `setByHousehold` marking a name or visibility the household chose; the household's own have `own.<random id>` ids);
  - rules (`CategorizationRule`: a match, with direction; the category to set; `createdAt`, and since v2 `updatedAt` and `deletedAt`). An exact name rule matches `field: 'merchant'`, `mode: 'equals'`, case-insensitive; a keyword rule matches `field: 'description'`, `mode: 'contains'`. Both shapes were already allowed by the v4 types, so keyword rules needed no schema change;
  - settings.
- **Rule attribution:** a transaction sorted by a rule has `classification.source = 'rule'` and `classification.ruleId`. Choosing or confirming a category by hand sets `source = 'user'` (a confirmed one may keep its `ruleId`, but it is the person's). A deleted rule is kept so these links stay valid.
- **Sign convention:** negative means money out or debt up; positive means money in or debt down.
- **Recognition rules** are implemented in `src/domain/calculations.ts` (*done*).
- The saved file wraps these records with a schema version. Migrations are pure TypeScript functions in `parseLedger` (`src/storage/ledger.ts`), each with a test. **1 → 2** and **2 → 3** change only the version number; **3 → 4** retires Childcare & School, Kids & Family, Insurance and Taxes (`retireBuiltInCategories` in `src/domain/categories.ts`): removed when nothing refers to them, otherwise kept as the household's own category with the same id, name, visibility and an icon, so no transaction, total or rule changes (`src/storage/migration.test.ts` opens synthetic version 1 and version 2 households, and checks the household's own categories, icons and renamed or hidden built-ins survive saving, reopening, the on-open refresh and a backup restore). A file newer than the app is refused, so an older app never misreads deleted rules or resets the household's categories.
- **On open,** `refreshBuiltInCategories` brings built-in categories up to date (names, grouping, new ones) but keeps what `setByHousehold` marks and any chosen icon; the household's own categories are untouched. Pickers list the household's own categories after the built-in ones of the same type, before Uncategorized.

## 9. Import pipeline (*done*, Phase D)

**How a statement is read** (`src/import/`; all of it happens in the app window, in memory):
1. You choose or drop PDFs. The bytes are read from the file in memory. **PDFs are never stored or sent anywhere**; only a SHA-256 fingerprint is kept, to recognise the same file later.
2. pdf.js (`pdfjs-dist` 6.4.299, **legacy build**) extracts positioned text in a worker bundled with the app.
   - Options: no `eval`, no font loading, no streaming, logging limited to errors.
   - The legacy build is used because the modern build calls JavaScript features (such as `Promise.try`) that Monterey's WebKit lacks. The legacy build carries its own polyfills.
   - **Engine floor (found on the household Mac, 2026-10-30):** the app's window uses macOS's *built-in* WebKit, not the newer engine a Safari app update brings. On Monterey that engine predates Safari 16.4 (it has no `DecompressionStream`). pdf.js 6 uses class static blocks (Safari 16.4), so it failed to load ("SyntaxError: Unexpected token") and every PDF was reported as unreadable. The build now compiles all scripts, including the pdf.js worker (bundled via `?worker&url`, not copied as is), down to Safari 15 (`scripts/engine-floor.mjs`).
     - The legacy build also calls two built-ins it doesn't polyfill and that engine lacks: `Promise.withResolvers` and `ArrayBuffer.prototype.transferToFixedLength` (both Safari 17.4). `src/import/pdfjsPolyfills.ts` defines them, only when missing, first in the page and in the worker (`pdfjsWorker.ts`). `AbortSignal.any` (17.4) is used only by pdf.js's viewer and editor, which the app never calls.
     - `check-engine-syntax.mjs` fails the build if any shipped script uses syntax that engine lacks.
     - CI imports every synthetic statement in WebKit 15.4 (Playwright 1.22's image) and in WebKit 17.4, and checks that pdf.js really runs in its worker (it silently falls back to the page otherwise).
   - Limits: 25 MB and 60 pages per file.
   - **WebKit finding (Phase D CI):** pdf.js's own `getTextContent()` loops over a stream with `for await`. Safari's WebKit doesn't support that, and the legacy build doesn't polyfill it, so text is read through an explicit stream reader instead. A test simulates the missing feature so this can't regress.
3. Checks before reading: not a PDF, damaged, or password-protected files are reported as such. Fewer than 25 characters of text per page means **scanned / image-only**, which is explained and not guessed at (no OCR).
4. **Parsers** (`parsers/registry.ts`): each registered parser reads the text and the best-scoring result wins. Today there is one, `generic-table` (`parsers/generic.ts`), a general reader for the common layout of a table where rows start with a date and end with amounts:
   - **Combined statements** (`parsers/accounts.ts`): a PDF with several accounts (e.g. checking and savings) is split at each account heading: a line naming the account type and number, or a short line naming only the type ("CHECKING SUMMARY", "Savings Account Summary"), with no date or amount. A section's number may be printed anywhere in its summary. Each section must print its own balance lines, or it isn't one. If one section still holds two accounts' balances (different opening or closing balances, or a balance line listing several amounts), it fails. Each account is read and reconciled on its own, with its own balances and rows, so nothing in one account can affect another's checks. Its pages may continue later in the file. A dated row outside every account section is reported, never dropped.
   - **Statement details:**
     - **Period** (`parsers/period.ts`), only from dates printed on the statement:
       - a printed range in common wordings and date styles (03/01/2026, 03-01-26, 2026-03-01, March 1, 2026, 1 March 2026, "March 1 - 31, 2026"), labelled on its line or the line before;
       - or a range printed alone on its line with no label ("March 1, 2026 through March 31, 2026"), if every such line agrees;
       - or a printed opening date and closing date;
       - or, on some cards, a closing date and the printed "Days in billing cycle".
       - The payment due date is never used. Without one of these, the statement is "no period", not guessed.
     - **Account type:** credit card only with wording only card statements print (minimum payment, credit limit, payment due date…). Mentions of a debit, ATM or check card are ignored, so they no longer make a checking statement a "credit card". A bank name such as "… Savings Bank" isn't an account type. If both checking and savings are named and nothing says which, the type is left for you to choose.
     - **Number:** only the last four digits are kept, preferring the account number to a card number.
     - Opening and closing balances, also from balance lines inside the table, dated or not.
   - **Rows:** posted date (and transaction date when two dates are printed), the description exactly as printed (with indented continuation lines joined), and the amount.
     - Short dates like "03/05" are placed in the statement period's year; statements spanning New Year work.
   - **Money in or out**, in this order: the column (Withdrawals/Debits vs Deposits/Credits), a printed marker (minus, parentheses, CR/DR), the section heading (e.g. "Purchases", "Payments and Other Credits", a bare "PAYMENTS"), the running balance, and on cards only, "unmarked means a charge". **If none applies, the row is flagged and not added.**
     - A heading that prints its section's total (e.g. "Payments and Other Credits -$1,250.00") still starts the section; it is not a transaction.
     - A heading on the line just above a column header ("DEPOSITS AND ADDITIONS", then "Date Description Amount") applies to the rows under that header.
     - Columns: combined and decorated labels count when every part names the same direction ("Withdrawals/Debits", "Checks & Debits", "Debits ($)", "Debit Amount"); "Debits/Credits" is no direction.
     - A minus or "$" printed as a separate piece next to its amount belongs to it.
     - **Running balance printed only on a day's last row:** the rows since the previous printed balance are settled only if exactly one choice of in/out gives the printed change; if several fit they stay unknown, and if none fits the row is flagged as disagreeing with the running balance.
     - **Signed Amount column** (bank accounts only): when a single Amount column prints a minus on money going out, an amount in it with no sign is money coming in. Used only when nothing else settled the row; the balances must still reconcile for the statement to be verified.
   - **Undated interest and fee lines** (e.g. "INTEREST CHARGE ON PURCHASES 14.27" with no date) are added with the statement's closing date, flagged "date assigned", and always marked for review, with the printed description and amount kept. Any other undated line with an amount is reported unread.
   - **Set aside as not transactions**, each by a specific pattern, and every one listed (masked, with its kind) in the diagnostics:
     - page footers and headers ("03/31/2026  Page 2 of 3", the period repeated atop a page);
     - balance summaries ("Average daily balance", "Minimum balance");
     - interest and fee summaries ("Interest earned this period", "Fees charged this year", "Annual percentage yield");
     - interest-rate tables (a percentage or APR) and year-to-date totals;
     - lines whose amounts are all zero ("Overdraft fees $0.00 $0.00");
     - section summaries with item counts ("Deposits and other credits 3 items"), card rewards lines (cash back, points, miles), the minimum-payment warning table, explanatory sentences ending in an amount, and a card's payment information repeated in the body ("See Your Account New Balance: $…", "Minimum Payment Due: $…");
     - daily balance tables (only dates and balances). **These are checked:** each printed daily balance must equal the opening balance plus every row up to that day, or the statement fails.
     - Anything else with an amount and no date (e.g. "Check 1042 03/27 300.00", an undated "Monthly service charge") stays *unread*: it could be a transaction. A transaction wrongly set aside would make the balances disagree, so the statement would fail rather than verify.
   - **Validation:**
     - opening balance plus activity must equal the closing balance (for cards, the balance owed);
     - each row is checked against the running balance;
     - each section heading that prints a total must equal the rows read under it (net or gross), which catches a row missed, counted twice or placed in the wrong section even when the balances happen to agree;
     - posted dates must fall inside the period;
     - lines that look like transactions but can't be read are counted and shown, never dropped silently;
     - **status:** *verified* only if opening plus activity equals closing and every row was read; *partially verified* ("reconciled with lines excluded") if they add up but a line couldn't be read reliably; *unverified* if that comparison couldn't be made (the screen says why); *failed* if any check failed (PROJECT_PRINCIPLES §12).
     - **Stopping point (2026-10-30):** a statement whose rows were extracted and whose balances reconcile can be imported even if a few ambiguous lines remain. It is recorded as *partially verified* with `excludedLineCount`, never as verified. The review screen shows a warning and lists each excluded line exactly as printed (on this Mac only; the masked diagnostics still show no values). Nothing in those lines is guessed or added; the person can add a missing transaction by hand. Statements that *fail* stay blocked.
5. **Review** (`plan.ts`, `src/ui/Import.tsx`):
   - **Accounts:** each statement is matched to an existing account by type and last four digits, or proposed as a new, nameable account. Several months of a new account share one account.
   - **Duplicates and overlaps**, via `src/domain/dedupe.ts`: the same file again is "already added". Lines in an already-imported period are matched as a multiset, so genuine identical purchases survive. Near-matches are marked "Check this".
   - Each row shows *New*, *Already added*, *Check this* or *Can't use*, and can be left out.
   - **A statement whose balances don't add up can't be added.** (Until v2.13 it could be added after ticking a box; that option was removed.)
6. **Adding** (`applyImport`, one atomic save):
   - **First-pass classification** (`classify.ts`), following §10 of the principles:
     - ATM withdrawals are *Cash*, with no explanation needed;
     - purchases get a conservative starting guess from words in their name (`merchantGuesses.ts`), else stay Uncategorized and ready to sort;
     - a remembered choice ("use this for every …", made by the person) outranks the built-in first pass;
     - card payments and transfers are marked from the statement's wording;
     - savings interest is *Interest*;
     - deposits are **not** assumed to be employment income. "Payroll" only suggests it, flagged to confirm;
     - everything uncertain is flagged for review.
   - **Pairing and linking:** transfers and card payments are paired across accounts with `src/domain/transfers.ts`, and card refunds are linked to their purchase with `src/domain/refunds.ts`.
   - **Corrections are kept:** classifications you corrected earlier (`source: "user"`) are never changed.
   - A line repeated on an overlapping statement is recorded once, listing both statements.
   - Cancelling, or a failed save, changes nothing.

**Supported layouts today**, each tested with synthetic PDFs (`tests/fixtures/synthetic`, generated by `scripts/generate-synthetic-statements.mjs`):
- **Checking** with Withdrawals / Deposits / Balance columns: multi-page, repeated headers, two-line descriptions, total lines.
- **Savings** with one signed Amount column and a written-out period.
- **Credit card** with section headings and transaction + posting dates, including a statement spanning New Year.
- **Combined checking and savings** in one PDF, with an all-accounts summary, a debit-card notice and an account continued onto a second page.
- **Credit card** whose period is a closing date plus days in the billing cycle, with totals printed in its headings, unmarked payments, an undated interest line, an interest-rate table and year-to-date totals.
- **Credit card** with its period label and dates on separate lines ("March 14 - April 13, 2026") and bare "PAYMENTS" / "PURCHASES" headings.
- **Checking** from a bank named "… Savings and Loan", with "For the period beginning … and ending …" and dated Beginning/Ending Balance rows.
- **Checking** with each section heading above its own column header, unsigned amounts and no running balance ("Primary Account: 000…4821").
- **Savings** with one minus-marked Amount column and a balance printed only on each day's last row.
- **Checking** over three pages with dated "Page N of 3" footers, the period repeated atop each page, an average balance, an interest summary, a fee table of zeros and a daily ending balance table.
- **Combined checking and savings** with the period alone on a line on every page, "CHECKING SUMMARY" / "SAVINGS SUMMARY" headings, each number printed after its balances, and an all-accounts balance line.

**Not supported yet:**
- **Scanned or image-only PDFs:** there is no OCR, deliberately, so nothing is guessed.
- **Password-protected PDFs:** save an unlocked copy first.
- **Layouts the general reader doesn't recognise.** For example:
  - no transaction table;
  - dates printed as words in every row ("Mar 5") rather than numbers;
  - amounts split across lines;
  - statements that print no period in any of the forms above.
- **Unmarked amounts in a single Amount column on a bank statement with no running balance:** the sign can't be determined, so those rows are flagged and not added.

**Whether it reads *your* banks' statements is unknown until you try them on your Mac.** That is by design: no real statement has been seen by anyone but you.

## 9a. Seeing and sorting transactions (*done*, review phase 1)

- **Home** is the month dashboard (§9b) once anything is imported. The example with made-up numbers shows only before then.
- **Transaction register** (`src/ui/Transactions.tsx`, `transactionOrder.ts`, `transactions-table.css`): a table of Date · Description (tidy name, with the statement's original text in grey) · Account · Category · Amount (money in green with "+"); transfers and card payments are quieter and say "Moved between your accounts". The app bar, filters and the table's header row stay pinned while scrolling.
  - **Sorting:** click a header to sort by it, again to reverse (`aria-sort`, ▲/▼). Default: date, newest first. Ties fall back to date, newest first, then id (`sortTransactions`).
  - **Filters:** one search box (name, statement text, note, or amount), Month, Category, Account, **Type** (All / Spending / Money in / Moved between accounts), a **Ready to sort (N)** toggle, and **Clear filters** whenever any filter is set. Type replaces the earlier removable view chip: dashboard drilldowns set it, and it uses `viewTotal()` over `summarize()`. In the Moved between accounts type the Category filter applies too, by the category shown.
  - A result count ("N of M transactions"), never a sum of the rows shown. A dashboard view keeps its total line (§9b).
  - The first 300 rows are drawn, with **Show more**, so a long history stays quick on an older Mac.
  - Rows open with a click or Enter/Space; Escape closes the panel and returns focus to the row. With the panel open, the Account column moves onto the grey description line.
  - *Ready to sort* means Uncategorized, or flagged for a closer look (a possible paycheck, an unmatched refund, an unpaired transfer, a date the statement didn't print).
- **Side panel:** a grid of category buttons (icon and colour each), with spending and money in apart and transfers last; an editable name, with the statement's original text always shown and never edited; a note; **Looks right** for a flagged guess that is correct. Choosing changes only that transaction. When other transactions have the same name and direction, an **unticked** checkbox names the exact count to apply it to them and to future imports too (stored as a rule; it never touches anything set by hand). While sorting, the next one waiting opens by itself; "All sorted — nice work!" when none are left.
- **Logic** (`src/review/edits.ts`, pure): `setCategory`, `othersLike`, `looksRight`, `setName`, `setNote`, `ruleFor` (which rule sorts a transaction, §9c), `kindFor` (spending or income given to a transfer makes it count; a transfer category stops it counting), and `upgradeLedger`, run when a household opens: built-in categories refreshed by id, starting guesses and tidier names only where nothing was set by hand.
- **Saving:** each change shows at once and is saved in the background (`src/ui/saveQueue.ts`), one encrypted save at a time; changes made meanwhile go in the next save. Locking (including auto-lock), backups and imports wait for the last save. A failed save is shown and retried.

## 9c. Category rules (*done*)

- **Screen** (`src/ui/Rules.tsx`, `src/ui/KeywordRules.tsx`; Categories → Rules): rules in use, each with its name, direction, category and how many past transactions it sorted (and how many are no longer in its category); deleted rules that still have sorted transactions. One rule shows what it does, an edit form with a plain explanation of the effect before saving, delete with a confirmation, the past transactions it sorted with checkboxes, and the ones the person has since set or confirmed (read-only).
- **Logic** (`src/review/rules.ts`, pure): `activeRules`, `ruleUsage` (sorted / differs / yours), `unknownRuleTransactions`, `editRule` (refuses an empty name, an unknown category, or a name another rule already matches; no transaction changes), `deleteRule` (sets `deletedAt`; no transaction changes), `previewBringInLine` / `bringInLine` and `previewSendBack` / `sendBack` (only transactions with `source = 'rule'` and that `ruleId`; sending back sets Uncategorized by direction, `source = 'default'`, no `ruleId`).
- **Search** narrows the rule list by the name a rule matches (`ruleMatches`, ignoring capitals and extra spaces); it never changes a rule.
- `ruleFor` (imports) and "also" ignore deleted rules; "also" after a deletion makes a new rule.
- **Keyword rules** ("Statement says “…”"): `ruleMatchesTransaction` matches the keyword anywhere in the original statement description, after `tidyText` (capitals and repeated spaces ignored), and respects direction (out, in, or either). `addKeywordRule` refuses an empty keyword, an unknown or moves-between-accounts category, and a duplicate keyword with the same direction; it changes no transaction. `editRule`'s duplicate check compares field and mode, so a keyword rule and a name rule with the same text are different rules.
- **Precedence** (`ruleFor`, the one function used by `applyImport` in `src/import/plan.ts` and by every preview): an exact name rule beats any keyword rule; otherwise the longest keyword wins; equal-length keywords into different categories are a conflict, so none applies and the import adds a reason naming them and marks the transaction for review; equal-length keywords into the same category are one answer, credited to the first (oldest) rule. Transfer and card-payment matching runs after classification and still wins (tested with a "PAYMENT" rule).
- **Past matches** (`previewApplyToPast` / `applyToPast`): optional, one preview, one confirmation. Never changes `source: 'user'` transactions, splits, moves between accounts, ones another rule outranks, or ones where rules disagree; eligibility is checked again on apply. Changes record `source: 'rule'`, `ruleId`, confidence 0.9 and "Your rule: statement says “…”". `previewKeywordRule` drives the live count under the form and its tie warning; `ruleConflicts` lists "These rules disagree" on the pane.
- **Compatibility:** no schema change. A round-trip test saves and reopens keyword rules unchanged. An older v4 build's import only applies exact name rules, so it ignores keyword rules.

## 9d. Categories (*done*)

- **Screen** (`src/ui/Categories.tsx`; the Categories tab): add (name, Spending or Money in, optional icon); Spending, Money in and moves between accounts, each category with its icon and how many transactions are in it; *Change* opens rename, icon, hide, and delete for an unused one of the household's own; Hidden lists hidden categories with *Show again*. Protected ones show "Always available".
- **Logic** (`src/review/categories.ts`, pure): `addCategory`, `renameCategory`, `setCategoryHidden`, `setCategoryIcon`, `deleteCategory`, `categoryUse`, `isManageable`, `SYSTEM_CATEGORY_IDS`. None of them changes a transaction or rule.
- **From the pickers** (`src/ui/NewCategory.tsx`): one `CategoryForm` serves the Categories screen and `NewCategoryDialog`, opened by "+ New category" in the transaction panel and in the rule editor's category picker. The panel adds the category with `addCategory` on the latest ledger and then chooses it for the open transaction like any category button; the rule editor adds it and makes it the form's choice, unsaved until "Save change".
- **Look** (`src/ui/categoryLook.ts`): `lookFor(category)` takes a chosen icon first, then the built-in look, then a default for the type.
- **Imports** (`src/import/plan.ts`, and the on-open re-guess in `upgradeLedger`): a built-in first guess into a hidden category becomes Uncategorized, ready to sort. Rules still apply.
- **Switching type** (`canSwitchKind`, `previewCategoryKind`, `setCategoryKind` in `src/review/categories.ts`; `src/ui/CategoryKind.tsx`): "Move to Money in" / "Move to Spending" for the household's own categories only; built-in ones say they keep their type (`refreshBuiltInCategories` restores it, and some built-in ids are relied on by type). The inline preview runs `summarize()` on the ledger before and after: transactions affected (whole or split part, subcategories included), first and last month, money in and spending before → after, the months that change, and rules kept versus turned off. Came in and Went out move by the same amount, so Left over is unchanged. On confirm, each whole affected transaction's `kind` is recomputed with `kindFor` (moves between accounts and split ones keep theirs); category, source, `ruleId`, note and dates are unchanged; subcategories switch with the parent; rules whose direction contradicts the new type get `deletedAt`. No schema change.

## 9b. The month dashboard (*done*, phase 2)

- **Screen** (`src/ui/Dashboard.tsx`, under the app bar, §9e): a pinned month bar (previous, jump list, next, and "✓ Complete month" or "Not a complete month"); when incomplete, a small badge that opens a popover naming each account and its missing days (Escape or a click elsewhere closes it); *Came in*, *Went out*, *Left over* in whole dollars ("Spent $X more than came in" in clay when negative); "N transactions in <month> need a category · Sort them" for the shown month only; comparisons; *Where it went* and *Where it came from* bars; a line for moves between accounts. Statement PDFs can also be dropped anywhere on it.
- **Model** (`src/dashboard/month.ts`, pure): `availableMonths`, `defaultMonth` (latest complete month, else latest month with transactions), `dashboardMonth` (one `summarize()` over the calendar month; bars, shares, income order, moved ids) and `comparisons`.
- **Coverage** (`src/domain/coverage.ts`, pure): per account, history = first statement start to last statement end; a month is in scope for an account when the history reaches into it; the account covers it only if the union of its statement periods includes every day. Complete = at least one account in scope and none with missing days. `comparable` also requires the same set of in-scope accounts in both months.
- **Inline expansion** (`dashboard-expand.css`; `categoryLines` in `src/dashboard/month.ts`): clicking a spending or money-in bar expands its lines beneath it, one bar at a time; the bar again, Close or Escape closes it and returns focus to the bar. Lines are allocations from `allocate()` with the same month range and top-level roll-up as `summarize()`, so they add up exactly to the bar: refunds negative with a "refund" tag, split parts noting "part of $X", newest first, the first 25 with "Show all N". The open bar is kept across tabs and cleared when the month changes. Colours use plain rgba values rather than `color-mix()`, which macOS 12's WebKit lacks.
- **Drilldown:** a line opens Transactions with that transaction's panel open; "See all in Transactions ›", "Sort these" and the moves line open the list with `month`, `categoryId` and a `view` (`spending`, `income` or `moved`, shown as the Type filter). In a view the list keeps exactly the transaction ids `summarize()` counted for that month and category (a split counts in each of its categories), and a line above the list gives the exact total, which equals the bar before rounding. The dashboard's month is kept in the app state across tabs.
- **Review screen:** column headings pin while scrolling a statement, and the Add / Cancel bar is pinned to the bottom of the window.

## 9e. The app bar (*done*)

- **Bar** (`src/ui/AppBar.tsx`, `appbar.css`; state in `src/ui/App.tsx`): once a household has transactions, one bar on every view: the house and "Our Household Money"; tabs Home · Transactions · Categories (`nav` labelled "Main", the open tab has `aria-current`); the save status; and ＋ Add statements, Backups and 🔒 Lock. The Transactions tab carries the ready-to-sort count as a badge ("Transactions, N ready to sort").
- **Views:** App state holds `view` (`home`, `transactions`, `categories`, `backups`), `month`, `expanded`, `transactions` (filters and an optional `selectedId`) and `categoriesPane`. Categories has a Categories · Rules switch (`PaneSwitch`). Backups shows the existing `BackupCard`. The dashboard footer and the per-screen headers and "← Home" links are gone.
- The landing, unlock, setup, import and restore screens are unchanged and have no bar.

## 10. Refining parsers without sharing statements (*done*, Phase D)

- Parsers are developed against **synthetic PDFs** generated by `scripts/generate-synthetic-statements.mjs`. They mimic each layout's structure using invented data. `npm run check:fixtures` confirms the committed files match the generator.
- When a statement can't be read, has unread lines or fails its balance checks, the review screen offers **"Show what the app saw (all values hidden)"** (`src/import/diagnostics.ts`), shown on screen only:
  - every date, amount, number, month name and word becomes `DATE`, `AMOUNT`, `NUMBER`, `MONTH` or `TEXT`; only layout words such as "Balance", "Payments" or "through" remain;
  - for each statement (each account of a combined one): its type, whether a number, opening and closing balance were found (not what they are), how the period was found, how many rows took their sign from each kind of evidence, how many dates were assigned, and the result of each check;
  - every unread line, masked, with a reason code, the column its amounts fall under, whether it sits before, between or after the rows, and the section it is in;
  - every line set aside as not a transaction, masked, with its kind;
  - when no period is found, the lines that looked like they might hold it, masked, with how many dates each held, and the account sections found (type and masked heading).
- You can copy or describe that masked shape. A matching synthetic fixture and parser change can then be written without any real document leaving the Mac.

## 11. Verification and tests

**Network isolation:**

| Layer | How it is checked | Where |
|---|---|---|
| UI code makes no requests; CSP blocks them | Existing Playwright tests, run on Chromium **and WebKit** (WebKit is the engine the Mac app uses) | CI |
| No networking code ships | Script fails if the **macOS** dependency tree (`cargo tree --target aarch64-apple-darwin` and `x86_64-apple-darwin`) contains HTTP or socket crates (`reqwest`, `ureq`, `hyper`, `isahc`, `curl`, `rustls`, `mio`, `socket2`, network Tauri plugins and more) | CI |
| Permissions are as listed in §4 | Script checks the Tauri config (CSP, capabilities, plugin list, devtools off) and the entitlements file (exactly sandbox + `network.client`) | CI |
| Inside the packaged app's real window: renders; outside fetch blocked; outside navigation refused | CI-only smoke build runs an in-window probe (`scripts/macos-smoke-test.sh`) | macOS CI |
| The release build has exactly those entitlements, and no smoke-test code | `codesign -d --entitlements` and a binary scan (`scripts/macos-verify-app.sh`) | macOS CI |
| The running app opens no network connections | Launch the release app and confirm with `lsof -i` that neither it nor WebKit's helper processes hold any sockets | macOS CI |

**What these checks do not show:** macOS permits outgoing connections, so they cannot prove a different or compromised build would never connect. They check *this* build's code, configuration and observed behaviour. No separate firewall is required.

**Storage, encryption and interruptions** (Rust `cargo test`, plus TypeScript tests):
- **Encryption:**
  - round-trip;
  - wrong passphrase;
  - tampered, truncated or swapped files are detected;
  - a file newer than the app's schema version is refused.
- **Interrupted saves:** a crash simulated at each step of the save sequence leaves a loadable file. The previous-version fallback works. A file that cannot be opened is never overwritten with an empty ledger.
- **Errors and concurrency:**
  - a second app copy is refused;
  - a disk write failure leaves data intact and can be retried.
- **Backup and restore:**
  - backup round-trip and the read-back check;
  - restore validation failures change nothing;
  - an interrupted restore leaves current data intact;
  - the pre-restore copy is created.
- **Format:** the Rust tests check that the data file, its previous version, backups and the pre-restore copy start with the standard `age-encryption.org/v1` scrypt header and contain no plaintext. They are decrypted only by the app's own `age` crate.

**Not run in CI today** (deferred by the household, 2026-12-16; adding either changes the workflow and needs approval):
- **Independent `age` interoperability.** No CI step decrypts an app-made file with the reference `age` tool, or opens an `age`-made file in the app. Recovering a backup without the app is therefore expected, not verified (§7, go-live checklist §14).
- **RustSec advisory check.** No CI step checks `Cargo.lock` against the RustSec advisory database (for example with `cargo audit` or `cargo deny`). Rust dependencies are limited, pinned and scanned for networking crates by `check-desktop-config.mjs`, but known security advisories against them are not checked automatically.
- **Lock and unlock:** the lock clears state, idle auto-lock fires, and saves are refused while locked.
- **Migration:** schema migrations, each with a test.

**Import** (Phase D): malformed, encrypted, scanned and unsupported PDFs; ambiguous and missing values; duplicate and overlapping imports; review-before-save; cancelling mid-import.

All tests use synthetic data. Real data is never used in CI.

## 12. Phased plan

Each phase is small, tested, pushed, and reviewed by you before the next starts.

| Phase | Scope | Done when |
|---|---|---|
| **A. Mac shell** *(done)* | Wrap the existing UI in Tauri; App Sandbox (with `network.client`, required by WebKit); CSP, capabilities and navigation lock; config and crate checks; macOS CI build with entitlement and socket checks; delete the Pages deploy workflow | The app opens on your Mac showing today's welcome screen, and every network check passes |
| **B. Encrypted storage** *(done)* | Passphrase setup and unlock screen, lock and auto-lock, atomic save and load, previous-version fallback, single-writer lock, error messages | Storage, interruption and lock tests pass |
| **C. Backup and restore** *(done)* | Make a backup (household passphrase, read-back check), two-step restore with confirmation, pre-restore copy, file panels via Rust | Backup and restore tests pass, including interruption at every step, and a restore rehearsal on your Mac |
| **D. PDF import** *(done)* | pdf.js, parser interface, synthetic layouts, scanned-PDF detection, review screen, diagnostics | Import tests pass |
| **E1. See and sort** *(done)* | Transaction list (search, month/category/account filters, ready to sort), side panel (category, name, note, "looks right", explicit "also for the others"), conservative starting guesses, plain-English categories, home scoreboard, background saving, failed statements can't be added | Tests pass, including WebKit 15.4 |
| **E2. Dashboard** *(done)* | Month at a glance (latest full month, easy month switching), where it went and where it came from, drilldown to the list | Totals traceable; tests pass |
| **Integrated review** *(built; awaiting the household's Mac review)* | App bar, sortable transaction register, inline dashboard expansion, keyword rules, switching a category's type (§9a–§9e) | Tests pass on synthetic data; the household tries it on the Mac |
| **E3. Polish** | Illustrations, friendly details (custom category icons were built early, §9d) | — |
| **F. Go-live** | Checklist in §14 | You import real statements, on your Mac only |

**Getting the app onto your Mac** (no paid signing):
- The repo is public, and GitHub's standard runners are free for public repositories.
- **If the repo is made private** (checked against GitHub's billing documentation, 2026-12-16; nothing here has been changed): the same workflow keeps working, with these limits:
  - Actions time is charged against the account's monthly allowance: $12 of compute on GitHub Free, $18 on GitHub Pro. Each job is rounded up to a whole minute. A macOS runner costs about $0.062 a minute, about ten times Linux.
  - The `macos-app` job takes about 12–16 minutes, so one push costs roughly $0.80–$1.00 (the three Linux jobs add a few cents). That is about 12 pushes a month on Free and about 18 on Pro.
  - Without a payment method, Actions stop when the allowance is used up, until the next month. With one, extra use is billed, and a budget can cap it.
  - Artifact storage is 500 MB on Free and 1 GB on Pro. Each app build is about 4 MB and is kept for 7 days, so this is not a constraint.
  - Downloading the artifact needs a signed-in account with access to the repository.
  - Residual risk 3's mitigation "CI builds from public source" (PROJECT_PRINCIPLES §16) would no longer hold as written.
  - Ways to stay within the allowance, each a workflow or plan decision for the household: run the Mac build only on request or for chosen branches, upgrade the plan, or build on a Mac with `npm run app:build`.
- CI builds one **universal** ad-hoc-signed `.app` (Intel + Apple Silicon, macOS 12 Monterey or later), zipped, and prints its SHA-256.
- **Compatibility checks in CI:** both processor types are present; `LSMinimumSystemVersion` is 12.0, and each half of the binary is compiled for macOS 12.0 or earlier. The smoke test runs the Apple Silicon half natively and the Intel half under Rosetta.
  - *Not verifiable in CI:* a real Intel Mac, or macOS 12 itself. GitHub's runners are newer Apple Silicon Macs, so the first launch on the household Mac is the real Monterey test. The artifact is kept for 7 days and contains only code.
- **Install steps:**
  1. Download the zip.
  2. Check the checksum.
  3. Move the app to Applications.
  4. On first launch, allow it once in **System Settings → Privacy & Security → Open Anyway**.
- **Alternative:** build it on the Mac itself with `npm run app:build`. This needs Xcode Command Line Tools and Rust, but avoids the warning.

## 13. Dependency register

| Package | Runtime? | Touches financial data or keys? | Network | Assurance and notes |
|---|---|---|---|---|
| preact 10.29.8 | Yes | Renders it | None | Zero dependencies |
| tauri 2.12.2, tauri-build 2.7.2 (Phase A) | Yes | Will carry IPC (no commands yet) | No network plugins. Its `reqwest` dependency is compiled only for iOS/Android, never for macOS (checked) | Exact versions pinned; `default-features = false` with only `wry` and `compression` |
| tauri-plugin-dialog 2.8.2 (Phase C) | Yes | Returns the chosen file path to Rust only | None. Its macOS tree adds `rfd` (native panels) and `tauri-plugin-fs` as a library (never registered); no networking crates (checked) | Official Tauri plugin; `gtk3` feature only affects Linux development builds |
| age 0.12.1 (Phase B) | Yes | Encrypts and decrypts everything | None. Its macOS dependency tree (about 90 crates, including unused post-quantum and translation crates) contains no networking crates (checked) | Format spec plus Go reference implementation; its cipher crate is NCC-audited; **no audit found for the crate itself**. No optional features. |
| @tauri-apps/api 2.12.2 (Phase B) | Yes | Carries the passphrase and ledger to and from Rust | None (zero dependencies; only `invoke` and `isTauri` are used) | Official Tauri JavaScript API, pinned to match the Rust crate |
| pdfjs-dist 6.4.299 (Phase D), legacy build | Yes | Reads statements | None used: PDFs are passed as bytes; no font, stream or WebAssembly fetching; blocked by the CSP anyway | Mozilla's PDF library, zero required dependencies (its optional `@napi-rs/canvas` is Node-only and never shipped). The built files contain URL-like strings (licenses, XML namespaces, core-js URL self-tests); each was reviewed and is allow-listed exactly in `check-build-output.mjs`. |
| pdf-lib 1.17.1 (Phase D) | Dev only | Synthetic fixtures only | Not shipped | Generates the synthetic statement PDFs |
| vite, vitest, typescript, @playwright/test, @types/node, @tauri-apps/cli | Dev only | Synthetic data only | Not shipped | — |

## 14. Household go-live checklist (before real statements)

- [ ] Phases A–E are complete, and `npm run verify` plus the Rust and macOS checks pass on the build you install.
- [ ] The built app's entitlements are exactly App Sandbox + `network.client`, and the macOS CI network checks passed on the build you install.
- [ ] Optional: the app works fully with Wi-Fi turned off.
- [ ] The household passphrase is chosen and stored safely (for example written down at home, or in a password manager).
- [ ] A backup was made, opened with `age -d`, and restored in a test, confirming recovery works.
- [ ] The checksum of the installed build matches the CI output.
- [ ] GitHub 2FA is on.

# Project Principles — Household Finance Tracker

**Status:** Canonical, living source of truth for product, privacy, security, and financial-correctness requirements.
**Supersedes:** `docs/reference/household-finance-product-and-security-principles.md`, kept for history only. Do not edit it or develop against it.
**Last reviewed:** 2026-12-17 (v2.21: one app bar, a sortable transaction register, inline dashboard detail, keyword rules and switching a category's type; integrates v2.19 and v2.20)

## How to use this document

- Read the relevant sections **before** implementing anything that touches privacy, storage, security, imports, backups, or financial calculations.
- When requirements change, change them **here** and record the change in the [change log](#change-log). There is exactly one principles document.
- **Precedence:**
  1. §1 privacy overrides everything.
  2. Financial correctness (§10–§12).
  3. Dependability (§8).
  4. Approachability (§5).
  5. Feature count comes last.
- "Must" and "never" are non-negotiable. Weakening one requires the household user's explicit approval, recorded in the change log.
- If a requirement cannot be met or verified, stop and say so. Do not ship a weaker version that looks like it meets the requirement.

---

## 1. Rule number one: financial data is accessible only to the household user

> **Financial data must be accessible only to the household user.** Never expose financial statements, transactions, account information, or derived financial data (balances, categories, summaries, merchant history) to other users or unauthorized parties.
>
> **If we cannot implement a reasonable, defensible security architecture, do not ship the application.**

This applies to everything the project produces: the running app, its data files, backups, the source repository, CI, logs, test fixtures, screenshots, and conversations with AI coding tools. Each installation holds only its own household's data. Nothing is shared between installations.

## 2. Honesty about security

- Our job is to **minimize** risk and **document what remains**. No application can promise zero risk, and we never claim one.
- **Only make verified claims.** A claim must be true of the implementation **and verified**, for example by a test, an inspected configuration, or a firewall log.
  - Acceptable: "This app contains no networking code, its window cannot send requests or leave the app, and statements are read on this Mac."
  - Not acceptable: "macOS blocks this app from the internet". It does not: see §3.1.
  - Not acceptable: "bank-level security", "100% secure", "unhackable".
- **A passing test is not a security audit.** That includes test vectors and interoperability tests. Say which assurance a component actually has.
- Never call data or a backup encrypted unless encryption is implemented, applied to that file, and tested, including wrong-passphrase and tamper tests.
- Residual risks are listed in [§16](#16-residual-risks) and must be kept current.

## 3. Privacy and security requirements

### 3.1 Architecture boundary

- **A standalone macOS desktop app** (Tauri). Statements are read, and all records, calculations and results are produced and stored, **on the household's Mac**.
- **No network requests during normal use.**
  - No bank connections, no aggregators.
  - No accounts or logins.
  - No cloud storage or sync.
  - No backend.
  - No external APIs, including AI APIs and external OCR.
  - No analytics, telemetry, crash or error reporting.
  - No remote fonts, scripts, or update checks.
- Adding any network capability requires the household user's explicit approval, recorded in the change log. This includes auto-updates.
- **Least privilege.** The app has only the permissions it needs:
  - the macOS App Sandbox, with **outgoing network connections permitted** (`network.client`) because Apple's WebKit will not display the app's own pages in a sandboxed app without it. No incoming connections (`network.server`), and no hardware or personal-data access;
  - access only to the app's own data folder, plus a file the user picks in a save or open panel (backups);
  - a minimal Tauri capability list.

  See `docs/ARCHITECTURE.md` §4.
- **No OS-level network block.** macOS **permits** this app to make outgoing connections. The app is designed and checked not to use that permission; it is not prevented from doing so by the operating system. Never describe it as OS-enforced network blocking.
- **Enforced in the app and verified, not just intended.** The no-network rule rests on these layers:
  - no networking code: no network crates, Tauri plugins or app commands;
  - a Content-Security-Policy in the app window that forbids all requests;
  - navigation refused for anything outside the app's bundled pages.

  Each layer is checked automatically, including inside the packaged app on macOS. The running app is also checked for open network connections (`docs/ARCHITECTURE.md` §11). These checks reduce the risk; they cannot prove that no build could ever connect (§16).
- Bank login credentials are never requested or stored.

### 3.2 Data handling inside the app

- **Never** put financial data in:
  - error messages,
  - console output,
  - log files,
  - window titles,
  - file names chosen by the app,
  - URLs,
  - crash reports.

  The app has no logging or reporting pipeline. Errors are shown on screen as plain-language messages that contain no data.
- Only the **last four digits** of an account number may be stored, and only to match statements to accounts.
- Original PDFs are **not** stored. Only a SHA-256 fingerprint is kept, to detect repeat imports.
- Decrypted data exists only in the app's memory while it is unlocked.

### 3.3 Dependencies and supply chain

- Minimize dependencies. Nothing is loaded from the internet at runtime: everything ships inside the app.
- Every dependency that can read statements, transactions or keys (PDF parser, encryption library) is reviewed and recorded in `docs/ARCHITECTURE.md` §13. The record covers its purpose, version, and assurance level.
- Pin exact versions. Use `package-lock.json` and `npm ci` with install scripts disabled, and commit `Cargo.lock`. Pin GitHub Actions to commit SHAs.
- Checking Rust crates against the RustSec advisory database in CI is intended but **not done today**: the household deferred it on 2026-12-16 (`docs/ARCHITECTURE.md` §11). Until it is added, never claim that dependencies are checked for known advisories.
- Prefer mature releases for anything that touches data.

### 3.4 Source control, CI, and AI tooling

- **Never** put any of the following into GitHub, source control, Git history, CI logs, test fixtures, screenshots, build artifacts, or uploaded artifacts:
  - statements (including redacted ones),
  - transactions,
  - merchant histories,
  - account numbers,
  - data files or backups,
  - passphrases or other secrets,
  - any private household information.
- Only **synthetic** fixtures generated by scripts in this repository may be used for development, tests, and CI.
- **Real statements are opened only in the finished app on the household's Mac.**
  - AI coding assistants (including Claude Code) must never request, upload, inspect, or receive real statements, transactions, data files, or backups.
  - The app must never depend on sending documents to any external service.
- Parser accuracy against real formats is checked locally by the household user, with in-app diagnostics that show only masked structure (`docs/ARCHITECTURE.md` §10).
- CI uploads only the built app (code, no data). It never uploads screenshots, videos, or traces.
- **Git history is permanent.** Deleting a file later does not remove it from history, forks, or clones. The hygiene check scans every path ever added. If private data were ever committed, treat it as exposed.

## 4. Product goal and scope

A household **spending and income tracker** for a married couple with separate accounts and fully joint finances. **Current focus: this household, on one Mac.** The app supports **macOS 12 Monterey or later, on Intel and Apple Silicon Macs** (one universal app), because the household's Mac is a 2017 Intel MacBook Air on Monterey.

- **Not now:**
  - Windows or Linux builds,
  - public distribution or a download website,
  - paid code signing,
  - auto-updates,
  - multi-user accounts,
  - sync.
- Keep the code adaptable: account names, owners and categories are **settings**, never hardcoded personal details.
- **Not in scope:**
  - investments,
  - bill payment,
  - bank linking,
  - debt-payoff planning,
  - mandatory budgets.

  Monthly budgets may be considered later. They must never be required.
- **PDF statements only** in the first version.
- Avoid overengineering. The goal is a simple, dependable local program.

## 5. User experience and visual direction

- Optimize for clarity, confidence, and approachability over feature count.
- **Tone:** warm, friendly, patient, and lightly playful, inspired by the welcoming, cartoonish feel of early-1990s *Backyard Baseball*.
  - Do not copy the game.
  - Never make it childish, patronizing, cluttered, or gimmicky.
  - Never sacrifice clarity or accuracy for decoration.
- It should feel like a friendly place to explore our finances, not accounting software.
- **Avoid:**
  - overwhelming dashboards and walls of figures,
  - excessive decimals,
  - unnecessary tabs,
  - widget builders,
  - dense or numerous charts,
  - accounting jargon,
  - complicated setup.
- **First screen after unlocking:**
  - a clear area for adding statement PDFs,
  - a small preview of the dashboard built from fictional data, clearly labelled as illustrative,
  - minimal text.

  No marketing pages, product tour, or lengthy onboarding.
- Once there are transactions, home is the **month dashboard** (§13).
- **Navigation, once there are transactions:** one app bar on every view, with the house and "Our Household Money"; three tabs, *Home* · *Transactions* · *Categories*; the save status; and *＋ Add statements*, *Backups* and *🔒 Lock*. The number ready to sort is a badge on the Transactions tab. Category rules live under Categories → Rules. Backups is its own small view. The dashboard month is kept while other tabs are open. The landing, unlock, setup, import and restore screens have no app bar.
- **Transactions** is a register: a table of Date, Description (the name, with the statement's original text in grey), Account, Category and Amount, sortable by any column, newest first by default. Search, Month, Category, Account and Type filters, a "Ready to sort" toggle and Clear filters. It shows how many transactions match, never a sum of the rows shown; a dashboard drilldown keeps its own total line (§13).
- After confirming an import, go **directly to the updated dashboard**.
- Use progressive disclosure: a simple overview first, with deeper detail through simple drilldowns.
- **Always make these obvious:**
  - what has been imported,
  - what needs review,
  - whether an import or save succeeded,
  - when data was last backed up.
- Backup reminders should be useful but unobtrusive.
- Summary figures are rounded to whole dollars. Exact cents appear in transaction lists and review screens.

## 6. Setup and ongoing imports

- **Initial setup:** about six months of historical statements. For this household that means five accounts (Julia's checking, Julia's credit card, Jeff's checking, Jeff's savings, Jeff's credit card), or about 30 PDFs. These are user-entered settings, not hardcoded values.
- **Ongoing:** add the previous month's statements. Several months can be added at once if some were missed.
- **Every import must:**
  - preserve existing history, user corrections, and rules,
  - detect overlapping statement periods,
  - never create duplicate transactions.

## 7. Statement import and PDF parsing

- PDFs are parsed **inside the app only**. They are never sent anywhere for extraction or OCR.
- Detect text-based PDFs. Identify scanned or image-only PDFs and explain clearly that they are not supported yet. Never guess or claim success.
- Use **modular parsers** per statement layout, behind a common interface. Never hardcode one bank's format throughout the app.
- **Extract, where available:**
  - transaction and posted dates,
  - descriptions,
  - amounts,
  - transaction types,
  - last four digits of the account,
  - statement period,
  - balances or summary totals.
- **Preserve the original description** exactly as printed, alongside the normalized merchant name.
- Validate counts, totals and balances when the statement provides them, and show the result.
- Flag uncertain extraction, unsupported layouts, unreadable PDFs, and missing data.
- **Never silently omit transactions or invent data.** Ambiguous or missing values are flagged, not guessed.
- **Always show a review screen before saving.** Importing is separate from confirming and saving. A failed or cancelled import must not change saved data. Confirmation is saved atomically.
- Detect duplicates, overlapping periods, and the same PDF imported again.
- Keep imports reversible where practical.

## 8. Storage, saving, backup, and recovery

- **Encrypted at rest.** The household's data is stored on the Mac in the app's data folder, encrypted with a key protected by the **household passphrase**.
  - The passphrase and any key derived from it are **never** stored. They exist only in memory while the app is unlocked.
  - The app locks on request, after inactivity, and on quit.
- **Save safely.** Every save is atomic: either the new data is fully written or the previous data remains intact. The previous good version is kept.
  - Interrupted saves (crash, power loss, full disk) must never corrupt or lose saved data.
  - If saved data cannot be read, the app says so plainly and **never** silently starts over with empty data.
  - Only one copy of the app may write the data at a time.
- **Detect and handle errors.** Every failure is shown in plain language with a safe next step, and no data is lost.
- **Backups must:**
  - be **encrypted before they leave the app**, with the household passphrase (decided 2026-10-29: restoring requires the household passphrase that was in use when the backup was made);
  - be saved where the user chooses;
  - include the complete dataset:
    - accounts,
    - settings,
    - categories,
    - rules,
    - corrections,
    - splits,
    - notes,
    - schema version.

  The app has no code path that writes an unencrypted export.
- **Backups are straightforward to make and restore.**
  - Restoring validates the backup before replacing anything (integrity, format, schema version, internal consistency).
  - It shows what the backup contains, and requires confirmation.
  - It keeps an encrypted copy of the data it replaces.
  - It completes fully or leaves current data untouched.
- **Recovery limits are stated plainly.** A forgotten passphrase makes that data or backup permanently unreadable, with no reset and no back door. Backups are the protection against losing the Mac, the data folder, or the passphrase.
- Moving to a new Mac means installing the app and restoring a backup. This path is tested.
- No automatic sync.

## 9. Household and account model

- One household with multiple accounts. Reports treat all accounts as one joint household.
- Every transaction keeps its account identity, so transfers and duplicates can be identified.
- Account kinds: checking, savings, and credit card. Names and owners are settings.

## 10. Financial definitions

These are the contract for every calculation. Each is covered by automated tests (§15).

1. **Spending is based on purchases and charges**, not on money moving between accounts.
2. **Credit-card purchases count as spending when charged.**
3. **Credit-card payments are not spending.** This covers the payment from checking and the matching credit on the card.
4. **Transfers between our own accounts** are neither income nor expenses.
5. **Moving money into savings** is not spending.
6. **Employment income from both spouses** is one category, shown as *Paychecks*.
7. **Family gifts** are tracked separately from employment income.
8. **Refunds** reduce their original expense category when the original purchase can be identified. Otherwise they are flagged for review. They never automatically inflate ordinary income.
9. **Cash withdrawals** may be classified as *Cash* (untracked cash spending) without explanation. The user can optionally annotate a withdrawal, reclassify it, or split it across categories.
10. **Actual net cash flow = recognized income − recognized expenses**, excluding transfers and card payments.
11. **Net cash flow is not the change in a checking balance,** and the UI never conflates the two.
12. Transfers stay visible as their own type but are excluded from income and expense totals.
13. **Never double-count** transactions from overlapping statements or from both sides of a transfer.
14. **Money is exact:** integer cents, with rounding only for display.

## 11. Categorization

- **One flat, plain-English list** (chosen by the household, 2026-10-31):
  - *Spending:* Home, Bills & Utilities, Groceries, Eating Out, Transportation, Shopping, Health, Personal Care, Entertainment, Travel, Pets, Gifts & Giving, Fees, Cash, Other.
  - *Money in:* Paychecks, Gifts, Refunds, Interest, Other Income.
  - *Uncategorized* (spending and money in) for anything the app can't classify with confidence: it is "ready to sort".
  - *Moved between your accounts* (between our accounts, credit card payments) stays separate and is excluded from spending and income.
- **Category ids never change.** Renaming changes display names only, so transactions, rules and backups keep working. The former subcategories are hidden from pickers, not removed: their ids stay valid and anything in them keeps counting. Personal Care is offered by default (v2.18); a household that had it hidden as earlier versions set it up sees it again, unless it hid it itself. **Childcare & School, Kids & Family, Insurance and Taxes are no longer built in** (v2.17, by the household's choice: they add their own if needed). Nothing guessed into them. On upgrade, one that nothing refers to is removed; one with any transaction, split or rule (deleted rules included) is kept with its id, name, visibility and an icon, as the household's own category, so no transaction moves, no total changes and every rule keeps sorting into it. They are never added back. Subcategories count under their parent (Rent & Mortgage under Home, Utilities under Bills & Utilities).
- **The household's own categories** (the *Categories* tab):
  - **Adding** works on the Categories screen and, in a small dialog, from "+ New category" in the transaction panel's Spending and Money in sections and in the category picker when editing a rule. In the panel, the dialog keeps the transaction open and, once the category exists, chooses it for that transaction exactly as clicking its button would (with "also" as ticked). In the rule editor, it becomes the rule's choice in the form, with the usual explanation; saving the rule is still a separate step. A problem keeps the dialog open with what was typed. Both places use the same `addCategory`. Needs a name and a type, Spending or Money in, are both required. Names are unique within a type (ignoring capitals and extra spaces, hidden categories included). New kinds of "moved between your accounts" can't be added. A new category starts empty: nothing already sorted moves into it.
  - **Renaming** any category except the protected ones changes its display name only. Everything refers to categories by id, so the new name shows everywhere at once.
  - **Hiding** takes a category out of the pickers only. Whatever is in it stays there and keeps counting in every total, it stays findable in the list's category filter, and it can be shown again (built-in ones too). Rules into a hidden category keep working, because that is an explicit choice; built-in first guesses never sort into a hidden category, so those transactions wait to be sorted.
  - **Deleting** is only possible for one of the household's own categories that nothing has ever used: no transaction, split or rule, deleted rules included. Anything with history can only be hidden. Built-in categories are never deleted.
  - **Protected:** Uncategorized (both), Between your accounts and Credit card payment can't be renamed, hidden, given an icon or deleted, and neither can the subcategories that count under a parent.
  - **Kinds stay apart.** A category's type decides how it counts (§10): purchases and refunds in a Spending category, income in a Money in category, moves between accounts never counted. Nothing about this changes when a category is renamed or hidden.
  - **Switching type** between Spending and Money in is offered only for the household's own categories. Built-in categories keep their type: the refresh on opening restores it, and some built-in ids carry special meaning. Before switching, one inline preview, computed with `summarize()` on the data before and after, shows how many transactions are affected, the first and last month, money in and spending before → after, each month that changes, and which rules keep sorting into it and which are turned off; then the person confirms.
    - Came in and Went out each move by the same amount, so **Left over is unchanged** (a −$20 purchase in a Money in category counts as −$20 money in).
    - Each affected transaction's stored kind is worked out again (moves between accounts and split transactions keep theirs); its category, source, rule, note and dates are unchanged. Subcategories switch with their parent.
    - Rules whose direction contradicts the new type are turned off exactly as deleting does (`deletedAt`), so they stop sorting future imports and what they sorted stays traceable. No schema change.
  - A built-in category the household renamed or hid keeps that choice through app updates (`setByHousehold`); other built-in names still follow the app.
  - **Icons** come from a small built-in list of emoji (`src/domain/icons.ts`). There are no images, uploads or downloads. An icon is optional: without one, a category shows its usual look (a tag for new spending categories, a money bag for new money-in ones). The same icon shows in the list, the side panel, the dashboard, Categories and Rules.
- **No simplistic rules.** A company deposit is not automatically employment income, and a person's name is not automatically a family gift.
- **Evidence** comes from:
  - description,
  - direction,
  - amount,
  - recurrence,
  - dates,
  - account,
  - statement context,
  - prior corrections.

  Every automatic classification carries a confidence score and plain-language reasons, and uncertain ones are flagged.
- **Built-in starting guesses are conservative.** A purchase gets a category from its name only when a word on its own says what it is (e.g. "PHARMACY", "GROCERY", "NETFLIX"). Shops that sell many kinds of things are left Uncategorized and ready to sort rather than confidently wrong.
- **Corrections are never silently overwritten** by later imports or guesses. Choosing a category changes **only that transaction**. Applying it to the other transactions with the same name, and to future imports, is always an **explicit choice** (unticked by default, with the exact count shown); it never changes anything the person set by hand. Names can be changed; the statement's original description is always kept and shown. Splitting and merging come later, only if needed.
- **Category rules** are listed, explained and managed under Categories → *Rules*. There are two kinds:
  - an **exact name** rule, saved by the "also" choice above;
  - a **keyword** rule, "Statement says “…”", created on the Rules pane. It matches its words anywhere in the statement's original description, ignoring capitals and repeated spaces, respects its direction (money going out, coming in, or either), and sorts only into Spending or Money in categories.
- **Which rule wins** comes from one function, used both at import and in previews: an exact name rule beats any keyword rule; otherwise the longest matching keyword wins. Keywords of equal length pointing to different categories **disagree**: neither applies, and the transaction waits, ready to sort, with a reason naming the rules. Equal-length keywords pointing to the same category are one answer, credited to the oldest rule. Transfer and card-payment matching still outranks every rule. "These rules disagree" is listed on the Rules pane, and the form warns about a tie before saving.
- Three rule operations are always separate, for both kinds:
  1. **Editing** a rule (the name or keyword it matches, or its category) changes only what it does to **future** imports. Saving a new keyword rule changes no past transaction.
  2. **Deleting** a rule stops it sorting future imports. It changes no transaction; the rule is kept, marked deleted, so what it sorted stays traceable.
  3. **Correcting past transactions** is its own explicit step: the person picks transactions, sees a preview of every change, and confirms. Two corrections exist: move them to the rule's current category, or send them back to Uncategorized to be sorted.
  - For a keyword rule, **"Sort past matches"** is optional: one preview, one confirmation. It never changes transactions the person set or confirmed (`source: 'user'`), moves between accounts, split transactions, ones a higher-priority rule outranks, or ones where rules disagree. Each change is recorded as `source: 'rule'` with the rule's `ruleId`, confidence 0.9 and the reason "Your rule: statement says “…”".
  - Keyword rules need no schema change: version 4 data opens unchanged, and an older build's import applies only exact name rules, so it ignores keyword rules.
- **Rule attribution is recorded, never reconstructed.** A transaction counts as sorted by a rule only if its current category came from that rule (`classification.source` is "rule" with that `ruleId`, recorded since rules were introduced). Anything the person chose or confirmed themselves is never changed by a rule action, and nothing is attributed to a rule from its name alone. A transaction saying a rule sorted it without naming an existing rule is counted and shown as unknown, and never changed by rule actions.
- **Catch-all categories:** Other and Uncategorized remain available. A large share landing there is surfaced as a quality problem to fix.
- Categorization is tuned against real examples **inside the app on the Mac**, never by sending data to an AI service.

## 12. Import quality and auditability

- Every dashboard total is traceable to its transactions.
- Original descriptions are preserved alongside normalized merchants.
- Statement validation results stay stored and visible.
- **Import stopping point.** A statement is eligible to import when its rows were extracted and its balances reconcile, even if a few lines couldn't be read reliably. Those lines are never guessed: they are left out, listed on the review screen, counted on the statement record, and the statement is *partially verified* (shown as "reconciled with lines excluded"), never *verified*. Statements that fail a check are not eligible. Parser support is not expanded further unless a statement fails to reconcile.
- **"Verified" means reconciled.** A statement is *verified* only when its opening balance plus the activity read equals its closing balance, every row was read, and no other check failed. If that comparison can't be made (no printed balances, or a row whose sign is unknown), it is *unverified*, and the app says so. If balances add up but a line couldn't be read, it is *partially verified*, never verified. Any failed check makes it *failed*.
- Two accounts are never reconciled together. A statement whose balance lines belong to more than one account fails.

## 13. Dashboard and reporting

- **Answer these easily:**
  - Where does our money go?
  - Where does it come from?
  - Is income greater than spending?
  - How much did we spend per week, month, year, or custom period?
  - What changed versus the prior period?
  - What are the biggest contributors?
- Incoming money has its own section. Employment income is shown apart from exceptional inflows (gifts, one-time refunds), and all of them still count in net cash flow.
- **Defaults:**
  - a clear summary,
  - simple visualizations,
  - rounded numbers,
  - direct drilldown to transactions.
- Custom ranges and comparisons are available without cluttering the first screen.
- No required budgets.

**The month dashboard (phase 2).** One calendar month at a time, placed by posted date, with totals only from `summarize()` (§10):
- Opens on the latest **complete** month; if none is complete, the latest month with transactions. Previous/next and a jump list; the month bar stays pinned.
- *Came in*, *Went out*, *Left over* in whole dollars. When spending exceeds income: "Spent $X more than came in", in the warm clay colour, never alarm red.
- *Where it went*: categories largest first with dollars and percent. Uncategorized is grey and dashed with "Sort these". *Where it came from*: Paychecks first, then gifts, refunds, interest, other.
- Moves between the household's own accounts are a separate line, never in the totals.
- Clicking a spending or money-in bar expands its lines beneath it, one bar at a time; the bar again, Close or Escape closes it. The lines are what each transaction counted toward that bar (allocations, with the same roll-up of subcategories as `summarize()`), so they add up exactly to it; refunds show negative with a "refund" tag, and split parts say "part of $X". Each line opens that transaction in Transactions with its panel open; "See all in Transactions ›" opens the list of exactly the transactions the bar counts, with a total that matches it. The open bar is kept across tabs and cleared when the month changes.
- *Moves between your accounts* and "Sort these" open Transactions. "N transactions in <month> need a category · Sort them" appears for the shown month only.
- Year view, custom ranges, budgets and forecasts are not built.

**Complete months.** Coverage is decided per account, from **statement date ranges only**, never from transaction activity (a day with no transactions is covered if an imported statement includes it):
1. An account is judged only within its own statement history, from its first statement's start to its last statement's end. Months outside it are unaffected by that account.
2. A partial first or last calendar month of an account's history is not complete.
3. Within the history, the account's statements together must cover every day of the month; any gap makes it incomplete.
4. A month is complete when at least one account's history reaches into it and every such account covers all of it. An incomplete month says so with a small badge by the month; activating it shows each account and its missing days.

**Comparisons** (secondary, under the scoreboard): total spending against the previous month and against the same month last year. Each is shown only when both months are complete **and** were covered by exactly the same set of accounts; otherwise it is left out. Implemented in `src/domain/coverage.ts` and `src/dashboard/month.ts`.

## 14. Engineering expectations

- Work in **small phases with tests** (`docs/ARCHITECTURE.md` §12). Each phase is reviewed before the next begins.
- Keep these independently testable:
  - parsers,
  - normalization,
  - categorization,
  - duplicate detection,
  - calculations,
  - storage,
  - backup,
  - UI.
- **Required tests include:**
  - financial definitions (§10),
  - duplicate and overlapping imports,
  - malformed, unsupported, and scanned PDFs,
  - missing or ambiguous values,
  - review-before-save,
  - encryption round-trip, wrong passphrase, and tampering,
  - lock and unlock,
  - interrupted saves and restores,
  - backup and restore,
  - network isolation of the built app.
- **Before any commit or push,** run `npm run verify` (and, once the desktop shell exists, the Rust tests and config checks). Review the diff for unintended changes and sensitive data. If a check fails or a privacy requirement is unverified, do not describe the work as complete or secure.
- **Real data starts only after** the household go-live checklist in `docs/ARCHITECTURE.md` §14 passes.

## 15. Current enforcement (what is actually verified today)

| Requirement | Mechanism | Verified by |
|---|---|---|
| UI makes no outbound requests | CSP `connect-src 'none'`, `default-src 'none'` | `e2e/network-isolation.spec.ts` (asserts a `connect-src` CSP violation), Chromium |
| UI loads only its own files | No CDN, no web fonts | `e2e/network-isolation.spec.ts`, `scripts/check-build-output.mjs` |
| Built UI has a strict CSP, no source maps, no data files | Build config | `scripts/check-build-output.mjs` |
| No console logging, network APIs, `eval`, small-value storage, or URL writes in app code | Source scan | `tests/privacy/source-guards.test.ts` |
| No statements, backups or exports committed, now or in history | `.gitignore` plus a scan of all paths ever added | `scripts/check-repo-hygiene.mjs` (CI, full history) |
| No screenshots, videos or traces from tests | Playwright config | `playwright.config.ts` |
| Exact money arithmetic | Integer cents | `src/domain/money.test.ts` |
| Financial definitions (§10) | `src/domain/calculations.ts` | `src/domain/calculations.test.ts` |
| Duplicate and overlap detection | `src/domain/dedupe.ts` | `src/domain/dedupe.test.ts` |
| Transfer and card-payment pairing; ambiguity goes to review | `src/domain/transfers.ts` | `src/domain/transfers.test.ts` |
| Refund linking; nothing guessed | `src/domain/refunds.ts` | `src/domain/refunds.test.ts` |
| Complete months and valid comparisons (§13) | `src/domain/coverage.ts`, `src/dashboard/month.ts` | `src/domain/coverage.test.ts`, `src/dashboard/month.test.ts` |

Tests were mutation-checked: a rule was deliberately broken and a test confirmed to fail. This was done for card-payment exclusion, multiset dedupe, and transfer ambiguity.

**Desktop app (Phase A), verified in macOS CI** (`scripts/macos-smoke-test.sh`, `scripts/macos-verify-app.sh`):
- The packaged, sandboxed app loads and renders its welcome screen.
- Inside the real app window, a request to an outside site is blocked, and navigation to an outside site is refused.
- The release build is ad-hoc signed with exactly two entitlements: App Sandbox and `network.client`. It contains no smoke-test code.
- While running, neither the app nor WebKit's helper processes hold network connections.
- The configuration checks (`scripts/check-desktop-config.mjs`) also run on every push.

**Encrypted storage (Phase B), verified by tests:**
- Rust storage tests (`src-tauri/src/vault.rs`, 22 tests):
  - round trip, with the file on disk shown to be age-encrypted and free of plaintext;
  - wrong passphrase refused;
  - tampered body, tampered header, truncated, garbage and empty files reported as damaged, never as empty data;
  - files demanding excessive work refused;
  - "create" never overwrites existing data;
  - a save interrupted at each of its four steps leaves readable data;
  - torn temporary files ignored;
  - write failures leave data intact;
  - fallback to the previous version, without overwriting it afterwards;
  - only one writer at a time.
- These tests were mutation-checked: skipping the previous-version copy, removing the fallback, and writing directly over `ledger.age` each made tests fail.
- TypeScript tests cover ledger validation (newer versions, bad shapes, broken references, split sums, no data in errors), error-code mapping, and the lock-again-on-invalid-data rule.
- Browser tests cover passphrase setup (too short, mismatch), lock, wrong passphrase and unlock, using the memory-only browser stand-in.
- Inside the packaged, sandboxed Mac app (macOS CI, Intel and Apple Silicon):
  - creating or unlocking the household through the real UI;
  - save, refusal while locked, wrong passphrase refused, unlock intact;
  - the data files are in the sandbox container, age-encrypted, with no plaintext marker.

**Backup and restore (Phase C), verified by tests:**
- Rust tests (`src-tauri/src/vault.rs`):
  - backup round trip, with the file encrypted and free of plaintext;
  - wrong passphrase refused;
  - damaged, truncated, foreign, empty, missing and oversized backups refused;
  - a backup from a faster Mac opens, while one demanding absurd work does not;
  - write failure reported;
  - making a backup never changes household data;
  - restore keeps an encrypted copy of what it replaced, even if that data was unreadable;
  - restore onto a new Mac;
  - a restore interrupted at every step leaves old or restored data, never neither.
- The pre-restore copy and the restore's atomicity were mutation-checked.
- TypeScript and browser tests:
  - the backup date is recorded only when a backup succeeds;
  - wrong-passphrase, damaged, newer-version and cancelled restores replace nothing;
  - a locked household can't be overwritten;
  - two-step restore with a clear confirmation, from the app and from the setup screen.
- Inside the packaged, sandboxed Mac app (macOS CI, with a fixed container file standing in for the panels): backup, wrong passphrase refused, commit without opening refused, restore, and restored data reopening intact. The backup and pre-restore files are age-encrypted with no plaintext.

**Seeing and sorting transactions (review phase 1), verified by tests on SYNTHETIC data:**
- Categories (`src/domain/categories.test.ts`): the household's list and order; every earlier id kept; hidden ones still valid; an older household's categories refreshed by id with totals unchanged.
- Starting guesses (`src/import/merchantGuesses.test.ts`): each word list maps as intended; mixed-goods shops and look-alike words (e.g. "VET CLINIC", "CLEARWATER", "MARKETPLACE") stay Uncategorized.
- Category rules (`src/review/rules.test.ts`, `src/import/plan.test.ts`, `e2e/rules.spec.ts`): one-time choices make no rule; "also" saves one; editing changes future imports only; deleting changes no transaction and a deleted rule never sorts again (ticking "also" later makes a new one); past corrections change only the chosen transactions the rule sorted, after a preview, never the person's own; unrecorded attribution is shown and never changed.
- Upgrade from schema version 1 (`src/storage/migration.test.ts`): a synthetic household saved by the previous version (statements, renamed and noted transactions, one-time choices, a rule and what it sorted) opens with only the version number changed, keeps sorting with its rule, and survives the encrypted save, a restart and a backup restore unchanged.
- Corrections (`src/review/edits.test.ts`, `src/import/plan.test.ts`): a category changes only that transaction unless "also" is chosen; "also" changes exactly the counted others (same name and direction, not set by hand) and is remembered for the next import; the person's own choices are never overwritten; a transfer given a spending category starts counting and back again; refunds reduce spending; renaming never edits the statement's text; older households get guesses and tidier names only where nothing was set by hand.
- Browser (`e2e/transactions.spec.ts`, Chromium; WebKit 15.4 and 17.4 in CI): the list, search by name and amount, filters, the panel, the explicit "also" choice, renaming and notes, transfers, and the sorting flow to "All sorted". Statements that fail their checks can't be added.
- Transaction register (`src/ui/transactionOrder.test.ts`, `e2e/transactions.spec.ts`): each column sorts both ways and says which way (`aria-sort`); ties fall back to newest first, then id; the Type filter shows spending, money in or moves between accounts, with the dashboard's total; "Clear filters" appears with any filter and puts everything back; rows open from the keyboard and closing returns to the row; with the panel open the Account column steps aside and nothing scrolls sideways.
- Browser (`e2e/pinned.spec.ts`): the app bar, filters and the table's header row, and the review screen's column headings and Add / Cancel bar, stay in view while scrolling.
- Navigation (`e2e/navigation.spec.ts`): the tabs switch views and mark the open one, and Home keeps its month; the Transactions tab counts what is ready to sort, and Home's "Sort them" line covers only the shown month (absent when it has none); Categories switches between categories and rules and remembers which; Backups opens the backup card with no tab marked; statements can be added from the bar on any tab.
- Keyword rules (`src/review/keywordRules.test.ts`, `src/import/plan.test.ts`, `e2e/keyword-rules.spec.ts`): matching anywhere in the statement text, ignoring capitals and repeated spaces; an exact name beats a keyword and the longest keyword wins; equal-length keywords into different categories conflict, into the same category the oldest gets the credit; deleted rules never match; transfer and card-payment matching still wins over a "PAYMENT" rule; saving changes nothing past; "Sort past matches" changes only the chosen ones after a preview, never the person's own, and respects precedence and disagreements; the form warns about ties and the Rules pane lists rules that disagree; usage, past corrections and search work for keyword rules; keyword rules save and reopen unchanged.
- Switching a category's type (`src/review/categoryKind.test.ts`, `e2e/category-kind.spec.ts`): the preview's counts, months and totals come from `summarize()`; built-in, protected and moves categories, a same-name clash and no change are refused; every affected month moves from one total to the other while Left over stays exact; each transaction keeps its category, source, rule, note and dates; contradicting rules are turned off and new imports follow that; subcategories switch with their parent; the change survives reopening; in the browser, the dashboard changes as previewed, and built-in categories say they keep their type.
- Background saving (`src/ui/saveQueue.test.ts`): changes made during a save are saved together next; a failed save is reported and retried; locking and backups wait for the last save.

**The month dashboard (phase 2), verified by tests on SYNTHETIC data:**
- Coverage (`src/domain/coverage.test.ts`): full months, card cycles that together cover a month, days without transactions, accounts outside their history, partial first and last months, gaps, one account's gap among several, overlapping and duplicate periods, leap years, malformed periods; comparisons need both months complete with the same accounts.
- Dashboard model (`src/dashboard/month.test.ts`): months offered, the default month, per-month totals with subcategories folded, income order, moves kept apart; month-over-month and year-over-year differences, left out when a month is incomplete or the accounts differ. A bar's lines (`categoryLines`): newest first, linked refunds negative, only the split part in the category, subcategories rolled up, never a transfer or card payment, and adding up exactly to every bar of a busy month.
- Browser (`e2e/dashboard.spec.ts`, Chromium; WebKit in CI): the default month, also after adding statements that complete a newer month; navigation, whole-dollar scoreboard, a category drilldown whose rows add up to its total and match the bar, the same month on return, the moved line, "Sort these" opening the next one after each choice, incomplete months naming the missing days, overspending wording, and a comparison shown only when the accounts match.
- Inline expansion (`e2e/dashboard-expand.spec.ts`): a bar opens beneath itself, one at a time, and closes by the bar, Close or Escape; the open bar and the month survive a visit to another tab; a line opens that transaction in Transactions with its panel open; money coming in works the same way.

**Statement import (Phase D), verified by tests on SYNTHETIC PDFs:**
- Reading (`src/import/readStatement.test.ts`), with the real pdf.js legacy build in Node, which lacks `Promise.try` like Safari 17:
  - every row, sign, date and description of the checking, savings and card layouts;
  - two-page tables and continuation lines;
  - New Year date placement;
  - balance validation, including a mismatch;
  - scanned, non-PDF, damaged and no-statement files reported, not guessed;
  - masked diagnostics that contain no values.
- Layouts found on the household's first real statements, as SYNTHETIC copies (`readStatement.test.ts`, `parsers/*.test.ts`):
  - a combined checking + savings PDF read as two accounts, each verified on its own; a mismatch in one never affects the other; an account continued on a later page; a stray row outside every account reported;
  - a checking statement mentioning a debit card is checking, with the account's number, not the card's;
  - every period wording listed in `docs/ARCHITECTURE.md` §9, including closing date + days in cycle; nothing guessed when the dates aren't printed;
  - card headings printing totals and bare "PAYMENTS" headings give payments the right sign; interest-rate tables and year-to-date totals are skipped;
  - undated interest and fee lines added on the closing date, flagged and marked for review;
  - reconciliation fails when a row is unread, printed twice, or a payment is read as a purchase (caught by section totals even when balances happen to agree), and a row with no sign evidence is never counted;
  - a period printed alone on its line with no label ("March 1, 2026 through March 31, 2026", masked `MONTH NUMBER NUMBER through MONTH NUMBER NUMBER`), repeated on each page; disagreeing unlabelled ranges give no period;
  - combined statements with "CHECKING SUMMARY" / "SAVINGS SUMMARY" headings and every heading variant traced, including no printed number; two accounts that can't be split, or an all-accounts balance line, fail;
  - "verified" only when the balances were reconciled: no balances, one balance, or an unknown sign is *unverified*; an unread line is at most *partially verified*;
  - lines that aren't transactions (page footers and headers, balance, interest and fee summaries, zero fee tables, daily balance tables) set aside by specific patterns and listed; daily balances checked against the transactions, failing on any difference; lines that could be transactions stay unread; a transaction taken for a summary fails the balances;
  - direction of money from: a section heading above its column header; combined or decorated column labels; a minus printed apart from its amount; a daily-only running balance when exactly one choice fits (several → unknown, none → failed); a minus-marked Amount column on a bank account (never on a card, never when the column prints no minus).
- In the app's oldest engine (CI): with the built-ins Monterey's WebKit lacks removed from the page and the worker, statements still import (Chromium); every synthetic statement imports in WebKit 15.4, standing in for Monterey's built-in WebKit, and in WebKit 17.4, with pdf.js running in its own worker. `check:build` fails if any shipped script uses syntax Safari 15 lacks.
- When a file can't be read, "Technical details (no statement contents)" names the step that failed, the error type with digits and quoted text removed, structural facts about the file and the engine's features. A test checks it contains none of the synthetic statements' values.
- Planning and adding (`src/import/plan.test.ts`):
  - transfers and card payments paired, and excluded from totals;
  - cash withdrawals, interest, and pay suggested but flagged;
  - a card refund linked to its purchase and reducing it;
  - identical same-day purchases both kept;
  - the same file again adds nothing, including both accounts of a combined PDF;
  - a combined PDF adds two accounts and pairs the transfer between them;
  - the overlapping day of the next month is recognised;
  - two months at once share one account;
  - rows with unknown signs are never added;
  - corrections are never changed;
  - planning leaves data untouched;
  - the existing calculations give the right totals on imported data.

  Mutation-checked: transfer pairing, period-aware dedupe, and column signs.
- Browser tests (Chromium, and WebKit in macOS CI), recording every request, CSP violation and console message while three statements are read, reviewed and added: **no request beyond the app's own files, no violations, no console output**. Also re-import, overlap, scanned and letter files, a balance mismatch that can't be added, rows left out, and cancel.
- Inside the packaged, sandboxed Mac app (macOS CI, Intel and Apple Silicon): a synthetic statement imported through the real UI, then recognised as already added on the next run. The saved data file is encrypted and shows none of the statement's text.

**Not checked in CI today, so no claims may be made about these yet** (deferred by the household, 2026-12-16; `docs/ARCHITECTURE.md` §11):
- Rust dependencies against the RustSec advisory database;
- decrypting the app's data file or backups with the independent `age` tool. The tests confirm the standard age header and no plaintext, decrypting only with the app's own `age` crate.

**Not yet implemented, so no claims may be made about these yet:**
- changing the passphrase,
- reopening the pre-restore copy from within the app,
- the real macOS save and open panels (not clickable in CI; first exercised on the household Mac),
- reading the household's real statement layouts (confirmed only by trying them on the household Mac),
- categorization and the dashboard over real data (both are built and tested on synthetic data; their accuracy on the household's own statements is confirmed only on the household Mac);
- the v2.21 app bar, transaction register, inline dashboard expansion, keyword rules and type switching on the household Mac (tested on synthetic data in Chromium; not yet tried there).

## 16. Residual risks

These remain after mitigation. The app's help text must describe them honestly.

1. **Anyone using the Mac while the app is unlocked** can see the data. Mitigations: auto-lock, macOS login, FileVault.
2. **Malware or keyloggers on the Mac**, or someone with administrator control of it, can capture the passphrase or read memory. The app cannot defend against a compromised computer.
3. **A malicious build of the app** would receive the passphrase when unlocked. This could come from a compromised GitHub account, a malicious dependency, or a tampered download. Mitigations:
   - 2FA on GitHub,
   - pinned, minimal, reviewed dependencies,
   - CI builds from public source,
   - checksums.
   - Without paid signing, macOS cannot verify the publisher.
4. **Weak passphrases** can be guessed offline from a copied data file or backup. A memory-hard key derivation slows this down but cannot rescue a weak passphrase.
5. **A forgotten passphrase** means permanent loss of that data or backup.
6. **Data loss** from a lost or failed Mac or deleted files. Only backups protect against it.
7. **Parser errors.** Validation and review reduce them but do not eliminate them.
8. **Malicious PDFs** could exploit a bug in the PDF parser. The parser runs inside the app's sandbox, and the window's CSP forbids requests.
9. **Outgoing connections are permitted by macOS.** The sandbox must allow them for WebKit to work. A malicious or buggy build, or exploited code inside the app, would therefore not be stopped by the OS from connecting out. The app's own layers and checks (§3.1) are what stand in the way.
10. **The passphrase passes through the app window.** It is typed into the page and handed to Rust as a JavaScript string, which cannot be wiped, so a copy may remain in WebKit's memory until it is reused. Rust's copy is wiped on lock, and locking reloads the page. Neither removes the risk of memory inspection on a compromised Mac (item 2).
11. **Webview and OS components** (Apple WebKit, macOS) are outside our control. They are patched by macOS updates, so keep macOS up to date.
    - The app uses macOS's built-in WebKit, not the Safari app's. On Monterey it is older than the household's Safari (Safari 15 generation), and Monterey no longer receives macOS updates.
    - Mitigations: the window runs only the app's own bundled code under a strict CSP, PDFs are parsed in the sandboxed app, and nothing remote is loaded. A newer macOS, where the Mac supports it, would remove this risk.

## 17. Decisions

| ID | Decision | Status |
|---|---|---|
| D1 | Dedicated web origin | **Retired 2026-10-29.** Not needed: no web hosting of the app. |
| D2 | Passphrase lock for local data, key never stored | **Decided 2026-10-19.** Design in `docs/ARCHITECTURE.md` §5. |
| D3 | Encryption implementation | **Decided 2026-10-29:** `age` passphrase mode (scrypt + ChaCha20-Poly1305) via its Rust crate, for the data file and backups. No custom cryptography. Verified properties and limitations in `docs/ARCHITECTURE.md` §5. Implemented in Phase B. |
| D4 | PDF library | **Decided 2026-10-29:** pdf.js (`pdfjs-dist` 6.4.299, legacy build, compiled down to Monterey's built-in WebKit), bundled and run in a worker inside the app with eval, font loading and streaming off. See `docs/ARCHITECTURE.md` §9 and §13. |
| D5 | Platform and distribution | **Decided 2026-10-29:** Tauri, macOS only, household use. No paid signing, public distribution or auto-updates for now. |
| D6 | Updates | Manual: install a newer build. Any update check needs approval (§3.1). |

## Change log

- **2026-12-17, v2.21.** The integrated build: navigation, the transaction register, inline dashboard detail, keyword rules and switching a category's type. Integrates v2.19 (documentation corrections) and v2.20 (side panel scroll, month arrows). Security requirements and §10 rules are unchanged; totals still come only from `summarize()`; no schema change (still version 4). Tested on synthetic data only; **not yet tried on the household Mac.**
  - One app bar on every view once there are transactions: Home · Transactions · Categories, the save status, Add statements, Backups and Lock, with the ready-to-sort count on the Transactions tab (§5). The dashboard footer is gone; category rules moved to Categories → Rules; Backups is its own small view.
  - Transactions is a sortable table instead of a day-grouped list, with a Type filter replacing the removable view chip, a result count and "Show more" after 300 rows. In the "Moved between accounts" type, the Category filter now applies too.
  - Clicking a dashboard bar expands its lines in place, adding up exactly to the bar; each line opens its transaction (§13).
  - Keyword rules ("Statement says “…”"), with one precedence for import and previews, disagreements left for the person, and an optional, previewed "Sort past matches" (§11).
  - The household's own categories can switch between Spending and Money in after a preview; Left over is unchanged and contradicting rules are turned off (§11). Built-in categories keep their type.

- **2026-12-17, v2.20.** Two small fixes. No requirement, calculation, data or security change; totals still come only from `summarize()`.
  - Fixed: while sorting, each choice opened the next transaction with the side panel's category list scrolled back to the top. The panel now stays in place and keeps its scroll position; picking a transaction from the list still opens it at the top.
  - The dashboard's previous and next month buttons are filled, raised and larger, so they're easier to notice. The dashboard still opens on the latest complete month, also after adding statements (now covered by a test).

- **2026-12-16, v2.19.** Documentation corrected to match the implementation, at the household's request. No requirement, code, workflow or data change.
  - §3.3 and §15: CI does not check Rust crates against RustSec, and does not decrypt app-made files with the independent `age` tool. Both were described as if they ran. The household deferred adding them; until then no claim rests on them.
  - §15: categorization is implemented; only its accuracy on real statements is confirmed on the household Mac.
  - `docs/ARCHITECTURE.md` §2 and §5 no longer say backups can be opened with the independent `age` tool: that is expected from the standard format but untested and unverified.
  - README, `docs/HANDOFF.md` and `docs/ARCHITECTURE.md` updated: current status, default branch `claude/hopeful-mayer-8vdcyy` (no `main`), schema version 4, and what a private repository would mean for CI.

- **2026-12-16, v2.18.** Personal Care is offered by default rather than hidden (no schema change: the refresh on opening shows it unless the household hid it itself). "+ New category" also in the rule editor's category picker. The four retired categories are handled exactly as in v2.17.

- **2026-12-16, v2.17.** Category and dashboard polish. Security requirements and §10 rules are unchanged; totals still come only from `summarize()`.
  - Childcare & School, Kids & Family, Insurance and Taxes are no longer built in (§11). Data schema version 4: on upgrade, an unused one is removed and a used one becomes the household's own category, keeping every transaction, total and rule. An older app refuses version 4 data instead of adding them back.
  - "+ New category" in the transaction panel opens a dialog that adds the category and chooses it for that transaction.
  - Category rules can be searched by the name they match.
  - The dashboard header is one slim row, and "Not a complete month" is a small badge whose details open on request (§13, rule 4 unchanged).
  - Fixed: with a transaction open, the search box (or the panel's own fields) lost focus after one character, because the panel took focus back on every redraw.

- **2026-12-16, v2.16.** The household's own categories and icons. Security requirements and §10 rules are unchanged; totals still come only from `summarize()`.
  - *Categories* screen (from the dashboard footer): add Spending or Money in categories, rename, choose an icon from a small built-in emoji list, hide and show again, and delete only what was never used (§11). Uncategorized and moves between accounts are locked.
  - Data schema version 3: categories gain optional `icon` and `setByHousehold`. Version 2 data opens with only the version number changed. An older app refuses version 3 data ("saved by a newer version") instead of resetting renamed or hidden built-in categories.
  - Hidden categories that still hold transactions stay in the list's category filter, marked "(hidden)". Built-in first guesses no longer sort into a category the household hid.

- **2026-12-16, v2.15.** Managing category rules. Security requirements and §10 rules are unchanged.
  - *Category rules* screen (from the dashboard footer): every saved rule, what it does, the past transactions it sorted; edit, delete, and previewed corrections of past transactions, as three separate operations (§11).
  - Data schema version 2: rules gain optional `updatedAt` and `deletedAt`. Version 1 data opens with only the version number changed; nothing is recategorized and no attribution is invented. An older app refuses version 2 data ("saved by a newer version") instead of bringing deleted rules back.
  - The transaction panel says when "also" will save a rule, and when a category came from a rule.

- **2026-12-15, v2.14.** Phase 2, the month dashboard. Security requirements and §10 rules are unchanged; totals still come only from `summarize()`.
  - Home is the month dashboard once there are transactions (replacing the v2.13 scoreboard card), described in §13, with drilldowns to the list.
  - "Complete months" and the rules for comparisons defined in §13: per-account statement history, statement dates only, same accounts in both months.
  - Pinned headings: the dashboard's month bar; the list's title row, filters and day headings; the review screen's column headings and Add / Cancel bar.

- **2026-10-31, v2.13.** Review phase 1, "See and sort". Security requirements and §10 rules are unchanged.
  - A transaction list with search, month/category/account filters and a "ready to sort" toggle; a side panel to choose a category, rename, or add a note; a home scoreboard ("N transactions, N ready to sort").
  - Plain-English categories by display name only (ids unchanged, unused ones hidden, not removed); §10.6, §10.9 and §11 updated to match.
  - Conservative built-in starting guesses.
  - Applying a category to others is an explicit choice and is remembered for future imports.
  - The option to add a statement that fails its checks was removed: failed statements can't be added.

- **2026-10-30, v2.12.** The household identified the last two unread lines on two card statements as payment information ("See Your Account New Balance: $…", "Minimum Payment Due: $…"). Undated lines naming the new balance, minimum payment or payment due are now set aside as payment information and listed; dated rows and undated interest and fees are unaffected. Nothing else changed.

- **2026-10-30, v2.11.** Practical stopping point for PDF import, at the household's request. Security requirements, §10 rules and reconciliation are unchanged.
  - More non-transaction content recognised and listed: section summaries with item counts, card rewards lines, the minimum-payment warning, explanatory sentences.
  - Genuinely ambiguous lines (e.g. a separate "Checks Paid" list, an undated fee summary) stay excluded.
  - Statements that reconcile with excluded lines are importable as "reconciled with lines excluded" (*partially verified*). The review screen shows a visible warning listing those lines; the stored statement records how many.

- **2026-10-30, v2.10.** Two statements reconciled but had 2 lines each that "couldn't be read". The balances adding up showed they weren't transactions. Reproduced on synthetic layouts. Security requirements, §10 rules and reconciliation are unchanged.
  - Page footers and headers, balance and interest/fee summaries, zero fee tables and daily balance tables are recognised by specific patterns and set aside. Each is listed in the diagnostics; none is silently dropped.
  - Printed daily balances are now a reconciliation check.
  - Fixed: a daily balance line with several days was read as a transaction, and an interest summary could be added as an undated charge.
  - Diagnostics show, for each unread line, the column its amounts fall under, its position relative to the rows and its section.

- **2026-10-30, v2.9.** One statement's rows were still "Can't use". Reproduced on synthetic layouts where the direction is printed but wasn't read. Security requirements, §10 rules and reconciliation are unchanged; nothing is guessed.
  - Section headings printed above their own column headers.
  - Combined and decorated column labels.
  - A minus printed as a separate piece.
  - A running balance printed only on each day's last row, used when exactly one choice fits.
  - A single Amount column that marks money out with a minus (bank accounts only).
  - "Account: 000…1234" numbers.

- **2026-10-30, v2.8.** The household's statements still reported "Statement period not found". Security requirements and §10 financial rules are unchanged.
  - Root cause: the period line is printed alone, with no label word, and the detector required one. Such a line is now accepted, when all of them agree.
  - Root cause, combined statement: reading stopped at the period before any account split, so the split was never reached. Headings that name only the type ("Checking Summary") now start an account section.
  - Two accounts' balances in one section now fail the statement instead of being silently merged.
  - "Verified" now requires a reconciliation that actually passed (§12); otherwise "unverified", with an explanation.
  - Diagnostics report the account sections found even when no period is found.

- **2026-10-30, v2.7.** Fixes from the household's first real statements, investigated through masked diagnostics only. Security requirements and §10 financial rules are unchanged.
  - A PDF holding several accounts gives one independently reconciled statement per account.
  - Debit-card mentions no longer make a bank statement a credit card.
  - More period wordings are recognised, still only from printed dates.
  - Card section headings that print totals, and bare "Payments" headings, are understood. Those totals are now checked against their rows.
  - Undated interest and fee lines are added on the closing date, flagged and marked for review.
  - Richer masked diagnostics: per-account facts, unread lines with reasons and period candidates, still without values.
  - No new way to accept a statement that fails its checks was added.

- **2026-10-30, v2.6.** Statement import fixed for the household Mac. Security requirements are unchanged.
  - Root cause: the app's window uses Monterey's built-in WebKit (older than Safari 16.4), which can't parse pdf.js 6's class static blocks, so the PDF reader never loaded.
  - All shipped scripts, including the pdf.js worker, are now compiled down to Safari 15, enforced by a build check and by CI imports in WebKit 15.4 and 17.4.
  - Two built-ins pdf.js needs and that engine lacks (`Promise.withResolvers`, `ArrayBuffer.prototype.transferToFixedLength`) are polyfilled, in the page and the worker. A browser test removes them in both and imports statements.
  - Unreadable files now show privacy-safe technical details, and one file's failure no longer marks the rest unreadable.
  - §16 item 11 now records that Monterey's built-in WebKit no longer receives macOS updates.

- **2026-10-29, v2.5.** Phase D: PDF statement import and review.
  - pdf.js (legacy build) runs in the app, with masked diagnostics.
  - A general table reader handles the common checking, savings and card layouts.
  - Review screen with duplicate and overlap detection; balance-mismatched statements are held back (since v2.13 they can't be added at all).
  - First-pass classification following §10–§11.
  - PDFs are never stored.
  - Real banks' layouts remain to be confirmed on the household Mac.

- **2026-10-29, v2.4.** Phase C: encrypted backup and restore.
  - Backups use the household passphrase and are checked by reading them back.
  - Two-step restore with explicit confirmation; an encrypted copy of the replaced data is kept.
  - Entitlement `files.user-selected.read-write` added (only files picked in a panel).
  - Tauri dialog plugin added, used only from Rust.

- **2026-10-29, v2.3.** Phase B: encrypted local storage.
  - `age` passphrase mode; atomic saves that keep the previous version; fallback on unreadable files; single-writer lock.
  - Passphrase setup, unlock, Lock button and 15-minute auto-lock.
  - Tauri's `freezePrototype` hardening turned off, because it breaks Preact's re-rendering. It guards against untrusted scripts, which the app never loads; the CSP and navigation lock are unchanged.
  - Residual risk 10 added (passphrase in page memory).

- **2026-10-29, v2.2.** Minimum macOS lowered from 13 to 12 Monterey, and the app is built universal (Intel + Apple Silicon) for the household's 2017 Intel MacBook Air. Security requirements are unchanged.

- **2026-10-29, v2.1.** Phase A finding, decided by the household user.
  - Apple's WebKit does not render in a sandboxed app without the outgoing-network entitlement, so the sandbox now grants `network.client`. macOS therefore permits outgoing connections.
  - The no-network rule is upheld by the app's own layers: no networking code, the window CSP, and the navigation lock. Automated checks run inside the packaged app.
  - Wording changed so it never claims OS-enforced network blocking.
  - No separate firewall is required.

- **2026-10-29, v2.0.** Architecture changed to a standalone Mac app (Tauri), approved by the household user.
  - Removed:
    - browser hosting,
    - GitHub Pages deployment,
    - IndexedDB storage,
    - origin isolation (D1 retired).
  - Added:
    - the no-network-during-normal-use rule,
    - least-privilege requirements (App Sandbox without network entitlements),
    - safe-saving and error-handling requirements,
    - "a test vector is not an audit".
  - D3 re-evaluated for the desktop context.
  - All non-negotiable requirements are kept; browser-specific mechanisms were replaced with desktop equivalents.
- **2026-10-19, v1.1.**
  - D2 decided: the passphrase lock is required and the key is never persisted alongside the data.
  - D1 and D3 directions given.
  - Phase 2 calculations implemented and tested.
- **2026-10-18, v1.0.** Created from `household-finance-product-and-security-principles.md` and the project brief.

---

## Appendix: traceability to the original document

| Original section | Where it lives now |
|---|---|
| 1. Non-negotiable: financial data privacy | §1, §2, §3, §8, §16 |
| 2. Product goal | §4 |
| 3. User experience and visual direction | §5 |
| 4. Initial workflow and data storage | §6, §7, §8 (browser storage replaced by encrypted files on the Mac) |
| 5. Accounts and household model | §9, §3.1, §4 |
| 6. Financial definitions and transaction rules | §10 |
| 7. Categorization principles (incl. AI/real-statement rule) | §11, §3.4 |
| 8. Import quality and auditability | §7, §12 |
| 9. Dashboard and reporting | §13 |
| 10. Engineering and release expectations | §14, §15 |

The original's GitHub Pages items ("GitHub Pages hosts code only", browser storage notes) are superseded by the Mac architecture. Their intent, that no financial data is ever stored on or sent to any server, is kept in §3.1.

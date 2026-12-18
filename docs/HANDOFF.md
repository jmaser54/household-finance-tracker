# Household Money: project handoff

A plain-language summary of everything built so far, the decisions behind it, and where things live. Written so a separate planning conversation (e.g. ChatGPT) can carry the product strategy, while coding continues with Claude Code in this repository.

Last updated: 2026-12-17, for the integrated build on branch `claude/household-integrated-review` (app bar, transaction register, inline dashboard detail, keyword rules, switching a category's type). It awaits the household's review on the Mac and has not been merged. The default branch is `claude/hopeful-mayer-8vdcyy`; there is no `main`.

---

## 1. What it is, in one paragraph

**Household Money** is a private Mac app that helps one couple see where their money comes from and goes. You drop in your bank and credit card **PDF statements**; the app reads them **on the Mac**, checks they add up, and lets you review, categorize and see a simple month dashboard. Nothing leaves the computer: no bank connections, no cloud, no AI services. It is built for a 2017 Intel MacBook Air on macOS Monterey and must stay simple, friendly and jargon-free, with a warm look inspired by early-1990s *Backyard Baseball*, without feeling childish.

## 2. Where things stand

| Phase | What it is | Status |
|---|---|---|
| A. Mac app shell | Sandboxed Mac app (Tauri), runs on Intel and Apple Silicon, macOS 12+ | ✅ Done, used on the household Mac |
| B. Encrypted storage | Passphrase setup, unlock, auto-lock after 15 min, safe saving | ✅ Done |
| C. Backup & restore | Encrypted backup file you save anywhere; two-step restore | ✅ Done |
| D. PDF import | Reads statements locally, checks balances add up, review before adding | ✅ Done; all 4 real statements import |
| E1. See & sort | Transaction list, search, filters, change category/name/note, "ready to sort" pile | ✅ Done, tested on the Mac |
| **E2. Dashboard** | Month at a glance: money in, out, left over, where it went and came from, comparisons | ✅ Built and tested on synthetic data; awaiting your check on the Mac |
| Category rules | See, change and delete "also" rules; review and correct what they sorted | ✅ Built and tested on synthetic data; awaiting your check on the Mac |
| Categories | Your own Spending / Money in categories, icons, rename, hide and show again | ✅ Built and tested on synthetic data; awaiting your check on the Mac |
| Integrated build | One app bar with tabs; a sortable transaction table; dashboard bars that open in place; "Statement says …" keyword rules; switching your own category between Spending and Money in | ✅ Built and tested on synthetic data; **not yet tried on the household Mac**, awaiting your review there |
| E3. Polish | Illustrations, small delights | Later |
| F. Go-live | Import ~6 months, check a second month's duplicates/transfers, backup | Later |

**Parser work is intentionally finished.** The import "stopping point" (see §4) means we only touch PDF parsing again if a statement fails to reconcile.

## 3. The guiding principles (the non-negotiables)

These come from `PROJECT_PRINCIPLES.md`, which is the official source of truth. Any plan must respect them:

1. **Only the household can see the data.** Everything stays on the Mac, encrypted with a passphrase. If something can't be built safely, don't ship it.
2. **No network features of any kind:** no bank linking, cloud sync, analytics, telemetry, error reporting, AI APIs, OCR services, auto-updates. (The Mac's web engine technically needs network permission; the app's own layers block all outside requests anyway.)
3. **Real financial data never goes into GitHub, test files or AI chats.** Development and tests use invented ("synthetic") statements only. Don't paste real statements or transactions into ChatGPT either.
4. **Money is exact:** stored in whole cents, rounded only for display (dashboard shows whole dollars; lists show cents).
5. **Simplicity first:** plain English, minimal navigation, sensible defaults, no accounting jargon, no budgets/forecasts unless explicitly decided later.
6. **Honesty:** never claim something is verified or secure unless it was actually checked.

### Money rules (how totals are calculated, already coded and tested)
- Spending = purchases and charges. Credit card purchases count **when charged**.
- **Credit card payments and transfers between your own accounts are not spending or income.** They're shown as "Moved between your accounts".
- Both spouses' pay is one category, **Paychecks**. Gifts are kept separate.
- **Refunds** reduce the original category's spending when matched to a purchase; otherwise they show under *Refunds* in money in, never as pay.
- **Left over = money in − money out** (not the change in a bank balance). Nothing is ever counted twice.

## 4. Key decisions and why

- **Mac app, not a website** (Tauri): the safest way to keep data local on this specific Mac.
- **Encryption:** the standard `age` format with a passphrase (scrypt). No home-made crypto. Lose the passphrase and the data is gone, by design.
- **PDF reading:** pdf.js, run inside the app. The household Mac's engine is old (WebKit 15-era), so the code is compiled for it and tested against it in CI.
- **"Verified" means reconciled.** A statement is *verified* only if opening balance + transactions = closing balance and every line was read. If balances add up but a few lines couldn't be read, it's *partially verified* ("reconciled with lines excluded"); those lines are shown, never guessed, and the statement can be added. **Statements that don't add up can't be added** (the "add anyway" override was removed).
- **Categories:** one flat, plain-English list chosen by the household:
  - *Spending:* Home, Bills & Utilities, Groceries, Eating Out, Transportation, Shopping, Health, Personal Care, Entertainment, Travel, Pets, Gifts & Giving, Fees, Cash, Other.
  - *Money in:* Paychecks, Gifts, Refunds, Interest, Other Income.
  - Plus *Uncategorized* (= "ready to sort") and *Moved between your accounts*.
  - Childcare & School, Kids & Family, Insurance and Taxes were retired (Dec 2026); any of them you'd used were kept as your own categories, and you can add your own anytime, including from "+ New category" while sorting or editing a rule.
- **Starting guesses are conservative.** The app only auto-categorizes when a word clearly says what it is ("PHARMACY", "GROCERY", "NETFLIX"). Mixed stores (Walmart, Target) stay Uncategorized rather than being confidently wrong.
- **Corrections only change one transaction** unless you tick "Also use my choice for the N other … transactions, and future ones" (unticked by default). Your own choices are never overwritten.
- **Typography:** the Mac's own rounded system font (no extra font files). **Colors:** sky, sun, grass, clay, ink; chunky outlines and offset shadows.

## 5. What the app does today (user's view)

1. **Unlock** with the household passphrase (auto-locks after 15 minutes idle).
2. **One bar at the top** once there are transactions: **Home · Transactions · Categories**, the save status, **＋ Add statements**, **Backups** and **🔒 Lock**. The Transactions tab shows how many are ready to sort.
3. **Home** is the **month dashboard** once anything is imported (see §7): money in, money out, left over, where it went, where it came from, and comparisons. Before the first import it shows an example with made-up numbers and a place to add statements.
4. **Add statements:** pick or drop PDFs → the app reads them → a review screen shows every transaction per account, whether it reconciled, duplicates already added, and lines it left out → **Add**.
5. **Transactions:** a table (date, name with the statement's text in grey, account, category, amount), newest first; click a heading to sort by it. Search by name, statement text, note or amount; filter by month, category, account and type (spending, money in, moved between accounts); "Ready to sort"; "Clear filters". It counts the matches; it doesn't add them up. 300 rows at a time, with "Show more".
6. **Click a transaction:** pick a category from big colored buttons, rename it (the original statement text is always kept), add a note, or "Looks right" for a flagged guess. While sorting, the next one opens automatically.
7. **Categories:** add your own Spending or Money in categories with an emoji icon, rename or hide any category (except the protected ones), and delete only one of your own that was never used. One of your own can be moved between Spending and Money in after a preview; left over doesn't change. Built-in categories keep their type. "+ New category" also works while sorting and in the rule editor.
8. **Rules** (Categories → Rules): every "also" rule and every "Statement says …" keyword rule, what it sorted, edit or delete it (future imports only), and separately correct past transactions after a preview. Rules that disagree are listed.
9. **Backups:** make an encrypted backup file; restore it later with the passphrase.

## 6. Where everything is stored

### The code (GitHub)
- **Repository:** `github.com/jmaser54/household-finance-tracker`.
- **Default branch:** `claude/hopeful-mayer-8vdcyy`. It holds all work so far and is the repository's default; there is no `main`, and the branches are deliberately left as they are. New work is done on its own `claude/…` branch and brought in as a pull request to the default branch, once approved.
- **Visibility:** the repository is public (code and synthetic fixtures only). Making it private is under consideration; see §8.
- **Key documents in the repo:**
  - `PROJECT_PRINCIPLES.md`: **the source of truth** (requirements, money rules, decisions, change log). Currently v2.21; its change log records every requirement change.
  - `docs/ARCHITECTURE.md`: how it's built, the phase plan (§12), and the go-live checklist (§14).
  - `docs/HANDOFF.md`: this file.
  - `CLAUDE.md`: rules Claude Code follows in this repo.
  - `docs/reference/`: the original brief, kept for history only.
- **Main code areas** (for reference, not needed for planning):
  - `src/ui/`: the screens (app bar, home, import review, transactions, categories and rules, backups, unlock).
  - `src/import/`: PDF reading and statement parsing.
  - `src/review/`: categorizing and editing transactions.
  - `src/domain/`: money rules, categories, calculations (totals), duplicate and transfer matching.
  - `src/storage/` and `src-tauri/`: encrypted storage, backups, the Mac app itself.
  - `tests/fixtures/synthetic/`: the **invented** test statements (never real ones).

### Builds (downloading the app)
- Every push runs **GitHub Actions** (CI), defined in `.github/workflows/ci.yml`:
  - **verify** (Linux): type check, the TypeScript unit tests, the repository hygiene scan (no data files anywhere in Git history), synthetic fixture check, desktop configuration check (permissions, plugins, no networking crates), build, build-output privacy scan, and browser tests in Chromium;
  - **WebKit 15.4 and 17.4**: every synthetic statement is imported in engines close to the household Mac's;
  - **macos-app** (only if both WebKit jobs pass): Rust storage tests, browser tests in WebKit, a smoke test of the packaged, sandboxed app on Apple Silicon and Intel (via Rosetta), the release build, and checks of its signature, entitlements and open network connections.
- CI passing is necessary but is **not** the household's approval: each build is approved only after it has been tried on the household Mac.
- The finished Mac app is a downloadable **artifact** on the run's page (Actions tab → latest run → "Household-Money-macOS"), kept **7 days**, with a SHA-256 checksum to verify it. Install: unzip, move to Applications, first launch via System Settings → Privacy & Security → Open Anyway.

### The household's real data (only on the Mac)
- Encrypted file: `~/Library/Containers/io.github.jmaser54.householdmoney/Data/Library/Application Support/io.github.jmaser54.householdmoney/ledger.age` (plus `ledger.previous.age`, the prior save).
- Backups: wherever you chose to save the `.hmbackup` files.
- The PDFs themselves are never stored by the app.

## 7. The dashboard (built)

**What was built**, as decided (details in `PROJECT_PRINCIPLES.md` §13):
- Home is the dashboard once there's data. It opens on the **latest complete month** (else the latest month with transactions), with ‹ › and a jump list, pinned at the top, and a "✓ Complete month" label, or a small "⚠️ Not a complete month" badge you can click for the missing days.
- **Came in · Went out · Left over** in whole dollars; when negative, "Spent $340 more than came in" in clay.
- **Where it went** (largest first, $ and %; Uncategorized grey and dashed with "Sort these") and **Where it came from** (Paychecks first). Clicking a bar opens its transactions right beneath it, adding up exactly to the bar (refunds shown as negative, split parts marked); one bar at a time, closed by the bar again, Close or Escape. Each line opens that transaction in Transactions; "See all in Transactions ›" opens the list with a matching total. The month is kept when you switch tabs.
- "N transactions in <month> need a category · Sort them" appears when the shown month has any.
- **Moved between your accounts** is its own clickable line, never in the totals.
- **Comparisons** (spending only): "You spent $140 less than in February" and "…than last March", shown only when both months are complete *and* had the same accounts.
- Pinned headings in the list and the statement review screen.

**Complete-month rule (as approved):** judged per account, only within that account's own statement history, using statement dates (not transaction activity). A partial first or last month, or any gap, makes a month incomplete; the note names the account and the missing days.

**Not built, on purpose:** year view (deferred), custom ranges, budgets, forecasts.

**Possible next steps for planning:** the E3 polish phase; a year view; F go-live (import ~6 months, check a second month's duplicates and card-payment matching).

## 8. Known limitations and risks (worth knowing when planning)

- **Monterey's built-in web engine no longer gets Apple security updates.** The app limits exposure (no outside content, strict security policy, sandbox), but a newer macOS would remove this risk.
- **Not proven yet with a second month of real statements.** That's the first real test of duplicate detection and matching card payments to checking.
- **The integrated build hasn't been tried on the household Mac yet.** The app bar, transaction table, dashboard expansion, keyword rules and type switching are tested only on synthetic data.
- **Rules** are managed under Categories → Rules. An "also" rule matches a whole name exactly (ignoring capitals); a keyword rule matches words anywhere in the statement's text. An exact name rule beats a keyword rule, and the longer keyword wins; two equally long keywords pointing to different categories cancel out and the transaction waits to be sorted. Saving a rule never changes past transactions unless you choose "Sort past matches" and confirm.
- **Switching a category's type** works only for your own categories, keeps left over unchanged, and turns off rules that would now point the wrong way (kept, marked deleted).
- The data is now schema version 4 (version 4 retired four built-in categories, keeping any you had used as your own; the integrated build adds no schema change). A build from before version 4 of the app will say the data was "saved by a newer version" rather than open it, so don't go back to an older build after opening your data with a newer one.
- **Not built (on purpose):** splitting a transaction, merging names, budgets, forecasts, export, multiple users, Windows.
- **No paid code signing**, so macOS warns on first launch of each new build.
- **The passphrase can't be recovered.** Keep backups and the passphrase safe.
- **Opening a backup with the standalone `age` tool has not been tested.** It should work, because backups use the standard format, but neither CI nor the household has confirmed it yet (go-live checklist, `docs/ARCHITECTURE.md` §14).
- **Two checks are described in the principles but not run by CI today** (deferred by the household on 2026-12-16): checking the Rust crates against the RustSec advisory database, and decrypting app-made files with the independent `age` tool. See `docs/ARCHITECTURE.md` §11.
- **Private repository:** if the repository is made private, CI and the Mac build keep working, but GitHub then charges Actions time against the account's monthly allowance, and the Mac job is the expensive part. See `docs/ARCHITECTURE.md` §12.

## 9. How to work across the two AIs

- **ChatGPT (strategy):** product decisions, priorities, wording, design direction, deciding the answers in §7. Share this file and `PROJECT_PRINCIPLES.md`. Never share real statements, transactions or account details.
- **Claude Code (coding):** implementation, tests, CI, builds, and keeping `PROJECT_PRINCIPLES.md` / `docs/ARCHITECTURE.md` updated.
- **Handing a decision back to Claude Code**, a template:

  > Continue Household Money on branch `claude/hopeful-mayer-8vdcyy`. Read `PROJECT_PRINCIPLES.md` and `docs/HANDOFF.md` first. Next: <the phase or change>. Decisions: <list them>. Use synthetic data only. Show me a short plan before coding.

## 10. Plain-language glossary

- **Statement period:** the dates a statement covers.
- **Reconciled / verified:** opening balance + transactions = closing balance, and every line was read.
- **Partially verified:** balances add up, but a few lines couldn't be read; they're listed, not guessed.
- **Ready to sort:** Uncategorized, or flagged for a quick check.
- **Moved between your accounts:** transfers and card payments, never counted as spending or income.
- **Synthetic data:** invented statements used for building and testing.
- **CI / artifact:** GitHub's automatic test-and-build run / the downloadable Mac app it produces.

# Household Money

A private household spending and income tracker, built as a **standalone Mac app** (Tauri). Bank and credit-card statement PDFs are read on your Mac, and every record, calculation and backup stays there, encrypted with your passphrase. There are no accounts, no cloud services, no bank connections, and no network requests during normal use.

> **Status:** the sandboxed Mac app, encrypted storage with lock and auto-lock, encrypted backup and restore, PDF statement import with balance checks, and the transaction list for reviewing and categorizing transactions are built and have been used on the household Mac. Category rules (exact name and "statement says …" keyword rules), the household's own categories (including switching one between Spending and Money in), the month dashboard with bars that open in place, a sortable transaction table and one app bar with Home · Transactions · Categories tabs are built and tested on synthetic data, and have not yet been tried on the household Mac; the integrated build awaits the household's review there. Not built: changing the passphrase, a year view, custom date ranges, budgets, splitting transactions and export. The go-live checklist in [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md#14-household-go-live-checklist-before-real-statements) (§14) is not yet complete.

- **Source of truth:** [`PROJECT_PRINCIPLES.md`](PROJECT_PRINCIPLES.md). Read it before changing anything that touches data, storage, security or calculations.
- **Architecture and plan:** [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)
- **Plain-language summary** (for planning conversations): [`docs/HANDOFF.md`](docs/HANDOFF.md)
- **Rules for AI coding assistants:** [`CLAUDE.md`](CLAUDE.md)

## Getting the app

The app is built by GitHub Actions on every push (`.github/workflows/ci.yml`). The `Household-Money-macOS` artifact on a successful run's page holds the zipped universal app (Intel and Apple Silicon, macOS 12 Monterey or later) and its SHA-256 checksum. Artifacts are kept for 7 days. Install steps are in [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) §12.

## Development

The repository's default branch is `claude/hopeful-mayer-8vdcyy` (there is no `main`). Requires Node 22+; the Rust tests and the Mac build also need Rust.

```sh
npm ci            # install exact locked versions (install scripts disabled)
npm run dev       # UI dev server (synthetic/illustrative data only)
npm run verify    # typecheck, unit tests, repo hygiene, fixtures, desktop config, Rust tests, build, build scan, browser network tests
npm run app:build # build the Mac app locally (needs Xcode Command Line Tools and Rust)
```

Browser tests need Chromium: `npx playwright install chromium`.

**Never commit real statements, data files, backups, exports or account details.** The `.gitignore` blocks them, and `npm run check:repo` fails CI if any are tracked or have ever appeared in Git history. Only synthetic fixtures under `tests/fixtures/synthetic/` are allowed.

# Cite-Before-Act Vendor Auditor

**No quote, no claim.** Enter a vendor's name and domain. The app gathers public pages about the vendor with Tavily, asks Claude to propose findings for 13 fixed checks, and verifies every proposed quote by exact string match against the page text it captured. The risk score and the verdict are computed by fixed rules in code; the model never sets them.

Rebuilt from `REBUILD-PRD.md` (the spec) and `REBUILD-PRD-ui-source.md` (verbatim UI, rules, prompts and demo fixtures).

**Live app:** https://cite-before-act.vercel.app · **Pitch video (30 s):** https://cite-before-act.vercel.app/pitch.mp4

## Run

Needs Node 24.

```bash
npm install
```

```bash
npm start
```

`npm start` builds the UI and serves everything on http://127.0.0.1:8787. For development, `npm run dev` runs the API on 8787 and Vite on http://localhost:5183.

Without credentials the app runs in **Replay mode**: three recorded demo vendors, with the gate, tiering, scoring and verdict running for real. For live audits copy `.env.example` to `.env` and set `TAVILY_API_KEY` and `ANTHROPIC_API_KEY`.

```bash
npm test
```

```bash
npm run audit -- --demo brightpath
```

```bash
npm run audit -- --name "Acme" --domain acme.com --sensitivity personal --ai
```

CLI flags: `--extra a.com,b.com`, `--json`, `--md`, `--no-save`. It exits non-zero if a report invariant fails.

## Reading a report

- **Executive summary.** A one or two sentence headline, then a ranked list: **Critical issues** (High risks, flags, critical-weight checks with no evidence), **Also flagged** (Medium and Low risks, claims only partly backed by their quote), and a tally of Verified, No signal found and Open checks. The list is derived by code from the gated findings (`server/points.mjs`), so the model cannot leave a risk out. The model writes only the headline and up to three caveats shown as reviewer notes. The Markdown export has the same structure.
- **Run again with other settings.** A live report has a button that reopens the form with the vendor, domains, data level and AI setting filled in. Change them and run: this starts a new audit, and the earlier report stays unchanged in the ledger. Each run is a full live audit.
- **Data level and AI vendor.** These change how much certain checks weigh, not what is searched. Personal data raises P2, P3 and L1 to critical weight; Regulated also raises S2, L2 and H2; AI vendor raises P1.
- **Failed model call.** A run where the model call did not complete says so in the summary: no check was assessed, and the Insufficient evidence verdict says nothing about the vendor.

## Live audit behaviour

Where the build departs from, or adds to, the PRD after testing against real vendors:

- **Map runs without `instructions`.** With them Tavily filtered a site map from 11 URLs to 1 and ran about eight times slower. Code ranks the full list instead.
- **Query strings.** A page seen with and without a query string is captured without it, and a failed capture is retried once without its query string.
- **Duplicate pages.** Identical content under a second URL (a redirect alias) is stored once, and the same path on two of a vendor's own domains counts as one page, so duplicates do not use up the eight page slots.
- **Model retry.** The evaluation call is retried once after a timeout or dropped connection, if at least 40 s remain before the 120 s hard stop. A decline, a cut-off answer, the token cap and the hard stop are not retried.

## Deploying to Vercel

The repo deploys as is: import it at vercel.com, and `vercel.json` builds the UI and routes `/api/*` to one function (`api/index.mjs`).

- **Environment variables:** `TAVILY_API_KEY` and `ANTHROPIC_API_KEY` for live audits, and `CBA_ACCESS_CODE` so that only people with the code can run them. Without the keys the site runs the three recorded demos only.
- **Reports are temporary there.** A Vercel function has no permanent disk, so reports are kept in `/tmp` and disappear when the function instance is recycled. Export a report (Markdown or JSON) to keep it.
- **Progress stream.** An audit is started by one request and streamed by another. If Vercel routes them to different instances the stream is not found; run the audit again.


## Demo vendors

| Demo | Verdict | Score | Coverage | Gate |
|---|---|---|---|---|
| `lumenstack` | Approve (rule 4) | 3 | 12/13 | 9 accepted, 1 repaired |
| `quietharbor` | Insufficient evidence (rule 2) | 37 | 7/13 | 4 accepted |
| `brightpath` | Reject (rule 1) | 52 | 8/13 | 6 accepted, 1 repaired, 2 discarded |

## Layout

```
server/     HTTP API + SSE (index), CLI, pipeline, ruleset (config), gatekeeper, scoring, tiers,
            sections, domain, redirect, geo, reports, export, points (summary list), env, llm/ (claude, replay), providers/ (tavily-mcp, tavily, replay, live)
fixtures/   the three recorded demo vendors
web/        Vite + React UI
test/       rules, pipeline, mcp, capture
data/       saved reports (git-ignored)
```

Decision support based on public sources at a point in time. Not legal advice and not a compliance certification.

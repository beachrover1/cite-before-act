# Cite-Before-Act Vendor Auditor

**No quote, no claim.** Enter a vendor's name and domain. The app gathers public pages about the vendor with Tavily, asks Claude to propose findings for 13 fixed checks, and verifies every proposed quote by exact string match against the page text it captured. The risk score and the verdict are computed by fixed rules in code; the model never sets them.

Rebuilt from `REBUILD-PRD.md` (the spec) and `REBUILD-PRD-ui-source.md` (verbatim UI, rules, prompts and demo fixtures).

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

## Demo vendors

| Demo | Verdict | Score | Coverage | Gate |
|---|---|---|---|---|
| `lumenstack` | Approve (rule 4) | 3 | 12/13 | 9 accepted, 1 repaired |
| `quietharbor` | Insufficient evidence (rule 2) | 37 | 7/13 | 4 accepted |
| `brightpath` | Reject (rule 1) | 52 | 8/13 | 6 accepted, 1 repaired, 2 discarded |

## Layout

```
server/     HTTP API + SSE (index), CLI, pipeline, ruleset (config), gatekeeper, scoring, tiers,
            sections, domain, redirect, geo, reports, export, env, llm/ (claude, replay), providers/ (tavily-mcp, tavily, replay, live)
fixtures/   the three recorded demo vendors
web/        Vite + React UI
test/       rules, pipeline, mcp, capture
data/       saved reports (git-ignored)
```

Decision support based on public sources at a point in time. Not legal advice and not a compliance certification.

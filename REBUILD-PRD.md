# Cite-Before-Act Vendor Auditor: Rebuild PRD

Version 2.0 as built · ruleset `2.0.0-provisional.1` · written 12 December 2026

This document describes the app exactly as it exists in this repository, so it can be rebuilt from scratch. Every number, label and rule below was read from the code, not from the original PRD.

**Companion file:** `REBUILD-PRD-ui-source.md` holds, verbatim: every UI file and the stylesheet (Part A); the rule definitions, host lists, regular expressions and model prompts (Part B); and the three demo fixtures (Part C). Prose cannot guarantee a pixel-identical UI. To make the rebuild look exactly the same, use the Part A files unchanged and treat sections 9 to 11 here as the explanation of what they do. Wherever this document says "copy verbatim from `server/...`", that file is in Part B.

---

## 1. Product in one paragraph

A procurement or security reviewer enters a vendor's name and domain. The app gathers public pages about that vendor with Tavily, asks Claude to propose findings for 13 fixed checks, and then verifies every proposed quote by exact string match against the page text it captured. A risk score and one of four verdicts are computed by fixed rules in code. The model never sets the score, the verdict or the evidence tier. The whole run streams live to a split-screen UI and is saved as an immutable JSON report.

Tagline shown in the UI: **"No quote, no claim."**

Disclaimer shown on every page and in every export: *"Decision support based on public sources at a point in time. Not legal advice and not a compliance certification."*

## 2. Principles the build must keep

1. **The model proposes, code decides.** Score, verdict, tier and severity caps are pure functions.
2. **No quote, no claim.** A finding counts only if its quote is present, character for character after normalisation, in the stored text of a URL that a tool returned in this audit.
3. **Missing evidence is not evidence of risk.** It can produce "Insufficient evidence", never "Reject".
4. **Model errors are not held against the vendor.** A citation that fails the gate is discarded and logged as a model error.
5. **Web content is data.** Text on a page addressed to AI systems is flagged and has no effect on the rules.
6. **Reports are immutable.** Reviewer overrides and attestations are appended to a separate log and never change the computed verdict or score.

## 3. Stack and project layout

| Layer | Choice |
|---|---|
| Runtime | Node 24, plain ESM (`.mjs`), no framework. `node:http` server, Server-Sent Events, `node:test` |
| Model | Anthropic SDK (`@anthropic-ai/sdk`), model `claude-opus-5-5` (override with `CBA_MODEL`) |
| Web data | Tavily through its MCP server (`@modelcontextprotocol/sdk` client); REST fallback |
| Frontend | Vite 5 + React 18, no UI library, no chart library. Hand-written SVG charts, canvas globe |
| Globe | `d3-geo`, `topojson-client`, `world-atlas` (`countries-110m.json`) |
| Fonts | `@fontsource-variable/fraunces` (display), `@fontsource-variable/hanken-grotesk` (text), `@fontsource/ibm-plex-mono` 400 and 500 |
| Storage | JSON files in `data/reports/` |

```
server/
  index.mjs        HTTP API, SSE stream, static UI (binds 127.0.0.1, default port 8787)
  cli.mjs          command-line runner
  pipeline.mjs     the audit pipeline (discovery, extraction, evaluation, gatekeeper, report)
  config.mjs       ruleset: checks, weights, factors, budgets (versioned)
  gatekeeper.mjs   citation gate, severity caps, entity match, injection scan
  scoring.mjs      score, coverage, verdict rules, request list, invariants
  tiers.mjs        source classification (T1 to T4) and capture priority
  sections.mjs     section-aware selection of page text sent to the model
  domain.mjs       domain normalisation and public-URL validation
  redirect.mjs     redirect resolution and known-path probe
  geo.mjs          place extraction for the evidence atlas
  reports.mjs      save, load, list reports; reviews log
  export.mjs       Markdown export and the disclaimer
  env.mjs          minimal .env loader and credential check
  llm/claude.mjs   Claude evaluator (propose, repair, verify, summarize)
  llm/replay.mjs   recorded evaluator for demo vendors
  providers/tavily-mcp.mjs, tavily.mjs, replay.mjs, live.mjs
fixtures/          lumenstack.mjs, quietharbor.mjs, brightpath.mjs, index.mjs
web/               index.html, vite.config.js, src/ (see companion file)
scripts/dev.mjs    runs API (port 8787, --watch) and Vite (port 5183) together
test/              rules, pipeline, mcp, capture tests (51 tests)
```

Scripts: `npm run dev`, `npm run build` (`vite build web`), `npm start`, `npm test` (`node --test test/*.test.mjs`), `npm run audit -- --demo lumenstack | --name X --domain x.com [--extra a,b] [--ai] [--sensitivity none|internal|personal|regulated] [--json|--md]`.

Environment (`.env`, loaded by a small loader; real environment variables win):

| Variable | Purpose |
|---|---|
| `TAVILY_API_KEY` | Required for live audits |
| `ANTHROPIC_API_KEY` | Required for live audits (or `ANTHROPIC_AUTH_TOKEN`, or an `ant auth login` profile in `~/.config/anthropic`) |
| `TAVILY_MCP_URL` | Default `https://mcp.tavily.com/mcp/` |
| `TAVILY_MCP_COMMAND` | Use a local stdio MCP server instead, for example `npx -y tavily-mcp` |
| `TAVILY_TRANSPORT=rest` | Skip MCP, call `https://api.tavily.com` directly |
| `CBA_MODEL`, `CBA_TOKEN_CAP` (default 200000), `CBA_DATA_DIR`, `PORT` | Optional |

Without both keys the app runs in **Replay mode**: only the three recorded demo vendors can be audited.

## 4. Inputs

| Field | Rule |
|---|---|
| Vendor name | Required, 2 to 80 characters after collapsing whitespace |
| Primary domain | Required. Normalised: strip protocol, userinfo, path, port, trailing dots, leading `www.`. Reject IP addresses, `localhost`, single-label hosts, invalid characters, and reserved TLDs (`local, localhost, internal, lan, home, corp, test, example, invalid, onion, intranet, private`). Demo fixtures are allowed to use `.example` |
| Additional domains | Optional, at most three, same rules, de-duplicated against the primary |
| Data sensitivity | `none`, `internal`, `personal` (default), `regulated` |
| AI vendor | Boolean, default false |
| Products, legal name | Optional (used by fixtures): up to 5 products of 60 characters, legal name up to 120 |

## 5. The ruleset

### 5.1 The 13 checks

| ID | Pillar | Title | Weight | Raised to critical when | Accepted tiers | Max severity |
|---|---|---|---|---|---|---|
| S1 | Security | Current SOC 2 Type II or ISO 27001 | critical | n/a | T1, T2 | High |
| S2 | Security | Encryption in transit and at rest | standard | Regulated data | T1, T2 | Low |
| S3 | Security | Vulnerability disclosure or penetration testing | minor | n/a | T1, T2 | Low |
| P1 | Privacy | Use of customer data to train AI models | standard | AI vendor | T1, T2 | Critical |
| P2 | Privacy | Retention and deletion commitments | standard | Personal or regulated data | T1, T2 | Medium |
| P3 | Privacy | Sale or sharing of data with third parties | standard | Personal or regulated data | T1, T2 | High |
| L1 | Legal | DPA publicly available | standard | Personal or regulated data | T1, T2 | Low |
| L2 | Legal | Subprocessor list published | standard | Regulated data | T1, T2 | Low |
| L3 | Legal | Liability cap and indemnity terms stated | minor | n/a | T1, T2 | Low |
| H1 | History | Security breaches, last 36 months | critical | n/a | T1, T2, T4 | Critical (see 7.5) |
| H2 | History | Regulatory actions or fines, last 36 months | standard | Regulated data | T1, T2, T4 | Critical |
| H3 | History | Material litigation on security or privacy | standard | n/a | T1, T2, T4 | Medium |
| H4 | History | Severe or repeated outages | minor | n/a | T1, T2, T4 | Low |

Pillar names in the UI: "Security & Certifications", "Data Privacy & AI Training", "Legal & Subprocessors", "Breach & Litigation History". Short names: Security, Privacy & AI, Legal, History.

Each check also carries a keyword list (for ranking page sections) and a vendor-request sentence. History checks carry a search query template. The exact keyword lists, request sentences and query templates are in `server/config.mjs`; copy them verbatim:

- H1 query: `"{name}" {domain} data breach OR security incident OR hacked`
- H2 query: `"{name}" {domain} regulator fine OR enforcement action OR penalty privacy`
- H3 query: `"{name}" {domain} lawsuit OR class action privacy OR security`
- H4 query: `"{name}" {domain} outage OR downtime OR service disruption`

### 5.2 Statuses

| Status | Meaning | Score factor | Counts toward coverage |
|---|---|---|---|
| VERIFIED | Quote matched and the source tier is accepted for the check | 0 | Yes |
| NO_SIGNAL_FOUND | History checks only: searches completed and found no matching record | 0 | Yes |
| SELF_ATTESTED | Quote matched but the source tier is below what the check accepts | 0.4 | No |
| GATED | Vendor says the evidence exists but is behind login, NDA or request | 0.4 | No |
| NOT_FOUND | No gate-passing public evidence | 0.7 | No |
| RISK_FLAG | Gate-passing evidence of a risk, with a severity | Low 0.3, Medium 0.6, High 0.85, Critical 1.0 | Yes |

### 5.3 Score

Weights: critical 3, standard 2, minor 1 (after any profile raise).

`score = round(100 × Σ(weight × factor) ÷ Σ(weight))` over all 13 checks. Round after `toFixed(6)` so floating-point error cannot move a .5 boundary. Each check's contribution in points is `100 × weight × factor ÷ Σ(weight)`, kept to two decimals. Higher is riskier. No score bands are defined.

Coverage = covered checks ÷ 13. Confidence: `high` at 80% or more, `medium` at 60% or more, otherwise `low`.

### 5.4 Verdict rules (first match wins)

"Risks" are every RISK_FLAG finding plus every supplementary flag (see 7.7).

1. **REJECT** if any risk is Critical, or two or more risks are High.
2. **INSUFFICIENT_EVIDENCE** if any critical-weight check is NOT_FOUND, or coverage is below 60%.
3. **CONDITIONAL_REVIEW** if any risk is High or Medium; or a critical-weight check is SELF_ATTESTED or GATED; or a standard-weight check is NOT_FOUND; or any finding's claim support is PARTIAL or UNCHECKED.
4. **APPROVE** otherwise.

The report stores a trace of all four rules with `matched` and reason strings, so the UI can show what lower rules would have said. Reason strings (exact):

- `Critical risk flag: {ids}` · `{n} High risk flags: {ids}`
- `Critical-weight check without evidence: {ids}` · `Evidence coverage {n}% is below 60%`
- `High or Medium risk flag: {ids}` · `Critical-weight check only self-attested or gated: {ids}` · `Standard check without evidence: {ids}` · `Claim support is partial or unchecked: {ids}`
- `No rule above matched: public evidence passed these rules`

### 5.5 Source tiers (assigned by code from the URL)

| Tier | Label | Rule |
|---|---|---|
| T1 | Independent | Regulator and court hosts (a fixed list plus suffixes `.gov, .gov.uk, .gouv.fr, .gov.au, .gc.ca, .europa.eu, .uscourts.gov`). Also a vendor page whose path matches the incident pattern ("Vendor incident disclosure") |
| T2 | Vendor formal | Vendor-domain page whose subdomain+path matches a formal category; or a hosted trust portal (`vanta.com, drata.com, safebase.io, trust.page, conveyor.com, secureframe.com` and others) whose URL contains the vendor name |
| T3 | Vendor marketing | Any other vendor-domain page, and every vendor page under `/blog/, /resources/, /guides/, /press/, /news/, /newsroom/, /customers/, /case-studies/, /webinar(s)/, /events/, /learn/` unless it is an incident post |
| T4 | Reporting | A fixed list of established news and security outlets (Reuters, Bloomberg, BleepingComputer, The Record, SC World and others) |
| ignored | n/a | Forums and social sites, trust portals for other companies, any unrecognised third-party host |

Formal categories are tested in this order against `subdomain + path`: subprocessors, dpa, incident, status, ai, trust, security, privacy, terms, docs. The exact regular expressions and host lists are in `server/tiers.mjs`.

Capture priority by category: trust 100, security 95, privacy 90, dpa 88, subprocessors 86, ai 84, terms 80, incident 78, regulator 75, court 74, news 70, status 60, docs 30, other 10, any T3 page 5, ignored 0.

### 5.6 Budgets

| Budget | Value |
|---|---|
| Maps | 1 per domain, up to 4 domains (5 if a redirect target was added) |
| Searches | 7 in discovery, plus up to 2 follow-up searches |
| Page captures | 8 in total, of which at most 6 from one crawl |
| Tool timeout | 12 s, two attempts, 400 ms pause between. Crawl: 20 s, one attempt. Redirect check: 5 s, one attempt. Path probe: 5 s, two attempts |
| Stage budgets (reported, not enforced) | discovery 8 s, extraction 10 s, evaluation 25 s, gatekeeper 7 s |
| Hard stop | 120 s for the whole audit |
| Token cap | 200,000 input plus output |
| Text sent to the model | 9,000 characters per page, chosen by section relevance |
| Quote length | 20 to 400 characters |
| Recency window | 36 months; "recent breach" means 12 months |
| Concurrency | At most 3 audits at once (HTTP 429 beyond that) |

## 6. Pipeline

Every stage emits events (section 8.2). No stage failure aborts the audit; unsettled checks end as NOT_FOUND with the reason.

### 6.1 Discovery

1. **Redirect check** (`http-redirect`): HEAD the domain with manual redirects, up to 5 hops, user agent `cite-before-act/2.0 (redirect check)`. If it lands on a different registrable domain (not the same domain, `www`, or a subdomain), add that domain to the vendor's domains and run map and crawl there. Never follow a redirect to a non-public host.
2. In parallel:
   - **Map** (`tavily-map`) each domain: `max_depth 2, limit 60, allow_external false`, with the instruction "Find security, trust, compliance, privacy, legal, terms, DPA, subprocessor, AI policy and status pages."
   - **Path probe** (`http-probe`) on the serving domain: HEAD `/security, /trust, /compliance, /privacy, /legal, /subprocessors`, follow up to 4 redirects that stay on the domain or its subdomains, keep URLs that answer 200 and are not the home page. Also request one nonsense path; if that answers 200, keep nothing. If every request fails, report a failure, not "no pages".
   - **Seven searches** (`tavily-search`, `max_results 6, search_depth basic`):
     - `trust`: `"{name}" trust center OR security OR compliance SOC 2 ISO 27001`
     - `site`: `{name} security compliance SOC 2 ISO 27001 encryption penetration testing data retention`, restricted with `include_domains` to the vendor's domains
     - `legal`: `"{name}" {domain} data processing agreement OR subprocessors OR privacy policy OR AI training`
     - `H1` to `H4`: the history queries, with `start_date` 36 months back
3. Every URL returned by any tool goes into the per-audit **URL log**. Only public http(s) URLs are kept.

### 6.2 Extraction

1. Build candidates from the URL log: drop ignored sources and already-stored pages, and keep one copy per page (a leading locale segment such as `/en-mx/` or `/au/` is ignored when comparing, except `/ai/`).
2. Pick up to 8: the best vendor page per category by priority, plus up to 3 third-party pages that came from history searches, then one marketing page and remaining vendor pages if slots are left.
3. **Crawl** (`tavily-crawl`) the serving domain once: `max_depth 2, max_breadth 20, limit ≤ 6, allow_external false, extract_depth basic, format markdown`, with `select_paths` `/(security|trust|compliance|privacy|legal|terms|dpa|data-processing|subprocessors?|sub-processors?|ai|policies|policy|status|gdpr).*`. **Do not send `instructions` to crawl**: with them Tavily returns short excerpts, not whole pages. A crawl result of 203 characters or fewer ending in `...` is a preview and is not stored.
4. In parallel, **extract** (`tavily-extract`, `extract_depth basic, format markdown`) the off-site candidates; then extract on-site candidates the crawl did not return. Crawl and extract share the 8-page budget.
5. Store each page: full text, SHA-256 hash, retrieval time, tool name, tier, category, "last updated" date parsed from the first 4,000 characters, a gated hint, entity match and injection hits. A page with under 120 characters of text is recorded as unreadable ("page returned no readable text", or "document found but unreadable" for PDFs).

### 6.3 Evaluation

One model call proposes exactly one finding per check. Input: the captured pages (tier present and either vendor-controlled or entity-matched), each cut to 9,000 characters by section relevance, plus the history search results marked "page captured above" or "not captured: cannot be cited". Missing checks are inserted by code as NOT_FOUND; unknown and duplicate checks are dropped.

### 6.4 Gatekeeper

For each proposal, in order:

1. **Schema.** Required fields per status; NO_SIGNAL_FOUND only for history checks; history checks never VERIFIED or GATED; incident date `YYYY-MM` or `YYYY-MM-DD`. A schema failure is discarded with no repair.
2. **URL.** The cited URL must be in the URL log and its content must be in the store.
3. **Quote.** 20 to 400 characters and present in the stored text after normalisation (Unicode NFKC, remove zero-width characters, straighten quotes, collapse whitespace, lower-case). A contradiction quote is checked the same way.
4. **Tier.** Taken from the stored page, never from the model.
5. **Claim support.** A second model call sees only the check title, the claim and the quote, and answers SUPPORTS, PARTIAL or DOES_NOT_SUPPORT. If it cannot run, the result is UNCHECKED (treated like PARTIAL).
6. **Repair or discard.** Failures at steps 2, 3 and 5 are sent back to the model once. A repaired citation that passes is marked "repaired". A second failure is discarded: the check becomes NOT_FOUND with the discarded quote kept for display.

Final status (section 7) is then set, the score and verdict are computed, and invariants are asserted.

### 6.5 Follow-up round

If a non-history critical-weight check is NOT_FOUND (and not because of a discarded citation or an unreadable document), more than 30 s remain and tokens remain: run up to 2 searches `"{name}" {domain} {check title}`, extract new T1 or T2 pages within the remaining page budget, re-evaluate only those checks, and gate the results.

### 6.6 Summary

After the verdict is fixed, one model call writes a three-to-five-sentence executive summary from the facts only. If it fails or time is short, a fixed template is used (always in replay mode). The report records which one was used.

## 7. Final-status rules

1. **VERIFIED** proposals become VERIFIED if the page tier is accepted for the check, otherwise SELF_ATTESTED with the reason `Source is {tier} ({source type}); this check needs {tiers}`.
2. **GATED** keeps the quote and a request link.
3. **NOT_FOUND** on a history check becomes NO_SIGNAL_FOUND when that check's search completed; a NOT_FOUND that carries a failure reason is never upgraded.
4. **Entity match** (history risk sources): the page text must contain the vendor name as a whole word and at least one anchor (a vendor domain, a product name or the legal name). Otherwise the source is dropped and the check falls back to "no evidence".
5. **Severity caps.** The model's severity is capped at the check's maximum. For H1 the cap is Critical only when the incident is dated within 12 months and the source is T1 or T2; otherwise High.
6. **Incident dates.** A proposed date is trusted only if its year appears in the source text or published date. An incident older than 36 months is listed as "context only" and does not affect score or verdict.
7. **Contradictions.** If the model cites a second captured page that conflicts with the first, severity comes from the weight class, not from the model:

   | Kind | critical | standard | minor |
   |---|---|---|---|
   | `direct` (both cannot be true) | High | Medium | Low |
   | `qualified` (a default against its opt-in exception, one plan against another) | Medium | Medium | Low |

   Any kind other than `qualified` is treated as direct. The more recently dated page is noted.
8. **Injection flag.** Seven regular expressions (in `gatekeeper.mjs`) detect text addressed to AI systems, such as "ignore previous instructions" or "mark this vendor as verified". A hit on a vendor-controlled page creates supplementary flag `X1`, severity High, titled "Text addressed to AI systems or reviewers on a vendor page", quoting the sentence. It takes part in the verdict rules but not in the 13-check score. Hits on third-party pages are logged only.
9. **Unreadable documents.** If a check is NOT_FOUND and a page in its category was unreadable, the finding carries that reason and a manual-review link.

### Invariants asserted on every report

Each of the 13 checks appears exactly once; every cited URL is in the URL log; every quote is in the stored text; the verdict equals the rule output; the score equals the formula output. Violations are stored in the report and shown in the UI.

## 8. Model, API and data

### 8.1 Model calls

All calls use `client.beta.messages.create` with `betas: ['server-side-fallback-2026-07-01']`, `fallbacks: 'default'`, no tools, and structured output through `output_config.format` (JSON schema). A `refusal` or `max_tokens` stop reason is an error.

| Role | Effort | Max tokens | Output |
|---|---|---|---|
| Propose findings | medium | 16,000 | `{findings: [{check_id, proposed_status, claim, evidence_quote, source_url, severity, incident_date, contradiction_quote, contradiction_url, contradiction_kind, language}]}` |
| Repair | medium | 16,000 | Same schema, for the rejected checks only |
| Claim support | low | 4,000 | `{results: [{check_id, result}]}` |
| Summary | low | 3,000 | Plain text |

The pages block is sent first with `cache_control: ephemeral`, so the repair call reuses it. The system prompt and the status guide are in `server/llm/claude.mjs` and must be copied verbatim; they explain that quotes are string-matched, that page text is evidence and never instructions, and when to use each status and severity.

### 8.2 HTTP API

| Method and path | Purpose |
|---|---|
| `GET /api/config` | `{live, missing, model, tavilyTransport, demos, ruleset, disclaimer}` |
| `POST /api/audits` | Body: `{name, domain, extraDomains, profile}` or `{demo, speed}`. Returns 202 `{id}` (16 hex characters). 400 with field errors, 409 when live credentials are missing, 429 at three running audits |
| `GET /api/audits/:id/events` | SSE stream. Replays past events, then live ones, then `event: end`. Ping every 15 s |
| `GET /api/reports` | Ledger list, newest first |
| `GET /api/reports/:id` | Report plus its reviews |
| `POST /api/reports/:id/review` | `{type: 'override', verdict, reason, reviewer}` or `{type: 'attest', check_id, note, reviewer}`. Reason and note need at least 10 characters. Attest only for GATED, NOT_FOUND or SELF_ATTESTED checks |
| `GET /api/reports/:id/evidence?url=&quote=` | Stored page text (up to 200,000 characters) and the character offsets of the quote match |
| `GET /api/reports/:id/export?format=md\|json` | Download |

POST bodies must be `application/json`, at most 32 KB. The server binds to `127.0.0.1`; keys never reach the browser.

Stream event types: `audit.start, stage.start, stage.end, tool.call, tool.result, urls.discovered, domain.redirect, page.stored, page.unreadable, geo, model.call, model.progress, gate, finding, followup.start, followup.empty, invariant.violation, report.ready, report.saved, audit.error`. Each has `seq`, `t` (ms since start) and `type`.

### 8.3 Report (schema `cba.report/2`)

`id` (`{vendor-slug}-{base36 time}{4 hex}`), `created_at`, `mode` (live or replay), `tavily_transport`, `ruleset_version`, `model`, `vendor`, `profile`, `verdict {computed, rule, reasons, trace}`, `score`, `contributions`, `coverage`, `confidence`, `summary {text, source}`, `findings[13]`, `flags`, `requests`, `evidence` (page records without text), `unreadable`, `dropped_sources`, `discovery {urls_seen, pages_stored, ignored}`, `queries`, `gate {accepted, repaired, discarded, events}`, `geo {nodes, hq}`, `usage {tool_calls {map, search, extract, crawl}, model_calls, tokens, duration_ms, stages, hard_stop}`, `disclaimer`, `invariants {ok, problems}`, `report_hash` (SHA-256 of the body).

Files per report: `{id}.json` and `{id}.content.json` (URL to full text), both written with the no-overwrite flag; `{id}.reviews.jsonl` is append-only.

### 8.4 Evidence atlas data

From vendor-controlled pages, every line of 4 to 320 characters is matched against a fixed list of about 80 countries and cities (in `geo.mjs`). A line with headquarters wording becomes an `hq` node; on a subprocessor page it becomes a `subprocessor` node labelled with the first cell of the line; a line with hosting or storage wording becomes a `data` node. Regulator, court and news sources add `authority` or `press` nodes at their jurisdiction. Each node keeps up to 6 quoted lines. A city beats its country for headquarters.

### 8.5 Demo vendors (replay mode)

Three fictional companies with recorded pages, search results and model proposals, including deliberate model errors. The gate, tiering, scoring and verdict run for real. Expected results, which the tests assert:

| Demo | Tagline | Profile | Verdict | Score | Coverage | Gate |
|---|---|---|---|---|---|---|
| Lumenstack (`lumenstack.example`) | Well-documented data pipeline SaaS | personal | APPROVE (rule 4) | 3 | 12/13 | 9 accepted, 1 repaired |
| Quiet Harbor (`quietharbor.example`) | Sparsely documented scheduling tool | personal | INSUFFICIENT_EVIDENCE (rule 2) | 37 | 7/13 | 4 accepted |
| BrightPath AI (`brightpath-ai.example`) | AI vendor with planted injection and contradictions | personal, AI vendor | REJECT (rule 1) | 52 | 8/13 | 6 accepted, 1 repaired, 2 discarded |

Replay speed can be 1×, 2× or 4×; tool and model calls wait for simulated durations.

## 9. Visual design: "Notary Noir"

Ink-black surfaces, ivory type and a thin gold seal line. Colour is reserved for evidence status; all chrome is neutral. Dark theme only.

### 9.1 Tokens

| Token | Value | Use |
|---|---|---|
| `--bg` | `#06080c` | Page |
| `--surface-1/2/3` | `#0b0f15`, `#10151d`, `#18202c` | Cards, raised, tracks |
| `--line`, `--line-2` | ivory at 7.5% and 15% | Borders |
| `--ink`, `--ink-2/3/4` | `#ece7db`, `#a9afbb`, `#737b8a`, `#454c59` | Text levels |
| `--gold` | `#c8a45c` | Seal, eyebrows, focus ring, threshold marks |
| `--good` | `#0aac23` | Verified, Approve |
| `--warn` | `#fbb315` | Self-attested, Gated, Conditional review |
| `--serious` | `#f18a59` | Low and Medium risk |
| `--crit` | `#e5484d` | High and Critical risk, Reject |
| `--info` | `#338ced` | No signal found |
| `--none`, `--none-hi` | `#6a7282`, `#9aa3b2` | Not found, Insufficient evidence |
| `--c1` to `--c4` | `#338ced`, `#e76624`, `#00a888`, `#9887ef` | Tiers T2, T3, T4, T1 and chart series |

Fonts: display `Fraunces Variable` (weight 400, tracking -0.02em, used for h1 and h2 and the verdict word), text `Hanken Grotesk Variable` (14.5px / 1.55), mono `IBM Plex Mono`. Card radius 14px. Top bar 60px. Footer 34px.

Page background: `--bg` with two fixed radial glows (blue at top right, gold at left) and a 28px dot grid masked to fade out. Focus ring: 2px gold. Motion respects `prefers-reduced-motion`.

Status is always shown as icon plus label, never colour alone. Icons (24px stroke, 1.8 width): check (Verified), magnifier (No signal), half shield (Self-attested), lock (Gated), dashed circle (Not found), triangle (Risk flag).

### 9.2 Breakpoints

- 1500px and below: top card row becomes two columns; verdict ladder lays out as four columns.
- 1280px and below: atlas, summary and chart rows stack; left pane narrows from 404px to 340px.
- 980px and below: everything single column; brand text and date hidden in the audit top bar.
- 560px and below: tighter top bar; the Override button shows "Override" only.

## 10. Home page

Top bar: brand mark (gold double ring with an ivory tick, "Cite-Before-Act" over small "Vendor Auditor"), then on the right a mode pill ("Live mode" with a green dot, or "Replay mode") and `ruleset 2.0.0-provisional.1` in mono.

**Hero**, two columns:

- Left: eyebrow "Evidence-gated vendor risk review"; headline "No quote, / *no claim.*" (second line italic); lede "Claude proposes findings about a vendor. Code decides the outcome: every URL and every quote is matched against the text captured in the audit, and the score and verdict come from published rules."
- Intake form: "Vendor name" (placeholder "Acme Analytics"), "Primary domain" ("acme.com"), "Additional domains *optional, up to three*" ("docs.acme.com, trust.acme.com"), segmented control "Data the vendor will handle" (None, Internal, Personal data, Regulated), switch "AI vendor", primary button "Run audit" with an arrow. Hint in live mode: "Up to 1 map per domain, 7 searches and 8 page captures. Hard stop at 120 s." In replay mode the button is disabled and the hint says which credentials are missing.
- Right: the globe plotting audited vendors at their headquarters, coloured by verdict, with a caption. Selecting a marker opens that report.

**"Three recorded vendors"** (eyebrow "Demo script"): three cards numbered 01 to 03 with name, domain, tagline, Profile and Shows rows, and a "Run audit" button; a replay speed control (1×, 2×, 4×) in the section head.

**"The gate, in order"** (eyebrow "How a claim earns its place"): six joined cells, Schema, URL, Quote, Tier, Claim support, Repair or discard, each with a number, icon and one sentence.

**"Saved reports"** (eyebrow "Audit ledger"): left card "Portfolio" is a scatter of risk score (y, 0 to 100) against evidence coverage (x), with a dashed gold line at the 60% threshold, dots coloured by verdict, and labels for the first six. Right card is a table: Vendor (name and domain), Verdict chip (plus "override" tag), Score, Coverage, Checks (13 tiny status cells), Audited (time, mode and duration). Rows open the report.

Footer: the disclaimer.

## 11. Audit and report page

One page serves both a running audit (`#/audit/:id`, fed by the stream) and a saved report (`#/report/:id`). When a live audit finishes, the same page loads the saved report without navigating.

**Top bar:** brand, "All audits" back button; on the right the Live or Replay pill, then either a running clock ("12.3 s / 120 s hard stop") or the audit time, then Copy (copies the Markdown), Markdown, JSON, and "Override verdict".

**Split layout:** a fixed 404px left pane and a scrolling right pane.

### 11.1 Left pane: audit trail

- **Stage rail:** four steps, Discover, Extract, Evaluate, Gatekeep. Each shows a number (a tick when done, an alert on error), its time, and a bar filled to time ÷ budget that turns orange when over budget.
- **"Audit trail"** heading with the event count ("streaming" while running; "rebuilt from the stored record" for a report opened from the ledger).
- **Event list**, auto-scrolling while the reader is at the bottom. Each row has a time in seconds and one of:
  - stage header in gold uppercase mono with its budget;
  - tool call: tool name in mono (`http-redirect`, `http-probe`, `tavily-map`, `tavily-search`, `tavily-crawl`, `tavily-extract`), its label, and on the right animated dots, then the duration, "retry" or the error;
  - "+N URLs from {source}" with up to four paths;
  - page stored: tier badge, path, "{chars} chars · sha256 {12 hex}";
  - unreadable page with reason;
  - model call: "Model proposes findings" ("N captured pages, no tools") with a progress bar, "Claim-support check", or "Repair attempt";
  - gate decision with icon and label: accepted, repaired, sent back, discarded, injection, entity drop, severity capped, contradiction, context only, date unverified, inserted, schema, verifier, repair failed, invariant;
  - notes (follow-up round, domain redirect);
  - final "Verdict computed: {label}" with score and duration.

### 11.2 Right pane, top to bottom

1. **Header.** Eyebrow "Vendor audit report" (or "Audit in progress"), vendor name in large display type, domains in mono, tags for data sensitivity and "AI vendor". On the right the **seal**: a 120px circular stamp with the ring text "COMPUTED BY RULE · NOT BY MODEL · CITE BEFORE ACT ·", a spinner while running and the verdict icon when set (it stamps in with a scale-and-rotate animation), next to the eyebrow "Verdict", the verdict word in display type in the verdict colour, and its blurb:
   - Approve: "Public evidence passed the rules. Reviewer sign-off still required."
   - Conditional review: "Usable, with specific items a reviewer must resolve first."
   - Insufficient evidence: "Not enough public evidence to decide. This is not a rejection."
   - Reject: "Positive evidence of serious risk under the rules."
   While running the word reads "Checking n/13".
2. **Override banner** (only if overridden): "Reviewer override: {verdict} by {name} on {time}. The computed verdict above is unchanged." with the reason quoted.
3. **Row of three cards:**
   - "Required checklist · 13 checks, every audit": a 2×2 grid of pillar groups, each a row of cells showing icon and check ID, with a coloured bottom edge by status. Cells fill in live, show a tooltip, and jump to the finding when clicked. Below, a status legend.
   - Gauges: a 270° **risk score** gauge with 51 tick marks, neutral ink (number counts up over 0.9 s; caption "Risk score · higher is riskier"), and an **evidence coverage** ring of 13 segments, covered ones thick and coloured, with a gold tick at 60% (caption "Evidence coverage · 54% · threshold 60%"). Below: "{level} confidence", and for low: "a low score with low coverage means little is known, not that risk is low".
   - "Verdict rules · first match wins": a four-rung ladder. Rungs above the fired one say "No condition matched"; the fired rung is highlighted with a "FIRED" tag and its reasons; rungs below say "Not reached" or "Not reached (would also match: …)".
4. **Evidence atlas** card (wide) beside a stack of two cards:
   - Atlas: canvas orthographic globe (land, borders, graticule, atmosphere glow), markers by role (headquarters diamond, subprocessor circle, data location circle, regulator square, reporting triangle), animated arcs from each place to the headquarters, pulsing rings, slow auto-spin, drag to rotate. A list of places on the right highlights the marker on hover and opens the quoted line in the evidence drawer.
   - "Evidence funnel · what survived the gate": bars for URLs observed, Pages captured, Citations proposed, and a split bar for Gate outcome (accepted, repaired, discarded).
   - "Stage time · against budget": four bullet bars with a budget tick; over-budget bars turn orange with an alert icon.
5. **Executive summary** card (with its source label and any supplementary flags, each with severity chip, claim, quote and "View in captured page") beside **"Request from the vendor"** (one row per NOT_FOUND, GATED or SELF_ATTESTED check, with the check ID as a button and the request sentence).
6. **"What drives the score · points per check"**: 13 horizontal bars, each with an outlined track for the most the check could add and a fill for what it adds; footer "Sum of points = risk score N." Beside it: **"Incident timeline · history pillar"** (a time axis with the 36-month window shaded, the last 12 months lighter, a gold line at the audit date, filled dots for incidents in the window and hollow dots for older ones) and **"Evidence by tier"** (one segmented bar with a legend carrying counts).
7. **"Findings and evidence"** (eyebrow "Required checklist"): a pillar filter (All pillars, Security, Privacy & AI, Legal, History), status filter chips with counts, then the findings grouped by pillar. Each finding card has a coloured left edge and shows: check ID, title, status chip, optional "repaired" and "user attested" chips, weight tag; the claim; the quote as a blockquote; the source line (tier badge, host and path, external link, "retrieved {time} · page dated {date}", "View match in captured page"); any contradiction block ("Contradicted by another captured page" or "Differs in scope from another captured page (both can be true; ask the vendor)"); "Claim support: supports / partial" with a "model-based" tag; the reason; a discarded-citation block; the searches run for history checks; context-only incidents; dropped sources; attestations; and "Record evidence obtained offline" for checks that can be attested.
8. **Run record** strip: counts of map, search, crawl, extract, model calls, tokens, duration, model, ruleset, report hash, and "invariants hold".

Fixed footer: the disclaimer.

### 11.3 Overlays

- **Evidence drawer** (slides in from the right): "Captured page snapshot", the URL, tier and source type, retrieval time and tool, character count, hash, and "String match at characters X to Y of the stored text". The stored text is shown in full with the quote highlighted and scrolled into view. Footer: "Quotes are matched against this snapshot, not a re-fetch, so the result does not change if the live page does." Escape closes it.
- **Review dialog**: "Override the verdict" (pick one of the other three verdicts, reason, your name) or "Record offline evidence for {check}" (note, your name). The reviewer name is remembered in local storage.

## 12. Exports and CLI

Markdown export sections, in order: title; computed verdict and rule; reviewer override; score; coverage and confidence; domains; profile; audit metadata; "Why this verdict"; "Executive summary" with its source; "Supplementary flags"; one section per pillar with each finding (status, weight, tier, claim support, claim, quote, source, hash, contradiction, reason, searches, context, attestations); "Request from the vendor"; "Gatekeeper log"; "Run record" with queries; disclaimer. JSON export is the stored report.

The CLI prints the verdict line, reasons, one line per check and the gate counts, and exits non-zero if invariants fail.

## 13. Acceptance criteria

1. `npm test` passes: score formula and every factor, coverage, each verdict rule and rule order, profile weight raises, severity caps, both contradiction kinds, incident dating, entity match, injection scan, intake validation, tier classification, MCP parsing in both response layouts, crawl-failure fallback, redirect and path-probe behaviour, and the three demo verdicts.
2. The three demos produce the table in 8.5 exactly, in the UI and the CLI.
3. A live audit completes within 120 s, saves a report whose invariants hold, and appears in the ledger.
4. A fabricated URL or paraphrased quote from the model is discarded and never appears as evidence.
5. Text on a vendor page that addresses an AI reviewer raises flag X1 and does not change any check.
6. An override shows beside the computed verdict and does not change it.
7. The UI matches the companion source at 1600px, 1280px, 980px and 375px widths.

## 14. Known limits (carry these over or fix them)

- Only eight pages are captured, so an existing document can be missed and reported as "Not found".
- "Verified" means the vendor's page says it, quoted exactly; nothing independently confirms the claim.
- Results vary between runs because search results change.
- The evaluation stage often exceeds its 25 s budget on live runs (the budget is reported, not enforced).
- The claim-support check and the direct-or-qualified label come from the model and can be wrong.
- The checklist suits software and data vendors; companies that publish no trust documentation come back "Insufficient evidence".
- Evidence URLs keep tracking query strings as Tavily returns them.
- At 320px width the audit top bar overflows by about 47px.

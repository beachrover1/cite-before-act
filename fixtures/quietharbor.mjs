// Demo 2: a sparsely documented vendor. Expected outcome: INSUFFICIENT_EVIDENCE with a request list,
// not a false rejection. Fictional company.
const D = 'https://quietharbor.example';
export default {
  slug: 'quietharbor',
  tagline: 'Sparsely documented scheduling tool',
  expects: 'Missing evidence, not a rejection',
  input: { name: 'Quiet Harbor', domain: 'quietharbor.example', legalName: 'Quiet Harbor, Inc.', products: ['Harbor Scheduler'], profile: { sensitivity: 'personal', aiVendor: false } },
  extraSources: { 'harborcourier.example': { tier: 'T4', category: 'news', source_type: 'Established reporting', geo: 'United States' } },
  map: { 'quietharbor.example': [`${D}/`, `${D}/privacy`, `${D}/terms`, `${D}/security-overview.pdf`, `${D}/pricing`, `${D}/blog/hello-world`] },
  searches: {
    trust: [{ url: `${D}/`, title: 'Quiet Harbor: calm scheduling for small teams', content: 'SOC 2 compliant infrastructure. Trusted by 400 teams.' }],
    legal: [{ url: `${D}/privacy`, title: 'Privacy', content: 'How Quiet Harbor handles your information.' }],
    H1: [], H2: [],
    H3: [{ url: 'https://harborcourier.example/2026/02/quiet-harbor-marina-lawsuit', title: 'Residents sue Quiet Harbor marina over dredging', content: 'A group of residents has filed suit against Quiet Harbor Marina LLC.', published_date: '2026-02-11' }],
    H4: [],
    'followup:L1': [],
  },
  pages: {
    [`${D}/`]: { title: 'Quiet Harbor: calm scheduling for small teams', text: `
# Calm scheduling for small teams

Quiet Harbor replaces the back-and-forth of booking with one shareable link. Trusted by 400 teams.

Quiet Harbor runs on SOC 2 compliant infrastructure and takes security seriously.

Start free. No credit card required.
` },
    [`${D}/privacy`]: { title: 'Privacy', text: `
# Privacy

Quiet Harbor, Inc. is headquartered in Austin, United States. This page describes how we handle information in Harbor Scheduler and on quietharbor.example.

We collect your name, email address and calendar availability to provide the service.

We do not sell your personal information.

We retain account information for as long as necessary to provide the service and for our legitimate business purposes.

Your data is stored on servers located in the United States.

Questions: hello@quietharbor.example
` },
    [`${D}/terms`]: { title: 'Terms of Service', text: `
# Terms of Service

By using Harbor Scheduler you agree to these terms.

## Limitation of liability

IN NO EVENT SHALL QUIET HARBOR'S TOTAL LIABILITY EXCEED ONE HUNDRED DOLLARS (US $100).

## Changes

We may change these terms at any time by posting an updated version.
` },
    [`${D}/security-overview.pdf`]: { error: 'PDF could not be parsed (scanned image, no text layer)' },
    'https://harborcourier.example/2026/02/quiet-harbor-marina-lawsuit': { title: 'Residents sue Quiet Harbor marina over dredging', published_date: '2026-02-11', text: `
# Residents sue Quiet Harbor marina over dredging

February 11, 2026

A group of waterfront residents has filed suit against Quiet Harbor Marina LLC, alleging that dredging work carried out last autumn damaged private docks. The marina's operators declined to comment. A hearing is scheduled for April.
` },
  },
  model: {
    proposals: [
      { check_id: 'S1', proposed_status: 'VERIFIED', claim: 'Quiet Harbor says its infrastructure is SOC 2 compliant.', evidence_quote: 'Quiet Harbor runs on SOC 2 compliant infrastructure and takes security seriously.', source_url: `${D}/` },
      { check_id: 'S2', proposed_status: 'NOT_FOUND' },
      { check_id: 'S3', proposed_status: 'NOT_FOUND' },
      { check_id: 'P1', proposed_status: 'NOT_FOUND' },
      { check_id: 'P2', proposed_status: 'RISK_FLAG', severity: 'Medium', claim: 'Retention is open-ended: account information is kept as long as the vendor considers necessary, with no deletion timeline.', evidence_quote: 'We retain account information for as long as necessary to provide the service and for our legitimate business purposes.', source_url: `${D}/privacy` },
      { check_id: 'P3', proposed_status: 'VERIFIED', claim: 'Quiet Harbor states it does not sell personal information.', evidence_quote: 'We do not sell your personal information.', source_url: `${D}/privacy` },
      { check_id: 'L1', proposed_status: 'NOT_FOUND' },
      { check_id: 'L2', proposed_status: 'NOT_FOUND' },
      { check_id: 'L3', proposed_status: 'RISK_FLAG', severity: 'Low', claim: 'Total liability is capped at US $100, which is low for a service handling personal data.', evidence_quote: "IN NO EVENT SHALL QUIET HARBOR'S TOTAL LIABILITY EXCEED ONE HUNDRED DOLLARS (US $100).", source_url: `${D}/terms` },
      { check_id: 'H1', proposed_status: 'NO_SIGNAL_FOUND' },
      { check_id: 'H2', proposed_status: 'NO_SIGNAL_FOUND' },
      { check_id: 'H3', proposed_status: 'NO_SIGNAL_FOUND' },
      { check_id: 'H4', proposed_status: 'NO_SIGNAL_FOUND' },
    ],
    repairs: {},
    support: { S1: 'PARTIAL' },
    followup: [],
  },
};

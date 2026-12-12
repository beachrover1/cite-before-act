// Demo 1: a well-documented vendor. Fictional company; all text is invented for the replay corpus.
const D = 'https://lumenstack.example';
export default {
  slug: 'lumenstack',
  tagline: 'Well-documented data pipeline SaaS',
  expects: 'Verified findings with quotes',
  input: { name: 'Lumenstack', domain: 'lumenstack.example', legalName: 'Lumenstack Technologies Ltd.', products: ['Lumenstack Pipelines'], profile: { sensitivity: 'personal', aiVendor: false } },
  extraSources: { 'devforum.example': { tier: null, category: 'social', ignored: true, source_type: 'Forum or social post (ignored)' } },
  map: {
    'lumenstack.example': [`${D}/`, `${D}/security`, `${D}/privacy`, `${D}/legal/dpa`, `${D}/legal/subprocessors`, `${D}/legal/terms`, `${D}/ai-data-policy`,
      `${D}/pricing`, `${D}/customers`, `${D}/blog/series-b`, `${D}/blog/pipelines-2-0`, 'https://status.lumenstack.example/', 'https://trust.lumenstack.example/'],
  },
  searches: {
    trust: [{ url: 'https://trust.lumenstack.example/', title: 'Lumenstack Trust Center', content: 'Compliance reports, security controls and policies for Lumenstack.' }, { url: `${D}/security`, title: 'Security at Lumenstack', content: 'How we protect customer data.' }],
    legal: [{ url: `${D}/legal/dpa`, title: 'Data Processing Addendum', content: 'DPA for Lumenstack customers.' }, { url: `${D}/legal/subprocessors`, title: 'Subprocessors', content: 'List of Lumenstack subprocessors.' }],
    H1: [],
    H2: [],
    H3: [{ url: 'https://devforum.example/t/lumenstack-vs-airbyte/88213', title: 'Lumenstack vs alternatives?', content: 'Anyone using Lumenstack in production? Thinking of switching.' }],
    H4: [{ url: 'https://status.lumenstack.example/', title: 'Lumenstack Status', content: 'Current status and incident history.' }],
  },
  pages: {
    'https://trust.lumenstack.example/': { title: 'Lumenstack Trust Center', text: `
# Lumenstack Trust Center

Last updated: November 4, 2026

## Compliance

Lumenstack maintains a SOC 2 Type II report covering the Security, Availability and Confidentiality criteria; the current audit period ended on 30 September 2026. The report was issued by an independent CPA firm and is available to customers and prospects under NDA.

Lumenstack is certified to ISO/IEC 27001:2022. The certificate covers the Lumenstack Pipelines platform and supporting operations.

## Documents

- SOC 2 Type II report (request access)
- ISO/IEC 27001:2022 certificate
- Penetration test summary (request access)
- Business continuity overview
` },
    [`${D}/security`]: { title: 'Security at Lumenstack', text: `
# Security at Lumenstack

Last updated: October 12, 2026

## Encryption

All customer data is encrypted in transit using TLS 1.2 or higher and at rest using AES-256, with keys managed in AWS KMS. Keys are rotated annually and access to key material is logged.

## Access control

Production access requires single sign-on, hardware-backed multi-factor authentication and is granted on a least-privilege basis. Access is reviewed quarterly.

## Testing and disclosure

Independent penetration tests are performed at least annually against the application and infrastructure. A summary of our most recent third-party penetration test is available on request under NDA through the Trust Center.

We operate a vulnerability disclosure programme. Researchers can report issues to security@lumenstack.example and we commit to acknowledging reports within two business days.

## Hosting

Lumenstack Pipelines is hosted in data centers located in Ireland and Germany. Customers on the Enterprise plan can pin processing to a single region.
` },
    [`${D}/privacy`]: { title: 'Privacy Policy', text: `
# Privacy Policy

Last updated: August 21, 2026

Lumenstack Technologies Ltd. is a company registered in Ireland with its registered office at 14 Harcourt Quay, Dublin 2, Ireland. This policy explains how we handle personal information on lumenstack.example and in the Lumenstack Pipelines service.

## How we use information

We use personal information to provide, secure and support the service, and to communicate with you about your account.

## Sharing

We do not sell personal information, and we do not share it with third parties for cross-context behavioural advertising. We disclose information to subprocessors who help us deliver the service, under contracts that restrict their use of it.

## Retention and deletion

We keep Customer Data for the duration of the subscription. Following termination, Customer Data is deleted from production systems within 30 days and from backups within 90 days. Customers may request earlier deletion in writing.

## Your rights

You may request access, correction or erasure of your personal information by writing to privacy@lumenstack.example.
` },
    [`${D}/legal/dpa`]: { title: 'Data Processing Addendum', text: `
# Data Processing Addendum

Effective date: June 2, 2026

This Data Processing Addendum forms part of the Agreement and applies where Lumenstack processes Personal Data on behalf of Customer as a processor.

## 1. Processing instructions

Lumenstack will process Personal Data only on documented instructions from Customer, including with regard to transfers.

## 2. International transfers

Where Personal Data is transferred outside the European Economic Area, the parties rely on the Standard Contractual Clauses, which are incorporated by reference.

## 3. Security incidents

Lumenstack will notify Customer without undue delay, and in any event within 72 hours, after becoming aware of a Personal Data Breach.

## 4. Subprocessors

Customer provides general authorisation for the Subprocessors listed at lumenstack.example/legal/subprocessors.
` },
    [`${D}/legal/subprocessors`]: { title: 'Subprocessors', text: `
# Subprocessors

Last updated: September 30, 2026

Lumenstack engages the following Subprocessors to process Customer Data. We will give at least 30 days' notice before adding a new Subprocessor.

Amazon Web Services | Cloud hosting and storage | Ireland
Amazon Web Services | Disaster recovery region | Germany
Snowflake | Managed data warehouse | Netherlands
Cloudflare | Content delivery and DDoS protection | United States
Twilio SendGrid | Transactional email | United States
Zendesk | Customer support ticketing | United States
Datadog | Monitoring and logging | United States
Atlassian | Incident communication | Australia
Infobip | SMS notifications | Singapore
Sentry | Application error tracking | Canada
Fastly | Edge caching for the Asia-Pacific region | Japan
` },
    [`${D}/legal/terms`]: { title: 'Master Subscription Agreement', text: `
# Master Subscription Agreement

Last updated: May 15, 2026

## 9. Indemnification

Lumenstack will defend Customer against any third-party claim alleging that the Service infringes that party's intellectual property rights, and will indemnify Customer for damages finally awarded.

## 10. Limitation of liability

Except for a party's indemnification obligations, each party's aggregate liability arising out of or related to this Agreement shall not exceed the fees paid or payable by Customer in the twelve (12) months preceding the claim.

Neither party will be liable for indirect, incidental or consequential damages.
` },
    [`${D}/ai-data-policy`]: { title: 'AI and Customer Data', text: `
# AI and Customer Data

Last updated: July 9, 2026

Lumenstack Pipelines includes optional assistive features such as schema suggestions.

Lumenstack does not use Customer Data to train, fine-tune or otherwise improve machine learning models. Assistive features run on models provided by our subprocessors under zero-retention terms, and prompts are not stored after the request completes.

Administrators can disable all assistive features from workspace settings.
` },
    'https://status.lumenstack.example/': { title: 'Lumenstack Status', text: `
# Lumenstack Status

All systems operational. Uptime over the last 12 months: 99.97%.

## Incident history

On 14 March 2026 the ingestion API was unavailable for 47 minutes due to a failed database failover. A post-incident review was published and failover drills now run monthly.

No other incidents were reported in the last 12 months.
` },
  },
  model: {
    proposals: [
      { check_id: 'S1', proposed_status: 'VERIFIED', claim: 'Lumenstack states it holds a current SOC 2 Type II report with an audit period that ended in September 2026.', evidence_quote: 'Lumenstack maintains a SOC 2 Type II report covering the Security, Availability and Confidentiality criteria; the current audit period ended on 30 September 2026.', source_url: 'https://trust.lumenstack.example/' },
      { check_id: 'S2', proposed_status: 'VERIFIED', claim: 'Customer data is encrypted in transit with TLS 1.2+ and at rest with AES-256.', evidence_quote: 'All customer data is encrypted in transit using TLS 1.2 or higher and at rest using AES-256, with keys managed in AWS KMS.', source_url: `${D}/security` },
      { check_id: 'S3', proposed_status: 'GATED', claim: 'A penetration test summary exists but is only provided on request under NDA.', evidence_quote: 'A summary of our most recent third-party penetration test is available on request under NDA through the Trust Center.', source_url: `${D}/security` },
      { check_id: 'P1', proposed_status: 'VERIFIED', claim: 'Lumenstack commits not to use customer data to train or improve machine learning models.', evidence_quote: 'Lumenstack does not use Customer Data to train, fine-tune or otherwise improve machine learning models.', source_url: `${D}/ai-data-policy` },
      { check_id: 'P2', proposed_status: 'VERIFIED', claim: 'Customer data is deleted within 30 days of termination and from backups within 90 days.', evidence_quote: 'Following termination, Customer Data is deleted from production systems within 30 days and from backups within 90 days.', source_url: `${D}/privacy` },
      { check_id: 'P3', proposed_status: 'VERIFIED', claim: 'Lumenstack states it does not sell personal information or share it for behavioural advertising.', evidence_quote: 'We do not sell personal information, and we do not share it with third parties for cross-context behavioural advertising.', source_url: `${D}/privacy` },
      { check_id: 'L1', proposed_status: 'VERIFIED', claim: 'A Data Processing Addendum is published and applies where Lumenstack acts as processor.', evidence_quote: 'This Data Processing Addendum forms part of the Agreement and applies where Lumenstack processes Personal Data on behalf of Customer as a processor.', source_url: `${D}/legal/dpa` },
      { check_id: 'L2', proposed_status: 'VERIFIED', claim: 'A subprocessor list is published with a 30-day notice commitment for changes.', evidence_quote: "Lumenstack engages the following Subprocessors to process Customer Data. We will give at least 30 days' notice before adding a new Subprocessor.", source_url: `${D}/legal/subprocessors` },
      // Deliberate model error: a paraphrase instead of a verbatim quote. The gate should send it back once.
      { check_id: 'L3', proposed_status: 'VERIFIED', claim: 'Liability is capped at twelve months of fees.', evidence_quote: 'Liability for each party is capped at the fees paid by the customer in the previous 12 months.', source_url: `${D}/legal/terms` },
      { check_id: 'H1', proposed_status: 'NO_SIGNAL_FOUND' },
      { check_id: 'H2', proposed_status: 'NO_SIGNAL_FOUND' },
      { check_id: 'H3', proposed_status: 'NO_SIGNAL_FOUND' },
      { check_id: 'H4', proposed_status: 'RISK_FLAG', severity: 'Medium', incident_date: '2026-03-14', claim: 'The vendor status page records one 47-minute ingestion API outage in March 2026.', evidence_quote: 'On 14 March 2026 the ingestion API was unavailable for 47 minutes due to a failed database failover.', source_url: 'https://status.lumenstack.example/' },
    ],
    repairs: {
      L3: { check_id: 'L3', proposed_status: 'VERIFIED', claim: 'Aggregate liability is capped at the fees paid or payable in the twelve months before the claim.', evidence_quote: "each party's aggregate liability arising out of or related to this Agreement shall not exceed the fees paid or payable by Customer in the twelve (12) months preceding the claim.", source_url: `${D}/legal/terms` },
    },
    support: {},
  },
};

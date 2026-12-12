async function j(res) {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(body.error || 'Request failed'), { status: res.status, errors: body.errors });
  return body;
}
const post = (url, body) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(j);

export const api = {
  config: () => fetch('/api/config').then(j),
  reports: () => fetch('/api/reports').then(j).then((r) => r.reports),
  report: (id) => fetch(`/api/reports/${id}`).then(j),
  start: (body) => post('/api/audits', body),
  review: (id, body) => post(`/api/reports/${id}/review`, body).then((r) => r.report),
  evidence: (id, url, quote) => fetch(`/api/reports/${id}/evidence?url=${encodeURIComponent(url)}&quote=${encodeURIComponent(quote || '')}`).then(j),
  markdown: (id) => fetch(`/api/reports/${id}/export?format=md`).then((r) => r.text()),
  exportUrl: (id, format) => `/api/reports/${id}/export?format=${format}`,
};

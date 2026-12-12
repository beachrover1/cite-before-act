// Recorded evaluator for the demo vendors. It replays the fixture's model proposals, including the
// deliberate model errors; the gate, tiering, scoring and verdict still run for real.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function createReplayEvaluator(fixture, { speed = 1 } = {}) {
  const wait = (ms) => (Number.isFinite(speed) && speed > 0 ? sleep(ms / speed) : Promise.resolve());
  const usage = { input: 0, output: 0, calls: 0 };
  const m = fixture.model;
  return {
    model: 'recorded-replay',
    usage,
    async evaluate(ctx) {
      usage.calls++;
      for (const p of [0.25, 0.5, 0.75]) { await wait(140); ctx.onProgress?.(p); }
      await wait(120);
      const list = ctx.only ? (m.followup || []).filter((p) => ctx.only.includes(p.check_id)) : m.proposals;
      return structuredClone(list);
    },
    async repair(items) {
      usage.calls++;
      await wait(420);
      return items.map((it) => structuredClone(m.repairs?.[it.proposal.check_id] ?? null));
    },
    async verify(items) {
      usage.calls++;
      await wait(260);
      return items.map((it) => ({ check_id: it.check_id, result: m.support?.[it.check_id] || 'SUPPORTS' }));
    },
    // No summarize(): replay reports always use the fixed template.
  };
}

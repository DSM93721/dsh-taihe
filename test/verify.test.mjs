import assert from 'node:assert/strict';
import test from 'node:test';
import { runVerify, VERIFY_OPS } from '../lib/verify/index.mjs';

const rejects = async (op, args, pattern) => {
  await assert.rejects(() => runVerify(op, args), pattern);
};

test('math:eval and math:int are exact; bad expressions are rejected', async () => {
  assert.deepEqual(await runVerify('math:eval', { expr: '2^70', dp: 0 }), { value: '1180591620717411303424' });
  assert.equal((await runVerify('math:eval', { expr: '0.1 + 0.2', dp: 1 })).value, '0.3');
  await rejects('math:eval', { expr: '1 / 0' }, /divide by zero/);
  await rejects('math:eval', { expr: 'sqrt(-1)' }, /sqrt/);
  assert.equal((await runVerify('math:int', { op: 'mod', a: -10, b: 3 })).value, '2');
  assert.equal((await runVerify('math:int', { op: 'gcd', a: 48, b: 18 })).value, '6');
  assert.equal((await runVerify('math:int', { op: 'comb', a: 5, b: 2 })).value, '10');
  assert.equal((await runVerify('math:int', { op: 'base', a: 255, base: 16 })).value, 'FF');
  await rejects('math:int', { op: 'nope', a: 1 }, /unknown op/);
});

test('math:stats/unit/hash/date give bounded deterministic outputs', async () => {
  const stats = await runVerify('math:stats', { xs: [1, 2, 3, 4], dp: 6 });
  assert.equal(stats.mean, '2.5');
  assert.equal(stats.median, '2.5');
  assert.equal(stats.stdev, '1.118034');
  assert.deepEqual(await runVerify('math:unit', { qty: '1', from: 'km', to: 'm' }), { family: 'length', from: 'km', to: 'm', value: '1000' });
  await rejects('math:unit', { qty: '1', from: 'kg', to: 'm' }, /.+/);
  assert.equal((await runVerify('math:hash', { algo: 'sha256', data: 'abc' })).digest, 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  await rejects('math:hash', { algo: 'shake128', data: 'abc' }, /algo/);
  const date = await runVerify('math:date', { iso: '2026-01-31', add: '1 d' });
  assert.equal(date.utc, '2026-02-01T00:00:00.000Z');
  await rejects('math:date', { iso: '2026-01-31', days: 1 }, /unknown args/);
  await rejects('math:date', {}, /needs iso/);
});

test('logic:check returns VALID/INVALID with a counterexample and flags inconsistent premises', async () => {
  const valid = await runVerify('logic:check', { given: ['p -> q', 'p'], assert: 'q' });
  assert.equal(valid.entail, 'VALID');
  assert.equal(valid.consistent, true);
  assert.equal(valid.counterexample, undefined);
  const invalid = await runVerify('logic:check', { given: ['p -> q'], assert: 'q' });
  assert.equal(invalid.entail, 'INVALID');
  assert.ok(invalid.counterexample);
  const contradiction = await runVerify('logic:check', { given: ['p', '!p'], assert: 'q' });
  assert.equal(contradiction.consistent, false);
  assert.match(contradiction.entail, /VACUOUS/);
  await rejects('logic:check', { given: ['p ->'], assert: 'q' }, /.+/);
  await rejects('logic:check', { given: [Array.from({ length: 17 }, (_, i) => `p${i}`).join(' & ')], assert: 'p0' }, /atom explosion/);
});

test('cite:check supports quoted text, flags missing numbers, and bounds file reads', async () => {
  const source = { name: 'inline', text: 'Alpha beta gamma reports 42 units at 2026-01-02. Maximum observed value is 99.' };
  const supported = await runVerify('cite:check', { claims: [{ id: 'c1', text: 'Alpha beta reports 42 units' }], source });
  assert.equal(supported.claims[0].verdict, 'SUPPORTED');
  const absentNumber = await runVerify('cite:check', { claims: [{ id: 'c2', text: 'Alpha beta reports 123.45 units' }], source });
  assert.equal(absentNumber.claims[0].verdict, 'UNSUPPORTED:number-absent');
  const superlative = await runVerify('cite:check', { claims: [{ id: 'c3', text: '最大观察值是 120' }], source });
  assert.match(superlative.claims[0].verdict, /CONTRADICTED:superlative-max/);
  await rejects('cite:check', { claims: ['x'], source: { path: 'C:/definitely/not/a/real/file' } }, /.+/);
  await rejects('cite:check', { claims: [], source }, /non-empty/);
});

test('code:check validates syntax and trusted runs; run is explicit', async () => {
  const ok = await runVerify('code:check', { lang: 'js', code: 'export const x = 1 + 1;' });
  assert.equal(ok.syntax.ok, true);
  assert.equal(ok.run, undefined);
  const bad = await runVerify('code:check', { lang: 'js', code: 'const = ;' });
  assert.equal(bad.syntax.ok, false);
  const ran = await runVerify('code:check', { lang: 'js', code: 'console.log(6 * 7);', run: true });
  assert.equal(ran.syntax.ok, true);
  assert.equal(ran.run.exit, 0);
  assert.equal(ran.run.out, '42');
  await rejects('code:check', { lang: 'cobol', code: 'x' }, /unknown lang/);
});

test('claim:gate: PASS only when all required criteria and anchors pass; tolerance is two-sided', async () => {
  const pass = await runVerify('claim:gate', {
    claim: 'two-sided within',
    criteria: [{ id: 'within', mode: 'within', value: 10, target: 9, tolerance: 1, anchorPass: true, anchorRequired: true }],
  });
  assert.equal(pass.verdict, 'PASS');
  const fail = await runVerify('claim:gate', {
    claim: 'just outside',
    criteria: [{ id: 'within', mode: 'within', value: 10.0001, target: 9, tolerance: 1, anchorPass: true, anchorRequired: true }],
  });
  assert.equal(fail.verdict, 'FAIL');
  const missing = await runVerify('claim:gate', {
    claim: 'missing evidence',
    criteria: [{ id: 'a', pass: true }, { id: 'b', pass: null }, { id: 'c', mode: 'within', value: 1, target: 1, tolerance: 0, anchorRequired: true }],
  });
  assert.equal(missing.verdict, 'INCONCLUSIVE');
  const failBeatsMissing = await runVerify('claim:gate', {
    claim: 'failure dominates',
    criteria: [{ id: 'a', pass: false }, { id: 'b', pass: null }],
  });
  assert.equal(failBeatsMissing.verdict, 'FAIL');
  const noAnchor = await runVerify('claim:gate', {
    claim: 'optional anchor omitted',
    criteria: [{ id: 'a', pass: true }],
  });
  assert.equal(noAnchor.verdict, 'PASS');
  const forcedMissing = await runVerify('claim:gate', {
    claim: 'unlisted required id',
    criteria: [{ id: 'a', pass: true }],
    requiredIds: ['a', 'b'],
  });
  assert.equal(forcedMissing.verdict, 'INCONCLUSIVE');
  assert.equal(forcedMissing.required.total, 2);
  await rejects('claim:gate', { claim: 'x', criteria: [{ id: 'a', pass: true, mode: 'min' }] }, /不能同时/);
});

test('risk:audit refuses to pass catastrophic downside despite positive mean', async () => {
  const catastrophic = await runVerify('risk:audit', { values: [100, 100, 100, 100, 100, 100, 100, 100, 100, -50], maxLoss: 10 });
  assert.ok(catastrophic.mean > 0);
  assert.equal(catastrophic.worst, -50);
  assert.equal(catastrophic.verdict, 'FAIL');
  const pass = await runVerify('risk:audit', { values: [3, 2, -1], maxLoss: 1, minWinRate: 0.6 });
  assert.equal(pass.verdict, 'PASS');
  const profileOnly = await runVerify('risk:audit', { values: [1, 2, 3] });
  assert.equal(profileOnly.verdict, 'PROFILE_ONLY');
  await rejects('risk:audit', { values: [] }, /non-empty/);
  await rejects('risk:audit', { values: [1, 2], baseline: [1] }, /equal length/);
});

test('team:plan is a bounded heuristic and defaults to solo for low-ambiguity self-verifiable work', async () => {
  const solo = await runVerify('team:plan', { lowAmbiguity: true, selfVerifiable: true });
  assert.equal(solo.agents, 1);
  assert.equal(solo.spawn, 0);
  assert.equal(solo.blackboard, 'unnecessary');
  const complex = await runVerify('team:plan', { lowAmbiguity: false, selfVerifiable: false, independentChecks: 2, distinctWorkstreams: 3, highRisk: true });
  assert.equal(complex.agents, 3);
  assert.equal(complex.spawn, 2);
  assert.ok(complex.caveats.some((line) => /not a quality guarantee/i.test(line)));
  await rejects('team:plan', { lowAmbiguity: true, selfVerifiable: true, independentChecks: 4 }, /0\.\.3/);
  await rejects('team:plan', { highRisk: 'yes' }, /boolean/);
});

test('inference:check separates formal validity from truth and diagnoses counterexamples', async () => {
  const good = await runVerify('inference:check', {
    subject: 'sound', sadhya: 'impermanent', hetu: 'produced',
    pakshadharmata: true, pakshaBasis: 'produced by causes', vyapti: 'whatever is produced is impermanent', vyaptiBasis: 'pot etc.; no known counterexample',
    examples: [{ case: 'pot', hasHetu: true, hasSadhya: true }],
  });
  assert.equal(good.wellFormed, true);
  assert.equal(good.counterexampleCount, 0);
  const counterexample = await runVerify('inference:check', {
    subject: 'sound', sadhya: 'impermanent', hetu: 'produced',
    pakshadharmata: true, pakshaBasis: 'b', vyapti: 'v', vyaptiBasis: 'vb',
    examples: [{ case: 'pot', hasHetu: true, hasSadhya: true }, { case: 'eternal-sound', hasHetu: true, hasSadhya: false }],
  });
  assert.equal(counterexample.wellFormed, false);
  assert.equal(counterexample.counterexampleCount, 1);
  const negativeOnly = await runVerify('inference:check', {
    subject: 's', sadhya: 'p', hetu: 'h', pakshadharmata: true, pakshaBasis: 'b', vyapti: 'v', vyaptiBasis: 'vb',
    examples: [{ case: 'void', hasHetu: false, hasSadhya: false }],
  });
  assert.equal(negativeOnly.wellFormed, true);
  assert.equal(negativeOnly.witness.kind, 'negative');
  const bad = await runVerify('inference:check', { subject: 's', sadhya: 's', hetu: 'h', pakshadharmata: false, examples: [] });
  assert.equal(bad.wellFormed, false);
  assert.ok(bad.defects.length >= 4);
});

test('change:lens and change:diff expose arithmetic shape without pretending to predict', async () => {
  const lens = await runVerify('change:lens', { topic: 'tool count' });
  assert.equal(lens.schema, 'dsh.change-lens/v1');
  assert.equal(lens.steps.length, 6);
  assert.ok(lens.boundaries.some((line) => /not predictions/i.test(line)));
  const diff = await runVerify('change:diff', { values: [1, 2, 4, 8] });
  assert.deepEqual(diff.delta, [1, 2, 4]);
  assert.deepEqual(diff.second_difference, [1, 2]);
  assert.ok(diff.events.some((entry) => entry.type === 'convex_or_accelerating'));
  await rejects('change:diff', { values: [1, 2] }, /length >= 3/);
  await rejects('change:diff', { values: [1, 2, 3], times: [0, 0, 1] }, /strictly increasing/);
});

test('VERIFY_OPS exposes only the curated set; unknown op fails clearly', async () => {
  assert.equal(VERIFY_OPS.length, 15);
  assert.ok(VERIFY_OPS.includes('claim:gate'));
  assert.ok(!VERIFY_OPS.includes('web:search'));
  await rejects('web:search', {}, /unknown op/);
});

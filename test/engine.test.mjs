import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyOp,
  buildStatusView,
  computeHandoffStatus,
  computeProposalStatus,
  initialState,
  mapView,
  normalizeState,
  renderMap,
  renderStatus,
} from '../lib/engine.js';
import {
  auditArgs,
  councilArgs,
  deliveryAuditChecks,
  evidenceArgs,
  exceptionArgs,
  frameArgs,
  inferenceArgs,
  pathOpenArgs,
  pathProposeArgs,
  planArgs,
  repairArgs,
  reviewArgs,
  selfReflectArgs,
} from './fixtures.mjs';

const AT = '2026-12-30T00:00:00.000Z';

function machine(sessionId = 'session-engine') {
  let state = initialState(sessionId);
  let seq = 0;
  const run = (op, args, options = {}) => applyOp(state, op, args, {
    at: options.at || AT,
    id: options.id || `${op.replace(/\W+/g, '-')}-${++seq}`,
  });
  const ok = (op, args, options) => {
    const result = run(op, args, options);
    assert.equal(result.ok, true, `${op} should pass: ${result.error || ''} ${result.text || ''}`);
    state = result.state;
    return result;
  };
  const fail = (op, args, error, options) => {
    const before = JSON.stringify(state);
    const result = run(op, args, options);
    assert.equal(result.ok, false, `${op} should fail: ${result.text || ''}`);
    assert.equal(result.error, error, result.text);
    assert.equal(JSON.stringify(state), before, 'failed op must not mutate input state');
    return result;
  };
  return { get state() { return state; }, run, ok, fail };
}

function withCase(m = machine(), overrides = {}) {
  const result = m.ok('frame', frameArgs(overrides));
  return { caseId: result.caseId, result };
}

test('frame: create, semantic-change revision, snapshot history, monotone requestKind', () => {
  const m = machine();
  const { caseId } = withCase(m);
  assert.match(caseId, /^frame-/);
  const before = structuredClone(m.state.cases[caseId]);
  const same = m.fail('frame', { ...frameArgs(), caseId, revisionReason: '无变化' }, 'TAIHE_INVALID_INPUT');
  assert.match(same.text, /没有任何语义变化/);
  const revised = m.ok('frame', { ...frameArgs({ title: '新标题' }), caseId, revisionReason: '更准确' });
  assert.equal(revised.record.title, '新标题');
  assert.equal(revised.record.revisions.length, 1);
  const { revisions: _removed, ...beforeWithoutHistory } = before;
  assert.deepEqual(revised.record.revisions[0].before, beforeWithoutHistory);
  assert.equal(revised.record.createdAt, AT);
  assert.ok(revised.record.order > before.order);

  m.fail('frame', frameArgs({ caseId: 'case-missing' }), 'TAIHE_CASE_NOT_FOUND');
  const missingReferral = m.fail('frame', frameArgs({ requestKind: 'personal_religious' }), 'TAIHE_INVALID_INPUT');
  assert.ok(missingReferral.missing.includes('referralTo'));
  const personal = m.ok('frame', frameArgs({ requestKind: 'crisis', referralTo: '当地紧急支持', referralNextStep: '立即联系专业人士' }));
  const downgrade = m.fail('frame', { ...frameArgs({ title: '改为一般' }), caseId: personal.caseId, revisionReason: '降级', requestKind: 'general' }, 'TAIHE_INVALID_INPUT');
  assert.match(downgrade.text, /不得降级/);
  const keep = m.ok('frame', { ...frameArgs({ title: '保持危机边界', referralTo: '当地紧急支持', referralNextStep: '立即联系专业人士' }), caseId: personal.caseId, revisionReason: '更新标题' });
  assert.equal(keep.record.requestKind, 'crisis');
});

test('frame: duplicate levels and repeated success criteria are rejected', () => {
  const m = machine();
  const args = frameArgs();
  args.levels[1].level = 'individual';
  m.fail('frame', args, 'TAIHE_INVALID_INPUT');
  const args2 = frameArgs({ successCriteria: ['同一判据', '同一判据'] });
  m.fail('frame', args2, 'TAIHE_INVALID_INPUT');
  const args3 = frameArgs();
  args3.successCriteria = [];
  const empty = m.fail('frame', args3, 'TAIHE_INVALID_INPUT');
  assert.match(empty.text, /successCriteria/);
});

test('evidence: established gate, tradition provenance, named grader, supersedes chain', () => {
  const m = machine();
  const { caseId } = withCase(m);
  const weak = m.fail('evidence', evidenceArgs(caseId, { stance: 'established', claims: [{ claim: '二手转述', kind: 'testimony', source: '转引', access: 'secondary', check: 'single-source' }] }), 'TAIHE_GATE_BLOCKED');
  assert.match(weak.text, /established 被拒绝/);
  const strong = m.ok('evidence', evidenceArgs(caseId, { stance: 'established' }));
  assert.equal(strong.record.stance, 'established');

  const noProv = m.fail('evidence', evidenceArgs(caseId, { claims: [{ claim: '传述', kind: 'tradition', source: '集本A', access: 'direct', check: 'corroborated' }] }), 'TAIHE_INVALID_INPUT');
  assert.ok(noProv.missing.includes('provenance'));
  const baseProv = {
    collection: '示例集',
    locator: '卷1页2',
    route: ['A', 'B', '未知/未提供'],
    transmission: 'ahad',
    grading: 'sahih',
    gradedBy: 'Example Scholar',
    gradingLocator: '鉴评书 p.10',
  };
  const traditionClaim = [{ claim: '传述内容', kind: 'tradition', source: '示例集', access: 'direct', check: 'single-source' }];
  const selfGrader = m.fail('evidence', evidenceArgs(caseId, { claims: traditionClaim, provenance: { ...baseProv, gradedBy: 'Dr. AI' } }), 'TAIHE_INVALID_INPUT');
  assert.match(selfGrader.text, /gradedBy/);
  const okTradition = m.ok('evidence', evidenceArgs(caseId, { claims: traditionClaim, provenance: baseProv }));
  assert.equal(okTradition.record.provenance.route.length, 3);

  const noReason = m.fail('evidence', evidenceArgs(caseId, { supersedes: strong.evidenceId }), 'TAIHE_INVALID_INPUT');
  assert.ok(noReason.missing.includes('changeReason'));
  const pointMissing = m.fail('evidence', evidenceArgs(caseId, { supersedes: 'ev-nope', changeReason: '更新' }), 'TAIHE_TARGET_NOT_FOUND');
  assert.ok(pointMissing);
  const replacement = m.ok('evidence', evidenceArgs(caseId, { supersedes: strong.evidenceId, changeReason: '补充来源' }));
  assert.equal(m.state.evidence[strong.evidenceId].supersededBy, replacement.evidenceId);
  m.fail('evidence', evidenceArgs(caseId, { supersedes: strong.evidenceId, changeReason: '再次分叉' }), 'TAIHE_GATE_BLOCKED');
});

test('evidence: credential-like content is rejected without echo or state change', () => {
  const m = machine();
  const { caseId } = withCase(m);
  const secret = 'api_key=abcdefgh12345678';
  const result = m.fail('evidence', evidenceArgs(caseId, { test: `请联系测试，${secret}` }), 'TAIHE_SENSITIVE_INPUT');
  assert.equal(result.text.includes(secret), false);
  assert.equal(JSON.stringify(m.state).includes(secret), false);
});

test('test: inference form diagnostics and dialectic targeting', () => {
  const m = machine();
  const { caseId } = withCase(m);
  const valid = m.ok('test', inferenceArgs(caseId));
  assert.equal(valid.record.inference.wellFormed, true);
  assert.equal(valid.record.inference.counterexampleCount, 0);

  for (const mutate of [
    (args) => { args.inference.pakshadharmata = false; },
    (args) => { args.inference.sadhya = '此声'; },
    (args) => { args.inference.examples = [{ case: '反例', hasHetu: true, hasSadhya: false }]; },
    (args) => { args.inference.examples = [{ case: '无关例', hasHetu: true, hasSadhya: false }]; },
    (args) => { args.inference.examples = [{ case: '无见证', hasHetu: false, hasSadhya: true }]; },
  ]) {
    const args = inferenceArgs(caseId);
    mutate(args);
    m.fail('test', args, 'TAIHE_GATE_BLOCKED');
  }
  const noWitness = inferenceArgs(caseId);
  noWitness.inference.examples = [{ case: '无见证', hasHetu: false, hasSadhya: true }];
  const r = m.fail('test', noWitness, 'TAIHE_GATE_BLOCKED');
  assert.match(r.text, /no positive|witness/);

  const exp = m.ok('test', { caseId, kind: 'experiment', claim: '实验', falsifier: '出现 X', evidence: ['trial-1'], result: 'pass' });
  assert.equal(exp.record.result, 'pass');
  m.fail('test', { caseId, kind: 'experiment', claim: '无证据通过', falsifier: 'X', result: 'pass', evidence: [] }, 'TAIHE_GATE_BLOCKED');
  m.fail('test', { caseId, kind: 'experiment', claim: '反例却通过', falsifier: 'X', result: 'pass', evidence: ['trial'], counterexample: '已见反例' }, 'TAIHE_GATE_BLOCKED');

  m.fail('test', { caseId, kind: 'objection', claim: '无目标异议' }, 'TAIHE_INVALID_INPUT');
  m.fail('test', { caseId, kind: 'objection', claim: '指向不存在', targetId: 'nope' }, 'TAIHE_TARGET_NOT_FOUND');
  const objection = m.ok('test', { caseId, kind: 'objection', claim: '证据不足', speaker: 'alice', targetId: valid.testId });
  assert.equal(objection.record.distinctParticipant, true);
  const callersObjection = m.ok('test', { caseId, kind: 'objection', claim: '同标签自辩', targetId: valid.testId });
  assert.equal(callersObjection.record.distinctParticipant, false);
  const bob = m.ok('test', { caseId, kind: 'objection', claim: '另一异议', speaker: 'Bob', targetId: valid.testId });
  assert.equal(bob.record.distinctParticipant, true);
  const sameCase = m.ok('test', { caseId, kind: 'reply', claim: '回应', speaker: 'ALICE', targetId: objection.testId });
  assert.equal(sameCase.record.distinctParticipant, false, 'speaker comparison must be case-insensitive');
  m.fail('test', { caseId, kind: 'reply', claim: '不能直接回复证据', speaker: 'Bob', targetId: valid.testId }, 'TAIHE_INVALID_INPUT');
});

test('council: no vote fields, duplicate gates, dissent and twofold gates', () => {
  const m = machine();
  const { caseId } = withCase(m);
  const ok = m.ok('council', councilArgs(caseId));
  assert.equal(ok.record.perspectives.length, 2);
  m.fail('council', { ...councilArgs(caseId), votes: { unified: 2 } }, 'TAIHE_INVALID_INPUT');

  const dupLens = councilArgs(caseId);
  dupLens.perspectives[1].lens = dupLens.perspectives[0].lens;
  m.fail('council', dupLens, 'TAIHE_INVALID_INPUT');
  const dupProposal = councilArgs(caseId);
  dupProposal.options[1].proposal = dupProposal.options[0].proposal;
  m.fail('council', dupProposal, 'TAIHE_INVALID_INPUT');

  const openDissent = councilArgs(caseId, { status: 'recommended' });
  openDissent.dissent[0].status = 'open';
  m.fail('council', openDissent, 'TAIHE_GATE_BLOCKED');
  const unresolved = councilArgs(caseId, { status: 'recommended' });
  const blocked = m.fail('council', unresolved, 'TAIHE_GATE_BLOCKED');
  assert.match(blocked.text, /overrideReason/);
  const overridden = m.ok('council', { ...unresolved, overrideReason: '已知风险，先小范围验证' });
  assert.equal(overridden.record.status, 'recommended');

  const positiveNoEvidence = councilArgs(caseId, {
    twofold: {
      individualMaterial: { assessment: 'positive', evidence: '工具减少' },
      individualSpiritual: { assessment: 'positive', evidence: '更清晰', gap: '' },
      collectiveMaterial: { assessment: 'unknown', gap: '未测协作成本' },
      collectiveSpiritual: { assessment: 'mixed', evidence: '透明提升', gap: '仍可能误用' },
    },
  });
  delete positiveNoEvidence.twofold.individualSpiritual.evidence;
  m.fail('council', positiveNoEvidence, 'TAIHE_INVALID_INPUT');
  const unknownNoGap = councilArgs(caseId, {
    twofold: {
      individualMaterial: { assessment: 'positive', evidence: '工具减少' },
      individualSpiritual: { assessment: 'positive', evidence: '更清晰' },
      collectiveMaterial: { assessment: 'unknown' },
      collectiveSpiritual: { assessment: 'mixed', evidence: '透明提升', gap: '仍可能误用' },
    },
  });
  m.fail('council', unknownNoGap, 'TAIHE_INVALID_INPUT');
  const goodTwofold = m.ok('council', councilArgs(caseId, {
    twofold: {
      individualMaterial: { assessment: 'positive', evidence: '工具减少' },
      individualSpiritual: { assessment: 'positive', evidence: '更清晰' },
      collectiveMaterial: { assessment: 'unknown', gap: '未测协作成本' },
      collectiveSpiritual: { assessment: 'mixed', evidence: '透明提升', gap: '仍可能误用' },
    },
  }));
  assert.equal(goodTwofold.record.twofold.collectiveMaterial.assessment, 'unknown');
});

test('reflect: self, exception and repair modes with strict field separation', () => {
  const m = machine();
  const { caseId } = withCase(m);
  const selfBase = selfReflectArgs(caseId);
  const selfOk = m.ok('reflect', selfBase);
  assert.equal(selfOk.record.reflectKind, 'self');
  m.fail('reflect', { ...selfReflectArgs(caseId), safeguards: [] }, 'TAIHE_INVALID_INPUT');
  m.fail('reflect', { ...selfReflectArgs(caseId), assessment: 'unclear', correction: '' }, 'TAIHE_INVALID_INPUT');
  m.fail('reflect', { ...selfReflectArgs(caseId), norm: '不属于 self 的字段' }, 'TAIHE_INVALID_INPUT');

  const exc = m.ok('reflect', exceptionArgs(caseId));
  assert.equal(exc.record.chosenFollows, 'exception');
  m.fail('reflect', exceptionArgs(caseId, { chosen: '不存在的选项' }), 'TAIHE_INVALID_INPUT');
  m.fail('reflect', exceptionArgs(caseId, { returnToNorm: '' }), 'TAIHE_INVALID_INPUT');
  const normChosen = exceptionArgs(caseId, { chosen: '先完成测试再安装' });
  delete normChosen.returnToNorm;
  m.ok('reflect', normChosen);

  const repair = repairArgs(caseId);
  m.fail('reflect', { ...repair, earlierRecordId: 'missing-id' }, 'TAIHE_TARGET_NOT_FOUND');
  const repairOk = m.ok('reflect', { ...repair, earlierRecordId: selfOk.reflectionId });
  assert.equal(repairOk.record.earlierRecordId, selfOk.reflectionId);
});

test('act.plan and act.review: fixed criteria, complete coverage, outcome consistency', () => {
  const m = machine();
  const { caseId } = withCase(m);
  const plan = m.ok('act.plan', planArgs(caseId));
  const planBefore = structuredClone(m.state.acts[plan.planId]);

  const missing = reviewArgs(caseId, plan.planId);
  missing.criterionResults.pop();
  const missingResult = m.fail('act.review', missing, 'TAIHE_INVALID_INPUT');
  assert.match(missingResult.text, /未覆盖全部原判据/);
  const extra = reviewArgs(caseId, plan.planId);
  extra.criterionResults[1].criterion = '新增的判据';
  m.fail('act.review', extra, 'TAIHE_INVALID_INPUT');
  const duplicate = reviewArgs(caseId, plan.planId);
  duplicate.criterionResults[1].criterion = duplicate.criterionResults[0].criterion;
  m.fail('act.review', duplicate, 'TAIHE_INVALID_INPUT');
  m.fail('act.review', { ...reviewArgs(caseId, plan.planId), outcome: 'partial' }, 'TAIHE_GATE_BLOCKED');
  const observedBad = reviewArgs(caseId, plan.planId);
  observedBad.criterionResults[1].met = false;
  m.fail('act.review', observedBad, 'TAIHE_GATE_BLOCKED');
  const partialOk = m.ok('act.review', { ...observedBad, outcome: 'partial' });
  assert.equal(partialOk.record.outcome, 'partial');
  m.fail('act.review', { ...reviewArgs(caseId, 'review-does-not-exist') }, 'TAIHE_TARGET_NOT_FOUND');
  m.fail('act.review', { ...reviewArgs(caseId, partialOk.reviewId) }, 'TAIHE_INVALID_INPUT');
  assert.deepEqual(m.state.acts[plan.planId], planBefore, 'reviews must never mutate the original plan');
});

test('path: one open field, observations, proposals and conservative approval', () => {
  const m = machine();
  m.fail('path.observe', { observation: '无场域', basis: '无' }, 'TAIHE_GATE_BLOCKED');
  const open = m.ok('path.open', pathOpenArgs());
  assert.equal(open.subject, 'delivery');
  m.fail('path.open', pathOpenArgs({ title: '第二个' }), 'TAIHE_GATE_BLOCKED');
  m.ok('path.observe', { subject: 'delivery', observation: '工具列表已变化', basis: 'Tool.listTools' });
  m.fail('path.observe', { subject: 'delivery', observation: '过大', basis: 'x', meta: { big: 'x'.repeat(9000) } }, 'TAIHE_INVALID_INPUT');

  const pending = m.ok('path.propose', pathProposeArgs({ approval: 'pending' }));
  assert.equal(computeProposalStatus(m.state.paths.delivery).state, 'pending-approval');
  for (const approval of ['rejected', 'LGTM', 'maybe', '未批准?', '待批']) {
    m.ok('path.propose', pathProposeArgs({ approval }));
    assert.equal(computeProposalStatus(m.state.paths.delivery).state, 'pending-approval', approval);
  }
  m.ok('path.propose', pathProposeArgs({ approval: '已批准：owner' }));
  assert.equal(computeProposalStatus(m.state.paths.delivery).state, 'pending-verification');
  assert.equal(pending.record.approvalState, 'not-approved');
});

test('path.audit: truth table, reviewer downgrade, boundary cap and custom scope', () => {
  const m = machine();
  m.ok('path.open', pathOpenArgs());
  const ids = ['evidence', 'counterexample', 'cost', 'safety', 'handoff'];

  const self = m.ok('path.audit', auditArgs({ auditor: 'self', reviewer: 'someone' }));
  assert.equal(self.verdict, 'INCONCLUSIVE');
  assert.equal(self.record.selfAuditOnly, true);
  assert.equal(self.record.complete, true);

  const sameAuthor = m.ok('path.audit', auditArgs({ auditor: 'fresh', reviewer: 'lead', author: 'lead' }));
  assert.equal(sameAuthor.verdict, 'INCONCLUSIVE');
  assert.equal(sameAuthor.record.selfAuditOnly, true);
  const selfReviewer = m.ok('path.audit', auditArgs({ auditor: 'fresh', reviewer: 'self', author: 'lead' }));
  assert.equal(selfReviewer.record.selfAuditOnly, true);
  const missingReviewer = m.ok('path.audit', auditArgs({ auditor: 'fresh', reviewer: undefined, author: 'lead' }));
  assert.equal(missingReviewer.record.selfAuditOnly, true);

  const pass = m.ok('path.audit', auditArgs());
  assert.equal(pass.verdict, 'PASS');
  assert.equal(pass.record.complete, true);
  assert.equal(pass.record.independenceDeclared, true);

  const found = m.ok('path.audit', auditArgs({ checks: deliveryAuditChecks(ids, { cost: 'found' }) }));
  assert.equal(found.verdict, 'FAIL');
  assert.equal(found.record.complete, true);

  const incomplete = m.ok('path.audit', auditArgs({ checks: deliveryAuditChecks(ids.slice(0, 4)) }));
  assert.equal(incomplete.verdict, 'INCONCLUSIVE');
  assert.equal(incomplete.record.complete, false);
  assert.deepEqual(incomplete.record.missing, ['handoff']);
  const unchecked = m.ok('path.audit', auditArgs({ checks: deliveryAuditChecks(ids, { safety: 'unchecked' }) }));
  assert.equal(unchecked.verdict, 'INCONCLUSIVE');
  assert.equal(unchecked.record.complete, false);
  assert.deepEqual(unchecked.record.unchecked, ['safety']);

  const basisMissing = auditArgs({ checks: deliveryAuditChecks(ids, { safety: 'unchecked' }) });
  basisMissing.checks[0].basis = '';
  m.fail('path.audit', basisMissing, 'TAIHE_INVALID_INPUT');
  const basisClearMissing = auditArgs();
  delete basisClearMissing.checks[0].basis;
  m.fail('path.audit', basisClearMissing, 'TAIHE_INVALID_INPUT');
  const foundNoFix = auditArgs({ checks: deliveryAuditChecks(ids, { cost: 'found' }) });
  delete foundNoFix.checks[2].fix;
  m.fail('path.audit', foundNoFix, 'TAIHE_INVALID_INPUT');
  m.fail('path.audit', auditArgs({ checks: [...deliveryAuditChecks(ids), { id: 'coverage', status: 'clear', basis: 'out of scope' }] }), 'TAIHE_INVALID_INPUT');
  m.fail('path.audit', auditArgs({ protocol: 'custom', scope: ['evidence', 'cost'] }), 'TAIHE_INVALID_INPUT');
  const custom = m.ok('path.audit', auditArgs({ protocol: 'custom', scope: ['evidence', 'coverage', 'artifact'], checks: deliveryAuditChecks(['evidence', 'coverage', 'artifact']) }));
  assert.equal(custom.verdict, 'PASS');

  m.ok('path.open', pathOpenArgs({ subject: 'personal', requestKind: 'personal_religious', referralTo: '当地牧者', referralNextStep: '先咨询合格牧者' }));
  const personalAudit = m.ok('path.audit', auditArgs({ subject: 'personal' }));
  assert.equal(personalAudit.verdict, 'INCONCLUSIVE');
  assert.equal(personalAudit.record.boundaryCapped, true);
  m.fail('path.close', { subject: 'personal', outcome: 'delivered', summary: '完成', successResults: [{ criterion: '工具全部注册', met: true, basis: 'x' }, { criterion: '旧插件停用后调用成功', met: true, basis: 'y' }] }, 'TAIHE_GATE_BLOCKED');
});

test('path: latest audit (any auditor) binds proposals and can withdraw establishment', () => {
  const m = machine();
  m.ok('path.open', pathOpenArgs());
  const prop = m.ok('path.propose', pathProposeArgs());
  assert.equal(prop.record.proposalId, undefined);
  let status = computeProposalStatus(m.state.paths.delivery);
  assert.equal(status.state, 'pending-verification');
  const pass = m.ok('path.audit', auditArgs());
  assert.equal(pass.verdict, 'PASS');
  status = computeProposalStatus(m.state.paths.delivery);
  assert.equal(status.state, 'established-reported');
  assert.equal(status.established, true);

  const selfAfter = m.ok('path.audit', auditArgs({ auditor: 'self' }));
  assert.equal(selfAfter.verdict, 'INCONCLUSIVE');
  status = computeProposalStatus(m.state.paths.delivery);
  assert.equal(status.state, 'not-established');
  assert.match(status.reason, /latest-not-pass/);

  const wrongArtifact = m.ok('path.audit', auditArgs({ artifact: 'other-artifact' }));
  assert.equal(wrongArtifact.verdict, 'PASS');
  status = computeProposalStatus(m.state.paths.delivery);
  assert.equal(status.state, 'not-established');
  assert.match(status.reason, /artifact-mismatch/);

  const passAgain = m.ok('path.audit', auditArgs());
  assert.equal(passAgain.verdict, 'PASS');
  assert.equal(computeProposalStatus(m.state.paths.delivery).state, 'established-reported');

  const newProposal = m.ok('path.propose', pathProposeArgs({ proposal: '第二版提案', artifact: 'dsh-taihe/preset-v2' }));
  status = computeProposalStatus(m.state.paths.delivery);
  assert.equal(status.proposalId, newProposal.proposalId);
  assert.equal(status.state, 'pending-verification', 'old PASS must not certify a newer proposal');
  m.ok('path.audit', auditArgs({ artifact: 'dsh-taihe/preset-v2' }));
  assert.equal(computeProposalStatus(m.state.paths.delivery).state, 'established-reported');
});

test('path: proposal without appliedEvidence stays pending change evidence', () => {
  const m = machine();
  m.ok('path.open', pathOpenArgs());
  m.ok('path.propose', pathProposeArgs({ appliedEvidence: [] }));
  m.ok('path.audit', auditArgs());
  const status = computeProposalStatus(m.state.paths.delivery);
  assert.equal(status.state, 'pending-change-evidence');
  assert.equal(status.established, false);
});

test('path.handoff: ack, restatement, decline, needs-more, audit order and artifact matching', () => {
  const m = machine();
  m.ok('path.open', pathOpenArgs());
  const beforeAuditHandoff = m.ok('path.handoff', {
    subject: 'delivery',
    from: 'lead',
    to: 'reviewer',
    artifact: 'dsh-taihe/preset',
    next: '复核',
    receiverAck: true,
    receiverResponse: 'accepted',
    receiverRestatement: '已复述目标、证据、未竟项与停止线',
  });
  assert.equal(computeHandoffStatus(m.state.paths.delivery, beforeAuditHandoff.record).state, 'awaiting-audit');
  m.ok('path.audit', auditArgs());
  assert.equal(computeHandoffStatus(m.state.paths.delivery, beforeAuditHandoff.record).state, 'completed-reported');

  const cases = [
    [{ receiverAck: false, receiverResponse: 'accepted', receiverRestatement: '复述' }, 'awaiting-ack'],
    [{ receiverAck: true, receiverResponse: 'pending', receiverRestatement: '复述' }, 'awaiting-ack'],
    [{ receiverAck: true, receiverResponse: 'declined', receiverRestatement: '复述' }, 'declined'],
    [{ receiverAck: false, receiverResponse: 'needs_more', receiverRestatement: '复述' }, 'needs-more'],
    [{ receiverAck: true, receiverResponse: 'accepted', receiverRestatement: '' }, 'incomplete-restatement'],
  ];
  for (const [extra, expected] of cases) {
    const handoff = m.ok('path.handoff', {
      subject: 'delivery', from: 'lead', to: 'reviewer', artifact: 'dsh-taihe/preset', next: '复核', ...extra,
    });
    assert.equal(computeHandoffStatus(m.state.paths.delivery, handoff.record).state, expected, JSON.stringify(extra));
  }
  const accepted = m.ok('path.handoff', {
    subject: 'delivery', from: 'lead', to: 'reviewer', artifact: 'dsh-taihe/preset', next: '复核',
    receiverAck: true, receiverResponse: 'accepted', receiverRestatement: ['目标', '证据', '停止线'],
  });
  // Earlier audit is not after this handoff.
  assert.equal(computeHandoffStatus(m.state.paths.delivery, accepted.record).state, 'awaiting-audit');
  m.ok('path.audit', auditArgs({ artifact: 'different-artifact' }));
  assert.equal(computeHandoffStatus(m.state.paths.delivery, accepted.record).state, 'awaiting-review');
  m.ok('path.audit', auditArgs());
  assert.equal(computeHandoffStatus(m.state.paths.delivery, accepted.record).state, 'completed-reported');
  // A newer self audit withdraws completion even if an earlier independent PASS exists.
  m.ok('path.audit', auditArgs({ auditor: 'self' }));
  const withdrawn = computeHandoffStatus(m.state.paths.delivery, accepted.record);
  assert.equal(withdrawn.completed, false);
  assert.match(withdrawn.reason, /latest-not-pass/);
});

test('path.close: delivered requires all criteria, bases, no debts, latest audit not blocking', () => {
  const m = machine();
  const open = m.ok('path.open', pathOpenArgs());
  const full = [
    { criterion: '工具全部注册', met: true, basis: 'Tool.listTools' },
    { criterion: '旧插件停用后调用成功', met: true, basis: '隔离测试' },
  ];
  m.fail('path.close', { subject: 'delivery', outcome: 'delivered', summary: '完成' }, 'TAIHE_GATE_BLOCKED');
  m.fail('path.close', { subject: 'delivery', outcome: 'delivered', summary: '完成', successResults: full.slice(0, 1) }, 'TAIHE_GATE_BLOCKED');
  m.fail('path.close', { subject: 'delivery', outcome: 'delivered', summary: '完成', successResults: [{ ...full[0] }, { ...full[1], criterion: '移动后的判据' }] }, 'TAIHE_INVALID_INPUT');
  m.fail('path.close', { subject: 'delivery', outcome: 'delivered', summary: '完成', successResults: [full[0], { ...full[1], met: false }] }, 'TAIHE_GATE_BLOCKED');
  m.fail('path.close', { subject: 'delivery', outcome: 'handed_off', summary: '交接' }, 'TAIHE_INVALID_INPUT');
  const delivered = m.ok('path.close', { subject: 'delivery', outcome: 'delivered', summary: '完成并验证', successResults: full });
  assert.equal(delivered.record.closeOutcome, 'delivered');
  assert.equal(m.state.paths.delivery.open, null);
  assert.equal(m.state.paths.delivery.closedFields.length, 1);

  m.ok('path.open', pathOpenArgs({ title: '第二轮' }));
  m.ok('path.propose', pathProposeArgs());
  const failedAudit = m.ok('path.audit', auditArgs({ checks: deliveryAuditChecks(['evidence', 'counterexample', 'cost', 'safety', 'handoff'], { safety: 'found' }) }));
  assert.equal(failedAudit.verdict, 'FAIL');
  const blocked = m.fail('path.close', { subject: 'delivery', outcome: 'delivered', summary: '未修就交付', successResults: full }, 'TAIHE_GATE_BLOCKED');
  assert.match(blocked.text, /最新审计/);
  const stopped = m.ok('path.close', { subject: 'delivery', outcome: 'stopped', summary: '带着未解问题停止', debts: ['继续修复 safety'] });
  assert.equal(stopped.record.closeOutcome, 'stopped');
  assert.equal(m.state.paths.delivery.debts.length, 1);
  m.ok('path.open', pathOpenArgs({ title: '第三轮' }));
  const debtBlocked = m.fail('path.close', { subject: 'delivery', outcome: 'delivered', summary: '想忽略旧欠项', successResults: full }, 'TAIHE_GATE_BLOCKED');
  assert.match(debtBlocked.text, /未清欠项/);
  m.fail('path.open', pathOpenArgs({ requestKind: 'crisis' }), 'TAIHE_INVALID_INPUT');
});

test('idempotency: same op+key replays once, different payload conflicts, other op independent', () => {
  const m = machine();
  const args = { ...frameArgs(), requestId: 'idem-1' };
  const first = applyOp(m.state, 'frame', args, { at: AT, id: 'case-idem' });
  assert.equal(first.ok, true);
  const before = JSON.stringify(first.state);
  const replay = applyOp(first.state, 'frame', args, { at: AT, id: 'case-other' });
  assert.equal(replay.ok, true);
  assert.equal(replay.replayed, true);
  assert.equal(JSON.stringify(first.state), before);
  assert.equal(replay.state, undefined);
  const conflict = applyOp(first.state, 'frame', { ...args, title: '不同载荷' }, { at: AT, id: 'case-other' });
  assert.equal(conflict.error, 'TAIHE_IDEMPOTENCY_CONFLICT');
  const otherOp = applyOp(first.state, 'status', args, { at: AT });
  assert.equal(otherOp.ok, false, 'status is not a write op');

  // A failed call does not consume the key; a different op may reuse the id.
  const m2 = machine();
  const fail = applyOp(m2.state, 'frame', { ...args, title: '' }, { at: AT, id: 'case-bad' });
  assert.equal(fail.ok, false);
  const retry = applyOp(m2.state, 'frame', args, { at: AT, id: 'case-retry' });
  assert.equal(retry.ok, true);
  const cid = retry.caseId;
  const otherTool = applyOp(retry.state, 'evidence', { ...evidenceArgs(cid), requestId: 'idem-1' }, { at: AT, id: 'ev-idem' });
  assert.equal(otherTool.ok, true);
  assert.equal(otherTool.replayed, undefined);
});

test('request limits: arrays above maxItems are rejected with field-level feedback', () => {
  const m = machine();
  const { caseId } = withCase(m);
  const result = m.fail('evidence', evidenceArgs(caseId, { unknowns: Array.from({ length: 31 }, (_, i) => `u${i}`) }), 'TAIHE_INVALID_INPUT');
  assert.match(result.text, /unknowns/);
});

test('state normalization and views: strict session/version, selected case/path, map content', () => {
  const m = machine();
  const { caseId } = withCase(m);
  m.ok('evidence', evidenceArgs(caseId));
  m.ok('path.open', pathOpenArgs());
  const view = buildStatusView(m.state, { caseId, subject: 'delivery' });
  assert.equal(view.selectedCase.case.id, caseId);
  assert.equal(view.selectedCase.counts.evidence, 1);
  assert.equal(view.selectedPath.subject, 'delivery');
  assert.match(renderStatus(view), /太和台账总览/);
  assert.match(renderStatus(view, 'json'), /"selectedCase"/);
  assert.equal(buildStatusView(m.state, { caseId: 'missing' }).selectedCase, null);
  assert.equal(buildStatusView(m.state).totals.cases, 1);

  assert.throws(() => normalizeState({ ...m.state, version: 2 }, 'session-engine'), /version/);
  assert.throws(() => normalizeState({ ...m.state, sessionId: 'other' }, 'session-engine'), /sessionId/);
  assert.throws(() => normalizeState({ ...m.state, requests: JSON.parse('{"evil":{"__proto__":{"x":1}}}') }, 'session-engine'), /reserved/);
  assert.throws(() => normalizeState({ ...m.state, cases: [] }, 'session-engine'), /map/);

  const map = mapView();
  assert.equal(map.ops.length, 16);
  assert.equal(map.tools.length, 3);
  assert.ok(map.legacyMapping.some((entry) => entry.bundle === 'dsh-bahai'));
  assert.match(renderMap(map), /审计真值表/);
  assert.match(renderMap(map), /不移植/);
});

test('map and status schema validation does not touch disk-backed operations', () => {
  const state = initialState('s');
  assert.equal(applyOp(state, 'map', {}, { at: AT }).ok, false);
  const r = applyOp(state, 'status', { format: 'yaml' }, { at: AT });
  assert.equal(r.error, 'TAIHE_INVALID_INPUT');
  assert.equal(r.op, 'status');
});

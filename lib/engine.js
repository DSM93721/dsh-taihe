// Pure state logic for the Taihe ledger: cases, evidence, tests, councils,
// reflections, action plans/reviews, per-subject practice paths, and read-only
// views. Storage, locking, and process I/O live in store.js.
import { randomUUID } from 'node:crypto';
import {
  AUDIT_CATALOG,
  AUDIT_PROTOCOLS,
  LIMITS,
  REQUEST_KINDS,
  auditSlots,
  canonicalize,
  findSecretLike,
  hasReservedKeys,
  isPersonalKind,
  isPlainObject,
  normalizeArtifact,
  normalizeRequestId,
  normalizeSubject,
  parseApproval,
  payloadHash,
  sensitivityRank,
  sha256,
  stableStringify,
} from './core.js';
import { checkInference } from './inference.js';
import { OP_NAMES, OP_SCHEMAS, opFailure, validateOpInput } from './schemas.js';

export { canonicalize };
export const ALL_MAPS = Object.freeze(['cases', 'evidence', 'tests', 'councils', 'reflections', 'acts', 'paths', 'requests']);
export const MAX_REVISIONS = 20;

export function sessionFileStem(sessionId) {
  const raw = String(sessionId);
  const safe = raw.replace(/[^A-Za-z0-9._-]/g, '_').replace(/\.{2,}/g, '_').replace(/^[._]+/, '_').slice(0, 48) || 'session';
  return `${safe}-${sha256(raw).slice(0, 24)}`;
}

export function initialState(sessionId) {
  return {
    sessionId: String(sessionId),
    version: 1,
    order: 0,
    cases: {},
    evidence: {},
    tests: {},
    councils: {},
    reflections: {},
    acts: {},
    paths: {},
    requests: {},
  };
}

export function normalizeState(raw, sessionId) {
  if (!isPlainObject(raw)) throw new Error('ledger must be a JSON object');
  if (raw.version !== 1) throw new Error(`unsupported ledger version: ${String(raw.version)}`);
  if (raw.sessionId !== String(sessionId)) throw new Error('ledger sessionId does not match this session');
  if (hasReservedKeys(raw)) throw new Error('ledger contains reserved object keys');
  if (!Number.isInteger(raw.order) || raw.order < 0) throw new Error('ledger order must be a non-negative integer');
  for (const mapName of ALL_MAPS) {
    if (!isPlainObject(raw[mapName])) throw new Error(`ledger map is missing or invalid: ${mapName}`);
  }
  return structuredClone({ ...initialState(sessionId), ...raw, sessionId: String(sessionId), version: 1 });
}

function emit(next, fields) {
  next.order += 1;
  return { ...fields, order: next.order };
}

function isNonEmpty(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function clean(value) {
  return String(value ?? '').normalize('NFKC').trim();
}

function cleanKey(value) {
  return clean(value).toLowerCase().replace(/\s+/g, ' ');
}

function requireText(input, keys) {
  const missing = keys.filter((key) => !isNonEmpty(input[key]));
  return missing.length ? failShape(`missing or empty fields: ${missing.join(', ')}`, missing) : null;
}

function requireArrayMin(input, key, min) {
  if (!Array.isArray(input[key]) || input[key].length < min) return `args.${key} must have at least ${min} items`;
  return null;
}

function failShape(message, missing = [], invalid = []) {
  return {
    ok: false,
    error: 'TAIHE_INVALID_INPUT',
    text: message,
    missing,
    invalid: invalid.length ? invalid : [message],
  };
}

function failGate(message, extra = {}) {
  return {
    ok: false,
    error: 'TAIHE_GATE_BLOCKED',
    text: message,
    missing: [],
    invalid: [],
    ...extra,
  };
}

function notFound(message, error = 'TAIHE_NOT_FOUND', extra = {}) {
  return { ok: false, error, text: message, missing: [], invalid: [], ...extra };
}

function mustCase(next, caseId) {
  return Object.prototype.hasOwnProperty.call(next.cases, caseId) ? next.cases[caseId] : null;
}

function findRecord(next, id) {
  for (const mapName of ['evidence', 'tests', 'councils', 'reflections', 'acts']) {
    const hit = next[mapName][id];
    if (hit) return { map: mapName, record: hit };
  }
  return null;
}

function findCaseRecord(next, caseId, id) {
  for (const mapName of ['evidence', 'tests', 'councils', 'reflections', 'acts']) {
    const hit = next[mapName][id];
    if (hit && hit.caseId === caseId) return { map: mapName, record: hit };
  }
  return null;
}

function validateReferral(input, kind) {
  if (!isPersonalKind(kind)) return null;
  if (!isNonEmpty(input.referralTo) || !isNonEmpty(input.referralNextStep)) {
    return failShape('个人宗教/法律/医疗/安全/危机类事项必须给出 referralTo 与 referralNextStep；工具不提供此类裁决。', ['referralTo', 'referralNextStep']);
  }
  return null;
}

function caseContent(input) {
  const referral = isPersonalKind(input.requestKind)
    ? { referralTo: input.referralTo.trim(), referralNextStep: input.referralNextStep.trim() }
    : {};
  return {
    title: input.title.trim(),
    question: input.question.trim(),
    scope: input.scope.trim(),
    nonGoals: input.nonGoals.map(clean),
    stakeholders: input.stakeholders.map(clean),
    levels: input.levels.map((entry) => ({ level: entry.level, effect: clean(entry.effect) })),
    empiricalClaims: input.empiricalClaims.map((entry) => ({ claim: clean(entry.claim), status: entry.status })),
    valuePremises: input.valuePremises.map((entry) => ({ value: clean(entry.value), basis: clean(entry.basis) })),
    successCriteria: input.successCriteria.map(clean),
    falsifier: input.falsifier.trim(),
    stopLine: input.stopLine.trim(),
    owner: input.owner.trim(),
    requestKind: input.requestKind,
    ...referral,
  };
}

function applyFrame(next, input, opts) {
  const existing = input.caseId ? mustCase(next, input.caseId) : null;
  if (input.caseId && !existing) return notFound(`找不到案卷 ${input.caseId}；未创建新案卷。`, 'TAIHE_CASE_NOT_FOUND');
  if (!existing && input.revisionReason) return failShape('修订理由只能在修订已有案卷时提供。');
  if (existing && !isNonEmpty(input.revisionReason)) return failShape('修订案卷必须提供 revisionReason。', ['revisionReason']);
  const requestKind = input.requestKind ?? existing?.requestKind ?? 'general';
  if (!REQUEST_KINDS.includes(requestKind)) return failShape(`requestKind 无效：${String(requestKind)}`);
  if (existing && sensitivityRank(requestKind) < sensitivityRank(existing.requestKind)) {
    return failShape(`敏感边界不得降级：${existing.requestKind} → ${requestKind}。`, [], ['requestKind']);
  }
  const boundary = validateReferral({ ...input, requestKind }, requestKind);
  if (boundary) return boundary;
  const seenLevels = new Set();
  for (let index = 0; index < input.levels.length; index += 1) {
    const level = input.levels[index];
    if (!isNonEmpty(level.effect)) return failShape(`args.levels[${index}].effect 不得为空。`);
    if (seenLevels.has(level.level)) return failShape(`levels 中 level 重复：${level.level}`);
    seenLevels.add(level.level);
  }
  const criteria = input.successCriteria.map(clean);
  if (new Set(criteria.map((x) => x.toLowerCase())).size !== criteria.length) return failShape('successCriteria 不得重复。');
  const content = caseContent({ ...input, requestKind });
  if (existing) {
    if ((existing.revisions || []).length >= MAX_REVISIONS) return failShape(`修订次数已达上限 ${MAX_REVISIONS}。`, [], ['revisions']);
    const { revisions: _revisions, ...before } = existing;
    if (stableStringify(caseContent({ ...before })) === stableStringify(content)) return failShape('修订没有任何语义变化；未写入。');
    existing.revisions = [...(existing.revisions || []), { at: opts.at, reason: input.revisionReason.trim(), before }];
    Object.assign(existing, content, { updatedAt: opts.at, order: next.order + 1 });
    next.order += 1;
    return {
      ok: true,
      caseId: existing.id,
      record: structuredClone(existing),
      text: `案卷已修订：${existing.id}（v${existing.revisions.length + 1}）—「${existing.title}」。修订前的完整内容已保留。`,
    };
  }
  const caseId = opts.id;
  const record = {
    id: caseId,
    ...content,
    createdAt: opts.at,
    updatedAt: opts.at,
    order: next.order + 1,
    revisions: [],
  };
  next.order += 1;
  next.cases[caseId] = record;
  return {
    ok: true,
    caseId,
    record: structuredClone(record),
    text: `案卷已建立：${caseId} —「${record.title}」。${isPersonalKind(record.requestKind) ? `边界：${record.requestKind}；已记录转介信息，本台账不构成专业裁决。` : '这是自报工作记录，不证明问题已解决。'}`,
  };
}

function validProvenance(prov) {
  if (!prov) return null;
  if (prov.grading !== 'unknown') {
    if (!isNonEmpty(prov.gradedBy) || !isNonEmpty(prov.gradingLocator)) {
      return 'grading 非 unknown 时，必须给出具名 gradedBy 与 gradingLocator。';
    }
    if (/(?:^|\b)(self|me|ai|assistant|model|llm|gpt|chatgpt|openai|claude|deepseek|unknown|none|n\/a)(?:\b|$)|助手|本工具|本人|模型|未知|未提供/i.test(prov.gradedBy)) {
      return 'gradedBy 不能是 self/AI/助手/模型/未知等自评或未指明主体；须用具名学者、机构或出版物。';
    }
  }
  if (prov.transmission !== 'unknown' && (!Array.isArray(prov.route) || prov.route.length === 0)) {
    return 'transmission 非 unknown 时，route 不得为空。';
  }
  return null;
}

function applyEvidence(next, input, opts) {
  const current = mustCase(next, input.caseId);
  if (!current) return notFound(`找不到案卷 ${input.caseId}；未记录证据。`, 'TAIHE_CASE_NOT_FOUND');
  const ids = new Set();
  const claims = input.claims.map((entry, index) => {
    const id = entry.id ? entry.id.trim() : `c${index + 1}`;
    if (ids.has(id)) return { error: `claims[${index}].id 重复：${id}` };
    ids.add(id);
    return {
      id,
      claim: entry.claim.trim(),
      kind: entry.kind,
      source: entry.source.trim(),
      access: entry.access,
      check: entry.check,
      ...(entry.speaker ? { speaker: entry.speaker.trim() } : {}),
    };
  });
  if (claims.some((entry) => entry.error)) return failShape(claims.find((entry) => entry.error).error);
  const hasTradition = claims.some((entry) => entry.kind === 'tradition' || entry.kind === 'testimony');
  if (claims.some((entry) => entry.kind === 'tradition') && !input.provenance) {
    return failShape('claim.kind=tradition 必须同时提供 provenance（集本、定位、路线、鉴评归属）。', ['provenance']);
  }
  const provError = validProvenance(input.provenance);
  if (provError) return failShape(provError, ['provenance']);
  if (input.stance === 'established') {
    const weak = claims.filter((entry) => entry.access !== 'direct'
      || entry.check !== 'corroborated'
      || entry.kind === 'inference'
      || entry.kind === 'assumption'
      || entry.check === 'contradicted');
    if (weak.length) {
      return failGate('established 被拒绝：要求每条主张都为 direct + corroborated，且不得是 inference/assumption 或 contradicted。请降为 provisional/unresolved。', { blocked: ['stance'] });
    }
  }
  if (input.supersedes) {
    if (!isNonEmpty(input.changeReason)) return failShape('supersedes 时必须给 changeReason。', ['changeReason']);
    const old = next.evidence[input.supersedes];
    if (!old) return notFound(`找不到被取代的 evidence：${input.supersedes}。`, 'TAIHE_TARGET_NOT_FOUND');
    if (old.caseId !== input.caseId) return failShape('supersedes 只能指向同一案卷的 evidence。');
    if (old.supersededBy) return failGate(`evidence ${input.supersedes} 已被 ${old.supersededBy} 取代，不能再次分叉。`, { blocked: ['supersedes'] });
  }
  const id = opts.id;
  const record = {
    id,
    caseId: input.caseId,
    kind: 'evidence',
    claims,
    ...(input.provenance ? { provenance: structuredClone(input.provenance) } : {}),
    counterEvidence: input.counterEvidence.map(clean),
    unknowns: input.unknowns.map(clean),
    test: input.test.trim(),
    provisional: input.provisional.trim(),
    stance: input.stance,
    ...(input.supersedes ? { supersedes: input.supersedes, changeReason: input.changeReason.trim() } : {}),
    at: opts.at,
    order: next.order + 1,
  };
  next.order += 1;
  next.evidence[id] = record;
  if (input.supersedes) next.evidence[input.supersedes].supersededBy = id;
  return {
    ok: true,
    caseId: input.caseId,
    evidenceId: id,
    record: structuredClone(record),
    text: `明证已记录：${id}（${claims.length} 条主张，stance=${record.stance}）${input.provenance ? '，含传述出处（所报，未核验）' : ''}。${hasTradition ? '来源与鉴评归属均为自报。' : ''}`,
  };
}

function applyTest(next, input, opts) {
  const current = mustCase(next, input.caseId);
  if (!current) return notFound(`找不到案卷 ${input.caseId}；未记录论证/检验。`, 'TAIHE_CASE_NOT_FOUND');
  const speaker = input.speaker?.trim() || 'caller';
  const dialectical = ['objection', 'reply', 'distinction', 'concession'].includes(input.kind);
  let target = null;
  if (dialectical) {
    if (!input.targetId) return failShape(`${input.kind} 必须提供 targetId。`, ['targetId']);
    const hit = findCaseRecord(next, input.caseId, input.targetId);
    if (!hit) return notFound(`targetId ${input.targetId} 不在当前案卷中。`, 'TAIHE_TARGET_NOT_FOUND');
    if ((hit.map === 'tests') && ['reply', 'concession'].includes(input.kind) && hit.record.testKind !== 'objection') {
      return failShape(`reply/concession 的 target 必须是 objection；收到 ${hit.record.testKind || hit.record.kind}。`);
    }
    target = hit.record;
  } else if (input.targetId) {
    const hit = findCaseRecord(next, input.caseId, input.targetId);
    if (!hit) return notFound(`targetId ${input.targetId} 不在当前案卷中。`, 'TAIHE_TARGET_NOT_FOUND');
    target = hit.record;
  }
  let inference = null;
  if (input.kind === 'inference') {
    if (!input.inference) return failShape('kind=inference 时必须提供 inference 结构。', ['inference']);
    const verdict = checkInference(input.inference);
    if (!verdict.wellFormed) {
      return failGate(`比量形式未通过：${verdict.defects.join('；')}。`, { blocked: ['inference'], defects: verdict.defects });
    }
    inference = { ...structuredClone(input.inference), ...verdict };
  }
  if (input.kind === 'experiment' && !isNonEmpty(input.falsifier)) return failShape('kind=experiment 时必须提供 falsifier。', ['falsifier']);
  const result = input.result ?? 'pending';
  const evidence = Array.isArray(input.evidence) ? input.evidence.map(clean) : [];
  if (result === 'pass' && evidence.length === 0) {
    return failGate('result=pass 被拒绝：检验/实验通过必须至少给出一条 evidence。', { blocked: ['result'] });
  }
  if (result === 'pass' && isNonEmpty(input.counterexample)) {
    return failGate('result=pass 与已记录反例冲突；请改为 fail/inconclusive 或删除反例。', { blocked: ['result', 'counterexample'] });
  }
  let distinctParticipant = false;
  let targetSpeaker = null;
  if (target) {
    targetSpeaker = target.speaker || target.author || target.from || 'caller';
    distinctParticipant = speaker.toLowerCase() !== 'caller' && speaker.toLowerCase() !== targetSpeaker.toLowerCase();
  }
  const id = opts.id;
  const record = {
    id,
    caseId: input.caseId,
    kind: 'test',
    testKind: input.kind,
    claim: input.claim.trim(),
    speaker,
    ...(input.targetId ? { targetId: input.targetId, targetSpeaker } : {}),
    ...(inference ? { inference } : {}),
    ...(input.falsifier ? { falsifier: input.falsifier.trim() } : {}),
    evidence,
    result,
    ...(isNonEmpty(input.counterexample) ? { counterexample: input.counterexample.trim() } : {}),
    distinctParticipant,
    at: opts.at,
    order: next.order + 1,
  };
  next.order += 1;
  next.tests[id] = record;
  const note = dialectical
    ? (distinctParticipant ? `发言者 ${speaker} 与目标发言者 ${targetSpeaker} 不同（均为自报标签，未验证身份）。` : '这是同一发言者标签内的自辩/内省，不计为另一位独立参与者。')
    : (input.kind === 'inference' ? '比量只通过形式检查；前提真实性与遍充仍须另行检验。' : '记录不等于结论为真。');
  return {
    ok: true,
    caseId: input.caseId,
    testId: id,
    record: structuredClone(record),
    text: `论证/检验已记录：${id}（${input.kind}，result=${result}）。${note}`,
  };
}

function applyCouncil(next, input, opts) {
  const current = mustCase(next, input.caseId);
  if (!current) return notFound(`找不到案卷 ${input.caseId}；未记录磋商。`, 'TAIHE_CASE_NOT_FOUND');
  const lensSeen = new Set();
  const claimSeen = new Set();
  for (const [index, perspective] of input.perspectives.entries()) {
    const lens = cleanKey(perspective.lens);
    const claim = cleanKey(perspective.claim);
    if (lensSeen.has(lens)) return failShape(`perspectives[${index}].lens 重复：${perspective.lens}`);
    if (claimSeen.has(claim)) return failShape(`perspectives[${index}].claim 与其他视角相同。`);
    lensSeen.add(lens);
    claimSeen.add(claim);
  }
  const proposalSeen = new Set();
  for (const [index, option] of input.options.entries()) {
    const proposal = cleanKey(option.proposal);
    if (proposalSeen.has(proposal)) return failShape(`options[${index}].proposal 重复。`);
    proposalSeen.add(proposal);
  }
  const affectedSeen = new Set();
  for (const [index, entry] of input.affected.entries()) {
    const who = cleanKey(entry.who);
    if (affectedSeen.has(who)) return failShape(`affected[${index}].who 重复：${entry.who}`);
    affectedSeen.add(who);
  }
  if (input.twofold) {
    const cells = ['individualMaterial', 'individualSpiritual', 'collectiveMaterial', 'collectiveSpiritual'];
    for (const cellName of cells) {
      const cell = input.twofold[cellName];
      if (!cell) return failShape(`twofold.${cellName} 缺失。`, [`twofold.${cellName}`]);
      const evidence = isNonEmpty(cell.evidence);
      const gap = isNonEmpty(cell.gap);
      if (cell.assessment === 'positive' && !evidence) return failShape(`twofold.${cellName}: positive 必须有 evidence。`);
      if ((cell.assessment === 'mixed' || cell.assessment === 'negative') && (!evidence || !gap)) return failShape(`twofold.${cellName}: ${cell.assessment} 必须有 evidence 与 gap。`);
      if (cell.assessment === 'unknown' && !gap) return failShape(`twofold.${cellName}: unknown 必须有 gap。`);
    }
  }
  if (input.status === 'recommended') {
    if (input.dissent.some((entry) => entry.status === 'open')) {
      return failGate('recommended 被拒绝：仍有 open 异议；请先逐条回应或降为 provisional/open。', { blocked: ['dissent.open'] });
    }
    if (input.dissent.some((entry) => entry.status === 'unresolved') && !isNonEmpty(input.overrideReason)) {
      return failGate('recommended 被拒绝：仍有 unresolved 异议，必须提供 overrideReason。', { blocked: ['overrideReason'] });
    }
  }
  const id = opts.id;
  const record = {
    id,
    caseId: input.caseId,
    kind: 'council',
    question: input.question.trim(),
    commonGround: input.commonGround.trim(),
    perspectives: input.perspectives.map((entry) => ({ lens: entry.lens.trim(), claim: entry.claim.trim(), reason: entry.reason.trim(), interest: entry.interest.trim() })),
    options: input.options.map((entry) => ({ proposal: entry.proposal.trim(), benefit: entry.benefit.trim(), cost: entry.cost.trim(), evidence: entry.evidence.trim() })),
    affected: input.affected.map((entry) => ({ who: entry.who.trim(), standing: entry.standing, benefits: entry.benefits.trim(), costs: entry.costs.trim(), risk: entry.risk.trim(), power: entry.power })),
    unheard: input.unheard.map(clean),
    dissent: input.dissent.map((entry) => ({ concern: entry.concern.trim(), lens: entry.lens.trim(), status: entry.status, response: entry.response.trim() })),
    synthesis: input.synthesis.trim(),
    status: input.status,
    ...(input.overrideReason ? { overrideReason: input.overrideReason.trim() } : {}),
    nextStep: input.nextStep.trim(),
    reviewTrigger: input.reviewTrigger.trim(),
    ...(input.twofold ? { twofold: structuredClone(input.twofold) } : {}),
    at: opts.at,
    order: next.order + 1,
  };
  next.order += 1;
  next.councils[id] = record;
  return {
    ok: true,
    caseId: input.caseId,
    councilId: id,
    record: structuredClone(record),
    text: `磋商已记录：${id}（${input.perspectives.length} 视角 / ${input.options.length} 备选；status=${input.status}）。异议逐条保留，不计票、不选胜方。`,
  };
}

const REFLECT_COMMON = new Set(['requestId', 'caseId', 'kind']);
const REFLECT_FIELDS = {
  self: new Set(['act', 'claim', 'interest', 'excuse', 'power', 'costBearers', 'counterEvidence', 'affected', 'ifUnobserved', 'relinquish', 'safeguards', 'falsifier', 'assessment', 'correction']),
  exception: new Set(['norm', 'exception', 'options', 'chosen', 'justification', 'falsifier', 'returnToNorm', 'reviewPlan', 'affected', 'consulted']),
  repair: new Set(['earlier', 'trigger', 'error', 'harm', 'correction', 'repairStatus', 'repair', 'nextTest', 'earlierRecordId']),
};

function applyReflect(next, input, opts) {
  const current = mustCase(next, input.caseId);
  if (!current) return notFound(`找不到案卷 ${input.caseId}；未记录省察。`, 'TAIHE_CASE_NOT_FOUND');
  const kind = input.kind;
  const allowed = REFLECT_FIELDS[kind];
  const extras = Object.keys(input).filter((key) => !REFLECT_COMMON.has(key) && !allowed.has(key));
  if (extras.length) return failShape(`kind=${kind} 不接受这些字段：${extras.join(', ')}。`);
  let record;
  if (kind === 'self') {
    const missing = ['act', 'claim', 'interest', 'excuse', 'power', 'counterEvidence', 'relinquish', 'falsifier', 'assessment'].filter((key) => !isNonEmpty(input[key]));
    if (!Array.isArray(input.affected) || input.affected.length < 1) missing.push('affected');
    if (!Array.isArray(input.costBearers) || input.costBearers.length < 1) missing.push('costBearers');
    if (!Array.isArray(input.safeguards) || input.safeguards.length < 1) missing.push('safeguards');
    if (missing.length) return failShape(`kind=self 缺少：${missing.join(', ')}。`, missing);
    if (input.assessment !== 'aligned' && !isNonEmpty(input.correction)) return failShape('assessment 非 aligned 时必须给 correction。', ['correction']);
    record = {
      kind: 'reflect',
      reflectKind: 'self',
      act: input.act.trim(),
      claim: input.claim.trim(),
      interest: input.interest.trim(),
      excuse: input.excuse.trim(),
      power: input.power.trim(),
      costBearers: input.costBearers.map(clean),
      counterEvidence: input.counterEvidence.trim(),
      affected: input.affected.map(clean),
      ...(input.ifUnobserved ? { ifUnobserved: input.ifUnobserved.trim() } : {}),
      relinquish: input.relinquish.trim(),
      safeguards: input.safeguards.map(clean),
      falsifier: input.falsifier.trim(),
      assessment: input.assessment,
      ...(input.correction ? { correction: input.correction.trim() } : {}),
    };
  } else if (kind === 'exception') {
    const missing = ['norm', 'exception', 'chosen', 'justification', 'falsifier', 'reviewPlan'].filter((key) => !isNonEmpty(input[key]));
    if (!Array.isArray(input.affected) || input.affected.length < 1) missing.push('affected');
    if (!Array.isArray(input.options) || input.options.length < 2 || input.options.length > 6) missing.push('options');
    if (missing.length) return failShape(`kind=exception 缺少或不合规：${missing.join(', ')}。`, missing);
    const actions = input.options.map((entry) => cleanKey(entry.action));
    if (new Set(actions).size !== actions.length) return failShape('options.action 不得重复。');
    const chosenKey = cleanKey(input.chosen);
    const chosenIndex = actions.indexOf(chosenKey);
    if (chosenIndex < 0) return failShape('chosen 必须与 options 中一条 action 完全一致。', ['chosen']);
    const chosenOption = input.options[chosenIndex];
    if (chosenOption.follows === 'exception' && !isNonEmpty(input.returnToNorm)) {
      return failShape('选择行权（follows=exception）时必须给 returnToNorm（复原条件）。', ['returnToNorm']);
    }
    record = {
      kind: 'reflect',
      reflectKind: 'exception',
      norm: input.norm.trim(),
      exception: input.exception.trim(),
      options: input.options.map((entry) => ({ action: entry.action.trim(), follows: entry.follows, risk: entry.risk.trim() })),
      chosen: input.chosen.trim(),
      chosenFollows: chosenOption.follows,
      justification: input.justification.trim(),
      falsifier: input.falsifier.trim(),
      ...(input.returnToNorm ? { returnToNorm: input.returnToNorm.trim() } : {}),
      reviewPlan: input.reviewPlan.trim(),
      affected: input.affected.map(clean),
      ...(input.consulted ? { consulted: input.consulted.map(clean) } : {}),
    };
  } else {
    const missing = ['earlier', 'trigger', 'error', 'harm', 'correction', 'repairStatus', 'repair', 'nextTest'].filter((key) => !isNonEmpty(input[key]));
    if (missing.length) return failShape(`kind=repair 缺少：${missing.join(', ')}。`, missing);
    if (input.earlierRecordId && !findCaseRecord(next, input.caseId, input.earlierRecordId)) {
      return notFound(`earlierRecordId ${input.earlierRecordId} 不在当前案卷中。`, 'TAIHE_TARGET_NOT_FOUND');
    }
    record = {
      kind: 'reflect',
      reflectKind: 'repair',
      earlier: input.earlier.trim(),
      ...(input.earlierRecordId ? { earlierRecordId: input.earlierRecordId } : {}),
      trigger: input.trigger.trim(),
      error: input.error.trim(),
      harm: input.harm.trim(),
      correction: input.correction.trim(),
      repairStatus: input.repairStatus,
      repair: input.repair.trim(),
      nextTest: input.nextTest.trim(),
    };
  }
  const id = opts.id;
  const full = { id, caseId: input.caseId, ...record, at: opts.at, order: next.order + 1 };
  next.order += 1;
  next.reflections[id] = full;
  const label = kind === 'self' ? `自省（assessment=${full.assessment}，自评不等于验证）` : kind === 'exception' ? `经权（所选=${full.chosen}，${full.chosenFollows === 'exception' ? '行权，已留复原条件' : '守常'}）` : `修复（${full.repairStatus}，自报）`;
  return { ok: true, caseId: input.caseId, reflectionId: id, record: structuredClone(full), text: `省察已记录：${id} — ${label}。` };
}

function applyActPlan(next, input, opts) {
  const current = mustCase(next, input.caseId);
  if (!current) return notFound(`找不到案卷 ${input.caseId}；未记录计划。`, 'TAIHE_CASE_NOT_FOUND');
  const criteria = input.fruitCriteria.map(clean);
  if (new Set(criteria.map((x) => x.toLowerCase())).size !== criteria.length) return failShape('fruitCriteria 不得重复。');
  const id = opts.id;
  const record = {
    id,
    caseId: input.caseId,
    kind: 'plan',
    judgment: input.judgment.trim(),
    action: input.action.trim(),
    owner: input.owner.trim(),
    due: input.due.trim(),
    verification: input.verification.trim(),
    fruitCriteria: criteria,
    falsifier: input.falsifier.trim(),
    stopLine: input.stopLine.trim(),
    reviewAt: input.reviewAt.trim(),
    at: opts.at,
    order: next.order + 1,
  };
  next.order += 1;
  next.acts[id] = record;
  return { ok: true, caseId: input.caseId, planId: id, record: structuredClone(record), text: `行动计划已记录：${id}（${criteria.length} 条判据已固定；计划不等于已发生）。` };
}

function applyActReview(next, input, opts) {
  const current = mustCase(next, input.caseId);
  if (!current) return notFound(`找不到案卷 ${input.caseId}；未记录复核。`, 'TAIHE_CASE_NOT_FOUND');
  const plan = next.acts[input.reviewOf];
  if (!plan) return notFound(`找不到计划 ${input.reviewOf}；复核必须指向已有 act.plan。`, 'TAIHE_TARGET_NOT_FOUND');
  if (plan.caseId !== input.caseId) return failShape('reviewOf 只能指向同一案卷的计划。');
  if (plan.kind !== 'plan') return failShape('reviewOf 必须指向 act.plan 记录，不能复核复核。');
  const planCriteria = plan.fruitCriteria.map(clean);
  const planKeys = new Set(planCriteria.map((x) => x.toLowerCase()));
  const seen = new Map();
  for (const [index, entry] of input.criterionResults.entries()) {
    const key = clean(entry.criterion).toLowerCase();
    if (seen.has(key)) return failShape(`criterionResults[${index}] 重复覆盖判据。`);
    if (!planKeys.has(key)) return failShape(`criterionResults[${index}] 不在原计划判据中：不得新增/改写判据。`);
    seen.set(key, { criterion: clean(entry.criterion), met: entry.met, basis: clean(entry.basis) });
  }
  const missing = planCriteria.filter((criterion) => !seen.has(criterion.toLowerCase()));
  if (missing.length) return failShape(`复核未覆盖全部原判据；缺少：${missing.join(' | ')}`, [], ['criterionResults']);
  const metCount = [...seen.values()].filter((entry) => entry.met).length;
  const unmetCount = seen.size - metCount;
  const outcome = input.outcome;
  const mismatch = (outcome === 'observed' && unmetCount > 0)
    || (outcome === 'partial' && !(metCount > 0 && unmetCount > 0))
    || (outcome === 'not-observed' && metCount > 0);
  if (mismatch) {
    return failGate(`outcome=${outcome} 与逐条 met 不一致（met ${metCount} / unmet ${unmetCount}）；请如实选择 observed/partial/not-observed/too-early。`, { blocked: ['outcome'] });
  }
  const id = opts.id;
  const record = {
    id,
    caseId: input.caseId,
    kind: 'review',
    reviewOf: input.reviewOf,
    outcome,
    criterionResults: [...seen.values()],
    evidence: input.evidence.map(clean),
    followUp: input.followUp.trim(),
    originalCriteria: [...plan.fruitCriteria],
    at: opts.at,
    order: next.order + 1,
  };
  next.order += 1;
  next.acts[id] = record;
  return {
    ok: true,
    caseId: input.caseId,
    reviewId: id,
    record: structuredClone(record),
    text: `行动复核已记录：${id} → ${input.reviewOf}（outcome=${outcome}；${metCount}/${seen.size} 条判据 met）。原计划与判据未改动。`,
  };
}

// ---------------------------------------------------------------------------
// Path ledger: per-subject practice, proposal, audit, and handoff lifecycle.
// ---------------------------------------------------------------------------

function ensurePath(next, subject) {
  if (!next.paths[subject]) {
    next.paths[subject] = {
      subject,
      order: next.order,
      open: null,
      closedFields: [],
      observations: [],
      proposals: [],
      audits: [],
      handoffs: [],
      debts: [],
    };
  }
  return next.paths[subject];
}

function requireOpenPath(next, subject) {
  const path = next.paths[subject];
  if (!path || !path.open) return null;
  return path;
}

function subjectOf(input) {
  return normalizeSubject(input.subject);
}

function applyPathOpen(next, input, opts) {
  const normalized = subjectOf(input);
  if (!normalized.ok) return failShape(normalized.error, ['subject']);
  const subject = normalized.subject;
  const requestKind = input.requestKind ?? 'general';
  const boundary = validateReferral({ ...input, requestKind }, requestKind);
  if (boundary) return boundary;
  if (next.paths[subject]?.open) return failGate(`subject=${subject} 已有开放场域；请先 close，或另开新 subject。`, { blocked: ['open'] });
  const criteria = input.successCriteria.map(clean);
  if (new Set(criteria.map((x) => x.toLowerCase())).size !== criteria.length) return failShape('successCriteria 不得重复。');
  const path = ensurePath(next, subject);
  const order = next.order + 1;
  const field = {
    id: opts.id,
    title: input.title.trim(),
    purpose: input.purpose.trim(),
    scope: input.scope.map(clean),
    nonGoals: input.nonGoals.map(clean),
    successCriteria: criteria,
    stopLine: input.stopLine.trim(),
    owner: input.owner.trim(),
    requestKind,
    ...(isPersonalKind(requestKind) ? { referralTo: input.referralTo.trim(), referralNextStep: input.referralNextStep.trim() } : {}),
    openedAt: opts.at,
    openedOrder: order,
  };
  next.order = order;
  path.open = field;
  path.order = order;
  return {
    ok: true,
    subject,
    fieldId: field.id,
    record: structuredClone(field),
    text: `开放场域已建立：subject=${subject} —「${field.title}」（${field.successCriteria.length} 条成功判据）。每个 subject 同时只允许一个开放场域；${isPersonalKind(requestKind) ? `边界：${requestKind}，交付被禁用并已记转介信息。` : '这是自报实践记录，不是成就或效果证明。'}`,
  };
}

function applyPathObserve(next, input, opts) {
  const normalized = subjectOf(input);
  if (!normalized.ok) return failShape(normalized.error, ['subject']);
  const subject = normalized.subject;
  const path = requireOpenPath(next, subject);
  if (!path) return failGate(`subject=${subject} 没有开放场域；请先 path.open。`, { blocked: ['open'] });
  let meta = null;
  if (input.meta !== undefined) {
    if (!isPlainObject(input.meta)) return failShape('meta 必须是 JSON 对象。', ['meta']);
    if (Object.keys(input.meta).length > 30) return failShape('meta 顶层键不得超过 30 个。', ['meta']);
    const bytes = Buffer.byteLength(JSON.stringify(input.meta), 'utf8');
    if (bytes > 8000) return failShape('meta 超过 8000 字节上限。', ['meta']);
    meta = structuredClone(input.meta);
  }
  const order = next.order + 1;
  const record = {
    id: opts.id,
    kind: 'observation',
    observation: input.observation.trim(),
    basis: input.basis.trim(),
    ...(input.frame ? { frame: input.frame } : {}),
    ...(input.hindrance ? { hindrance: input.hindrance } : {}),
    evidence: (input.evidence || []).map(clean),
    notObserved: (input.notObserved || []).map(clean),
    ...(input.next ? { next: input.next.trim() } : {}),
    ...(meta ? { meta } : {}),
    at: opts.at,
    order,
  };
  next.order = order;
  path.order = order;
  path.observations.push(record);
  return {
    ok: true,
    subject,
    observationId: record.id,
    record: structuredClone(record),
    text: `观察已记录：${record.id}（subject=${subject}，自报，未验证）。${record.evidence.length ? `证据引用 ${record.evidence.length} 条。` : '未附外部证据。'}${record.notObserved.length ? ` 显式未测 ${record.notObserved.length} 项。` : ''}`,
  };
}

function proposalFieldsValid(proposal) {
  const required = ['artifact', 'diagnosis', 'proposal', 'falsifier', 'rollback', 'owner', 'stopLine', 'approval'];
  return !!proposal && required.every((key) => isNonEmpty(proposal[key])) && Array.isArray(proposal.evidence) && proposal.evidence.length > 0;
}

function applyPathPropose(next, input, opts) {
  const normalized = subjectOf(input);
  if (!normalized.ok) return failShape(normalized.error, ['subject']);
  const subject = normalized.subject;
  const path = requireOpenPath(next, subject);
  if (!path) return failGate(`subject=${subject} 没有开放场域；请先 path.open。`, { blocked: ['open'] });
  const order = next.order + 1;
  const approval = parseApproval(input.approval);
  const record = {
    id: opts.id,
    kind: 'proposal',
    artifact: input.artifact.trim(),
    ...(input.lane ? { lane: input.lane.trim() } : {}),
    diagnosis: input.diagnosis.trim(),
    proposal: input.proposal.trim(),
    falsifier: input.falsifier.trim(),
    rollback: input.rollback.trim(),
    owner: input.owner.trim(),
    stopLine: input.stopLine.trim(),
    approval: input.approval.trim(),
    approvalState: approval.state,
    evidence: input.evidence.map(clean),
    appliedEvidence: (input.appliedEvidence || []).map(clean),
    at: opts.at,
    order,
  };
  next.order = order;
  path.order = order;
  path.proposals.push(record);
  return {
    ok: true,
    subject,
    proposalId: record.id,
    record: structuredClone(record),
    text: `提案已记录：${record.id}（artifact=${record.artifact}；approval=${approval.state}）。工具不应用提案；只有后续自报独立完整 PASS 审计且 artifact/order 匹配，并在有 appliedEvidence 时才显示“已立（自报，未验证）”。`,
  };
}

function applyPathAudit(next, input, opts) {
  const normalized = subjectOf(input);
  if (!normalized.ok) return failShape(normalized.error, ['subject']);
  const subject = normalized.subject;
  const path = requireOpenPath(next, subject);
  if (!path) return failGate(`subject=${subject} 没有开放场域；请先 path.open。`, { blocked: ['open'] });
  const protocol = input.protocol;
  if (protocol !== 'custom' && Array.isArray(input.scope) && input.scope.length > 0) {
    const fixed = AUDIT_PROTOCOLS[protocol];
    if (fixed && (input.scope.length !== fixed.length || input.scope.some((id, index) => id !== fixed[index]))) {
      return failShape('固定 protocol 不接受不同的 scope；scope 仅用于 protocol=custom。', ['scope']);
    }
  }
  const slotResult = auditSlots(protocol, input.scope);
  if (!slotResult.ok) return failShape(slotResult.error, ['protocol', 'scope']);
  const slots = slotResult.slots;
  const allowed = new Set(slots);
  const byId = new Map();
  for (const [index, check] of input.checks.entries()) {
    if (!AUDIT_CATALOG.includes(check.id)) return failShape(`checks[${index}].id 不在审计目录中。`);
    if (!allowed.has(check.id)) return failShape(`checks[${index}].id=${check.id} 不在本次协议范围内。`, [`checks[${index}].id`]);
    if (byId.has(check.id)) return failShape(`checks 中 id 重复：${check.id}。`);
    const basis = check.basis?.trim() || '';
    const finding = check.finding?.trim() || '';
    const fix = check.fix?.trim() || '';
    if ((check.status === 'clear' || check.status === 'found') && !basis) return failShape(`checks[${index}]（${check.id}）status=${check.status} 时必须给 basis。`);
    if (check.status === 'found' && (!finding || !fix)) return failShape(`checks[${index}]（${check.id}）status=found 时必须给 finding 与 fix。`);
    byId.set(check.id, { id: check.id, status: check.status, basis, finding, fix });
  }
  const missing = slots.filter((id) => !byId.has(id));
  const unchecked = slots.filter((id) => byId.get(id)?.status === 'unchecked');
  const anyFound = [...byId.values()].some((entry) => entry.status === 'found');
  const complete = missing.length === 0 && unchecked.length === 0;
  const author = input.author?.trim() || 'caller';
  const reviewer = input.reviewer?.trim() || '';
  const auditor = input.auditor || 'self';
  const selfAuditOnly = auditor === 'self' || !reviewer || reviewer.toLowerCase() === 'self' || reviewer.toLowerCase() === author.toLowerCase();
  const independenceDeclared = !selfAuditOnly && (auditor === 'other' || auditor === 'fresh');
  const boundaryCapped = isPersonalKind(path.open.requestKind);
  let verdict;
  if (anyFound) verdict = 'FAIL';
  else if (!complete) verdict = 'INCONCLUSIVE';
  else if (selfAuditOnly || !independenceDeclared) verdict = 'INCONCLUSIVE';
  else if (boundaryCapped) verdict = 'INCONCLUSIVE';
  else verdict = 'PASS';
  const order = next.order + 1;
  const record = {
    id: opts.id,
    kind: 'audit',
    artifact: input.artifact.trim(),
    protocol,
    scope: [...slots],
    checks: [...byId.values()],
    auditor,
    reviewer: reviewer || 'self',
    author,
    selfAuditOnly,
    independenceDeclared,
    boundaryCapped,
    complete,
    missing,
    unchecked,
    anyFound,
    verdict,
    canSupport: verdict === 'PASS',
    at: opts.at,
    order,
  };
  next.order = order;
  path.order = order;
  path.audits.push(record);
  const reason = anyFound ? '存在 found 未解项（任何 found 都判 FAIL，与审计者身份/覆盖无关）'
    : !complete ? `审计不完整（缺少 ${missing.length}，unchecked ${unchecked.length}）`
      : (selfAuditOnly || !independenceDeclared) ? '自审或复核者与作者相同/缺省，只能 INCONCLUSIVE'
        : boundaryCapped ? '个人/危机边界场域不得在此取得 PASS，只能 INCONCLUSIVE 并转介'
          : '完整、自报独立、无 found';
  return {
    ok: true,
    subject,
    auditId: record.id,
    verdict,
    complete,
    canSupport: record.canSupport,
    record: structuredClone(record),
    text: `审计已记录：${record.id}（artifact=${record.artifact}，protocol=${protocol}）→ verdict=${verdict}，complete=${complete}，missing=[${missing.join(', ')}]，unchecked=[${unchecked.join(', ')}]。${reason}。PASS 只是自报形式判定，未独立验证。`,
  };
}

function normalizeRestatement(value) {
  if (typeof value === 'string') return value.trim() ? [value.trim()] : [];
  if (Array.isArray(value)) return value.map((entry) => String(entry).trim()).filter(Boolean);
  return [];
}

function applyPathHandoff(next, input, opts) {
  const normalized = subjectOf(input);
  if (!normalized.ok) return failShape(normalized.error, ['subject']);
  const subject = normalized.subject;
  const path = requireOpenPath(next, subject);
  if (!path) return failGate(`subject=${subject} 没有开放场域；请先 path.open。`, { blocked: ['open'] });
  const receiverAck = input.receiverAck === true;
  const receiverResponse = input.receiverResponse ?? (receiverAck ? 'accepted' : 'pending');
  const restatement = normalizeRestatement(input.receiverRestatement);
  const order = next.order + 1;
  const record = {
    id: opts.id,
    kind: 'handoff',
    from: input.from.trim(),
    to: input.to.trim(),
    artifact: input.artifact.trim(),
    next: input.next.trim(),
    unfinished: (input.unfinished || []).map(clean),
    receiver: input.receiver?.trim() || null,
    receiverAck,
    receiverResponse,
    receiverRestatement: restatement,
    ...(input.receiverTestResult !== undefined ? { receiverTestResult: structuredClone(input.receiverTestResult) } : {}),
    debts: (input.debts || []).map(clean),
    at: opts.at,
    order,
  };
  next.order = order;
  path.order = order;
  path.handoffs.push(record);
  record.debts.forEach((text, index) => {
    path.debts.push({ id: `debt-${record.id}-${index + 1}`, text, sourceHandoffId: record.id, at: opts.at, order });
  });
  return {
    ok: true,
    subject,
    handoffId: record.id,
    record: structuredClone(record),
    text: `交接已记录：${record.id}（${record.from} → ${record.to}，artifact=${record.artifact}；response=${receiverResponse}，ack=${receiverAck}，复述 ${restatement.length} 条）。完成状态由最新审计与接收者声明共同计算；全部为自报。`,
  };
}

function latestByOrder(list) {
  if (!Array.isArray(list) || list.length === 0) return null;
  return list.reduce((best, item) => (item.order > best.order ? item : best), list[0]);
}

function latestAuditGate(path, afterOrder, artifact) {
  const latest = latestByOrder(path.audits);
  if (!latest || latest.order <= afterOrder) return { state: 'awaiting-audit', audit: latest };
  if (latest.anyFound || latest.verdict === 'FAIL') return { state: 'latest-fail', audit: latest };
  if (latest.verdict !== 'PASS') return { state: 'latest-not-pass', audit: latest };
  if (!latest.complete) return { state: 'latest-incomplete', audit: latest };
  if (latest.selfAuditOnly || !latest.independenceDeclared) return { state: 'not-independent', audit: latest };
  if (normalizeArtifact(latest.artifact) !== normalizeArtifact(artifact)) return { state: 'artifact-mismatch', audit: latest };
  return { state: 'pass', audit: latest };
}

export function computeProposalStatus(path) {
  const proposal = latestByOrder(path.proposals);
  if (!proposal) return null;
  const approval = parseApproval(proposal.approval);
  const base = { proposalId: proposal.id, artifact: proposal.artifact, approval: approval.state };
  if (!proposalFieldsValid(proposal)) return { ...base, state: 'incomplete-proposal', established: false, reason: '提案必填字段/证据不全，不计入“炼”。' };
  if (!approval.approved) return { ...base, state: 'pending-approval', established: false, reason: '提案尚未明确批准。' };
  const gate = latestAuditGate(path, proposal.order, proposal.artifact);
  if (gate.state === 'awaiting-audit') return { ...base, state: 'pending-verification', established: false, auditId: gate.audit?.id || null, reason: '没有晚于提案的审计。' };
  if (gate.state === 'pass') {
    if (!Array.isArray(proposal.appliedEvidence) || proposal.appliedEvidence.length === 0) {
      return { ...base, state: 'pending-change-evidence', established: false, auditId: gate.audit.id, reason: '已批且最新审计 PASS，但缺 appliedEvidence（工具外变更证据）。' };
    }
    return { ...base, state: 'established-reported', established: true, auditId: gate.audit.id, reason: '最新审计是自报独立完整 PASS、artifact/order 匹配，且有 appliedEvidence；未独立验证。' };
  }
  return {
    ...base,
    state: 'not-established',
    established: false,
    auditId: gate.audit?.id || null,
    reason: `最新审计阻断：${gate.state}。`,
  };
}

export function computeHandoffStatus(path, handoff) {
  if (!handoff) return null;
  const base = { handoffId: handoff.id, artifact: handoff.artifact, response: handoff.receiverResponse };
  if (handoff.receiverResponse === 'declined') return { ...base, state: 'declined', completed: false, reason: '接收者已拒绝（自报）；需另寻条件。' };
  if (handoff.receiverResponse === 'needs_more') return { ...base, state: 'needs-more', completed: false, reason: '接收者需要补充材料（自报）。' };
  if (handoff.receiverResponse !== 'accepted' || !handoff.receiverAck) return { ...base, state: 'awaiting-ack', completed: false, reason: '接收者尚未自报确认接受。' };
  if (!Array.isArray(handoff.receiverRestatement) || handoff.receiverRestatement.length === 0) {
    return { ...base, state: 'incomplete-restatement', completed: false, reason: '已接受但缺接收者复述；视为已交接未完成。' };
  }
  const gate = latestAuditGate(path, handoff.order, handoff.artifact);
  if (gate.state === 'pass') return { ...base, state: 'completed-reported', completed: true, auditId: gate.audit.id, reason: '交接后最新审计为自报独立完整 PASS 且 artifact 匹配；未独立验证。' };
  if (gate.state === 'awaiting-audit') return { ...base, state: 'awaiting-audit', completed: false, reason: '还没有晚于本次交接的审计。' };
  return { ...base, state: 'awaiting-review', completed: false, auditId: gate.audit?.id || null, reason: `最新审计阻断：${gate.state}。` };
}

function applyPathClose(next, input, opts) {
  const normalized = subjectOf(input);
  if (!normalized.ok) return failShape(normalized.error, ['subject']);
  const subject = normalized.subject;
  const path = requireOpenPath(next, subject);
  if (!path) return failGate(`subject=${subject} 没有开放场域；请先 path.open。`, { blocked: ['open'] });
  const field = path.open;
  const outcome = input.outcome;
  let successResults = null;
  let nextOwner = null;
  let nextAction = null;
  const closeDebts = (input.debts || []).map(clean);
  if (outcome === 'delivered') {
    if (isPersonalKind(field.requestKind)) {
      return failGate('delivered 被拒绝：个人/宗教/法律/医疗/安全/危机类场域不得由本工具宣告交付；请转介并选择 stopped/handed_off。', { blocked: ['requestKind'] });
    }
    if (!Array.isArray(input.successResults) || input.successResults.length === 0) {
      return failGate('delivered 被拒绝：必须用 successResults 逐项覆盖全部成功判据。', { blocked: ['successCriteria'] });
    }
    const expected = new Map(field.successCriteria.map((criterion) => [criterion.toLowerCase(), criterion]));
    const seen = new Map();
    for (const [index, result] of input.successResults.entries()) {
      const key = clean(result.criterion).toLowerCase();
      if (seen.has(key)) return failShape(`successResults[${index}] 重复覆盖判据。`);
      if (!expected.has(key)) return failShape(`successResults[${index}] 不是该场域的 successCriteria：不得移动目标。`);
      if (result.met !== true) return failGate(`delivered 被拒绝：判据未满足 — ${expected.get(key)}。`, { blocked: ['successResults'] });
      if (!isNonEmpty(result.basis)) return failShape(`successResults[${index}].basis 不得为空。`);
      seen.set(key, { criterion: expected.get(key), met: true, basis: result.basis.trim() });
    }
    const missing = field.successCriteria.filter((criterion) => !seen.has(criterion.toLowerCase()));
    if (missing.length) return failGate(`delivered 被拒绝：未覆盖成功判据 — ${missing.join(' | ')}。`, { blocked: ['successCriteria'] });
    if (path.debts.length > 0 || closeDebts.length > 0) {
      return failGate(`delivered 被拒绝：仍有未清欠项（${path.debts.length + closeDebts.length} 条，本 MVP 无清偿操作）。`, { blocked: ['debts'] });
    }
    const latest = latestByOrder(path.audits);
    if (latest && latest.verdict !== 'PASS') {
      return failGate(`delivered 被拒绝：最新审计为 ${latest.verdict}，须先由新的自报独立完整 PASS 解除。`, { blocked: ['audit'] });
    }
    successResults = [...seen.values()];
  } else if (outcome === 'handed_off') {
    if (!isNonEmpty(input.nextOwner) || !isNonEmpty(input.nextAction)) {
      return failShape('outcome=handed_off 时必须给 nextOwner 与 nextAction。', ['nextOwner', 'nextAction']);
    }
    nextOwner = input.nextOwner.trim();
    nextAction = input.nextAction.trim();
  }
  const order = next.order + 1;
  const closedField = {
    ...structuredClone(field),
    closedAt: opts.at,
    closedOrder: order,
    closeOutcome: outcome,
    closeSummary: input.summary.trim(),
    ...(successResults ? { successResults } : {}),
    ...(nextOwner ? { nextOwner, nextAction } : {}),
    ...(closeDebts.length ? { closeDebts } : {}),
    auditVerdictAtClose: latestByOrder(path.audits)?.verdict || null,
  };
  next.order = order;
  path.order = order;
  path.closedFields.push(closedField);
  path.open = null;
  closeDebts.forEach((text, index) => {
    path.debts.push({ id: `debt-close-${order}-${index + 1}`, text, sourceFieldId: field.id, at: opts.at, order });
  });
  return {
    ok: true,
    subject,
    fieldId: field.id,
    record: structuredClone(closedField),
    text: `场域已收束：subject=${subject}，outcome=${outcome}。${outcome === 'delivered' ? '全部成功判据已逐项自报满足；无未清欠项。' : outcome === 'handed_off' ? `已交给 ${nextOwner}：${nextAction}。` : '已停止；未宣告交付。'}`,
  };
}

const WRITERS = Object.freeze({
  frame: applyFrame,
  evidence: applyEvidence,
  test: applyTest,
  council: applyCouncil,
  reflect: applyReflect,
  'act.plan': applyActPlan,
  'act.review': applyActReview,
  'path.open': applyPathOpen,
  'path.observe': applyPathObserve,
  'path.propose': applyPathPropose,
  'path.audit': applyPathAudit,
  'path.handoff': applyPathHandoff,
  'path.close': applyPathClose,
});

function idExists(next, id) {
  for (const mapName of ['cases', 'evidence', 'tests', 'councils', 'reflections', 'acts']) {
    if (Object.prototype.hasOwnProperty.call(next[mapName], id)) return true;
  }
  for (const path of Object.values(next.paths)) {
    if (path.open?.id === id) return true;
    for (const key of ['closedFields', 'observations', 'proposals', 'audits', 'handoffs']) {
      if (path[key].some((item) => item.id === id)) return true;
    }
  }
  return false;
}

function freshId(next, wanted) {
  let candidate = wanted;
  for (let suffix = 2; idExists(next, candidate); suffix += 1) candidate = `${wanted}-${suffix}`;
  return candidate;
}

export function applyOp(state, op, input, opts = {}) {
  const normalizedInput = isPlainObject(input) ? input : {};
  if (!OP_SCHEMAS[op] || !WRITERS[op]) return opFailure('taihe', op, [`args.op: ${op} is not a write operation`]);
  const validated = validateOpInput(op, normalizedInput);
  if (!validated.ok) return opFailure('taihe', op, validated.errors);
  const secret = findSecretLike(normalizedInput);
  if (secret) {
    return {
      ok: false,
      error: 'TAIHE_SENSITIVE_INPUT',
      text: `taihe 未执行：${secret.path} 含凭据/密钥形态内容（${secret.kind}）；未记录，也未回显原文。请移除后重试。`,
      missing: [],
      invalid: [`${secret.path}: credential-like content`],
    };
  }
  const rid = normalizeRequestId(normalizedInput.requestId);
  if (!rid.ok) return opFailure('taihe', op, [`args.requestId: ${rid.error}`]);
  const next = structuredClone(state);
  const key = rid.requestId ? `${op}:${rid.requestId}` : null;
  if (key && next.requests[key]) {
    const entry = next.requests[key];
    if (entry.payloadHash !== payloadHash(op, normalizedInput)) {
      return {
        ok: false,
        error: 'TAIHE_IDEMPOTENCY_CONFLICT',
        text: `taihe 未执行：requestId "${rid.requestId}" 已用于另一个 ${op} 载荷（同键异载）；未写入。`,
        missing: [],
        invalid: ['requestId'],
      };
    }
    return {
      ...structuredClone(entry.response),
      replayed: true,
      text: `${entry.response.text}\n幂等重放：同一 op + requestId 的相同载荷，本次未新增记录。`,
    };
  }
  const actionOpts = {
    at: typeof opts.at === 'string' && opts.at ? opts.at : new Date().toISOString(),
    id: freshId(next, typeof opts.id === 'string' && opts.id ? opts.id : `${op.replace(/\W+/g, '-')}-${randomUUID()}`),
  };
  const result = WRITERS[op](next, normalizedInput, actionOpts);
  if (!result.ok) return result;
  if (key) {
    next.requests[key] = {
      op,
      payloadHash: payloadHash(op, normalizedInput),
      at: actionOpts.at,
      response: structuredClone(result),
    };
  }
  return { ...result, state: next };
}

// ---------------------------------------------------------------------------
// Read-only views and static maps.
// ---------------------------------------------------------------------------

const CASE_RECORD_MAPS = ['evidence', 'tests', 'councils', 'reflections', 'acts'];

function caseView(state, caseId) {
  const record = state.cases[caseId];
  const records = [];
  for (const mapName of CASE_RECORD_MAPS) {
    for (const entry of Object.values(state[mapName])) {
      if (entry.caseId === caseId) records.push({ map: mapName, ...structuredClone(entry) });
    }
  }
  records.sort((a, b) => a.order - b.order);
  const counts = {
    total: records.length,
    evidence: records.filter((entry) => entry.map === 'evidence').length,
    tests: records.filter((entry) => entry.map === 'tests').length,
    councils: records.filter((entry) => entry.map === 'councils').length,
    reflections: records.filter((entry) => entry.map === 'reflections').length,
    plans: records.filter((entry) => entry.map === 'acts' && entry.kind === 'plan').length,
    reviews: records.filter((entry) => entry.map === 'acts' && entry.kind === 'review').length,
  };
  return { case: structuredClone(record), counts, records };
}

function pathSummary(path) {
  const latestProposal = latestByOrder(path.proposals);
  const latestAudit = latestByOrder(path.audits);
  const latestHandoff = latestByOrder(path.handoffs);
  return {
    subject: path.subject,
    open: path.open ? { id: path.open.id, title: path.open.title, requestKind: path.open.requestKind, openedOrder: path.open.openedOrder } : null,
    counts: {
      observations: path.observations.length,
      proposals: path.proposals.length,
      audits: path.audits.length,
      handoffs: path.handoffs.length,
      closedFields: path.closedFields.length,
      debts: path.debts.length,
    },
    latestProposalId: latestProposal?.id || null,
    proposalStatus: computeProposalStatus(path),
    latestAudit: latestAudit ? { id: latestAudit.id, order: latestAudit.order, artifact: latestAudit.artifact, verdict: latestAudit.verdict, complete: latestAudit.complete, selfAuditOnly: latestAudit.selfAuditOnly } : null,
    latestHandoffId: latestHandoff?.id || null,
    handoffStatus: computeHandoffStatus(path, latestHandoff),
    debts: structuredClone(path.debts),
  };
}

function pathView(path) {
  return {
    ...pathSummary(path),
    openField: path.open ? structuredClone(path.open) : null,
    closedFields: structuredClone(path.closedFields),
    latestObservation: path.observations.length ? structuredClone(path.observations[path.observations.length - 1]) : null,
    latestProposal: path.proposals.length ? structuredClone(path.proposals[path.proposals.length - 1]) : null,
    latestAuditRecord: path.audits.length ? structuredClone(path.audits[path.audits.length - 1]) : null,
    latestHandoffRecord: path.handoffs.length ? structuredClone(path.handoffs[path.handoffs.length - 1]) : null,
    recordIds: {
      observations: path.observations.map((entry) => entry.id),
      proposals: path.proposals.map((entry) => entry.id),
      audits: path.audits.map((entry) => entry.id),
      handoffs: path.handoffs.map((entry) => entry.id),
    },
  };
}

export function buildStatusView(state, { caseId = null, subject = null } = {}) {
  const cases = Object.values(state.cases).sort((a, b) => b.order - a.order);
  const paths = Object.values(state.paths).sort((a, b) => (b.order ?? 0) - (a.order ?? 0));
  const view = {
    sessionId: state.sessionId,
    order: state.order,
    totals: {
      cases: cases.length,
      evidence: Object.keys(state.evidence).length,
      tests: Object.keys(state.tests).length,
      councils: Object.keys(state.councils).length,
      reflections: Object.keys(state.reflections).length,
      acts: Object.keys(state.acts).length,
      paths: paths.length,
      requests: Object.keys(state.requests).length,
    },
    cases: cases.map((entry) => ({ id: entry.id, title: entry.title, requestKind: entry.requestKind, revision: (entry.revisions || []).length + 1, updatedAt: entry.updatedAt, order: entry.order })),
    paths: paths.map(pathSummary),
    boundary: '全部台账均为作者/调用者自报，未独立验证；不构成专业、宗教、法律、医疗或灵性裁决。',
  };
  if (caseId) {
    view.selectedCase = state.cases[caseId] ? caseView(state, caseId) : null;
  }
  if (subject) {
    view.selectedPath = state.paths[subject] ? pathView(state.paths[subject]) : null;
  }
  return view;
}

function shortText(value, max = 120) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function renderCase(caseViewValue) {
  const lines = [];
  const record = caseViewValue.case;
  lines.push(`案卷 ${record.id} —「${shortText(record.title, 80)}」`);
  lines.push(`问题：${shortText(record.question, 160)}`);
  lines.push(`范围：${shortText(record.scope, 160)}`);
  lines.push(`边界：${record.requestKind}；owner=${record.owner}；版本 v${(record.revisions || []).length + 1}`);
  lines.push(`记录：evidence ${caseViewValue.counts.evidence} / tests ${caseViewValue.counts.tests} / councils ${caseViewValue.counts.councils} / reflections ${caseViewValue.counts.reflections} / plans ${caseViewValue.counts.plans} / reviews ${caseViewValue.counts.reviews}`);
  for (const entry of caseViewValue.records) {
    if (entry.map === 'evidence') lines.push(`  [${entry.order}] evidence ${entry.id}: stance=${entry.stance}，claims=${entry.claims.length}${entry.supersedes ? `，supersedes ${entry.supersedes}` : ''}`);
    else if (entry.map === 'tests') lines.push(`  [${entry.order}] test ${entry.id}: ${entry.testKind}，result=${entry.result}${entry.inference ? '，比量形式有效（仅形式）' : ''}${entry.targetId ? `，target=${entry.targetId}` : ''}${entry.distinctParticipant ? '，不同发言标签' : ''}`);
    else if (entry.map === 'councils') lines.push(`  [${entry.order}] council ${entry.id}: status=${entry.status}，perspectives=${entry.perspectives.length}，dissent=${entry.dissent.length}`);
    else if (entry.map === 'reflections') lines.push(`  [${entry.order}] reflect ${entry.id}: ${entry.reflectKind}`);
    else if (entry.kind === 'plan') lines.push(`  [${entry.order}] act.plan ${entry.id}: owner=${entry.owner}，criteria=${entry.fruitCriteria.length}`);
    else if (entry.kind === 'review') lines.push(`  [${entry.order}] act.review ${entry.id} → ${entry.reviewOf}: outcome=${entry.outcome}`);
  }
  return lines.join('\n');
}

function renderPathSummary(summary) {
  const open = summary.open ? `open「${shortText(summary.open.title, 60)}」(${summary.open.requestKind})` : '无开放场域';
  const prop = summary.proposalStatus ? `${summary.proposalStatus.state}（${summary.proposalStatus.reason}）` : '无';
  const handoff = summary.handoffStatus ? `${summary.handoffStatus.state}（${summary.handoffStatus.reason}）` : '无';
  return `subject=${summary.subject}：${open}；observations=${summary.counts.observations}，proposals=${summary.counts.proposals}，audits=${summary.counts.audits}，handoffs=${summary.counts.handoffs}；已收束场域=${summary.counts.closedFields}；未清欠项=${summary.counts.debts}；最新提案：${prop}；最新交接：${handoff}。`;
}

function renderPathView(view) {
  const lines = [renderPathSummary(view)];
  if (view.openField) {
    lines.push(`开放场域：${view.openField.title}；目的：${shortText(view.openField.purpose, 160)}；判据：${view.openField.successCriteria.join('；')}`);
    lines.push(`停止线：${shortText(view.openField.stopLine, 160)}；owner=${view.openField.owner}`);
  }
  if (view.latestObservation) lines.push(`最近观察：[${view.latestObservation.order}] ${shortText(view.latestObservation.observation, 180)}`);
  if (view.latestAuditRecord) {
    const audit = view.latestAuditRecord;
    lines.push(`最新审计：[${audit.order}] ${audit.id}，artifact=${shortText(audit.artifact, 80)}，verdict=${audit.verdict}（complete=${audit.complete}，selfAuditOnly=${audit.selfAuditOnly}）`);
  }
  if (view.debts.length) lines.push(`未清欠项：${view.debts.map((entry) => shortText(entry.text, 80)).join('；')}`);
  if (view.closedFields.length) {
    const last = view.closedFields[view.closedFields.length - 1];
    lines.push(`最近收束：[${last.closedOrder}] outcome=${last.closeOutcome}，summary=${shortText(last.closeSummary, 160)}`);
  }
  lines.push('边界：观察、审计、PASS、交接完成均为自报形式判定；无总分、修位或成就等级。');
  return lines.join('\n');
}

export function renderStatus(view, format = 'text') {
  if (format === 'json') return JSON.stringify(view, null, 2);
  const lines = [`太和台账总览（order=${view.order}）：案卷 ${view.totals.cases}，evidence ${view.totals.evidence}，tests ${view.totals.tests}，councils ${view.totals.councils}，reflections ${view.totals.reflections}，acts ${view.totals.acts}，paths ${view.totals.paths}。`];
  if (view.selectedCase) lines.push(renderCase(view.selectedCase));
  else if (view.selectedPath) lines.push(renderPathView(view.selectedPath));
  else {
    if (!view.cases.length && !view.paths.length) lines.push('尚无记录。');
    if (view.cases.length) {
      lines.push('案卷：');
      for (const entry of view.cases) lines.push(`  ${entry.id} —「${shortText(entry.title, 60)}」(${entry.requestKind}，v${entry.revision})`);
    }
    if (view.paths.length) {
      lines.push('实践路径：');
      for (const entry of view.paths) lines.push(`  ${renderPathSummary(entry)}`);
    }
  }
  lines.push('边界：全部为自报台账，未独立验证；不构成宗教、法律、医疗、安全或灵性裁决。');
  return lines.join('\n');
}

const PRINCIPLES = Object.freeze([
  ['frame', '定域：问题、范围、非目标、受影响者、判据、停止线；个人/危机先转介。'],
  ['evidence', '明证：区分观察/文件/证词/传统/推断/假设；记录来源、访问与核验，传述须集本、定位、路线与具名鉴评。'],
  ['dialectic', '对辩：找最强反例与反方解释；形式有效不等于为真；不以人数/权威/胜负制造一致。'],
  ['council', '磋商：并列 2+ 视角与备选，保留缺席者、代价承担者、权力差与未决异议；不投票。'],
  ['self', '自省：查自身利益、权力、借口、伤害；自评不等于验证，修复不等于受害者须原谅。'],
  ['exception', '经权：先点常经，再列权因、至少两备选与风险、复原条件与复核。'],
  ['action', '行证：行动前固定判据；计划、已发生、自报完成分开；复核不改原判据。'],
  ['handoff', '收束：结论—依据—下一步—负责人；交接须作品、未竟项、接收者确认/复述和审计闸门。'],
]);

const OP_HELP = Object.freeze({
  map: ['规则图：八纲、工具、协议、op 字段与旧插件映射。只读。', '无参数。'],
  status: ['只读回看台账：总览，或按 caseId/subject 展开；不创建目录、不迁移。', 'caseId? / subject? / format?'],
  frame: ['定域：新建或修订案卷；修订须全字段 + caseId + revisionReason；requestKind 只能升级。', '新建：title question scope nonGoals[] stakeholders[] levels[2+] empiricalClaims[1+] valuePremises[1+] successCriteria[] falsifier stopLine owner；个人/危机加 referralTo referralNextStep。'],
  evidence: ['明证：1–20 条主张；tradition 须 provenance；established 须全 direct+corroborated 且无矛盾；supersedes 须 changeReason。', 'caseId claims[] counterEvidence[] unknowns[] test provisional stance；provenance? supersedes? changeReason?'],
  test: ['论证/检验：inference 走比量形式校验；objection/reply/distinction/concession 须 targetId（reply/concession 须指向 objection）；pass 须 evidence、不得有反例。', 'caseId kind claim；inference/experiment 另有 falsifier/evidence/result/counterexample；speaker? targetId?'],
  council: ['磋商：2–6 视角与备选，逐条受影响者与异议；recommended 不得留 open，unresolved 须 overrideReason；可附四格。', 'caseId question commonGround perspectives[] options[] affected[] unheard[] dissent[] synthesis status nextStep reviewTrigger；twofold? overrideReason?'],
  reflect: ['自省/经权/修复：kind 决定字段，不适用字段会被拒绝。', 'kind=self：act claim interest excuse power costBearers[] counterEvidence affected[] relinquish safeguards[] falsifier assessment（非 aligned 加 correction）。kind=exception：norm exception options[2+] chosen justification falsifier reviewPlan affected[]（行权加 returnToNorm）。kind=repair：earlier trigger error harm correction repairStatus repair nextTest。'],
  'act.plan': ['行证·计划：行动前固定 fruitCriteria、负责人、期限、核验与停止线。', 'caseId judgment action owner due verification fruitCriteria[] falsifier stopLine reviewAt'],
  'act.review': ['行证·复核：必须逐条覆盖原计划全部 fruitCriteria，outcome 与 met 一致，不改原计划。', 'caseId reviewOf outcome criterionResults[{criterion,met,basis}] evidence[] followUp'],
  'path.open': ['实践路径：每 subject 建一个开放场域；已有开放场域时拒绝。个人/危机禁止 delivered。', 'title purpose scope[] nonGoals[] successCriteria[] stopLine owner；subject? requestKind? referralTo? referralNextStep?'],
  'path.observe': ['实践路径：记录自报观察/存思；须有开放场域；meta 可带传统特有字段（≤8KB）。', 'observation basis；subject? frame? hindrance? evidence[]? notObserved[]? next? meta?'],
  'path.propose': ['实践路径：记录提案，不自动应用；approval 正向白名单；后续“已立”须最新审计 PASS + artifact/order + appliedEvidence。', 'artifact diagnosis proposal falsifier rollback owner stopLine approval evidence[]；appliedEvidence[]? lane? subject?'],
  'path.audit': ['实践路径：审计协议 five_hindrances / three_poisons / delivery / custom；任何 found→FAIL；不完整/自审→INCONCLUSIVE；完整独立无 found→PASS（自报）。最新任何审计都会阻断已立/交付/交接。', 'artifact protocol checks[{id,status,basis,finding,fix}]；scope(仅 custom) auditor? reviewer? author? subject?'],
  'path.handoff': ['实践路径：交接记录；完成须 accepted + ack + 复述 + 交接后最新独立完整 PASS 且 artifact 匹配；declined/needs_more 不完成。', 'from to artifact next；unfinished[]? receiver? receiverAck? receiverResponse? receiverRestatement? receiverTestResult? debts[]? subject?'],
  'path.close': ['实践路径：收束；delivered 须覆盖全 successCriteria 且全 met、无未清欠项、最新审计（若有）为 PASS、非个人边界。', 'outcome summary；delivered 加 successResults[]；stopped 无需；handed_off 加 nextOwner nextAction；debts[]? subject?'],
  'path.status': ['实践路径只读视图：指定 subject 或全部。', 'subject?'],
});

const LEGACY_MAP = Object.freeze([
  ['dsh-bahai', 'frame / evidence / council（含 twofold 与 affected）/ reflect / act.plan + act.review'],
  ['dsh-beitmidrash', 'test（speaker/targetId 与不同标签判定；reply 只回应 objection）/ council（视角与备选）'],
  ['dsh-din', 'frame / evidence（provenance：集本、定位、路线、鉴评）/ council（逐条立场与共同前提）'],
  ['dsh-logos', 'frame（requestKind 与转介）/ reflect（self/repair）/ act.plan + act.review / council'],
  ['dsh-nyaya', 'test(kind=inference 的比量形式检查 + objection/reply) / council'],
  ['dsh-ruxing', 'reflect(exception=经权；self=省察) / path.open（立志）/ path.observe / act.plan + act.review（践履）'],
  ['dsh-xiu', 'path.open/observe/propose/audit/handoff/close（成熟提案—审计—交接触发，meta 可存 root/shou/huohou/fiveStores）'],
  ['dsh-zhiguan', 'path.observe / path.audit(protocol=five_hindrances) / path.propose / path.handoff / path.close；观察自报'],
  ['miya-dsh', 'path.open（单开放场域）/ path.close（delivered 闸门）/ council；不再有宗教性神谕或成就等级'],
  ['dsh-superop', 'taihe_check：math:* / logic:check / cite:check / code:check / claim:gate / risk:audit / team:plan / change:lens/diff；旧 rel/cyber/blackboard/control 等实验层不移植'],
  ['dsh-mathcompress', '不移植：领域专用冻结隙/非自治判据（需要时请单独安装 mathcompress）'],
]);

export function mapView() {
  const ops = OP_NAMES.map((op) => ({
    op,
    readOnly: ['map', 'status', 'path.status'].includes(op),
    write: !['map', 'status', 'path.status'].includes(op),
    required: OP_SCHEMAS[op].required || [],
    summary: OP_HELP[op]?.[0] || '',
    fields: OP_HELP[op]?.[1] || '',
  }));
  return {
    name: '太和 / Taihe',
    version: '0.4.0',
    boundary: '这是工程化的推理、记录与审计工作纪律，不是宗教权威、经典校勘、法特瓦、牧养、法律/医疗/安全裁决、灵性测量或修行成就认证。所有记录、审计、PASS、交接完成均为自报形式判定，未独立验证。',
    principles: PRINCIPLES.map(([id, text]) => ({ id, text })),
    tools: [
      { name: 'taihe', purpose: '统一台账与流程入口（op 分派）；先调用 taihe{op:"map"} 查字段，再按需写记录。' },
      { name: 'taihe_check', purpose: '自包含确定性核验：math:eval/stats/unit/int/hash/date、logic:check、cite:check、code:check、claim:gate、risk:audit、team:plan、inference:check、change:lens/diff；支持 jobs 批量。' },
      { name: 'taihe_gist', purpose: '本地有据取意压缩：按 question 在字符预算内抽取原句，优先规则/例外/条件/数量/否定；预算不足标 incomplete，不生成、不持久化。' },
    ],
    ops,
    auditProtocols: {
      five_hindrances: AUDIT_PROTOCOLS.five_hindrances,
      three_poisons: AUDIT_PROTOCOLS.three_poisons,
      delivery: AUDIT_PROTOCOLS.delivery,
      custom: AUDIT_CATALOG,
    },
    auditTruthTable: [
      '任一 found → FAIL（无论审计者、覆盖）',
      '无 found 但存在 missing/unchecked → INCONCLUSIVE',
      '无 found 且完整，但 auditor=self 或 reviewer 缺省/self/与 author 相同 → INCONCLUSIVE（自审）',
      '无 found、完整、自报 other/fresh 且 reviewer 不同 → PASS（自报形式判定，未验证身份）',
      '个人/危机边界场域 → 最高 INCONCLUSIVE，且不得 delivered',
    ],
    stateModel: {
      oneLedgerPerSession: '.dsh/taihe/sessions/<session-stem>.json',
      caseMaps: ['cases', 'evidence', 'tests', 'councils', 'reflections', 'acts'],
      pathMaps: ['paths（按 subject；单一 open 场域、closedFields、observations、proposals、audits、handoffs、debts）'],
      idempotency: 'op + requestId 为键；同键同载荷重放不新增，同键异载荷 TAIHE_IDEMPOTENCY_CONFLICT；失败不耗键。',
      persistence: '工作区 → 系统临时目录回退；只读视图不写盘；symlink/junction、损坏、超 8MiB、分叉回退均拒绝覆盖。',
    },
    legacyMapping: LEGACY_MAP.map(([bundle, coverage]) => ({ bundle, coverage })),
    opsNotPorted: ['rel_*（承诺/遥测）', 'cyber_*（方向协商板）', 'blackboard/control/algedonic（实验控制层）', 'mathcompress_*（领域专用判据）', '宗教修位、果位、功德、灵性评分与经典/教法裁决'],
  };
}

export function renderMap(view) {
  const lines = [
    '太和 / Taihe 0.4.0 — 一套默认八纲 + 三个工具（taihe 台账分派 / taihe_check 确定性核验 / taihe_gist 有据取意压缩）。',
    view.boundary,
    '',
    '八纲：',
    ...view.principles.map((entry, index) => `  ${index + 1}. ${entry.text}`),
    '',
    '台账 op（写调用可带 requestId；先按 map 的字段说明填写）：',
    ...view.ops.map((entry) => `  ${entry.op}${entry.readOnly ? '（只读）' : ''}：${entry.summary}`),
    '',
    '审计真值表：',
    ...view.auditTruthTable.map((line) => `  - ${line}`),
    '',
    '存储与幂等：',
    `  - ${view.stateModel.oneLedgerPerSession}；${view.stateModel.idempotency}`,
    `  - ${view.stateModel.persistence}`,
    '',
    '旧插件能力去向：',
    ...view.legacyMapping.map((entry) => `  - ${entry.bundle} → ${entry.coverage}`),
    '',
    '不移植：',
    `  - ${view.opsNotPorted.join('；')}`,
    '',
    'taihe_check op：math:eval/stats/unit/int/hash/date、logic:check、cite:check、code:check、claim:gate、risk:audit、team:plan、inference:check、change:lens/diff。',
  ];
  return lines.join('\n');
}

export function buildPathStatusView(state, subject = null) {
  const paths = Object.values(state.paths).sort((a, b) => (b.order ?? 0) - (a.order ?? 0));
  if (subject) {
    return {
      sessionId: state.sessionId,
      selectedSubject: subject,
      selectedPath: state.paths[subject] ? pathView(state.paths[subject]) : null,
      paths: paths.map(pathSummary),
      boundary: '全部为自报实践记录；无总分、修位、等级或成就认证。',
    };
  }
  return {
    sessionId: state.sessionId,
    paths: paths.map(pathSummary),
    boundary: '全部为自报实践记录；无总分、修位、等级或成就认证。',
  };
}

export function renderPathStatus(view, subject = null) {
  if (subject && view.selectedPath) return renderPathView(view.selectedPath);
  if (!view.paths.length) return '尚无实践路径记录。边界：全部为自报，未验证；无总分或修位。';
  return `${view.paths.map(renderPathSummary).join('\n')}\n边界：全部为自报实践记录，未验证；无总分、修位或成就等级。`;
}

export { OP_NAMES };

// Operation schemas for the single `taihe` dispatcher. These are validated in
// code (field-level feedback) and documented through `taihe{op:"map"}`; the
// outer tool schema stays intentionally small.
import { LIMITS, validateSchema, validationFailure } from './core.js';

const str = (description, { min = 1, max = LIMITS.text, pattern } = {}) => ({
  type: 'string',
  ...(min > 0 ? { minLength: min } : {}),
  maxLength: max,
  ...(pattern ? { pattern } : {}),
  ...(description ? { description } : {}),
});
const short = (description) => str(description, { max: LIMITS.short });
const artifact = (description) => str(description, { max: 240 });
const item = (description) => str(description, { max: LIMITS.item });
const requestId = { type: 'string', pattern: '^[A-Za-z0-9][A-Za-z0-9_.:-]{0,119}$', maxLength: 120, description: '可选幂等键。' };
const subject = { type: 'string', minLength: 1, maxLength: LIMITS.subject, description: '可选 subject；默认 default。' };
const arr = (items, description, min = 0, max = LIMITS.list) => ({
  type: 'array',
  items,
  ...(min > 0 ? { minItems: min } : {}),
  maxItems: max,
  ...(description ? { description } : {}),
});
const obj = (properties, required = [], description) => ({
  type: 'object',
  properties,
  ...(required.length ? { required } : {}),
  additionalProperties: false,
  ...(description ? { description } : {}),
});
const bool = (description) => ({ type: 'boolean', ...(description ? { description } : {}) });
const num = (description) => ({ type: 'number', ...(description ? { description } : {}) });
const en = (values, description) => ({ type: 'string', enum: [...values], ...(description ? { description } : {}) });

const REQUEST_KIND = en(['general', 'academic', 'personal_religious', 'personal_legal_medical_safety', 'crisis'], '默认 general；个人/危机类须给转介信息，修订不得降级。');
const FORMAT = en(['text', 'json'], 'text 或 json；默认 text。');

const LEVEL = obj({ level: en(['individual', 'community', 'institution', 'society', 'global', 'other']), effect: str('该层级的影响/约束。') }, ['level', 'effect']);
const EMPIRICAL = obj({ claim: str('事实主张。'), status: en(['untested', 'tested', 'contested', 'unknown']) }, ['claim', 'status']);
const VALUE = obj({ value: str('价值/规范前提。'), basis: str('依据。') }, ['value', 'basis']);

const FRAME = obj({
  requestId,
  caseId: short('修订已有案卷时提供；新建时省略。'),
  revisionReason: str('修订时必填：为什么改。'),
  title: short('案卷标题。'),
  question: str('真正要回答/决定的问题。'),
  scope: str('纳入范围与适用边界。'),
  nonGoals: arr(item('明确不做的事。'), '至少 1 项非目标。', 1),
  stakeholders: arr(item('受影响或相关的角色/人。'), '至少 1 项。', 1),
  levels: arr(LEVEL, '至少 2 个不同层级，level 不得重复。', 2, 8),
  empiricalClaims: arr(EMPIRICAL, '至少 1 项事实主张及其所报状态。', 1),
  valuePremises: arr(VALUE, '至少 1 项价值/规范前提及依据。', 1),
  successCriteria: arr(item('可观察/可复核的成功判据。'), '至少 1 项。', 1),
  falsifier: str('什么结果/证据会推翻方案或判断。'),
  stopLine: str('预算、时限或何时停止/转介/重评。'),
  owner: short('对此事负责的角色/人。'),
  requestKind: REQUEST_KIND,
  referralTo: str('个人/危机类必填：应转介的专业人士、机构或紧急支持。'),
  referralNextStep: str('个人/危机类必填：转介前/后的具体下一步与停止条件。'),
}, ['title', 'question', 'scope', 'nonGoals', 'stakeholders', 'levels', 'empiricalClaims', 'valuePremises', 'successCriteria', 'falsifier', 'stopLine', 'owner']);

const CLAIM = obj({
  id: short('可选：本次调用内唯一的 claim id。'),
  claim: str('主张/观察本身。'),
  kind: en(['observation', 'document', 'testimony', 'tradition', 'statistic', 'precedent', 'inference', 'assumption'], '证据类型。'),
  source: str('来源或“未提供”；不编造。'),
  access: en(['direct', 'secondary', 'recalled', 'unverified'], '你实际如何接触来源。'),
  check: en(['corroborated', 'single-source', 'contradicted', 'unverified', 'unknown'], '核验/交叉状态（自报）。'),
  speaker: short('证词或传述的具名来源标签（可选）。'),
}, ['claim', 'kind', 'source', 'access', 'check']);

const PROVENANCE = obj({
  collection: str('集本/著作/档案名。'),
  locator: str('集本内定位（卷/章/节/页/编号）。'),
  route: arr(item('传述路线环节；未知环节写“未知/未提供”。'), '1–30 个路线环节。', 1, 30),
  transmission: en(['mutawatir', 'ahad', 'unknown'], '所报传述类别。'),
  grading: en(['sahih', 'hasan', 'daif', 'mawdu', 'disputed', 'unknown'], '所报鉴评等级；未知写 unknown。'),
  gradedBy: str('具名鉴评者/机构/出版物；grading 非 unknown 时必填，不得写 self/AI/助手/模型。'),
  gradingLocator: str('鉴评所在的著作/版本/页码/条目；grading 非 unknown 时必填。'),
  corroboration: arr(item('所报佐证传述或旁证。'), '可选佐证。', 0, 20),
}, ['collection', 'locator', 'route', 'transmission', 'grading']);

const EVIDENCE = obj({
  requestId,
  caseId: short('案卷 id。'),
  claims: arr(CLAIM, '1–20 条主张/观察。', 1, 20),
  provenance: PROVENANCE,
  counterEvidence: arr(item('最强反证或反向检查。'), '至少 1 项。', 1, 20),
  unknowns: arr(item('未知/未核验的缺口。'), '至少 1 项。', 1, 20),
  test: str('下一步判别测试或已做测试。'),
  provisional: str('当前暂定判断（不是已证结论）。'),
  stance: en(['established', 'provisional', 'unresolved'], 'established 需全部直接且交叉核验、无矛盾；否则 provisional/unresolved。'),
  supersedes: short('可选：同案旧 evidence id；须给 changeReason。'),
  changeReason: str('取代旧记录的原因。'),
}, ['caseId', 'claims', 'counterEvidence', 'unknowns', 'test', 'provisional', 'stance']);

const INFERENCE = obj({
  subject: item('所依/宗法（paksa）。'),
  sadhya: item('所立性质（sadhya）。'),
  hetu: item('能立之因（hetu）。'),
  pakshadharmata: bool('因是否在所依上成立。'),
  pakshaBasis: str('为何因在所依上成立；未知写“未知/未提供”。'),
  vyapti: str('遍充：凡有因处皆有所立的表述。'),
  vyaptiBasis: str('为何例证支持该遍充、尚有哪些反例未排除。'),
  examples: arr(obj({
    case: item('例证名称/描述。'),
    hasHetu: bool('该例是否有因。'),
    hasSadhya: bool('该例是否有所立。'),
  }, ['case', 'hasHetu', 'hasSadhya']), '至少 1 个例证；须有同有或同无见证，不得有“因有而所立无”的反例。', 1, 12),
}, ['subject', 'sadhya', 'hetu', 'pakshadharmata', 'pakshaBasis', 'vyapti', 'vyaptiBasis', 'examples']);

const TEST = obj({
  requestId,
  caseId: short('案卷 id。'),
  kind: en(['inference', 'experiment', 'objection', 'reply', 'distinction', 'concession'], '推理/实验/异议/答复/区分/让步。'),
  claim: str('所立结论、异议或回应本身。'),
  speaker: short('发言者标签；默认 caller。'),
  targetId: short('objection/reply/distinction/concession 必填：同案已有记录 id。'),
  inference: INFERENCE,
  falsifier: str('实验或判断的反证条件。'),
  evidence: arr(item('证据引用。'), '可选证据引用。', 0, 20),
  result: en(['pending', 'pass', 'fail', 'inconclusive'], '检验状态；pass 须有不空 evidence。'),
  counterexample: str('已发现的反例；与 result=pass 冲突时拒绝。'),
}, ['caseId', 'kind', 'claim']);

const PERSPECTIVE = obj({ lens: short('视角标签（本次唯一）。'), claim: str('该视角的主张。'), reason: str('理由。'), interest: str('该视角的利益/关切。') }, ['lens', 'claim', 'reason', 'interest']);
const OPTION = obj({ proposal: str('备选方案（本次唯一）。'), benefit: str('收益。'), cost: str('代价/风险。'), evidence: str('依据。') }, ['proposal', 'benefit', 'cost', 'evidence']);
const AFFECTED = obj({
  who: short('受影响者或群体。'),
  standing: en(['present', 'absent', 'unrepresented', 'unknown'], '在场/缺席/未被代表/未知。'),
  benefits: str('所得。'),
  costs: str('成本/风险。'),
  risk: str('最坏风险。'),
  power: en(['more', 'equal', 'less', 'unknown'], '相对权力。'),
}, ['who', 'standing', 'benefits', 'costs', 'risk', 'power']);
const DISSENT = obj({
  concern: str('异议内容。'),
  lens: short('异议来源视角。'),
  status: en(['open', 'addressed', 'unresolved'], 'open 未决 / addressed 已回应 / unresolved 未解。'),
  response: str('回应或“尚无回应”。'),
}, ['concern', 'lens', 'status', 'response']);
const TWOFOLD_CELL = obj({
  assessment: en(['positive', 'mixed', 'negative', 'unknown']),
  evidence: str('证据/理由。'),
  gap: str('缺口。'),
}, ['assessment']);
const TWOFOLD = obj({
  individualMaterial: TWOFOLD_CELL,
  individualSpiritual: TWOFOLD_CELL,
  collectiveMaterial: TWOFOLD_CELL,
  collectiveSpiritual: TWOFOLD_CELL,
}, ['individualMaterial', 'individualSpiritual', 'collectiveMaterial', 'collectiveSpiritual'], '个人/集体×物质/意义四格；意义侧不是超自然测量。');

const COUNCIL = obj({
  requestId,
  caseId: short('案卷 id。'),
  question: str('本次要磋商/决定的具体问题。'),
  commonGround: str('各方共同接受或至少不争议的前提。'),
  perspectives: arr(PERSPECTIVE, '2–6 个不同视角；lens 与 claim 均唯一。', 2, 6),
  options: arr(OPTION, '2–6 个备选；proposal 唯一。', 2, 6),
  affected: arr(AFFECTED, '1–20 个受影响者/群体。', 1, 20),
  unheard: arr(item('未被听到/缺席/未被代表的声音。'), '至少 1 项；没有则如实说明查过什么。', 1, 20),
  dissent: arr(DISSENT, '至少 1 项逐条异议；没有真实分歧也如实说明。', 1, 20),
  synthesis: str('综合理由；不得用“共识”抹去分歧。'),
  status: en(['open', 'provisional', 'recommended'], 'recommended 不得留 open；unresolved 须给 overrideReason。'),
  overrideReason: str('带着未解异议仍推荐的理由。'),
  nextStep: str('下一步与负责人。'),
  reviewTrigger: str('何时/何证据触发复核。'),
  twofold: TWOFOLD,
}, ['caseId', 'question', 'commonGround', 'perspectives', 'options', 'affected', 'unheard', 'dissent', 'synthesis', 'status', 'nextStep', 'reviewTrigger']);

const EXCEPTION_OPTION = obj({
  action: item('备选行动/判断。'),
  follows: en(['norm', 'exception'], '守常或行权。'),
  risk: item('该备选的风险/代价。'),
}, ['action', 'follows', 'risk']);

const REFLECT = obj({
  requestId,
  caseId: short('案卷 id。'),
  kind: en(['self', 'exception', 'repair'], 'self=自省；exception=经权；repair=修复。'),
  act: str('kind=self：已行或将行之事。'),
  claim: str('kind=self：对自己或他人陈述的理由。'),
  interest: str('kind=self：自身利益/所得或所避。'),
  excuse: str('kind=self：最方便/最体面的借口。'),
  power: str('kind=self：自己的权力位置与对方脆弱性。'),
  costBearers: arr(item('costBearers。'), 'kind=self：代价承担者。', 0, 20),
  counterEvidence: str('kind=self：反证或他者视角。'),
  affected: arr(item('受影响者。'), 'kind=self/exception：至少 1 项。', 0, 20),
  ifUnobserved: str('kind=self：若无人知晓/不受罚会怎样。'),
  relinquish: str('kind=self：若证据相反，愿放下什么。'),
  safeguards: arr(item('safeguards。'), 'kind=self：保护受影响者与边界的安全护栏。', 0, 20),
  falsifier: str('kind=self/exception：会推翻此判断/用权的证据。'),
  assessment: en(['aligned', 'strained', 'unclear'], 'kind=self：自评，不是验证结论。'),
  correction: str('kind=self（非 aligned 必填）/repair：修正。'),
  norm: str('kind=exception：通常应守的常经。'),
  exception: str('kind=exception：具体权因/例外情境。'),
  options: arr(EXCEPTION_OPTION, 'kind=exception：2–6 个备选（action 唯一）。', 0, 6),
  chosen: str('kind=exception：所选 action，必须与 options 中一条完全一致。'),
  justification: str('kind=exception：为何这样权衡；不是自利借口。'),
  returnToNorm: str('kind=exception 且选择行权时必填：复原条件。'),
  reviewPlan: str('kind=exception：复核安排。'),
  earlier: str('kind=repair：被修正的早先判断/行动。'),
  trigger: str('kind=repair：什么新证据/后果暴露问题。'),
  error: str('kind=repair：具体错在哪里。'),
  harm: str('kind=repair：谁受伤害/损失/风险；无直接伤害也如实写。'),
  repairStatus: en(['none', 'proposed', 'in-progress', 'completed-reported', 'not-possible'], 'kind=repair：修复状态（自报）。'),
  repair: str('kind=repair：具体修复/补偿/道歉/制度改动或为何不能。'),
  nextTest: str('kind=repair：如何验证改变、由谁何时复核。'),
  earlierRecordId: short('kind=repair 可选：同案已有记录 id。'),
  consulted: arr(item('已咨询或应咨询的人/角色。'), 'kind=exception 可选。', 0, 20),
}, ['caseId', 'kind']);

const ACT_PLAN = obj({
  requestId,
  caseId: short('案卷 id。'),
  judgment: str('要落地的判断/洞见。'),
  action: str('具体行动，由谁做什么、何时/在何条件前完成。'),
  owner: short('负责人/角色。'),
  due: short('期限、条件或检查点。'),
  verification: str('如何验证行动发生及效果。'),
  fruitCriteria: arr(item('行动前固定的效果判据。'), '至少 1 项，唯一。', 1, 20),
  falsifier: str('什么观察/结果会表明失败或方向错了。'),
  stopLine: str('何时停止、转介、求专业帮助或重新辨明。'),
  reviewAt: short('何时/在何条件后复核。'),
}, ['caseId', 'judgment', 'action', 'owner', 'due', 'verification', 'fruitCriteria', 'falsifier', 'stopLine', 'reviewAt']);

const CRITERION_RESULT = obj({
  criterion: str('必须与计划中的一条 fruitCriteria 完全一致。'),
  met: bool('该判据是否满足。'),
  basis: str('支持该结论的依据锚点。'),
}, ['criterion', 'met', 'basis']);

const ACT_REVIEW = obj({
  requestId,
  caseId: short('案卷 id。'),
  reviewOf: short('要复核的计划 id。'),
  outcome: en(['observed', 'partial', 'not-observed', 'too-early'], '必须与逐条 met 一致。'),
  criterionResults: arr(CRITERION_RESULT, '必须逐一覆盖原计划的全部 fruitCriteria，不得增改。', 1, 20),
  evidence: arr(item('可回查证据。'), '至少 1 项。', 1, 20),
  followUp: str('下一步、修正或继续观察。'),
}, ['caseId', 'reviewOf', 'outcome', 'criterionResults', 'evidence', 'followUp']);

const PATH_OPEN = obj({
  requestId,
  subject,
  title: short('场域标题。'),
  purpose: str('真正要解决/实践的问题。'),
  scope: arr(item('纳入范围。'), '至少 1 项。', 1),
  nonGoals: arr(item('明确不做的事。'), '至少 1 项。', 1),
  successCriteria: arr(item('可观察/可复核的完成判据。'), '至少 1 项，唯一。', 1),
  stopLine: str('预算、时限或停止条件。'),
  owner: short('负责角色/人。'),
  requestKind: REQUEST_KIND,
  referralTo: str('个人/危机类必填。'),
  referralNextStep: str('个人/危机类必填。'),
}, ['title', 'purpose', 'scope', 'nonGoals', 'successCriteria', 'stopLine', 'owner']);

const PATH_OBSERVE = obj({
  requestId,
  subject,
  observation: str('本次观察/存思内容（作者/调用者自报，未验证）。'),
  basis: str('观察依据；没有外部证据时如实写“自述，未提供证据”。'),
  frame: en(['situation', 'body', 'feelings', 'mind', 'dhammas', 'act', 'reflection', 'readiness'], '可选观察框架。'),
  hindrance: en(['sensual', 'illwill', 'sloth', 'restless', 'doubt'], '可选：本次观察到的五盖模式，仅作记录。'),
  evidence: arr(item('证据引用。'), '可选。', 0, 20),
  notObserved: arr(item('未观察/未测项。'), '可选。', 0, 20),
  next: str('下一步。'),
  meta: { type: 'object', description: '可选传统特有字段（如 root、shou、huohou、fiveStores）；JSON 对象，最多 30 个顶层键。', additionalProperties: true },
}, ['observation', 'basis']);

const PATH_PROPOSE = obj({
  requestId,
  subject,
  artifact: artifact('提案所针对的作品/对象标识。'),
  lane: short('可选：传统/方法内的分道标签，如 cu/jing/qi/shen。'),
  diagnosis: str('从证据到问题的诊断。'),
  proposal: str('具体提案；工具只记录，不自动应用。'),
  falsifier: str('反证或失败判据。'),
  rollback: str('如何回滚。'),
  owner: short('提案负责人。'),
  stopLine: str('停止线/预算。'),
  approval: str('审批记录；只有明确“批准/approved”等正向开头才算已批，pending/待批一律按未批。'),
  evidence: arr(item('提案依据。'), '至少 1 项。', 1, 20),
  appliedEvidence: arr(item('工具外实际变更证据引用。'), '可选；缺此项不能显示“已立”。', 0, 20),
}, ['artifact', 'diagnosis', 'proposal', 'falsifier', 'rollback', 'owner', 'stopLine', 'approval', 'evidence']);

const AUDIT_CHECK = obj({
  id: en(['sensual', 'illwill', 'sloth', 'restless', 'doubt', 'greed', 'aversion', 'delusion', 'evidence', 'counterexample', 'cost', 'safety', 'handoff', 'coverage', 'artifact']),
  status: en(['clear', 'found', 'unchecked'], 'clear=本次未见；found=发现未解问题；unchecked=显式未查。'),
  basis: str('clear/found 必填：依据锚点。'),
  finding: str('found 必填：具体未解发现。'),
  fix: str('found 必填：如何修复/补证。'),
}, ['id', 'status']);

const PATH_AUDIT = obj({
  requestId,
  subject,
  artifact: artifact('被审计的作品/对象标识；交接完成须与交接 artifact 规范化后相等。'),
  protocol: en(['five_hindrances', 'three_poisons', 'delivery', 'custom'], 'five_hindrances / three_poisons / delivery / custom。'),
  scope: arr(en(['sensual', 'illwill', 'sloth', 'restless', 'doubt', 'greed', 'aversion', 'delusion', 'evidence', 'counterexample', 'cost', 'safety', 'handoff', 'coverage', 'artifact']), 'protocol=custom 时必填：3–10 个唯一检查位。', 0, 10),
  checks: arr(AUDIT_CHECK, '1–15 项；同一 id 不得重复。未覆盖协议位或显式 unchecked 都会使 complete=false。', 1, 15),
  auditor: en(['self', 'other', 'fresh'], '默认 self；other/fresh 仍是自报，未验证身份。'),
  reviewer: short('复核者标签；self、缺省或与 author 同标签都会按自审处理。'),
  author: short('作者标签；默认 caller。'),
}, ['artifact', 'protocol', 'checks']);

const RESTATEMENT = { type: ['string', 'array'], items: { type: 'string' }, description: '接收者对 subject/证据/未竟项/阻断/下一步/停止线/验证方法的复述；字符串或字符串数组。' };
const TEST_RESULT = { type: ['string', 'array', 'object'], description: '接收者复核/测试结果（自报，仅作记录）。', additionalProperties: true };

const PATH_HANDOFF = obj({
  requestId,
  subject,
  from: short('转出方。'),
  to: short('接手方。'),
  artifact: artifact('交接的作品/成果标识。'),
  next: str('下一步与责任人。'),
  unfinished: arr(item('未竟项。'), '可选。', 0, 20),
  receiver: short('接收者标识。'),
  receiverAck: bool('是否自报接收者已确认；默认 false。'),
  receiverResponse: en(['accepted', 'declined', 'needs_more', 'pending'], '自报回应；缺省时按 receiverAck 推导。'),
  receiverRestatement: RESTATEMENT,
  receiverTestResult: TEST_RESULT,
  debts: arr(item('未清欠项；本 MVP 无清偿操作。'), '可选。', 0, 20),
}, ['from', 'to', 'artifact', 'next']);

const SUCCESS_RESULT = obj({
  criterion: str('必须与开放场域的一条 successCriteria 完全一致。'),
  met: bool('是否满足。'),
  basis: str('支持满足/未满足的依据锚点。'),
}, ['criterion', 'met', 'basis']);

const PATH_CLOSE = obj({
  requestId,
  subject,
  outcome: en(['delivered', 'stopped', 'handed_off'], 'delivered 须逐项满足全部成功判据且无未清欠项；否则 stopped/handed_off。'),
  summary: str('做了什么、没做什么、为何现在结束。'),
  successResults: arr(SUCCESS_RESULT, 'outcome=delivered 时必填：逐一覆盖全部 successCriteria。', 0, 20),
  debts: arr(item('未清欠项/后续责任。'), '可选。', 0, 20),
  nextOwner: str('handed_off 时必填：接手方。'),
  nextAction: str('handed_off 时必填：接手后的下一步。'),
}, ['outcome', 'summary']);

const STATUS = obj({
  caseId: short('可选：展开一个案卷。'),
  subject: { type: 'string', maxLength: LIMITS.subject, description: '可选：展开一个实践 subject。' },
  format: FORMAT,
});

export const OP_SCHEMAS = Object.freeze({
  map: obj({}, [], '只读规则图，无参数。'),
  status: STATUS,
  frame: FRAME,
  evidence: EVIDENCE,
  test: TEST,
  council: COUNCIL,
  reflect: REFLECT,
  'act.plan': ACT_PLAN,
  'act.review': ACT_REVIEW,
  'path.open': PATH_OPEN,
  'path.observe': PATH_OBSERVE,
  'path.propose': PATH_PROPOSE,
  'path.audit': PATH_AUDIT,
  'path.handoff': PATH_HANDOFF,
  'path.close': PATH_CLOSE,
  'path.status': obj({ subject: { type: 'string', maxLength: LIMITS.subject, description: '可选：只看一个 subject；省略列出全部。' } }),
});

export const OP_NAMES = Object.freeze(Object.keys(OP_SCHEMAS));

export function validateOpInput(op, args) {
  const schema = OP_SCHEMAS[op];
  if (!schema) return { ok: false, errors: [`unknown op: ${op}`] };
  const errors = validateSchema(schema, args ?? {}, 'args');
  return errors.length ? { ok: false, errors } : { ok: true, errors: [] };
}

export function opFailure(tool, op, errors) {
  const result = validationFailure(tool, errors);
  return { ...result, op };
}

export { requestId as REQUEST_ID_SCHEMA, bool as BOOL_SCHEMA, num as NUM_SCHEMA, en as ENUM_SCHEMA, str as STR_SCHEMA, arr as ARR_SCHEMA };

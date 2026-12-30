// DSH Host plugin: one always-on Taihe discipline, the `taihe` dispatcher over
// a session-scoped ledger, and the self-contained deterministic `taihe_check`.
// The bundle depends on no other custom plugin.
import {
  OP_NAMES,
  applyOp,
  buildPathStatusView,
  buildStatusView,
  mapView,
  renderMap,
  renderPathStatus,
  renderStatus,
  sessionFileStem,
} from './engine.js';
import { validateOpInput } from './schemas.js';
import { ledgerFailure, publicStorage, readLedgerReadOnly, runWrite } from './store.js';
import { runVerify, VERIFY_OPS } from './verify/index.mjs';
import { compressGist } from './gist.js';

export const name = 'tool-taihe';
export const inject = ['tools', 'systemPrompt', 'workingDirectory'];
export { sessionFileStem };

const GUIDANCE = [
  '太和默认工作纪律（始终生效，不依赖点名）：这套纪律借多个文明传统与确定性核验的共通做法，适用于任何主题；它是工程化的推理与回答规范，不是宗教权威、经典解释权威、法特瓦、道德评分、灵性测量或圣贤/修行认证。不要只在读宗教文本时使用，也不要把普通回答写成经疏、讲道或免责声明。',
  '八纲：① 定域：先确认真正要回答/决定什么、范围、非目标、受影响者与责任者、完成判据与停止线；只有未知会改变结论才要求补充。个人宗教/医疗/法律/安全/危机事项先说明权限并转介合格当地专业人士、机构或紧急支持。② 明证：区分观察/文件/证词/传统/推断/假设与工具结果；记录来源、定位、访问方式与核验状态；传述标集本、定位、路线与具名鉴评；证据不足就降低断言并写下判别测试，不编造来源、引文或共识。③ 对辩：作实质判断前主动找最强反例、反方解释与反例条件；形式推理区分“有效”与“为真”，给出可判别的检验；不以辩论胜负、人数、权威口气或“共识”一词制造一致。④ 磋商：重要或争议事项并列 2 个以上真实视角与备选，保留缺席者、受影响者、成本承担者、权力差与未决异议；不投票、不选胜方、不把妥协当真理。⑤ 自省：检查自身利益、位置、借口与可能造成的伤害；把错误、伤害、修复与再试验分开；恩典/体面/动机不替代责任，也不要求受害者先原谅。⑥ 经权：规则冲突时先点明常经，再说明具体权因、至少两条备选及代价、复原条件与复核；不以“情况特殊”任意破例，也不以僵硬规则制造更大伤害。⑦ 行证：方案要落到具体承诺（负责人、期限、可观察指标、判据、反证、停止线、复核）；行动前固定判据，复核时不改判据；区分计划、已发生与自报完成。⑧ 收束与交接：写清结论、依据、下一步与负责人；交接要有作品、未竟项、接收者确认/复述与复核；未解除的阻断项保持阻断。旧判断可随新证据更新，但要留理由与历史。',
  '工具：taihe_* 只是可选外部化仪器，简单问答不必调用；只在会改变判断、需跨多轮回看、多源核查、真实分歧、高代价或可复核行动时使用。`taihe` 按 op 分派台账与流程（先 op="map" 查字段），`taihe_check` 做本地确定性核验。taihe_path（经 taihe 的 path.* op）中的观察、审计、交接与修学记录都是作者/调用者自报（未验证），不读心、不联网、不验证经文/来源/身份/动机/修行成就；没有全局总分、修位、等级或灵性认证。提案只记录不应用。所有“独立/PASS/完成”只是按声明与字段的形式判定，不是独立验证。',
  '`taihe_gist` 是可选的本地有据抽取压缩：按 question 在字符预算内保留原句，优先规则、例外、条件、数量与否定；预算不足会标 complete:false 并列出未保关键单元。它不是生成式摘要、transformer 注意力权重或道家修行验证。',
  '记录存于当前会话工作区 .dsh/taihe/sessions（不可写时退回系统临时目录并在结果提示），不读写旧插件台账。写调用尽量带唯一 requestId；同一 op 的同键同载荷重放不新增，同键异载荷报 TAIHE_IDEMPOTENCY_CONFLICT。个人/危机事项的台账只是记录，不构成裁决或专业意见；不要写入凭据、密钥或第三人隐私。',
].join('\n');

const TAIHE_OUTPUT = {
  type: 'object',
  properties: {
    ok: { type: 'boolean' },
    text: { type: 'string' },
    error: { type: 'string' },
    op: { type: 'string' },
    replayed: { type: 'boolean' },
    ledgerPath: { type: 'string' },
    storage: { type: 'object', additionalProperties: true },
    warnings: { type: 'array', items: { type: 'string' } },
  },
  required: ['ok', 'text'],
  additionalProperties: true,
};

const CHECK_OUTPUT = {
  type: 'object',
  properties: {
    ok: { type: 'boolean' },
    text: { type: 'string' },
    op: { type: 'string' },
    error: { type: 'string' },
    jobs: { type: 'integer' },
    failed: { type: 'integer' },
    results: { type: 'array', items: { type: 'object', additionalProperties: true } },
  },
  required: ['ok', 'text'],
  additionalProperties: true,
};

const GIST_OUTPUT = {
  type: 'object',
  properties: {
    ok: { type: 'boolean' },
    text: { type: 'string' },
    error: { type: 'string' },
    complete: { type: 'boolean' },
    gist: { type: 'string' },
    sourceHash: { type: 'string' },
    kept: { type: 'array', items: { type: 'object', additionalProperties: true } },
    droppedCritical: { type: 'array', items: { type: 'object', additionalProperties: true } },
    metrics: { type: 'object', additionalProperties: true },
    warnings: { type: 'array', items: { type: 'string' } },
  },
  required: ['ok', 'text'],
  additionalProperties: true,
};

const render = (_args, value) => {
  let text = typeof value?.text === 'string' ? value.text : JSON.stringify(value, null, 2);
  if (value && value.ok === false && typeof value.error === 'string' && !text.includes(value.error)) {
    text = `${text}\n[错误码：${value.error}]`;
  }
  return [{ type: 'text', text }];
};

const TAIHE_PARAMETERS = {
  type: 'object',
  properties: {
    op: {
      type: 'string',
      enum: [...OP_NAMES],
      description: '操作名；先用 op="map" 查每个 op 的字段与闸门。',
    },
    args: {
      type: 'object',
      description: '该 op 的参数对象；字段与条件由 op 决定，详见 taihe{op:"map"}。',
      additionalProperties: true,
    },
  },
  required: ['op'],
  additionalProperties: false,
};

const CHECK_PARAMETERS = {
  type: 'object',
  properties: {
    op: { type: 'string', enum: [...VERIFY_OPS], description: '单个核验 op；批量时改用 jobs。' },
    args: { type: 'object', description: '该核验 op 的参数对象。', additionalProperties: true },
    jobs: {
      type: 'array',
      maxItems: 50,
      description: '批量核验；每项 {op,args}，逐项返回 ok/err。',
      items: {
        type: 'object',
        properties: {
          op: { type: 'string' },
          args: { type: 'object', additionalProperties: true },
        },
        required: ['op'],
        additionalProperties: false,
      },
    },
  },
  additionalProperties: false,
};

const GIST_PARAMETERS = {
  type: 'object',
  properties: {
    text: { type: 'string', description: '要压缩的原文；最多 60000 字符。' },
    question: { type: 'string', description: '此刻要保留什么“意”；决定抽取显著性，最多 2000 字符。' },
    budget: { type: 'integer', description: 'gist 字符预算，40–4000；默认 320。' },
  },
  required: ['text', 'question'],
  additionalProperties: false,
};

const TAIHE_DESCRIPTION = [
  '太和统一台账与流程入口（单 op 分派）：op ∈ map/status/frame/evidence/test/council/reflect/act.plan/act.review/path.open/path.observe/path.propose/path.audit/path.handoff/path.close/path.status。',
  '先调用 taihe{op:"map"} 查每个 op 的字段、必填项与闸门；args 是该 op 的参数对象。写调用可带 requestId 幂等；所有记录、审计与 PASS 都是自报形式判定（未独立验证）；不联网、不检索、不读写旧插件台账。',
].join('\n');

const CHECK_DESCRIPTION = [
  '确定性核验（自包含，不依赖其他插件）：单调用 {op,args} 或批量 {jobs:[{op,args}]}。',
  'op ∈ math:eval/stats/unit/int/hash/date、logic:check、cite:check、code:check、claim:gate、risk:audit、team:plan、inference:check、change:lens/diff。',
  'math:eval 精确算术；logic:check{given,assert} 给 VALID/INVALID 与反例；cite:check{claims,source} 做覆盖/数字/最高级核对；claim:gate 缺项只能 INCONCLUSIVE；risk:audit 看均值/胜率/最差损失；team:plan 只是团队规模启发式；inference:check 只查比量形式。',
  'code:check 默认静态；run:true 或 vectors 会在当前 OS 用户下执行代码/子进程，无沙箱，只用于受信开发检查。',
].join('\n');

const GIST_DESCRIPTION = [
  '有据取意压缩（本地、无模型）：按 question 从 text 抽取原句，在字符预算内优先保留规则、例外、条件、数量、否定与问题相关项。',
  '只选择、排序原句，不生成、不持久化；词面显著性是注意力的粗略代替，不是 transformer 注意力权重，也不验证道家修行。预算不足时 complete:false，并列出未保高优先单元。',
].join('\n');

function sessionIdOf(exec) {
  const agent = exec?.agent;
  const id = agent?.session?.id ?? agent?.id;
  return id === undefined || id === null || !String(id).trim() ? null : String(id);
}

function makeWorkspaceResolver(capturedWorkingDirectory) {
  return function workspaceOf(exec) {
    const session = exec?.agent?.session;
    if (capturedWorkingDirectory && typeof capturedWorkingDirectory.get === 'function' && session) {
      try {
        const current = capturedWorkingDirectory.get(session);
        if (typeof current === 'string' && current.trim()) return current.trim();
      } catch {
        // Fall through to the session header when the live service cannot resolve it.
      }
    }
    const cwd = session?.header?.cwd;
    return typeof cwd === 'string' && cwd.trim() ? cwd.trim() : null;
  };
}

function normalizeInput(args) {
  return args && typeof args === 'object' && !Array.isArray(args) ? args : {};
}

function inputFailure(tool, message) {
  return { ok: false, error: 'TAIHE_INVALID_INPUT', text: `${tool} 未执行：${message}`, missing: [], invalid: [message] };
}

function opValidationFailure(op, errors) {
  const missing = [];
  const invalid = [];
  for (const error of errors) {
    if (/: required$/.test(error)) missing.push(error.replace(/^[^.]*\./, '').replace(/: required$/, ''));
    else invalid.push(error);
  }
  return {
    ok: false,
    error: 'TAIHE_INVALID_INPUT',
    op,
    text: `taihe 未执行：op=${op} 输入不合规。${missing.length ? `缺少字段：${missing.join(', ')}。` : ''}${invalid.length ? `无效字段：${invalid.join('；')}。` : ''}可调用 taihe{op:"map"} 查看字段。`,
    missing,
    invalid,
  };
}

async function executeReadOnly(op, input, exec, workspaceOf) {
  const sessionId = sessionIdOf(exec);
  if (!sessionId) {
    return { ok: false, error: 'TAIHE_NO_SESSION', text: `taihe(${op}) 未读取：当前调用没有 session id，无法定位台账。`, missing: ['session'], invalid: [] };
  }
  const workspace = workspaceOf(exec);
  if (!workspace) {
    return { ok: false, error: 'TAIHE_NO_WORKSPACE', text: `taihe(${op}) 未读取：当前会话没有可解析的工作目录，无法定位台账；没有写入任何文件。`, missing: ['workspace'], invalid: [] };
  }
  const opened = readLedgerReadOnly(sessionId, workspace);
  if (!opened.ok) return ledgerFailure(`taihe(${op})`, opened, '未读取');
  const format = input.format === undefined ? 'text' : input.format;
  if (op === 'path.status' || (op === 'status' && input.subject && !input.caseId)) {
    const subject = input.subject || null;
    const view = buildPathStatusView(opened.state, subject);
    if (subject && !view.selectedPath) {
      return {
        ok: false,
        error: 'TAIHE_SUBJECT_NOT_FOUND',
        text: `taihe(${op}) 未读取：当前会话找不到 subject=${subject}；不会创建目录或空台账。`,
        missing: [],
        invalid: [],
        ledgerPath: opened.storage.path,
        storage: publicStorage(opened.storage),
      };
    }
    return {
      ok: true,
      op,
      format,
      text: format === 'json' ? JSON.stringify(view, null, 2) : renderPathStatus(view, subject),
      view,
      ...(subject ? { selectedSubject: subject } : {}),
      ledgerPath: opened.storage.path,
      storage: publicStorage(opened.storage),
    };
  }
  const view = buildStatusView(opened.state, { caseId: input.caseId || null, subject: input.subject || null });
  if (input.caseId && !view.selectedCase) {
    return {
      ok: false,
      error: 'TAIHE_CASE_NOT_FOUND',
      text: `taihe(${op}) 未读取：当前会话找不到案卷 ${input.caseId}；不会创建目录或空台账。`,
      missing: [],
      invalid: [],
      ledgerPath: opened.storage.path,
      storage: publicStorage(opened.storage),
    };
  }
  if (input.subject && !view.selectedPath) {
    return {
      ok: false,
      error: 'TAIHE_SUBJECT_NOT_FOUND',
      text: `taihe(${op}) 未读取：当前会话找不到 subject=${input.subject}；不会创建目录或空台账。`,
      missing: [],
      invalid: [],
      ledgerPath: opened.storage.path,
      storage: publicStorage(opened.storage),
    };
  }
  return {
    ok: true,
    op,
    format,
    text: renderStatus(view, format),
    view,
    ...(input.caseId ? { selectedCaseId: input.caseId } : {}),
    ...(input.subject ? { selectedSubject: input.subject } : {}),
    ledgerPath: opened.storage.path,
    storage: publicStorage(opened.storage),
  };
}

const ID_PREFIX = {
  frame: 'case-',
  evidence: 'ev-',
  test: 'test-',
  council: 'council-',
  reflect: 'ref-',
  'act.plan': 'plan-',
  'act.review': 'review-',
  'path.open': 'field-',
  'path.observe': 'obs-',
  'path.propose': 'prop-',
  'path.audit': 'aud-',
  'path.handoff': 'ho-',
  'path.close': 'close-',
};

async function executeTaihe(args, exec, workspaceOf) {
  const raw = normalizeInput(args);
  for (const key of Object.keys(raw)) {
    if (key !== 'op' && key !== 'args') return inputFailure('taihe', `未知顶层字段 ${key}；只接受 op 与 args。`);
  }
  const op = raw.op;
  if (typeof op !== 'string' || !OP_NAMES.includes(op)) {
    return inputFailure('taihe', `无效 op。可用：${OP_NAMES.join(', ')}。`);
  }
  const opArgs = raw.args === undefined ? {} : raw.args;
  if (opArgs === null || typeof opArgs !== 'object' || Array.isArray(opArgs)) return inputFailure('taihe', 'args 必须是对象。');
  const validated = validateOpInput(op, opArgs);
  if (!validated.ok) return opValidationFailure(op, validated.errors);
  if (op === 'map') {
    const view = mapView();
    return { ok: true, op, format: 'text', text: renderMap(view), view };
  }
  if (op === 'status' || op === 'path.status') return executeReadOnly(op, opArgs, exec, workspaceOf);
  const sessionId = sessionIdOf(exec);
  const workspace = workspaceOf(exec);
  const idPrefix = ID_PREFIX[op] || 'rec-';
  return runWrite({
    sessionId,
    workspace,
    tool: `taihe(${op})`,
    applyAction: (state, input, opts) => applyOp(state, op, input, opts),
    input: opArgs,
    idPrefix,
  });
}

async function executeCheck(args) {
  const raw = normalizeInput(args);
  for (const key of Object.keys(raw)) {
    if (key !== 'op' && key !== 'args' && key !== 'jobs') return inputFailure('taihe_check', `未知字段 ${key}。`);
  }
  const jobs = Array.isArray(raw.jobs) ? raw.jobs : null;
  if (jobs) {
    if (raw.op !== undefined || raw.args !== undefined) return inputFailure('taihe_check', 'jobs 与 op/args 不能同时提供。');
    if (jobs.length === 0 || jobs.length > 50) return inputFailure('taihe_check', 'jobs 必须为 1–50 项。');
    const results = [];
    for (let index = 0; index < jobs.length; index += 1) {
      const job = jobs[index];
      if (!job || typeof job !== 'object' || Array.isArray(job)) {
        results.push({ i: index, op: null, ok: false, err: 'job must be {op,args}' });
        continue;
      }
      const jobOp = String(job.op || '');
      if (!VERIFY_OPS.includes(jobOp)) {
        results.push({ i: index, op: jobOp, ok: false, err: 'invalid op: ' + jobOp });
        continue;
      }
      const jobArgs = job.args && typeof job.args === 'object' && !Array.isArray(job.args) ? job.args : {};
      try {
        results.push({ i: index, op: jobOp, ok: true, v: await runVerify(jobOp, jobArgs) });
      } catch (error) {
        results.push({ i: index, op: jobOp, ok: false, err: String(error?.message || error) });
      }
    }
    const failed = results.filter((entry) => !entry.ok).length;
    const out = { ok: failed === 0, jobs: jobs.length, failed, results };
    return { ...out, text: JSON.stringify(out) };
  }
  const op = raw.op;
  if (typeof op !== 'string' || !VERIFY_OPS.includes(op)) {
    return inputFailure('taihe_check', `无效 op。可用：${VERIFY_OPS.join(', ')}。`);
  }
  const opArgs = raw.args === undefined ? {} : raw.args;
  if (opArgs === null || typeof opArgs !== 'object' || Array.isArray(opArgs)) return inputFailure('taihe_check', 'args 必须是对象。');
  try {
    const value = await runVerify(op, opArgs);
    return { ok: true, op, v: value, text: JSON.stringify(value) };
  } catch (error) {
    return { ok: false, op, error: 'TAIHE_CHECK_FAILED', text: `taihe_check 未通过：${String(error?.message || error)}` };
  }
}

export function apply(ctx, _config = {}) {
  let capturedWorkingDirectory = null;
  if (ctx && typeof ctx.get === 'function') {
    try {
      capturedWorkingDirectory = ctx.get('workingDirectory') || null;
    } catch {
      capturedWorkingDirectory = null;
    }
  }
  if (!capturedWorkingDirectory && ctx && ctx.workingDirectory) capturedWorkingDirectory = ctx.workingDirectory;
  const workspaceOf = makeWorkspaceResolver(capturedWorkingDirectory);

  const toolDefinitions = [
    {
      name: 'taihe',
      description: TAIHE_DESCRIPTION,
      parameters: TAIHE_PARAMETERS,
      isConcurrencySafe: (args) => ['map', 'status', 'path.status'].includes(args?.op),
      execute: (args, exec) => executeTaihe(args, exec, workspaceOf),
    },
    {
      name: 'taihe_check',
      description: CHECK_DESCRIPTION,
      parameters: CHECK_PARAMETERS,
      isConcurrencySafe: () => true,
      execute: (args) => executeCheck(args),
    },
    {
      name: 'taihe_gist',
      description: GIST_DESCRIPTION,
      parameters: GIST_PARAMETERS,
      isConcurrencySafe: () => true,
      execute: (args) => compressGist(args),
    },
  ];

  const disposers = [];
  const registered = [];
  try {
    if (ctx.systemPrompt && typeof ctx.systemPrompt.section === 'function') {
      const dispose = ctx.systemPrompt.section({
        name: 'taihe:default-system',
        order: 73,
        interpolate: false,
        retirement: 'The earlier taihe:default-system guidance no longer applies.',
        text: GUIDANCE,
      });
      if (typeof dispose === 'function') disposers.push(dispose);
    }
    for (const definition of toolDefinitions) {
      const dispose = ctx.tools.register({
        ...definition,
        host: 'bound',
        output: {
          schema: definition.name === 'taihe_check'
            ? CHECK_OUTPUT
            : definition.name === 'taihe_gist'
              ? GIST_OUTPUT
              : TAIHE_OUTPUT,
          render,
        },
      });
      if (typeof dispose === 'function') {
        disposers.push(dispose);
        registered.push(definition.name);
      }
    }
  } catch (error) {
    for (let index = disposers.length - 1; index >= 0; index -= 1) {
      try { disposers[index](); } catch { /* continue cleanup */ }
    }
    throw error;
  }
  return () => {
    for (let index = disposers.length - 1; index >= 0; index -= 1) {
      try { disposers[index](); } catch { /* continue cleanup */ }
    }
  };
}

import assert from 'node:assert/strict';
import { apply } from '../lib/index.js';

export function frameArgs(overrides = {}) {
  return {
    title: '统一插件是否真的减少工具与提示重叠',
    question: '新插件能否在不依赖旧插件的情况下保留核心能力？',
    scope: '当前桌面配置与自包含测试',
    nonGoals: ['不评估宗教修学效果'],
    stakeholders: ['使用者', '后续维护者'],
    levels: [
      { level: 'individual', effect: '减少重复工具与上下文负担' },
      { level: 'institution', effect: '统一审计与交接闸门' },
    ],
    empiricalClaims: [{ claim: '旧插件共有 53 个规范工具', status: 'tested' }],
    valuePremises: [{ value: '保留真实分歧与未测边界', basis: '避免把局部通过写成整体成功' }],
    successCriteria: ['新工具注册并通过测试', '旧自研插件停用后仍可运行'],
    falsifier: '禁用旧插件后 taihe 报缺包或工具不可用',
    stopLine: '出现无法自包含修复的依赖时停止并回退',
    owner: 'lead',
    ...overrides,
  };
}

export function evidenceArgs(caseId, overrides = {}) {
  return {
    caseId,
    claims: [{
      claim: '当前运行版本是 0.4.0-rc.2',
      kind: 'observation',
      source: 'cordis_inspect Runtime.getVersion',
      access: 'direct',
      check: 'corroborated',
    }],
    counterEvidence: ['尚未在卸载全部旧插件后的全新 profile 中运行'],
    unknowns: ['未测 UI 渲染'],
    test: '在旧插件全部停用后重新调用 taihe 与 taihe_check',
    provisional: '结构上可自包含，仍需实机隔离复核',
    stance: 'provisional',
    ...overrides,
  };
}

export function inferenceArgs(caseId, overrides = {}) {
  return {
    caseId,
    kind: 'inference',
    claim: '此声无常',
    inference: {
      subject: '此声',
      sadhya: '无常',
      hetu: '所作性',
      pakshadharmata: true,
      pakshaBasis: '声由因缘造作',
      vyapti: '凡所作皆无常',
      vyaptiBasis: '瓶等所作见无常；尚无已知反例',
      examples: [{ case: '瓶', hasHetu: true, hasSadhya: true }],
    },
    ...overrides,
  };
}

export function councilArgs(caseId, overrides = {}) {
  return {
    caseId,
    question: '是否用统一插件替换九个默认系统？',
    commonGround: '工具与提示存在重复，且需要保留审计/交接闸门',
    perspectives: [
      { lens: '统一', claim: '合并为两个入口', reason: '减少工具与提示量', interest: '上下文效率' },
      { lens: '多样', claim: '保留专业子插件', reason: '领域判据不可泛化', interest: '专业深度' },
    ],
    options: [
      { proposal: '统一插件 + 专业子插件可选', benefit: '核心自包含', cost: '需迁移旧名', evidence: '工具清单对照' },
      { proposal: '继续叠加独立插件', benefit: '无需迁移', cost: '上下文与维护负担持续增长', evidence: '当前 104 个工具' },
    ],
    affected: [
      { who: '使用者', standing: 'present', benefits: '工具更少', costs: '需适应新 op', risk: '学习成本', power: 'less' },
      { who: '未来维护者', standing: 'unrepresented', benefits: '单一存储与测试面', costs: '需维护统一引擎', risk: '回归范围大', power: 'unknown' },
    ],
    unheard: ['尚未使用该预设的普通问答用户'],
    dissent: [
      { concern: '统一工具可能隐藏领域细节', lens: '多样', status: 'addressed', response: '保留 meta 与可选子插件' },
      { concern: '旧会话仍在用旧修订', lens: '多样', status: 'unresolved', response: '需文档说明新会话验证' },
    ],
    synthesis: '以统一插件作为默认层，同时如实保留专业子插件的边界与未决风险。',
    status: 'provisional',
    nextStep: '实现后用全新会话验证',
    reviewTrigger: '安装或禁用旧插件后',
    ...overrides,
  };
}

export function selfReflectArgs(caseId, overrides = {}) {
  return {
    caseId,
    kind: 'self',
    act: '把“统一”当成自动更好',
    claim: '工具少就等于效果更好',
    interest: '希望交付看起来更完整',
    excuse: '至少功能都覆盖了',
    power: '作为实现者掌握叙事与工具调用权',
    costBearers: ['后续维护者', '依赖旧工具名的使用者'],
    counterEvidence: '旧工具名与专门校验被移除可能带来迁移成本',
    affected: ['使用者', '维护者'],
    ifUnobserved: '可能会省略迁移文档与实测',
    relinquish: '放弃“工具少即更好”的结论',
    safeguards: ['明确未测边界', '保留旧包与数据以便回退'],
    falsifier: '禁用旧插件后关键流程无法运行',
    assessment: 'strained',
    correction: '加隔离运行测试并如实说明迁移缺口',
    ...overrides,
  };
}

export function exceptionArgs(caseId, overrides = {}) {
  return {
    caseId,
    kind: 'exception',
    norm: '必须先跑测试再安装',
    exception: '为验证安装链路先做可回退的本地安装，再立即跑完整测试',
    options: [
      { action: '先安装再测试，保留可一键停用', follows: 'exception', risk: '可能把失败插件暴露给当前 profile' },
      { action: '先完成测试再安装', follows: 'norm', risk: '延迟发现真实组合错误' },
    ],
    chosen: '先安装再测试，保留可一键停用',
    justification: '安装可回退且真实组合错误只有安装后才暴露',
    falsifier: '安装导致 Host 无法重载或旧会话不可用',
    returnToNorm: '测试全部通过或立即停用恢复后回到先测后装',
    reviewPlan: '安装后 30 秒内检查 list_plugins 并跑完整测试',
    affected: ['当前 profile 使用者'],
    consulted: ['plugin_manager 返回结果'],
    ...overrides,
  };
}

export function repairArgs(caseId, overrides = {}) {
  return {
    caseId,
    kind: 'repair',
    earlier: '声称旧插件全部被禁用',
    trigger: 'list_plugins 显示仍有旧 Host 行 active',
    error: '把 bundle 级停用误写成行级停用',
    harm: '文档误导维护者；暂无直接数据损失',
    correction: '按实际行状态重写说明并补隔离检查',
    repairStatus: 'in-progress',
    repair: '重新核对每一行 enabled/fiberPhase 后再发布',
    nextTest: '复核者运行 list_plugins 对照兼容性矩阵',
    ...overrides,
  };
}

export function planArgs(caseId, overrides = {}) {
  return {
    caseId,
    judgment: '统一入口可减少重复工具',
    action: '安装 taihe 并在新会话跑完整测试',
    owner: 'lead',
    due: '本轮结束前',
    verification: '工具调用、测试退出码与隔离运行记录',
    fruitCriteria: ['taihe 与 taihe_check 可见', '禁用旧插件后关键流程无错误'],
    falsifier: '任一关键流程报缺包',
    stopLine: '发现缺依赖且无法自包含修复时停止',
    reviewAt: '安装后立即',
    ...overrides,
  };
}

export function reviewArgs(caseId, planId, overrides = {}) {
  return {
    caseId,
    reviewOf: planId,
    outcome: 'observed',
    criterionResults: [
      { criterion: 'taihe 与 taihe_check 可见', met: true, basis: 'Tool.listTools 与真实调用' },
      { criterion: '禁用旧插件后关键流程无错误', met: true, basis: '隔离测试退出码 0' },
    ],
    evidence: ['test/registration-smoke.mjs', 'plugin_manager 结果'],
    followUp: '继续观察新会话',
    ...overrides,
  };
}

export function pathOpenArgs(overrides = {}) {
  return {
    subject: 'delivery',
    title: '让太和独立可运行',
    purpose: '验证新插件不依赖旧自研插件',
    scope: ['tools', 'preset', 'tests'],
    nonGoals: ['不评估修行效果'],
    successCriteria: ['工具全部注册', '旧插件停用后调用成功'],
    stopLine: '出现无法自包含修复的依赖时停止',
    owner: 'lead',
    ...overrides,
  };
}

export function pathProposeArgs(overrides = {}) {
  return {
    subject: 'delivery',
    artifact: 'dsh-taihe/preset',
    diagnosis: '旧默认系统相互重叠',
    proposal: '以两个入口代替 53 个旧工具',
    falsifier: '禁用旧插件后关键流程失败',
    rollback: '停用 taihe 并恢复旧 bundle',
    owner: 'lead',
    stopLine: '安装后 30 秒内检查或回退',
    approval: 'approved by owner in task request',
    evidence: ['旧插件清单与工具数'],
    appliedEvidence: ['plugin_manager 已安装 dsh-taihe'],
    ...overrides,
  };
}

export function deliveryAuditChecks(ids, statusById = {}) {
  return ids.map((id) => {
    const status = statusById[id] || 'clear';
    const base = { id, status };
    if (status === 'clear') return { ...base, basis: `已检查 ${id}` };
    if (status === 'found') return { ...base, basis: `发现 ${id} 未解问题`, finding: `${id} 有缺陷`, fix: `修复 ${id}` };
    return base;
  });
}

export function auditArgs(overrides = {}) {
  const ids = ['evidence', 'counterexample', 'cost', 'safety', 'handoff'];
  return {
    subject: 'delivery',
    artifact: 'dsh-taihe/preset',
    protocol: 'delivery',
    checks: deliveryAuditChecks(ids),
    auditor: 'fresh',
    reviewer: 'fresh-verifier',
    author: 'lead',
    ...overrides,
  };
}

export function makeHarness(extra = {}) {
  const registered = [];
  const sections = [];
  const ctx = {
    ...extra,
    tools: {
      register(definition) {
        registered.push(definition);
        return () => {
          const index = registered.indexOf(definition);
          if (index >= 0) registered.splice(index, 1);
        };
      },
    },
    systemPrompt: {
      section(section) {
        sections.push(section);
        return () => {
          const index = sections.indexOf(section);
          if (index >= 0) sections.splice(index, 1);
        };
      },
    },
  };
  const dispose = apply(ctx, {});
  const tool = (name) => {
    const found = registered.find((definition) => definition.name === name);
    assert.ok(found, `tool not registered: ${name}`);
    return found;
  };
  const callRaw = async (name, args, exec) => tool(name).execute(args, exec);
  const call = async (name, args, exec) => {
    const result = await callRaw(name, args, exec);
    return result;
  };
  return { registered, sections, dispose, tool, ctx, call, callRaw };
}

export function makeWorkspace() {
  return import('node:fs').then(({ mkdtempSync }) => import('node:os').then(({ tmpdir }) => import('node:path').then(({ join }) => mkdtempSync(join(tmpdir(), 'dsh-taihe-test-')))));
}

export function execFor(cwd, sessionId = 'session-test') {
  return { agent: { id: sessionId, session: { id: sessionId, header: { cwd } } } };
}

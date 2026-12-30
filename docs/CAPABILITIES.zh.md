# 太和 DSH 插件：能力、功能与扩展说明

本文是 [README](../README.md) 与 [设计说明](DESIGN.md) 的使用者向补充，回答五个问题：这个 DSH 插件包含什么、保留了什么控制论骨架、能不能创建新模式、现在能做什么，以及哪些事情不在它的能力范围内。

## 1. 定位

`@dsm93721/dsh-taihe` 是一个 **DSH bundle**，由三部分组成：

1. 一段由 Host 工具插件注入、始终生效的八纲工作纪律；
2. 一个名为 **太和** 的 Agent 预设，组合 DSH 自带的文件、终端、Web、子代理、计划、技能和插件管理能力，并挂载自有流程治理插件；
3. 三个核心模型工具：有状态的统一台账 `taihe`、无状态的确定性核验 `taihe_check`，以及无模型的有据取意压缩 `taihe_gist`；预设内另有 lead 流程治理工具。

它不是新模型，不是自动控制平台，也不是独立于 DSH 权限系统的自治代理。它把“定题、证据、反例、分歧、行动、复核、审计和交接”做成可写入、可回看、带闸门的工程流程，再调用确定性内核核对数学、逻辑等形式问题。

当前包元数据：`@dsm93721/dsh-taihe` 0.4.0，`engines.dsh` 为 `^0.4.0-rc.2`，无第三方运行时依赖，也不依赖任何旧自研 bundle。

## 2. 安装后实际包含什么

| 组成 | 内容 | 归属 |
|---|---|---|
| 常驻纪律 | 八纲：定域、明证、对辩、磋商、自省、经权、行证、收束与交接；含证据、权限、转介和写作规范 | `tool-taihe` Host 插件注入 |
| Agent 预设 | `taihe`（显示名“太和”），组合 DSH 内置工具与流程插件 | `preset-taihe` 声明 |
| 统一台账 | `taihe` 一个入口，16 个操作，按会话保存 JSON 台账 | 本插件自研 |
| 确定性核验 | `taihe_check` 一个入口，15 个本地核验操作，支持单调用与批量 | 本插件自研，内嵌 MIT 内核 |
| 有据取意压缩 | `taihe_gist` 一个入口，按问题与字符预算抽取原句，显式报告预算内未保的高优先单元 | 本插件自研，确定性、无模型、不写盘 |
| 预设内置能力 | 文件读写与搜索、历史会话检索、PowerShell/Bash、Web 搜索与抓取、后台任务、计划模式、待办、子代理/派生代理、技能、交付、Cordis 自省、插件管理 | DSH 安装自带，不是旧自研插件 |
| 流程治理工具 | `plan_status`、`plan_enter`、`get_goal`、`create_goal`、`update_goal`、`schedule_create`、`schedule_list`、`schedule_view`、`schedule_edit`；待办继续用 DSH 自带 `todo_write` | 太和自研 `tool-taihe-flow`；替换模型面向的内置 goal/schedule 工具 |
| 长上下文 | DSH 原生自动压缩（`thresholdRatio: 0.35`、保留最近 32k tokens 原文）+ 五个只读会话检索工具（`session_search`、`session_event_search`、`session_trace`、`session_event_trace`、`session_event_read`） | DSH 安装自带；太和只调参与挂载 |
| 存储 | `.dsh/taihe/sessions/<session-stem>.json`；只写自己的目录，不读取或迁移旧插件台账 | 本插件自研 |

DSH 自带工具是否可用，仍取决于当前 DSH 版本、平台与会话权限。例如 Windows 挂载 PowerShell、禁用 Bash；插件管理与安装需要 Full access 或用户审批。用户原有的 `/plan`、`/goal` 和日程页面保持 DSH 原生入口。

## 3. 能力地图

### 3.1 案卷与论证：`taihe`

| 需求 | 操作 | 能留下的可回查记录 |
|---|---|---|
| 把问题定清楚 | `frame` | 问题、范围、非目标、利益相关者、层级、事实与价值前提、成功判据、反证、停止线、负责人和请求类型 |
| 管理证据与来源 | `evidence` | 主张类型、来源、访问方式、核验状态；传统传述的集本、定位、路线、传述类别和具名鉴评 |
| 检验论证与回应异议 | `test` | 比量形式、实验、异议、答复、区分、让步；通过结论必须带证据且不能同时有反例 |
| 并列视角与备选 | `council` | 2–6 个视角、2–6 个备选、受影响者权力与代价、未听者、逐条异议、综合判断；不投票 |
| 自省、经权与修复 | `reflect` | 利益、借口、权力、代价、护栏；规则冲突时的常经、权因、备选与复原条件；错误、伤害、修复与再试验 |
| 先定判据再复核 | `act.plan`、`act.review` | 行动前固定的效果判据；复核必须逐条覆盖原判据，原计划不被改写 |
| 只读回看 | `map`、`status` | 规则图和台账快照；只读操作不创建目录、不写回 |

所有写入记录都是调用者自报。`evidence(stance=established)`、`test(pass)`、磋商 `recommended`、审计 `PASS` 等都只是按提交字段和声明计算的形式结果，不验证身份、来源真实性、动机或现实效果。

### 3.2 实践路径：`path.*`

一个 `subject` 同时只有一个开放场域，适合持续观察、改进、审计和交接：

```text
path.open
  → path.observe（观察、依据、未观察项，可附传统字段 meta）
  → path.propose（只记录提案，不自动应用）
  → path.audit（five_hindrances / three_poisons / delivery / custom）
  → path.handoff（接收者确认、复述、未竟项）
  → path.close（delivered / stopped / handed_off）
```

关键闸门：

- 提案审批只接受明确的正向批准；`pending`、`待批`、`rejected` 等都不算批准。
- “已立 / 完成”要求最新一条审计是自报独立、完整、无 `found` 且 artifact 匹配的 `PASS`；任何更晚的自审、失败或不完整审计都会撤回该状态。
- `delivered` 必须逐条覆盖全部成功判据、全部满足、无未清欠项，且最新审计（若有）为 `PASS`。
- 个人宗教、法律、医疗、安全或危机边界必须给转介信息，不能宣告 `delivered`，审计 `PASS` 也会封顶为 `INCONCLUSIVE`。

### 3.3 流程治理：lead 自主与用户最高

`tool-taihe-flow` 只在太和预设中挂载，并且只在顶层 lead 会话中生效；subagent 调用会被执行时拒绝。

| 流程 | lead 的自主权限 | 用户保留的权力与硬约束 |
|---|---|---|
| 待办 | 用 `todo_write` 自行维护本会话待办清单 | 用户可随时要求改动、暂停或停止 |
| 计划模式 | 用 `plan_status` 查看，用 `plan_enter` 自行进入计划模式 | lead 没有直接退出工具；必须用 `exit_plan_mode` 交用户审批，或用户执行 `/plan off`。已激活或等待用户决定的计划模式不会被 `plan_enter` 覆盖 |
| 长期目标 | `get_goal` 读取；`create_goal` 无需逐次请示即可建立并 armed；`update_goal` 可按最新 id/revision 执行 edit、pause、resume、complete、blocked | 任何 `phase=paused` 目标都是用户的否决：lead 不得 edit、resume、complete、blocked 或覆盖，只能由用户 `/goal resume` 或界面恢复；lead 没有 clear；resume 仅限 active 未 armed 或 blocked；blocked 默认要求至少 3 个连续轮次 |
| 定时任务 | `schedule_create/list/view/edit` 可自行创建、修改、暂停、恢复或删除本会话参与的任务 | 只能看到和改动 `involvedSessionIds` 含当前 lead 会话的任务；用户或其他会话的任务不可见不可改；update/delete 必须带 `expectedUpdatedAt`，不覆盖并发改动；每个会话 active 任务默认上限 5 |

用户始终高于 lead：用户明确停止、暂停、撤销、修改或要求先征询时，lead 必须立即服从；自主创建或调整流程项后，应在当轮向用户说明改了什么、为什么以及如何撤销。工具层强制执行的用户优先项是：计划退出审批、paused goal 不可变、日程归属隔离、并发版本保护和 active 上限；语义性的“用户刚刚说停”仍由模型按系统提示遵守。上述参数由预设配置提供：`maxActiveSchedulesPerSession=5`、`goalBlockedAfterRounds=3`。

### 3.4 确定性核验：`taihe_check`

| 组 | 操作 | 用途 |
|---|---|---|
| 数学 | `math:eval`、`math:stats`、`math:unit`、`math:int`、`math:hash`、`math:date` | 精确算术、统计、单位、整数、哈希、日期 |
| 逻辑 | `logic:check` | 命题公式有效性、反例赋值与前提矛盾 |
| 引文 | `cite:check` | 文本覆盖、数字和最高级表述核对 |
| 代码 | `code:check` | 默认静态语法与风险检查；受信代码可显式运行 |
| 综合闸门 | `claim:gate`、`risk:audit` | 合取通过条件与双边容差；均值、胜率和最差损失的联合检查 |
| 论证与协作 | `inference:check`、`team:plan` | 比量形式字段与见证/反例检查；团队规模启发式 |
| 变化分析 | `change:lens`、`change:diff` | 二阶变化检查与有限差分形状 |

这些内核不调用模型，不联网。`code:check(run:true)` 或提供 `vectors` 时会在当前 OS 用户下启动子进程，**没有沙箱**，只用于受信代码。`inference:check` 检查形式，不证明前提为真；`team:plan` 是启发式，不自动派活，也不保证团队质量。

### 3.5 有据取意压缩：`taihe_gist`

`taihe_gist({text, question, budget?})` 是 0.4.0 新增的确定性抽取工具。它按当前问题给原文句子打分，优先在字符预算内保留带规则、例外、条件、数量、否定和不确定线索的原句；不生成新内容，也不持久化。预算不足时返回 `complete:false` 与 `droppedCritical`，因此不会把有损结果冒充完整摘要。

它只把“得意忘言”当作功能类比：词面显著性是注意力的粗略代替，不是模型内部注意力权重；实现不验证“忘我”、理解或道家修行。设计、相邻研究与未完成的真实任务对照见 [GIST.md](GIST.md)。

## 4. 控制论骨架：保留与未保留

“控制论基础架构”需要分三层看：

| 层次 | 是否保留 | 说明 |
|---|---|---|
| DSH / Cordis 可组合架构 | 是 | 插件、预设、工具、技能、子代理、会话和权限审批仍由 DSH 提供；太和本身就是一个 bundle |
| 反馈闭环的工程骨架 | 是 | 目标与判据、反证与停止线、检验、复核、修复、审计闸门、交接与未竟项都显式化并可回查 |
| 旧的控制论自动执行层 | 否 | 未移植 `cyber_*` 方向协商板、`rel_*` 承诺与遥测、blackboard、control、algedonic、outcome typing |

保留的是“可检验、可复核、可纠偏”的反馈回路：

- **误差信号**：反证、失败测试、未决异议、审计 `found`、`claim:gate` 缺失项。
- **多样性**：`council` 保留多视角与缺席者，`team:plan` 只在有真实缺口时建议加 1–2 名子代理。
- **护栏**：定域边界、证据闸门、审批白名单、最新审计阻断、交付覆盖与个人/危机转介。
- **二阶变化**：`change:lens` / `change:diff` 检查变化的结构与差分，不作概率或因果预测。

没有保留的是自动控制平面：插件不会自行监听会话事件、注入异常告警、监控子代理预算、自动协调多个代理，或把提案直接变成配置。流程需要由模型或用户调用工具推进。因此它是**显式记录、按需调用的反馈制度**，不是自运行的自动控制器。

## 5. 能否创建新模式

能，但要区分三个层次：

| 目标 | 办法 | 生效范围 |
|---|---|---|
| 为一个主题建立新工作场域 | `frame` 建案卷，`path.open` 建开放场域 | 立即生效，只是台账记录 |
| 新增一个 Agent 预设 | 编写并安装一个声明 `@deepseek-ai/dsh-agent-preset` 的 DSH bundle | 安装后对新会话生效；已有会话保留原预设修订 |
| 新增工具或 Host 能力 | 编写并安装新的 DSH 插件/bundle，或使用现有插件管理入口 | 属于 DSH 扩展；需要代码、权限和验证 |

新增 Agent 预设的最小流程：

1. 在受信目录创建 bundle，包含 `package.json` 与 `cordis.patch.yml`；在补丁中插入 `@deepseek-ai/dsh-agent-preset`，声明唯一 `id`、`plugins`、`name`、`description`、`order`。
2. 使用 `plugin_manager` 的 `install_bundle` 安装；安装代码在 Host 进程执行，需要 Full access 或用户审批。
3. 用 `plugin_manager` 或 Cordis 自省确认 `preset-<id>` 已激活，再**新建会话**选择该预设验证。

限制：

- 已开始会话的预设修订被锁定，不能把当前会话热改成另一个预设。
- `path.propose` 只是提案记录，不自动应用任何配置变更。
- 插件安装会修改整个 profile，影响所有会话与未来会话，不只是当前工作区。
- 太和可以协助设计、编写并核验扩展，但不会在用户未授权时安装、停用或卸载插件。

## 6. 现在能做什么

在具备对应权限时，太和会话可以：

- **研究与核查**：用 DSH 自带 Web 工具搜索、抓取网页；用 `taihe` 记录证据与来源；用 `taihe_check` 核对算术、统计、逻辑、引文、风险和联合判据。
- **工程与文件**：读取、搜索、创建和修改工作区文件；运行 PowerShell、测试和构建；管理后台任务；检查代码，或对受信代码做本地运行验证。
- **协作**：按需派出普通子代理或继承上下文的子代理；用 `council` 保留视角、异见与成本承担者；用 `team:plan` 先判断是否需要多人。
- **结构化推进**：建立案卷、固定行动判据、逐条复核、记录修复、审计、交接与收束；跨多轮回看同一会话台账。
- **流程管理**：lead 可自主管理待办、进入计划模式、长期目标与本会话自有定时任务；用户保留审批、暂停、清除、中断和最终否决权。
- **交付**：生成文档、表格、演示文稿等文件，并通过 `present` 交付。
- **扩展 DSH**：查看 Cordis 服务与工具注册，编写或安装自定义插件、技能与预设；修改 profile 前需要用户授权与审批。

DSH 自带的 Web、文件、终端、子代理和插件管理不是太和内核自研能力，也不自动受 `taihe` 闸门约束；需要时由代理按纪律调用 `taihe` 记录和使用。

## 7. 边界与安全

- **自报不等于验证**：台账内容、来源、审计、交接确认和完成状态都可能不实；`PASS` 只是形式判定。
- **不替代专业意见**：不做法特瓦、经文/圣训裁断、牧养、法律意见、医疗诊断、安全裁决或灵性评分；相关事项先转介合格当地专业人士、机构或紧急支持。
- **内核不联网**：`taihe` 与 `taihe_check` 自身不访问网络；“可搜索、可抓取”来自预设挂载的 DSH 自带 Web 工具，外部内容需另行核验。
- **用户优先**：`tool-taihe-flow` 拒绝 subagent；用户暂停的目标不可被 lead 覆盖；计划模式退出仍须用户审批；lead 不能触碰用户或其他会话的日程。模型仍须服从用户明确的停止、暂停、撤销或先征询要求。
- **代码执行无沙箱**：`code:check(run:true)` 以当前 OS 用户运行，只用于受信代码。
- **不碰旧台账**：不读取、迁移、覆盖旧插件数据，也不自动卸载旧自研 bundle。
- **敏感输入拒绝**：写入输入命中常见凭据形态时整次拒绝，不回显原文；这不是完整 DLP，不要主动提交秘密。
- **存储安全**：原子写、进程队列与跨进程锁、幂等请求键、只读回看、拒绝符号链接/联接、损坏、超限或分叉台账。

## 8. 常用组合

| 场景 | 推荐流程 |
|---|---|
| 简单事实问答 | 直接调用 DSH 自带工具查清，不必写台账 |
| 复杂问题或争议 | `frame → evidence → test / council → reflect → act.plan → act.review → 审计或交接/收束` |
| 精确计算或形式检查 | 直接调用 `taihe_check`；多个独立检查可用 `jobs` 批量 |
| 持续改进一个主题 | `path.open → path.observe → path.propose → path.audit → path.close` |
| 想把提案真正落地 | 先 `path.propose` 留痕，再在工具外获得批准并变更；把变更证据写回，不以提案代替执行 |
| 想新增预设或工具 | 按 DSH bundle 流程编写、安装并在新会话验证；当前会话不能自切换 |

## 9. 相关文件

- [README](../README.md)：安装、操作表和回退步骤
- [设计说明](DESIGN.md)：数据模型、闸门、存储和旧系统取舍
- [测试与验收](TESTING.md)：自动测试、安装级验证与实机验收
- [复刻代码指南](REPLICATION.md)：脱离 DSH 的协议、移植顺序与宿主专属层边界
- [预设与工具配置](../cordis.patch.yml)：实际挂载的 Host 工具、预设与 DSH 内置行
- [操作字段定义](../lib/schemas.js)：各 op 的必填字段与校验结构

**边界：** 本文描述的是插件源码与当前配置能力；实际可用工具、安装状态和权限仍以当前 DSH profile、会话权限和运行时自省结果为准。

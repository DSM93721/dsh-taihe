# 太和设计说明

## 1. 目标与不变量

太和要解决的是“多套默认系统叠加”造成的三类问题：提示重复、工具 schema 膨胀、台账/闸门语义分叉。设计不变量：

1. **零旧包依赖**：`lib/` 只 import `node:*` 内置模块或包内相对路径。`dsh-superop`、`dsh-mathcompress`、九个旧默认系统 bundle 全部不存在时，插件仍可加载并运行。`test/preset-check.mjs` 对源码 import 与预设包解析做机器审计。
2. **一个默认纪律**：只注入一段 `taihe:default-system`，保留八纲与边界，不复制旧九套文本。
3. **三个工具面**：`taihe`（有状态、单 op 分派）、`taihe_check`（无状态、可批量）与 `taihe_gist`（无状态、无模型、只读抽取压缩）。台账工具 schema 不随 op 数量线性膨胀；op 字段通过 `taihe{op:"map"}` 发现，并在服务端逐字段校验。
4. **自报不冒充验证**：所有“独立/PASS/完成/已立”都是按输入字段与声明计算的形式标签，输出中保留“自报、未验证”的限定。
5. **拒绝比截断安全**：损坏、超限、分叉、路径越界、凭据形态输入一律拒绝，不截断记录、不静默修复、不覆盖原文件。
6. **不移动目标**：复核必须覆盖行动前固定的判据，行动前的计划对象不被修改；收束 `delivered` 必须覆盖开放场域的全部成功判据。

非目标：`taihe` / `taihe_check` / `taihe_gist` 内核不实现搜索/抓取/经文校勘/圣训鉴评/法特瓦/牧养/诊断；`taihe_gist` 也不做生成式摘要或修行验证。太和预设另外挂载的 DSH 自带 Web 工具可单独使用，但不属于本插件内核；不测量灵性、信仰、德性或修行成就；不提供全局分数、修位或等级；不自动卸载或迁移旧插件。

## 2. 文件结构

| 文件 | 责任 |
|---|---|
| `lib/index.js` | Host 插件注册：默认纪律 section、三个工具、顶层 schema、参数校验前置、只读路由、`taihe_check` 单/批处理、`inject` 与清理。 |
| `lib/core.js` | 规范化 JSON、payload hash、受限 JSON-Schema 校验、凭据形态扫描、审计协议与目录、审批解析、artifact 规范化、转介边界。 |
| `lib/schemas.js` | 16 个 `taihe` op 的参数 schema 与校验入口。 |
| `lib/flow.js` | 太和预设内的流程治理插件：lead 自主管理待办（沿用 DSH `todo_write`）、计划进入、长期目标与本会话定时任务，执行用户暂停、审批、归属、并发与上限护栏。 |
| `lib/inference.js` | 比量五支形式诊断；`lib/engine.js` 与 `lib/verify/index.mjs` 共用。 |
| `lib/gist.js` | 有据取意压缩纯函数：分句、问题词面加权、规则线索、预算选择、完整性/丢失项与原文哈希。 |
| `lib/engine.js` | 纯函数状态机：案卷/证据/论证/磋商/省察/行动/路径写入；只读视图、渲染、静态地图；op 幂等包装。 |
| `lib/store.js` | 会话台账存储：路径安全、原子写、PID+token 锁、进程队列、只读解析、回退与冲突拒绝、8 MiB 上限。 |
| `lib/verify/index.mjs` | 15 个确定性 op 的分派；`lib/verify/vendor/*` 为 MIT 许可的内核副本。 |
| `cordis.patch.yml` | 部署 `default: taihe` 的注册表覆盖；插入 `tool-taihe` 与 `preset-taihe`。 |
| `test/` | 51 个 node:test 用例（含 6 个 gist 用例）、注册 smoke、预设/零依赖体检、跨进程写 worker。 |

## 3. 数据模型

每个会话一个 JSON 文件（`version: 1`）：

```text
{
  sessionId, version, order,
  cases, evidence, tests, councils, reflections, acts,
  paths,      // subject -> { open, closedFields, observations, proposals, audits, handoffs, debts }
  requests    // "<op>:<requestId>" -> { op, payloadHash, at, response }
}
```

- `order` 是台账内单调序号；所有记录、案例修订、场域开闭、提案/审计/交接都取 `order`，跨类型比较“谁更晚”不依赖墙钟。
- `cases` 保存当前内容 + 最多 20 个 `revisions[].before` 完整快照；修订必须有 `revisionReason` 与至少一处语义变化。
- `paths` 按 `subject` 隔离（默认 `default`），**每个 subject 同时只有一个 `open` 场域**，收束后进入 `closedFields`；`debts` 只追加、本 MVP 无清偿 op。
- 所有记录只追加（除 case 修订和 evidence 的 `supersededBy` 链标记），状态读取由纯函数重新计算。

### 3.1 幂等

- 键为 `op + ":" + requestId`；相同 op 的同一 `requestId` 不同载荷 → `TAIHE_IDEMPOTENCY_CONFLICT`，零写入。
- 相同载荷重放返回首次响应并标 `replayed:true`，不增加 `order`；不同 op 可复用同一 `requestId`。
- 校验失败或被动拒绝的调用不登记请求键。凭据形态扫描在幂等判断之前执行，拒绝信息不回显原文。

### 3.2 凭据形态扫描

写调用递归扫描字符串字段：私钥头、`sk-*`、`gh[pousr]_*`、`AKIA*`、较长 `Bearer` 令牌、带口令 URL、`password/api_key/access_token/...` 赋值、或键名明显为 secret/token/password 且值≥6 字符。命中即 `TAIHE_SENSITIVE_INPUT`，不记录、不回显原文。这是输入模式守卫，不是完整 DLP。

## 4. 闸门

### 4.1 `frame`

- 必填：标题、问题、范围、≥1 非目标、≥1 利益相关者、≥2 不同层级、≥1 事实主张及状态、≥1 价值前提及依据、≥1 成功判据、反证、停止线、owner。
- `requestKind` 级别：`general`/`academic`(0) < `personal_religious`(1) < `personal_legal_medical_safety`(2) < `crisis`(3)。修订不能降级；个人/危机类每次修订均须重述 `referralTo` 与 `referralNextStep`。
- 修订省略 `requestKind` 时继承旧值；新建省略时为 `general`。

### 4.2 `evidence`

- 每条主张记录 `kind/source/access/check`；`kind=tradition` 必须带 provenance。
- provenance 的 `grading` 非 `unknown` 时，`gradedBy` 与 `gradingLocator` 必填；`gradedBy` 不得是 self/AI/助手/模型/未知等标签。
- `stance=established` 只在**每条**主张均为 `access=direct`、`check=corroborated`，且没有 `inference`/`assumption`/`contradicted` 时成立，否则 `TAIHE_GATE_BLOCKED`。
- `supersedes` 只能指向同案 evidence，必须带 `changeReason`；一个记录只能被取代一次（防分叉）。

### 4.3 `test`

- `inference` 需 `subject/sadhya/hetu` 互不相同、`pakshadharmata=true`、`pakshaBasis/vyapti/vyaptiBasis` 非空、至少一个见证例（同有或同无），且任何“有因而无所立”的例子都直接判无效。
- `experiment` 需 `falsifier`；所有 `result=pass` 需非空 `evidence`，且不得同时给出 `counterexample`。
- `objection/reply/distinction/concession` 需 `targetId` 指向同案记录；`reply`/`concession` 的目标必须是 `objection`。
- 发言标签不区分大小写比较：只有与目标发言者标签不同且不是 `caller` 才标 `distinctParticipant:true`，仍为自报标签，不验证身份或人数。

### 4.4 `council`

- 必须 2–6 个视角（`lens`、`claim` 均唯一）与 2–6 个备选（`proposal` 唯一），≥1 受影响者（`who` 唯一）、≥1 未听者、≥1 异议。
- 禁止票数/胜方字段（`additionalProperties:false`）。
- `status=recommended`：不允许任何 `open` 异议；有 `unresolved` 时必须给 `overrideReason`。
- 可选 `twofold` 四格：`positive` 须 evidence；`mixed`/`negative` 须 evidence+gap；`unknown` 须 gap。取舍/缺口均为自报，不是超自然测量。

### 4.5 `reflect`（kind）

| kind | 必填要点 | 专用闸门 |
|---|---|---|
| `self` | act、claim、interest、excuse、power、counterEvidence、affected≥1、costBearers≥1、relinquish、safeguards≥1、falsifier、assessment | 非 `aligned` 须 `correction`；不接受 exception/repair 字段。 |
| `exception` | norm、exception、options 2–6、chosen、justification、falsifier、reviewPlan、affected≥1 | `chosen` 必须与某个 `options.action` 规范化后完全一致；所选 `follows=exception` 时须 `returnToNorm`。 |
| `repair` | earlier、trigger、error、harm、correction、repairStatus、repair、nextTest | 可选 `earlierRecordId` 必须指向同案记录。 |

### 4.6 `act.plan` / `act.review`

- 计划记录 `fruitCriteria`（唯一）；复核记录单独追加，不修改计划。
- 复核的 `criterionResults` 必须与原计划判据集合一一对应：不能少、不能多、不能改名、不能重复；逐条 `basis` 非空。
- 结果一致性：`observed` 全部 `met=true`；`not-observed` 全部 `met=false`；`partial` 必须同时有 true 与 false；`too-early` 不限制，但仍须覆盖全部判据。

### 4.7 `path.*`

- `open`：每 subject 单开放场域；成功判据唯一；个人/危机类须转介且该场域禁止 `delivered`，审计 PASS 封顶 `INCONCLUSIVE`。
- `observe/propose/audit/handoff/close`：都要求当前存在开放场域。`meta` ≤30 个顶层键、≤8 KB。
- `propose`：只记录；必需字段或证据不全时不构成“炼”的候选。`approval` 由正向白名单解析，`pending`/`待批`/`rejected`/`maybe`/`LGTM` 都不算已批；`appliedEvidence` 只在展示“已立”时要求。
- `audit`：

```text
any found                                  -> FAIL
else missing/unchecked (complete=false)    -> INCONCLUSIVE
else auditor=self / reviewer 缺省、self、==author -> INCONCLUSIVE (selfAuditOnly)
else personal/crisis boundary              -> INCONCLUSIVE (boundaryCapped)
else (other|fresh + reviewer != author)    -> PASS (自报，未验证)
```

  `PASS` 隐含 `canSupport:true`；`complete` 只表示协议位全部有 clear/found，不是 PASS。
- **最新任何审计阻断**：`computeProposalStatus` 与 `computeHandoffStatus` 只看 `path.audits` 中 `order` 最大的那条记录（任何 auditor）。旧 PASS 不会认证新提案；新 self/FAIL/不完整/artifact 不符都会撤回“已立/完成”。
- `propose` 状态：`incomplete-proposal` → `pending-approval` → `pending-verification`（无晚于提案的审计）→ `not-established`（最新审计 FAIL/INCONCLUSIVE/artifact 不符）→ `pending-change-evidence` → `established-reported`（要求自报独立完整 PASS、artifact/order 匹配、`appliedEvidence` 非空）。
- `handoff` 状态：`declined` / `needs-more` → `awaiting-ack`（未 accepted 或 ack=false）→ `incomplete-restatement`（复述为空）→ gate：`awaiting-audit`（无晚于交接的审计）或 `awaiting-review`（最新审计阻断）或 `completed-reported`（最新审计自报独立完整 PASS 且 artifact 匹配）。
- `close`：
  - `delivered`：非个人边界；`successResults` 必须逐一覆盖所有成功判据、全部 `met=true`、basis 非空；无任何未清欠项（既有 `debts` 与本轮 `debts` 都必须为空）；若存在审计，最新一条必须为 `PASS`（没有审计不单独阻止，但判据/依据仍须齐全）。
  - `handed_off`：须 `nextOwner` 与 `nextAction`。
  - `stopped`：直接记录；不能宣告交付。欠项永久进入 `path.debts`。
- 收束后 `open=null`，场域快照进入 `closedFields`，可再开新场域（旧欠项仍在，会阻止之后 `delivered`）。

### 4.8 流程治理：`tool-taihe-flow`

太和预设把模型面向的内置 `tool-goal` 与 `tool-schedule` 行替换为自有的 `tool-taihe-flow`（位于 `planning` 组内，与 `plan-mode` 共享其隔离的 `planMode` 服务）；用户的 `command-goal`、`/plan`、日程页面和 `exit_plan_mode` 保持原生入口。`tool-taihe-flow` 的注册范围仅是太和预设，执行时拒绝 `session.header.origin === 'subagent'` 的调用者。

| 域 | 工具 | lead 自主范围 | 用户优先的硬约束 |
|---|---|---|---|
| 待办 | DSH `todo_write` | 本就会话清单的创建、更新、完成、清空 | 无额外工具闸门；服从用户指令与中断 |
| 计划模式 | `plan_status`、`plan_enter` | 读取状态并请求进入计划模式；已激活或 pending 时 no-op | 不提供直接退出/离开工具；退出只能走 `exit_plan_mode` 的用户审阅或用户 `/plan off`；`plan_enter` 不覆盖 active/pending 的用户决定 |
| 长期目标 | `get_goal`、`create_goal`、`update_goal` | `create` 不要求当前轮有人类消息；可 edit/pause/resume/complete/blocked，全部按最新 id/revision | 任何 `phase=paused` 目标对 lead 全部 mutation 拒绝（`TAIHE_FLOW_USER_PAUSED`）；`resume` 仅允许 active 未 armed 或 blocked；`blocked` 在 `roundsStarted < goalBlockedAfterRounds` 时拒绝；不提供 clear |
| 定时任务 | `schedule_create`、`schedule_list`、`schedule_view`、`schedule_edit` | 列出/查看/创建/更新/暂停/恢复/删除本会话参与的任务；`create` 的 `actorSessionId` 取当前 lead 会话 | list/view/edit 只认 `involvedSessionIds` 含当前会话的任务，未知与非归属统一 `schedule_not_found`；update/delete 必须提供最新 `expectedUpdatedAt`；每次 create 或从非 active 激活时检查本会话 active 上限；拒绝 subagent |

注册时同时写入 `taihe:flow-authority` 系统段（order 74），声明 lead 的四类自主权、用户最高原则、操作后透明报告和不得绕过拒绝。提示段负责语义优先级（例如用户要求立即停止）；代码负责上表的可执行否决。`goalBlockedAfterRounds` 与 `maxActiveSchedulesPerSession` 是预设行配置，默认 3 与 5。此模块导入零外部包，不读写 `taihe` 台账，也不改变用户的原生控制入口。

## 5. 存储与并发

- 主路径：`<workspace>/.dsh/taihe/sessions/<stem>.json`，`stem` 是可读前缀 + sessionId 的 SHA-256 前缀 24 位。
- 回退路径：`<tmpdir>/dsh-taihe/sessions/<stem>-<workspace-hash8>.json`；主工作区不可写时使用，并在响应中给 `storage.fallback=true` 与提示。
- 锁：`<tmpdir>/dsh-taihe/locks/<stem>-<workspace-hash8>`，先建临时目录中的独占锁文件，写入 PID/时间/token；进程内队列串行化；跨进程通过 `wx` 创建与 25ms 轮询；活 PID 不抢锁；死 PID 才回收；释放时核对 token；5s 超时返回 `TAIHE_BUSY`。锁目录在工作区外，因此工作区不可写时仍可协调。
- 写流程：参数校验（不通过则不建目录）→ 在锁内解析存储、调和回退 → 严格读 → 纯函数 apply → 检查完整 JSON 字节 ≤8 MiB → 临时文件 `wx`/0600 + fsync + rename → 清理。
- 回退调和：工作区可写且两边都存在时，只有一份是另一份的严格超集（按全部 map + requests）才提升较新一份；不可比或分叉 → `TAIHE_LEDGER_CONFLICT`，两份均不改。`status` 按只读路径选择较新的严格超集或报冲突，不迁移、不创建目录。
- 路径安全：逐段 `lstat` 拒绝 symlink/junction 与非普通文件；目标必须位于工作区内。

## 6. 预设与装载

`cordis.patch.yml` 有两类条目：

1. 对 `agent-preset-registry` 的行覆盖：`default: taihe`（只在调用方未指定预设且用户没有保存的 `selectedDefault` 时生效）。
2. `insert`：Host 级 `tool-taihe`（`./lib/index.js`）与声明式预设 `preset-taihe`（`@deepseek-ai/dsh-agent-preset`，id `taihe`）。

`taihe` 预设共 30 行：除自有 `@dsm93721/dsh-taihe/flow` 流程治理行外，其余均来自 DSH 安装内的 `@deepseek-ai/dsh-*` 包。`tool-fs-search.sampleOverCapGlobResults=false`、`tool-todo.allowParallelInProgress=true`、`plan-mode.section`、compaction 组、子代理 provider、`skill-filesystem` 的 `profileContext.installAnchor` 兜底路径均按 DSH 0.4.0-rc.2 的必填契约配置；`tool-session-query` 暴露五个只读会话检索工具，`compaction-basic` 显式配置 `thresholdRatio: 0.35`、`headroomTokens: 32768`、`retainTail: true`、`retainTokens: 32768`；`test/preset-check.mjs` 用真实 `js-yaml` 与 loader 风格 `!!js` 求值做体检，并确认内置 `tool-goal` / `tool-schedule` 已被自有流程行替换，而用户 `command-goal` 仍在。

加载行为与边界：

- 已开始的会话连同其预设修订锁定；不能用旧会话验证新预设，停用旧 bundle 也不会让已开始的会话自动切过去。
- 新会话默认取 `selectedDefault ?? default`；若用户设置里有旧默认，需要在预设菜单选“太和”或清除旧默认。
- 本 bundle 不声明对其他自研 bundle 的依赖，也不在补丁里覆盖它们的行。

## 7. 与旧系统的取舍

**合并**：共享骨架（定域—证据—反例—分歧—行动—审计—交接）、会话级原子台账、请求幂等、边界不可降级、正交的审计/交接/交付闸门。

**收紧**：审计任何 found 都 FAIL；最新任何审计都阻断已立/完成；审批正向白名单且 reviewer=author/缺省/self 一律自审；复核全覆盖原判据；凭据形态拒绝；交接完成绑定交接后的审计。

**有意不移植**：修位/果位/功德/灵性评分/九虫六位等宗教性层级字段；教法/经文/圣训的权威裁断；`sop` 的长尾状态/网络/遥测 op；`mathcompress_*` 领域专用判据；实验性控制面。`path.observe.meta` 允许用户为具体传统保存字段，但本插件不把它们纳入普遍判决或成就计算。

## 8. 证据层级

本包的验证分为四层，交付时分开报告：

1. **纯函数/集成测试**：45 个 `node:test` 用例 + 注册 smoke（含 5 个流程治理用例）。
2. **装载静态体检**：真实 DSH `js-yaml` 下的预设/补丁/表达式/包解析体检（Electron Node）。
3. **安装级验证**：`plugin_manager` 结果 `application:"applied"`、`cordis_inspect` 工具面与行状态。
4. **实机验收**：新会话选择“太和”、真实任务、卸载旧自研 bundle 后的新会话复验、UI 详情页目视。前三层不能替代第四层。

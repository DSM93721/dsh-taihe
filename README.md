# 太和 · `@dsm93721/dsh-taihe`

**一个默认纪律、一个新 Agent 预设、三个自包含核心工具与一组流程治理工具**，把现有的九个自研默认系统与核心确定性核验融合成一个可独立运行的 DSH 插件。运行时不需要 `dsh-superop`、`dsh-mathcompress`、`dsh-xiu` 等任何旧自研包。

面向使用者的能力、扩展方式与控制论边界补充说明见 [docs/CAPABILITIES.zh.md](docs/CAPABILITIES.zh.md)。

面向不安装 DSH 的复刻实现见 [docs/REPLICATION.md](docs/REPLICATION.md)（代码指南；本仓库不附带独立运行时）。

公开仓库：<https://github.com/DSM93721/dsh-taihe>（MIT，当前版本 0.4.0）。

## 它解决什么问题

旧配置同时启用九个默认系统：九段始终生效的 `systemPrompt`、53 个前缀工具、九套互不兼容的台账格式与重复的锁/存储代码。结果是每轮请求都携带大量重复工具定义，跨系统记录需要来回调用不同工具，而且旧实现之间存在审计真值表、审批解析、复核覆盖、只读状态与回退冲突的不一致。

太和的选择是**收编，不是再叠一层**：

- 九段默认纪律合并成一段八纲纪律（定域、明证、对辩、磋商、自省、经权、行证、收束交接）。
- 53 个旧工具前缀收敛为 `taihe`（16 个 op）与 `taihe_check`（15 个确定性 op）两个入口；0.4.0 另增一个无模型、只读的 `taihe_gist` 有据取意压缩工具。
- 九套台账合并为一个按会话保存的 JSON 台账（案卷 + 按 subject 的实践路径）。
- 新的 `taihe` 预设以 DSH 自带能力（文件、shell、搜索、Web、会话检索、子代理、计划、压缩、技能、插件管理、交付等）为主体，另挂太和自有的流程治理插件，不依赖任何旧自研 bundle。
- 旧包的数据目录不读取、不迁移、不覆盖；旧包本身不会被本插件卸载或删除。

## 组成

| 组成 | 内容 |
|---|---|
| 默认纪律 | 常驻 `taihe:default-system`（systemPrompt order 73），不依赖点名；八纲是工程化的推理与回答纪律，不是宗教权威、经典校勘、法特瓦、法律/医疗/安全裁决或灵性评分。 |
| Agent 预设 | `taihe`（显示名“太和”，order 6），共 30 行：persona、进度提示、AGENTS/CLAUDE 指令、时间上下文、平台互斥的 bash/pwsh、fs、fs-search、session-query、jobs、command-goal、plan-mode 与自有 `tool-taihe-flow`、compaction 组、子代理控制/spawn/fork、ask-user、todo、web、cordis 自省、skills、present、plugin-manager、plugin-market。模型面向的目标与定时任务工具由自有流程治理插件替代。 |
| `taihe` | 单 op 分派入口：`op` + `args`。先用 `taihe{op:"map"}` 查字段、必填项与闸门。 |
| `taihe_check` | 自包含确定性核验：单调用或 `jobs` 批量。不联网、不调用模型。 |
| `taihe_gist` | 本地、无模型的“有据取意”压缩：按 `question` 在字符预算内保留原文要点，显式报告未保约束；不写台账、不持久化。 |
| 存储 | 每会话一个 `.dsh/taihe/sessions/<session-stem>.json`；工作区不可写时回退系统临时目录，并在结果提示。 |

### `taihe` 的 16 个 op

| 组 | op | 用途 |
|---|---|---|
| 只读 | `map` | 八纲、工具、op 字段、审计真值表、旧插件映射。 |
| 只读 | `status` / `path.status` | 台账总览，或按 `caseId` / `subject` 展开；不创建目录、不迁移、不写回。 |
| 案卷 | `frame` | 新建/修订案卷；修订须全内容 + `revisionReason`；`requestKind` 只能升级，个人/危机类须转介信息。 |
| 案卷 | `evidence` | 1–20 条主张来源/访问/核验；传述须 provenance；`established` 只允许全部 direct + corroborated 且无矛盾；`supersedes` 留链。 |
| 案卷 | `test` | 比量五支形式检查、实验、异议/答复/区分/让步；`reply`/`concession` 只能回应 `objection`；同发言标签不算第二位参与者。 |
| 案卷 | `council` | 2–6 真实视角与备选、受影响者权力/代价、未听者、逐条异议、综合；可附四格；不投票；`recommended` 闸门。 |
| 案卷 | `reflect` | `kind=self` 自省（利益/权力/借口/代价/保障）；`exception` 经权（常经、权因、≥2 备选、行权须复原条件）；`repair` 修复（错误/伤害/修复状态/再试验）。 |
| 案卷 | `act.plan` / `act.review` | 计划前固定判据；复核必须逐条覆盖原判据、不得增改、`outcome` 与逐条 `met` 一致；原计划不变。 |
| 路径 | `path.open` | 每 subject 同时只允许一个开放场域；个人/危机类须转介且禁止 `delivered`。 |
| 路径 | `path.observe` | 自报观察/存思；须有开放场域；`meta` 可带传统特有字段（≤8KB）。 |
| 路径 | `path.propose` | 只记录提案，不自动应用；`approval` 走正向白名单；`appliedEvidence` 留给变更证据。 |
| 路径 | `path.audit` | 协议 `five_hindrances` / `three_poisons` / `delivery` / `custom`；严格 verdict 真值表。 |
| 路径 | `path.handoff` | 接收者回应、确认、复述与未竟项；完成须交接后的最新独立完整 PASS 且 artifact 匹配。 |
| 路径 | `path.close` | `delivered` 须逐项覆盖成功判据、全 `met`、无未清欠项、最新审计（若有）PASS、非个人边界；否则 `stopped` / `handed_off`。 |

### `taihe_check` 的 15 个确定性 op

`math:eval`、`math:stats`、`math:unit`、`math:int`、`math:hash`、`math:date`、`logic:check`、`cite:check`、`code:check`、`claim:gate`、`risk:audit`、`team:plan`、`inference:check`、`change:lens`、`change:diff`。

- `math:eval` 使用 60 位定点大整数内核，返回精确十进制串；`math:int` 覆盖 gcd/lcm/mod/fact/comb/perm/pow/base/frombase。
- `logic:check` 对命题公式给 `VALID`/`INVALID` 与反例赋值；前提矛盾单列 `PREMISES-CONTRADICTION`。
- `cite:check` 对声明与文本逐条核对覆盖度、数字与最高级；缺失数字判 `UNSUPPORTED:number-absent`。读文件上限 2 MiB。
- `code:check` 默认只做语法/风险静态检查；`run:true` 或 `vectors` 会在当前 OS 用户下启动子进程，**没有沙箱**，只用于受信开发检查。
- `claim:gate` 采用合取闸门：任一 required 失败→FAIL，任一 required 缺失→INCONCLUSIVE，只有全部通过才 PASS；`within` 是双边容差。
- `risk:audit` 看均值、胜率、最差损失与预声明阈值；灾难下行不因平均为正放行。
- `team:plan` 是有限的团队规模启发式，不是质量保证，也不自动派活。
- `inference:check` 只检查比量的因在所依、术语区分、见证/反例与遍充字段是否齐备；**不证明前提为真或遍充成立**。
- `change:lens` / `change:diff` 给出二阶变化透镜与有限差分形状，不是概率或因果预测。

### `taihe_gist`：有据取意压缩（0.4.0）

`taihe_gist({text, question, budget?})` 把“得意忘言”暂时做成一个可审计的工程代理：按当前问题从原文抽取原句，在 40–4000 字符预算内优先保留规则、例外、条件、数量、否定和不确定线索；输出原句、保留下来的源序号、分数理由以及因预算丢失的高优先单元。它不生成新句子，不改写原文，不写任何文件。

- `complete:true` 只表示预算内没有丢掉上述线索，不表示语义充分或任务已通过。
- 预算不足时返回 `complete:false` 与 `droppedCritical`；没有完整原句能放入时返回空 `gist`，不偷偷截断长句。
- 关键词显著性是词面与规则线索，不是 Transformer 注意力权重；它不验证“忘我”、道家修行或人的理解。
- 设计、接口、相邻研究与未完成的质量评估见 [docs/GIST.md](docs/GIST.md)。已对接 Gist Tokens、LLMLingua 与模糊痕迹理论，但尚未在真实任务上完成与逐字截断/随机丢弃的同预算对照。

### 流程治理：lead 自主，用户最高

太和预设内的 `tool-taihe-flow` 只为顶层 lead（不是 subagent）开放流程管理权，同时用结构和提示双层规则保证用户优先：

| 流程 | lead 可以自主做什么 | 用户保留的控制 |
|---|---|---|
| 待办 | 用 DSH 自带 `todo_write` 创建、更新、完成或清空本会话清单 | 用户可随时指令调整、停止或中断 |
| 计划模式 | 用 `plan_status` 查看，用 `plan_enter` 自行进入计划模式 | lead 不能直接退出；必须用 `exit_plan_mode` 提交用户审批，或由用户 `/plan off` |
| 长期目标 | 用 `get_goal` / `create_goal` / `update_goal` 按最新 revision 新建、编辑、暂停、完成、报告受阻，或恢复 active 未 armed / blocked 的目标 | 任何 `paused` 目标都是用户保留的否决，lead 不得编辑、恢复、完成、阻塞或覆盖；清除、恢复与最终否决属于 `/goal` 或界面 |
| 定时任务 | 用 `schedule_list` / `schedule_view` / `schedule_create` / `schedule_edit` 管理涉及当前 lead 会话的任务；每个会话 active 任务默认上限 5 | 不能查看或改动用户或其他会话创建的任务；update/delete 必须带最新 `expectedUpdatedAt`，冲突不覆盖；用户可在日程页面直接暂停、修改或删除 |

`create_goal` 与 `schedule_create` 不再要求逐次用户指令；`plan_enter` 是新增的自主进入工具。所有工具执行时拒绝 subagent；模型面向的内置 `tool-goal` 与 `tool-schedule` 已从太和预设移除，避免出现一套提示允许、另一套运行时强制拒绝的矛盾。用户仍保有原有 `/plan`、`/goal`、日程页面、中断与审批入口。详细规则见 [docs/CAPABILITIES.zh.md](docs/CAPABILITIES.zh.md) 与 [docs/DESIGN.md](docs/DESIGN.md)。

### 长上下文：自动压缩与按需回查

- **自动压缩**：太和预设显式配置 DSH 的 `compaction-basic`：`auto: true`、`thresholdRatio: 0.35`、`headroomTokens: 32768`、`retainTail: true`、`retainTokens: 32768`。自动压缩约在模型窗口的 35% 处触发（DSH 默认是 90%），并把最近约 32k tokens 原文留在摘要之后；手动 `/compact` 仍只保留摘要。
- **按需回查**：预设挂载 DSH 自带的 `@deepseek-ai/dsh-tool-session-query`，向模型提供五个只读工具：`session_search`、`session_event_search`、`session_trace`、`session_event_trace`、`session_event_read`。查找当前会话事件可省略 `session_id`；跨会话检索仅在 `cwd` 完全相同的工作区内被授权。
- **硬约束不进摘要**：摘要只是继续工作的路线图，不是原始证据。关键约束、用户偏好和否决应写入 AGENTS.md 或固定交接卡，并在关键阶段复述；旧细节回查原始事件，文件可能变化时重读当前文件。压缩只改变模型可见上下文，不删除会话日志，也不压缩磁盘上的文件。
- **边界**：0.35 是当前研究与工程起始值，不是对所有模型和任务都最优的定论；DSH token meter 是启发式估算，中文与 JSON 会被低估。

## 脱离 DSH：复刻代码指南

[docs/REPLICATION.md](docs/REPLICATION.md) 说明不安装 DSH 时如何复刻太和核心能力：哪些纯内核可以直接复用或逐函数移植、`taihe`/`taihe_check` 两个台账入口的最小 JSON 协议、数据模型与不变量、16 个 `taihe` 操作的闸门、显式文件台账与锁/原子写要求、15 个确定性检查、按 P0/P1/P2 的移植顺序，以及系统提示注入、Agent 预设、流程治理、会话存储和 UI 等 DSH 专属层的边界。新增的 `taihe_gist` 是独立纯函数，协议见 [docs/GIST.md](docs/GIST.md)。

本次更新只新增文档并补充入口链接，未修改运行时代码、存储代码或测试，也不新增独立可运行副本。“复刻”指按指南在目标宿主实现适配层，不代表本仓库已经交付或验证了一个非 DSH 运行时。

## 旧插件能力去向

| 旧 bundle | 太和中的承接 |
|---|---|
| `dsh-bahai` | `frame`、`evidence`（`established` 闸门）、`council`（含 `twofold` 四格与受影响者）、`reflect`、`act.plan`/`act.review` |
| `dsh-beitmidrash` | `test`（同/异发言标签、回应对象、区分/让步）、`council` |
| `dsh-din` | `frame`/`evidence` 的 provenance（集本、定位、路线、传述类别、具名鉴评）、`council` 逐条立场 |
| `dsh-logos` | `frame` 的 `requestKind`/转介、`reflect`（self/repair）、`act` 判据覆盖、`council` |
| `dsh-nyaya` | `test(kind=inference)` 的比量形式检查、`objection`/`reply` 记录 |
| `dsh-ruxing` | `reflect(kind=exception/self)` 的经权/省察、`path.open` 立志、`path.observe`、`act` 践履复盘 |
| `dsh-xiu` | `path.*` 的观察、提案、审计、交接；`meta` 保留 root/shou/huohou/fiveStores 等传统字段 |
| `dsh-zhiguan` | `path.audit(protocol=five_hindrances)`、`path.observe`、`path.handoff`、`path.close` |
| `miya-dsh` | 每 subject 单一开放场域、`path.close` 的交付闸门、`council`；不移植神谕/宗教性表述 |
| `dsh-superop` | `taihe_check` 的数学、逻辑、引文、代码、合取门、下行风险、团队规模与变化差分；不移植 `rel_*`、`cyber_*`、blackboard/control/algedonic 等状态/实验层 |
| `dsh-mathcompress` | 不移植；冻结隙/非自治传播子判据是领域专用规则，需要时单独安装该插件 |

保留的差异：审计真值表取更强规则（任何 `found`→FAIL；最新任何审计阻断“已立/完成/交付”）；审批取正向白名单并把 `reviewer=self`、缺省或与 `author` 同标签降为自审；复核必须覆盖原判据；交接完成绑定接收者确认/复述与交接后的最新独立完整 PASS。旧包中未被移植的领域专用字段可在 `path.observe` 的 `meta` 或自由文本记录中保存，但工具不据此给修位、果位、分数或成就等级。

其中 `dsh-zhiguan` 的“道品图”和 `dsh-xiu` 的“身国图／修位”没有作为完整工具或视图迁入。太和只保留 `path.*` 通用观察、提案、审计、交接与收束骨架，以及 `meta` 自由字段；不会据 `meta` 计算三学、八正道、七觉支、四谛、常/守/炼等状态。需要完整原图景时仍应单独启用对应旧插件。

## 数据、安全与边界

- **自报**：所有记录、来源、鉴评、观察、审计、独立声明、`PASS`、交接确认与完成均为作者/调用者自报，工具不验证身份、来源、动机、经文解释或修行成就。`PASS` 只表示“按提交字段与声明，完整、自报独立、无 found”。
- **个人/危机**：`frame` 与 `path.open` 的个人宗教、法律、医疗、安全或危机边界必须提供 `referralTo` 与 `referralNextStep`；边界只能升级。此类案卷不裁决，`path.close(delivered)` 明确拒绝，`path.audit` 的 PASS 封顶为 `INCONCLUSIVE`。
- **`taihe` / `taihe_check` / `taihe_gist` 内核不联网、不检索**：三个自研工具自身不访问网络、不读取旧插件台账，也不做经文校勘、法特瓦、牧养、诊断或法律意见；预设另外挂载的 DSH 自带 Web 与只读会话检索工具可以联网或检索，其调用与结果由 DSH 和会话权限管理，需要按纪律另行核验。
- **凭据**：输入中出现私钥头、常见令牌、`password=`/`api_key=` 赋值、带口令 URL 等形态时，整次写调用以 `TAIHE_SENSITIVE_INPUT` 拒绝，且不回显原文。
- **存储**：只写 `.dsh/taihe/sessions`（或带工作区哈希的临时回退目录）；逐段 lstat 拒绝符号链接/联接；损坏 JSON、版本不符、sessionId 不符、保留键（`__proto__` 等）、超 8 MiB、主/备台账独立分叉均拒绝覆盖或静默合并。
- **并发与幂等**：进程内队列 + 跨进程独占锁（PID 存活检查 + token 校验释放）；`op + requestId` 为幂等键，同键同载荷重放不增记录、不同载荷报 `TAIHE_IDEMPOTENCY_CONFLICT`，失败调用不消耗键；不同 op 的同一 `requestId` 互不冲突。
- **只读**：`map`、`taihe_check`、`taihe_gist`、`status`、`path.status` 不创建目录、不写台账、不迁移回退文件；`status` 在无台账的新工作区不会创建 `.dsh`。
- **明确不移植**：`rel_*`、`cyber_*`、blackboard、control、algedonic、outcome-typing 的旧 Host 行；`sop` 的全量长尾 op（`web:*`、`mem:*`、`agent:*`、`belief:plan`、`wake:*` 等）；`mathcompress_*` 三个领域专用工具；旧插件的圣数修位、功德、灵性等级与教法裁决。

## 安装、启用与回退

本目录是完整的可安装 bundle，无运行时第三方依赖。

从 GitHub 获取：`git clone https://github.com/DSM93721/dsh-taihe.git`，或在该仓库页面下载 ZIP 后解压。

1. 在 DSH 中用 `plugin_manager` 的 `install_bundle` 安装本目录（或 **Plugins → Add plugin** 选择本地目录）。
2. 结果必须看到 `application: "applied"`，且 `tool-taihe`、`preset-taihe` 行为 active。安装/修改 bundle 会重新组合配置；**已开始的会话保留原预设修订**。
3. bundle 补丁把 `agent-preset-registry` 的部署 `default` 设为 `taihe`。如果用户此前在设置里显式保存过 `selectedDefault`，那个用户默认优先；在 **预设选择** 里选择“太和”，或新建会话时确认。
4. 旧自研 bundle 不会被本插件自动停用或卸载。要验证独立性，请在确认新插件已安装后，先新建一个 **太和** 会话，再卸载旧自研插件，并**再新建一个会话**复验（旧会话保留旧修订，不能用旧会话验证卸载后的组合）。
5. 回退：在 Plugins 中停用或移除 `@dsm93721/dsh-taihe`；旧自研 bundle 若尚未卸载，可重新启用并选择原预设（如 `SOP`、`standard`）。旧插件数据仍在原 `.dsh/<旧名>` 目录，未被本插件改动。

> 当前会话如果是旧预设创建的，不能靠停用旧 bundle 就“切换成”新预设；DSH 对已开始的会话返回 `agent-preset/locked`。因此新预设的实机验收必须在新会话中完成。

## 验证状态与本轮结果

- 文档更新（2026-12-30）：新增 [docs/REPLICATION.md](docs/REPLICATION.md) 与 README 入口；运行时代码与测试未改，下方 45/45 测试、注册 smoke 与预设体检仍为本轮实测基线。本轮没有在非 DSH 宿主上执行新实现。
- 单元/集成测试（0.3.0 基线）：`npm test --prefix dsh-taihe` → **45/45 通过**（18 引擎 + 11 确定性核验 + 11 工具/存储 + 5 流程治理；含跨进程写锁、主备分叉、损坏/符号链接、幂等、秘密扫描、审计/交接/交付反例，以及 lead 自主管理、用户暂停否决、subagent 拒绝、日程归属与并发冲突）。0.4.0 的 gist 测试与完整测试结果见下方更新项和 [docs/TESTING.md](docs/TESTING.md)。
- 注册 smoke：3 个工具、1 个默认段、map/check/gist/无会话行为通过。
- 预设装载体检：用 DSH 的 Electron Node 运行 `test/preset-check.mjs` → **33/33 通过、0 跳过**（YAML 解析、30 个预设行、流程治理替换行、compaction 策略、session-query 行、必填 config、`!!js` 求值、包解析、零旧包 import）。
- 安装级验证（2026-12-30，0.1.0）：`plugin_manager install_bundle` 返回 `application:"applied"`、`enabled:true`、`warnings:[]`；profile bundle 列表已包含 `@dsm93721/dsh-taihe`。安装后当前会话实际调用 `taihe{op:"map"}`、`taihe{op:"status"}`、`taihe{op:"frame"}`（新案卷写入自有 `.dsh/taihe/sessions/...`）、`taihe{op:"path.open"}`、`taihe_check` 单/批调用成功；同一 `requestId` 重放返回 `replayed` 且不新增记录。
- 0.2.0 原位更新验证（2026-12-30）：对已安装工作区 bundle 调用 `install_bundle` 返回 `application:"failed"`、`error.code:"already-installed"`，并指示用 `set_plugin(enabled:true)` 重载；按此对 `include:tool-taihe` 与 `include:preset-taihe` 执行后均返回 `application:"applied"`、`warnings:[]`。profile 链接包元数据为 0.2.0，含 `./flow` 导出与 `lib/flow.js`；`cordis_inspect` / `plugin_manager` 显示两个入口均为 active、预设 schema 正常、预设体检 30/30 通过。
- 0.3.0 更新验证（2026-12-30）：`npm test` **45/45** 通过，完整预设体检 **33/33** 通过；profile 链接包与源包均为 0.3.0。新 Taihe 会话真实加载更新后的预设，`request/header` 的 43 个工具中包含五个 `session_*` 工具；真实调用 `session_event_search` 返回 `isError:false`（新会话尚无已索引旧事件，命中 0 条）。**未做**：实际触发一次自动压缩来验收 `thresholdRatio` 与尾文保留的运行时行为；该配置目前由预设体检与加载级验收确认，仍需长会话触发级测试。
- 0.4.0 更新（2026-12-30）：新增 `taihe_gist` 与 [docs/GIST.md](docs/GIST.md)；新增 6 个 gist 单测全部通过，注册 smoke 为 3 个工具并通过。本轮完整测试 **48/51**，3 项失败为：跨进程写锁与 `code:check{run:true}` 因 `spawn EPERM` 无法启动子进程，以及 Windows Node 26 的 `lstatSync` 对 junction 报目录而非符号链接（见 [docs/TESTING.md](docs/TESTING.md)）；`taihe_gist` 的测试未受影响。**未做**：在真实任务上对同预算基线做质量对照，也未在重启后的新会话中实机调用 `taihe_gist`。
- 未做、需用户在新会话中确认：0.2.0 的新流程治理工具由新 Taihe 会话真实加载与调用（`plan_enter`、`get_goal`、`schedule_*` 的实际服务注入）、UI 详情页/图标目视、卸载全部旧自研 bundle 后再新建会话复验。当前已开始会话继续使用旧预设修订。**本插件不把单测、体检或当前会话的旧工具调用写成新预设实机验收。** 旧自研 bundle 未被本插件停用或卸载。

完整测试与用户验收步骤见 [docs/TESTING.md](docs/TESTING.md)，设计细节见 [docs/DESIGN.md](docs/DESIGN.md)，脱离 DSH 的复刻代码指南见 [docs/REPLICATION.md](docs/REPLICATION.md)。

## 许可与归属

本包代码与文档为 MIT（见 [LICENSE](LICENSE)）。`lib/verify/vendor/` 内的 9 个确定性内核取自同一工作区的 `@dsm93721/dsh-superop` 0.24.0（MIT），保留原许可；详见 [lib/verify/NOTICE.md](lib/verify/NOTICE.md)。

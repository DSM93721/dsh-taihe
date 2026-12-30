# 脱离 DSH 复刻太和：代码指南

本文面向不安装 DSH、却想复刻太和核心能力的实现者，说明哪些代码可以直接复用、需要重写哪些适配层、必须保留哪些协议与闸门，以及哪些 DSH 专属能力不能冒充已复刻。

本次只新增这份指南，不在本仓库附带独立运行时或复制源码。规则以现有源码为准：字段在 `lib/schemas.js`，纯状态机在 `lib/engine.js`，存储不变量在 `lib/store.js`，确定性检查在 `lib/verify/`，更完整的设计解释见 [DESIGN.md](DESIGN.md)。下文的“独立移植”指在目标运行时按本指南重新实现适配层，而不是安装 DSH。

## 1. 先拆层：什么可以照搬，什么必须重写

| 层 | 现有源码 | 独立移植时的处理 |
|---|---|---|
| 纯规则与状态机 | `lib/core.js`、`lib/schemas.js`、`lib/inference.js`、`lib/engine.js` | 可直接复用（Node 运行时）或逐函数移植；除 `node:crypto` 的哈希/UUID 外不依赖 DSH。 |
| 确定性核验 | `lib/verify/index.mjs`、`lib/verify/vendor/*` | 可直接复用或移植；保留 MIT 许可与 `lib/verify/NOTICE.md` 的归属。 |
| 台账与传输 | `lib/store.js`、`lib/index.js` 中的 `executeTaihe` / `executeCheck` | 重写适配层：DSH 会话与工具注册不在时，改为调用者提供的显式 JSON 文件路径和宿主自己的函数/CLI 入口。 |
| DSH 专属层 | `lib/index.js` 的 `apply(ctx)` 与 `GUIDANCE`、`cordis.patch.yml`、`lib/flow.js`、`locale/`、`icon.svg` | 不由纯内核提供。目标宿主需自行实现系统提示、工具注册、审批/用户优先流程与界面；本指南不提供这些服务的替代实现。 |

复刻目标建议限定为：“保留 16 个 `taihe` 操作、15 个确定性检查、JSON 台账与全部字段闸门的工具核心。”不要把它表述为“完整复刻太和 DSH 预设”。

## 2. 最小协议：两个入口

无论目标宿主用函数调用、HTTP、CLI 还是消息队列，建议只暴露两个逻辑入口，避免把 31 个 op 铺成 31 个工具定义：

```json
{"op":"frame","args":{"title":"……","question":"……"}}
```

```json
{"op":"logic:check","args":{"given":["p -> q","p"],"assert":"q"}}
```

确定性检查另支持批量：

```json
{"jobs":[{"op":"math:eval","args":{"expr":"6*7"}},{"op":"nope","args":{}}]}
```

响应字段取自现有实现：

| 调用 | 成功 | 失败 |
|---|---|---|
| `taihe` 写入 | `ok:true`、`op`、结果字段（如 `caseId`/`record`）、`text`、`ledgerPath` | `ok:false`、`error`、`text`，常见附 `missing`/`invalid` |
| `taihe` 只读 | `ok:true`、`op`、`format`、`text`、`view`（请求 `format:"json"` 时） | `TAIHE_CASE_NOT_FOUND`、`TAIHE_SUBJECT_NOT_FOUND`、`TAIHE_LEDGER_*` 等 |
| `taihe_check` 单项 | `ok:true`、`op`、`v`、`text` | `TAIHE_INVALID_INPUT` 或 `TAIHE_CHECK_FAILED` |
| `taihe_check` 批量 | `ok`、`jobs`、`failed`、`results`、`text` | 任一项失败时 `ok:false`，但保留每项结果 |

`text` 用于人阅读；跨程序集成应读取 `ok`、`error`、`view`、`v` 等结构化字段。顶层只接受约定字段：`taihe` 为 `op` + `args`，`taihe_check` 为 `op` + `args` 或 `jobs`；未知字段、未知工具、错误类型都拒绝。

若选择子进程桥接，推荐使用每行一个 JSON 对象的 JSONL，按顺序处理，把宿主传来的 `{id, tool, input}` 映射为 `{id, ok, result}`；台账路径在桥接启动时固定，不接受单条请求改路径。若宿主支持函数调用，只注册一个 `taihe` 与一个 `taihe_check`，服务端再按 `op` 做字段校验。

## 3. 数据模型与不变量

一个独立台账是一份 `version: 1` 的 JSON 文档：

```text
{
  sessionId, version, order,
  cases, evidence, tests, councils, reflections, acts,
  paths: { "<subject>": { open, closedFields, observations, proposals,
                             audits, handoffs, debts } },
  requests: { "<op>:<requestId>": { op, payloadHash, at, response } }
}
```

实现时必须保留：

- `order` 是台账内单调序号；“最新审计”“提案之后”“交接之后”只按 `order` 判断，不按系统时间。
- 案卷可修订并保留最多 20 个历史快照；修订要求完整内容、`revisionReason` 和至少一处语义变化，`requestKind` 只能升级。
- 一个 `subject` 同时只有一个开放场域；收束后进入 `closedFields`，未清欠项只追加，现有实现没有清偿 op。
- 业务记录按 id 追加；证据的 `supersedes` 链必须同案、带原因且只取代一次。
- `requests` 幂等键是 `op + ":" + requestId`。同键同载荷返回首次响应并标 `replayed:true`，同键异载荷返回 `TAIHE_IDEMPOTENCY_CONFLICT`，两者都不新增记录；失败调用不占键。
- 凭据形态扫描在幂等查询之前执行，命中即整次拒绝且不回显原文。它是模式守卫，不是完整 DLP。

所有记录、审计、`PASS`、交接确认与完成都是调用者自报的形式结果；工具不验证身份、来源、动机或现实效果。

## 4. 必须保留的闸门

字段定义在 `lib/schemas.js`；下面是移植时最容易做错的约束，逐条复刻并以现有测试作为验收向量：

| 操作 | 关键约束 |
|---|---|
| `map`、`status`、`path.status` | 只读；不创建目录、不写回。新台账路径上调用不应产生文件。 |
| `frame` | 必填范围、非目标、利益相关者、至少两个不同层级、事实主张、价值前提、成功判据、反证、停止线、负责人。个人/宗教/法律/医疗/安全/危机类必须给转介对象与下一步，边界只能升级。 |
| `evidence` | 主张需类型、来源、访问方式、核验状态；`tradition` 必须有集本、定位、路线、传述类别等 provenance；非 `unknown` 鉴评需具名鉴评者与定位，且鉴评者不能是 self/AI/助手/模型。`stance:"established"` 仅在每条都是 `direct` + `corroborated` 且无推断、假设、矛盾时成立。 |
| `test` | 比量检查因在所依、术语区分、见证例、遍充字段与反例；实验通过须有证据且不得同时有反例；`reply`/`concession` 只能回应 `objection`。 |
| `council` | 2–6 个视角、2–6 个备选、至少一个受影响者、未听者、逐条异议；禁止票数/胜方字段。`recommended` 不允许 `open` 异议，存在 `unresolved` 时必须说明带异议推荐的理由。 |
| `reflect` | `self` 查利益、权力、借口、代价承担者与护栏；`exception` 列常经、权因、2–6 个备选、所选动作与复原条件；`repair` 区分错误、伤害、修复状态和再试验。 |
| `act.plan`、`act.review` | 行动前固定效果判据；复核必须一一覆盖原判据，不得少、多、改名或重复；`outcome` 与逐条 `met` 一致；原计划不被改写。 |
| `path.open`、`path.observe`、`path.propose` | 每个 subject 单一开放场域；观察可带 `meta`（最多 30 个顶层键、8 KB）；提案只记录，不自动应用。审批只接受明确正向开头，`pending`/`待批`/`rejected`/`maybe` 都不算批准。 |
| `path.audit` | 任一 `found` → `FAIL`；不完整或显式未查 → `INCONCLUSIVE`；`self`、缺省、`reviewer=self` 或与作者同标签 → 自审并 `INCONCLUSIVE`；个人/危机边界把 `PASS` 封顶为 `INCONCLUSIVE`。其余情况才是自报 `PASS`。 |
| `path.handoff`、`path.close` | 提案“已立”与交接“完成”只看最新一条审计；旧 PASS 不能覆盖更晚的失败、自审或不完整审计。交接完成要求接收者确认、非空复述与交接后的独立完整 PASS。`delivered` 逐项覆盖成功判据且全满足、依据非空、无未清欠项、最新审计（若有）为 PASS，并拒绝个人/危机边界。 |

“字段齐全”或“审计 PASS”都是形式判定；不要把这些闸门实现成语义真假认证。

## 5. 台账适配层：显式文件、锁和原子写

DSH 版 `lib/store.js` 按工作区和会话派生 `.dsh/taihe/sessions/<stem>.json`，工作区不可写时回退系统临时目录并做调和。独立移植时建议改成调用者显式指定的单一 JSON 文件，去掉会话自动派生与临时回退，但保留以下不变量：

1. **预检失败不建目录。** 先校验字段，再在内存台账上做语义预检；被拒绝的输入不创建存储目录。
2. **严格读取。** 检查 JSON、版本、会话标识、保留键（`__proto__` 等）、各 map 类型与大小；损坏、错版本或超限都拒绝，不覆盖、不截断、不静默修复。建议上限与现有实现一致为 8 MiB。
3. **写锁与重读。** 跨进程写用独占锁（PID + 随机 token），死进程锁才回收，超时返回 `TAIHE_BUSY`；锁内重新读取台账，不能在锁外拿旧状态覆盖。锁路径若被目录、符号链接或联接占用，应立即拒绝，避免无限重试。
4. **同一临界区内完成操作。** 在锁内应用纯状态机，再检查完整 JSON 字节大小，随后原子替换。幂等与凭据扫描放在 `applyOp` 内，由所有入口共用，避免两个宿主路径产生不同结果。
5. **原子替换。** 在目标目录写随机临时文件，`fsync` 后替换目标；失败时清理临时文件。Windows 上目标文件被读者或扫描器短暂打开时，`rename` 可能抛 `EPERM`/`EACCES`/`EBUSY`，适配层需要短时有界重试，持续占用则返回写失败，不能假装成功。反过来，读路径应尽快关闭文件，减少与写入的争用。
6. **路径安全。** 拒绝符号链接/联接或非普通文件作为台账目标；对 cwd 下的相对路径逐段检查祖先目录。注意不要用字符串 `startsWith("..")` 判断越界，名为 `..foo` 的目录仍在 cwd 内，应继续检查其祖先。显式选到 cwd 之外的路径由调用者负责。
7. **备份策略。** 独立实现只有一份文件时，没有主备调和；需要历史就由外层版本管理或在写入前复制，不要伪装成“自动恢复”。

## 6. 15 个确定性检查

| 组 | 操作 | 用途与边界 |
|---|---|---|
| 数学 | `math:eval`、`math:stats`、`math:unit`、`math:int`、`math:hash`、`math:date` | 精确算术、统计、单位、大整数/组合/进制、哈希、日期。精确内核不要换成宿主二进制浮点。 |
| 逻辑 | `logic:check` | 命题公式给出 `VALID`/`INVALID` 与反例赋值；不检查自然语言论证。 |
| 引文 | `cite:check` | 按覆盖、数字和最高级表述核对；读来源文件上限 2 MiB。属于启发式覆盖，不证明语义蕴含。 |
| 代码 | `code:check` | 默认静态语法/风险检查；`run:true` 或 `vectors` 会以当前 OS 用户启动子进程，**无沙箱**，只用于受信代码。 |
| 闸门与风险 | `claim:gate`、`risk:audit` | `claim:gate` 任何 required 失败即 `FAIL`、缺失即 `INCONCLUSIVE`，`within` 用双边容差；`risk:audit` 联合看均值、胜率、最差损失与预声明阈值。 |
| 论证与团队 | `inference:check`、`team:plan` | 前者只查比量五支的形式字段，不证明前提或遍充为真；后者是团队规模启发式，不保证质量、不派活。 |
| 变化 | `change:lens`、`change:diff` | 二阶变化检查与有限差分形状，不是概率或因果预测。 |

这些检查不联网、不调用模型。第三方内核的许可与归属在 `lib/verify/NOTICE.md` 和 `lib/verify/vendor/LICENSE-superop.txt`。

## 7. 推荐移植顺序

| 优先级 | 内容 | 完成判据 |
|---|---|---|
| P0 最小闭环 | 两个 JSON 入口、规范化哈希、案卷/证据/行动复核的 schema 与闸门、显式台账的严格读取/锁/原子写/幂等、`map`/`status`、`math:eval` + `logic:check` + `claim:gate` | 能创建案卷、登记证据、固定判据并复核；重放不新增、冲突不改盘、坏输入不建目录 |
| P1 完整核心 | `test`、`council`、`reflect`、完整 `path.*` 与其余 12 个检查 | 对应正向用例与负向闸门用例全部通过 |
| P2 宿主集成 | 注册为宿主的函数/命令工具、将八纲纪律作为系统提示、接入宿主自己的审批与用户控制 | 宿主能发现并调用两个入口；提示效果与工具闸门分开报告；未把 DSH 流程治理伪装成已实现 |

按以下顺序落地更稳妥：

1. 先实现 JSON 信封、错误码与字段校验，再用现有 fixture 构造正反例。
2. 移植 `core.js` 的规范化/哈希/审计辅助与 `schemas.js` 的校验子集；保留键与未知字段要比“宽松解析”优先。
3. 按 P0 实现纯状态机与闸门，再补 P1。每个拒绝条件都要有负向测试，不要用“看起来合理”替代字段级规则。
4. 实现幂等与凭据扫描，确保失败调用不消耗幂等键；拒绝消息不回显输入秘密。
5. 实现显式文件台账与锁；用多进程并发写、重放/冲突、损坏 JSON、超限、链接目标和目录锁做反例测试。
6. 移植确定性检查；精确算术用大整数/定点，引文读文件设上限，代码执行明确无沙箱。
7. 最后接宿主入口与系统提示，并把“未验证的非 DSH 实现”和“插件本身的测试结果”分开报告。

## 8. 哪些 DSH 能力不在复刻范围内

| DSH 能力 | 现有位置 | 独立移植时怎么办 |
|---|---|---|
| 常驻八纲系统提示 | `lib/index.js` 的 `GUIDANCE` | 目标宿主若支持系统提示，可把这四段纪律压缩后注入；行为效果取决于宿主与模型，不是代码闸门，也不能从内核测试推断。 |
| 工具注册与参数 schema | `lib/index.js` 的 `apply(ctx)` | 由宿主的函数调用/CLI/JSONL 入口替代；外层 schema 只保留 `op`/`args`（或 `jobs`）。 |
| Agent 预设与内置工具行 | `cordis.patch.yml` | 未移植；文件、终端、Web、子代理、技能等由目标宿主自行提供。 |
| lead 流程治理 | `lib/flow.js` 与 DSH 的 plan/goal/schedule 服务 | 未移植。用户暂停目标不可变、计划退出需审批、日程归属/并发版本/上限、拒绝 subagent 都依赖宿主原生状态机与权限；单靠系统提示不够。 |
| 按会话存储、临时回退与主备调和 | `lib/store.js` | 由显式文件适配层替代；按会话隔离或备份由调用者/外层系统负责。 |
| UI 标签、图标、详情页 | `locale/`、`icon.svg` | 未移植；由宿主的展示层决定。 |

如果目标是完整 DSH 插件体验，必须另外实现预设、工具挂载、审批、会话与流程服务；如果目标是把太和的可验证工作流搬进别的 Agent 运行时，P0/P1 的工具核心就是可复刻边界。

## 9. 常见错误与防线

| 错误做法 | 后果 | 正确防线 |
|---|---|---|
| 把 `PASS`、`established`、`delivered` 当事实认证 | 把形式记录误读为真实结论 | 输出保留“自报、未验证”；个人/危机类转介 |
| 复核时重写计划判据 | 事后移动目标 | 复核只追加，逐项匹配原 `fruitCriteria` 集合 |
| 用任意旧 PASS 认证新提案/交接 | 状态倒退仍宣称完成 | 只看 `order` 最大的审计，不完整/自审/失败均阻断 |
| 审批用“包含 approved”或默认通过 | `not approved`/`pending` 被误批 | 正向开头白名单，否定词优先 |
| 用票数、人数、“共识”代替分歧记录 | 抹去缺席者与未决异议 | `council` 固定保留视角、代价、缺席者与逐条异议 |
| 把凭据扫描正则当完整脱敏 | 仍可能保存敏感信息 | 最小化输入；扫描只是拒绝明显形态 |
| 对不可信代码执行 `code:check{run:true}` | 以当前用户权限执行任意命令 | 默认静态；显式执行只用于受信代码，并说明无沙箱 |
| 写失败时截断记录或静默修 JSON | 数据丢失且无法审计 | 超限/损坏拒绝写入，人工另存后重试 |
| 复制纯内核后各自改规则 | 插件与移植版同输入不同结果 | 以 `lib/` 为单一真值；修改后逐字节对照并同步测试向量 |

## 10. 用现有测试作为复刻验收向量

本仓库的 `test/` 是复刻时最可靠的验收集，运行 `npm test` 可确认插件自身基线；不要把它当成“你的非 DSH 实现已通过”的证明。

| 文件 | 可作为移植版的验收内容 |
|---|---|
| `test/fixtures.mjs` | 各 op 的最小合法输入与路径/审计/交付样例 |
| `test/engine.test.mjs`（18） | 案卷修订、证据闸门、比量形式、磋商、三种 reflect、行动复核、路径审批/审计/交接/交付、幂等与严格 state |
| `test/verify.test.mjs`（11） | 精确算术、逻辑反例、引文、代码、claim gate、下行风险、团队启发式、比量形式、变化差分 |
| `test/tools.test.mjs`（11） | 注册与输出信封、只读不建目录、批量检查、完整生命周期、幂等、损坏/超限/链接拒绝、回退调和、进程内与**四进程并发写锁** |
| `test/flow.test.mjs`（5） | DSH 专属的 lead 流程治理；非 DSH 实现不应伪称已覆盖，需在目标宿主另建等价测试 |

验收时至少比较：错误码、记录数量、`order`、审计 `verdict`、提案/交接状态、`claim:gate` 的 `verdict`、`math:eval` 的十进制值、`logic:check` 的 `entail` 与反例。只比较可读的 `text` 无法发现语义偏差。

未验证边界：本指南没有附带可运行的独立副本，也没有在非 Node/非 DSH 宿主上执行过移植；模型是否因为八纲提示而减少编造或改善回答，属于需要单独对照实验的问题，不能由单元测试或本文推出。

## 11. 源码索引

| 文件 | 读取目的 |
|---|---|
| `lib/core.js` | 规范化 JSON、哈希、校验、秘密扫描、审批解析、审计辅助 |
| `lib/schemas.js` | 16 个 `taihe` op 的字段与上下限 |
| `lib/engine.js` | 状态机、幂等包装、只读视图与渲染、`mapView` |
| `lib/inference.js` | 比量形式检查 |
| `lib/store.js` | DSH 台账的路径、锁、原子写、回退与冲突处理，可对照重写显式文件适配层 |
| `lib/verify/index.mjs`、`lib/verify/vendor/*` | 15 个确定性检查分派与 MIT 内核 |
| `lib/index.js` | DSH 工具注册、系统提示 `GUIDANCE`、只读/写入路由，仅作宿主适配参考 |
| `lib/flow.js` | 仅用于理解未移植的用户优先流程治理边界 |
| `docs/DESIGN.md` | 数据模型、闸门、存储与旧系统取舍的完整设计说明 |
| `test/` | 复刻验收向量 |

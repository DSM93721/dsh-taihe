# 太和测试与验收

## 1. 自动测试（无需用户介入）

在 `dsh-taihe/` 目录运行：

```powershell
npm test
```

当前结果（0.3.0 基线）：**45/45 node:test 通过**，随后 registration-smoke 通过，普通 Node 下 preset-check 为 6 passed / 0 failed / 1 skipped（app.asar 不可读时跳过 loader 层）。

0.4.0 更新结果：新增 `taihe_gist` 的 6 个 node:test **6/6 通过**，注册 smoke 为 3 个工具并通过。用 `node --test --test-isolation=none` 在当前 Windows 沙箱内合跑五个测试文件得到 **48/51**：除已修正的 map 工具数断言外，剩余 3 项是跨进程写锁、`code:check{run:true}` 因 `spawn EPERM` 无法启动子进程，以及 Node 26 的 `lstatSync` 对 junction 返回目录（真实 DSH 运行时 Node 24 与未被沙箱限制的普通终端应重跑 `npm test` 作为最终门槛）。这些失败不由 `taihe_gist` 代码路径触发。

覆盖：

- `test/engine.test.mjs`（18）：案卷修订与边界单调、established 闸门、传述 provenance 与具名鉴评、凭据拒绝、比量形式反例、发言标签大小写、磋商重复/异议/四格、reflection 三种 kind、行动判据覆盖与 outcome 一致性、路径单开放场域、审批白名单、审计真值表、最新任何审计撤回、交接承接与撤回、交付判据/欠项/审计闸门、幂等冲突、请求上限、状态视图与严格 state 解析。
- `test/verify.test.mjs`（11）：精确大整数与取模、统计/单位/哈希/日期、命题 VALID/INVALID+反例、引文支持/数字缺失/最高级矛盾、代码语法/受信运行、claim:gate PASS/INCONCLUSIVE/FAIL 与双边容差、灾难下行、团队启发式边界、比量形式、变化差分。
- `test/tools.test.mjs`（11）：真实工具注册与紧凑 schema、map/status 不建目录、check 单/批、完整生命周期、幂等重放/冲突、参数前置失败、损坏台账、symlink/junction、回退提升与分叉冲突、进程内并发、**四进程并发写锁**（`test/write-worker.mjs`）。
- `test/gist.test.mjs`（6）：问题相关抽取、原句与 SHA-256 绑定、规则/例外/金额保留、预算不足显式不完整、空结果、不同问题改变选择、非法输入拒绝与确定性。
- `test/flow.test.mjs`（5）：流程治理插件注册与用户最高提示、lead 自主进入计划模式且不覆盖用户审批、subagent 拒绝、目标编辑/暂停/受阻阈值与 paused 目标不可覆盖、日程归属隔离/并发版本保护/active 上限。

### 1.1 完整预设/装载体检（Electron Node）

普通 Node 读不了 `app.asar`；用 DSH 的 Electron Node 运行同一脚本可得到完整结果：

```powershell
$script = (Resolve-Path 'test/preset-check.mjs').Path
$start = [System.Diagnostics.ProcessStartInfo]::new($env:DSH_NODE_EXECUTABLE)
$start.ArgumentList.Add($script)
$start.Environment['ELECTRON_RUN_AS_NODE'] = '1'
$start.Environment['DSH_INSTALL_DIR'] = $env:DSH_INSTALL_DIR
$start.UseShellExecute = $false
$start.RedirectStandardOutput = $true
$start.RedirectStandardError = $true
$start.StandardOutputEncoding = [System.Text.Encoding]::UTF8
$start.StandardErrorEncoding = [System.Text.Encoding]::UTF8
$p = [System.Diagnostics.Process]::Start($start)
$err = $p.StandardError.ReadToEndAsync()
$out = $p.StandardOutput.ReadToEnd()
$p.WaitForExit()
[Console]::Out.Write($out)
[Console]::Error.Write($err.Result)
exit $p.ExitCode
```

当前结果：**33/33 通过，0 跳过**。检查项包括：

- `manifest` 名称、bundle patch、`engines.dsh`、无 dependencies/optionalDependencies/peerDependencies；
- `lib/` 全部 17 个运行时文件只 import `node:*` 或包内相对路径，无旧 bundle specifier；
- 真实 `js-yaml` 解析补丁、`agent-preset-registry` 的 `default: taihe`、插入的 `tool-taihe` / `preset-taihe`；
- 30 个预设行、persona 文本、`tool-fs-search.sampleOverCapGlobResults=false`、`tool-todo.allowParallelInProgress=true`、plan-mode section、自有流程治理行、内置 goal/schedule 模型工具被替换而用户 command-goal 保留、compaction 策略（0.35 阈值、32k 尾文保留）、session-query 行、子代理 provider、web、skills；
- 所有预设包可从 DSH 安装解析；`!!js` 的 disabled 条件与 `customSkillDirs` 在模拟 loader ctx 下求值成功；
- Windows 下 pwsh 启用/bash 禁用；有 `profileContext` 时 plugin-manager 工具启用。

## 2. 安装级验证（自动，但不等于实机验收）

本轮实际结果（2026-12-30）：`install_bundle` 返回 `application:"applied"`、`enabled:true`、`warnings:[]`，profile 的 `dsh.profile.bundles` 末尾已含 `@dsm93721/dsh-taihe`；安装后当前会话通过真实工具调用成功执行 `taihe{op:"map"}`、`taihe{op:"status"}`、`taihe{op:"frame"}`（自定义 `.dsh/taihe` 台账）、`taihe{op:"path.open"}` 与 `taihe_check` 单/批调用；同一 `requestId` 的 frame 重放未新增记录。以下清单中**未自动完成**的部分是新预设新会话实机验收、UI 目视与卸载全部旧自研 bundle 后的隔离复验。

0.2.0 原位更新（2026-12-30）：对已安装工作区 bundle 调 `install_bundle` 得到 `already-installed`；按其提示对 `include:tool-taihe` 与 `include:preset-taihe` 调 `set_plugin(enabled:true)`，均返回 `application:"applied"`、`warnings:[]`。profile 链接包为 0.2.0，包含 `./flow` 导出和 `lib/flow.js`；完整预设体检 30/30 通过。**尚未在新 Taihe 会话中实机调用新增的 `plan_enter`、`get_goal/create_goal/update_goal` 与 `schedule_*`**；当前已开始会话继续使用旧修订，不能用它验证 0.2.0 预设工具面。

0.3.0 更新（2026-12-30）：`npm test` **45/45** 通过，完整预设体检 **33/33** 通过；profile 链接包与源包均为 0.3.0。新 Taihe 会话的 `request/header` 工具列表包含五个 `session_*` 工具（共 43 个工具），真实调用 `session_event_search` 返回 `isError:false`；该新会话尚无已索引旧事件，命中 0 条。**尚未实机触发自动压缩**，因此 `thresholdRatio: 0.35` 与尾文保留目前只完成配置/体检和加载级验收，触发级行为与长任务成本/质量对比留待后续。

安装后应检查：

1. `plugin_manager` `install_bundle` 返回 `application:"applied"`。
2. `plugin_manager` `list_plugins`：`tool-taihe`、`preset-taihe` active；`preset-taihe` 的 `fiberPhase` 不为 failed；`disabled` 的旧 bundle 行按实际设置报告。
3. `cordis_inspect` `Tool.listTools`：`taihe`、`taihe_check` 与 `taihe_gist` 在工具表；在未禁用旧 bundle 的会话里旧工具可能仍在，这是预期的（本插件不替用户卸载）。
4. 通过本轮现有会话调用 `taihe{op:"map"}`、`taihe{op:"status"}`、`taihe_check{op:"math:eval",args:{expr:"2+2"}}`；这些验证 Host 工具已挂载，**不证明新预设组合**。
5. 检查 `locale/zh.json`、`locale/en.json`、`icon.svg` 存在且可解析；`cordis_inspect` / Plugins 页面呈现是否真实可见留待用户目视。

## 3. 实机验收（需用户介入）

由于当前会话已经绑定开始时的旧预设修订，`agent-preset/select` 对已开始会话锁定；新预设必须用**新会话**验收。推荐顺序：

### A. 先确认新插件自身可用

1. 新建一个会话，在预设菜单选择 **太和**。
2. 发送一条真实任务（例如“用太和审阅这段方案，列出最强反例与未决异议”），确认：
   - 首轮能正常答复；
   - 模型能看见并调用 `taihe` / `taihe_check` / `taihe_gist`（可先问“调用 taihe map 看看”）； 
   - 再让它执行一次 `taihe_check` 的 `logic:check`、一次 `taihe_gist`（给带例外与数字的短文，`budget` 设小），并确认 `complete:false` 时明确列出未保单元；以及一次 `taihe frame → path.open`，确认记录写入工作区 `.dsh/taihe/sessions/`；
   - 不出现预设加载失败、fiber failed、工具不可见或“缺 @dsm93721/... 依赖”错误。
3. 通过 `taihe{op:"status"}` 只读回看刚写入的记录。

### B. 再验证旧插件卸载后的独立性

4. 在 Plugins 中卸载（或至少停用）旧自研 bundle：superop、mathcompress、xiu、zhiguan、ruxing、nyaya、beitmidrash、din、logos、bahai、miya-field（如果仍在）。
5. **再新建一个**会话，确认预设菜单仍有“太和”且可选；重复 A 中的 2–3 步。
6. 确认没有旧工具名（`xiu_*`、`bahai_*`、`sop`、`mathcompress_*` 等）也完全不影响太和；旧数据目录仍在，但太和只读写 `.dsh/taihe`。

### C. 需要反馈给我的最小信息

如任一步失败，请给：

- 会话是否新建、选择的预设名；
- 首条报错文本或截图（不要带凭据）；
- `plugin_manager` 里 `tool-taihe` / `preset-taihe` 的 `enabled`、`fiberPhase`、`diagnostic`；
- `cordis_inspect` 中 `taihe` / `taihe_check` / `taihe_gist` 是否在工具表；
- 工作区 `.dsh/taihe/sessions/` 是否有对应 JSON（如有，勿公开敏感内容）。

### D. 回退

- 停用/移除 `@dsm93721/dsh-taihe`；
- 若还需要旧默认系统，重新启用旧 bundle，并新建会话选择原预设；
- 默认预设保存在 DSH settings 的 `agent-preset-registry` 命名空间；本插件只把 bundle 默认设为 `taihe`，不会删除用户设置。若卸载后旧默认失效，在预设菜单重选并保存即可。

## 4. 未测与已知限制

- 未做真实模型行为对照（例如“使用太和后是否更少编造/更少工具调用”）；单元/集成测试只验证状态机与字段闸门，不证明认知或效果提升。
- `taihe_gist` 未在真实长文任务上与同预算的逐字截断、随机丢弃或学习式压缩做质量对照；现有测试只验证确定性抽取、预算上限、原句忠实和丢失项披露，不证明“得意”或通用摘要质量。
- 未在当前会话自动切换/实机运行新预设（机制上不可切换）；未在卸载全部旧插件后的全新 profile 中自动跑端到端（需用户实机步骤或另行授权的隔离临时 profile/headless 回归）。
- 未目视验收 Plugins 详情页/图标的明暗主题表现；资源文件存在并已解析，但 UI 渲染未目视。
- `cite:check` 只做词/数字/最高级覆盖启发式，不是语义蕴含证明；`inference:check` 只查形式，不证明前提真；`team:plan` 是启发式；`risk:audit` 不含置信或显著性；`code:check{run:true}` 无沙箱。
- 旧插件数据不迁移；不同旧插件的专属历史不会自动出现在太和视图中，用户需自行保留旧数据。
- 记忆/遥测/网络检索/远程会话成本类旧 op 不在本包内；需要时用 DSH 自带工具或单独安装相应插件。

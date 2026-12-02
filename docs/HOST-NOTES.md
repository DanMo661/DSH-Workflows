# DSH-Workflows · Host 侧说明与验证记录

> 对应 `docs/CONTRACT.md` v0.1 第 2、3、4、5、8 节。实现：`index.js`、`lib/**`；测试：`test/host/**`。
> 验证用的隔离环境、启动脚本、探针源码都在 `%TEMP%\dsh-wf-host-dev\`，没有进仓库。
> 文中时间是日本时间（UTC+9）。DSH 版本 0.2.2-rc.5，Electron 44.7.0 / Node 24.21.0。

## 1. 文件与职责

| 文件 | 职责 |
|---|---|
| `index.js` | 入口。`inject = ['commands', 'tools']`；注册 `/workflow`、监听六个 `workflow/*` 事件、加载运行记录并修正遗留的 `running`；用 `ctx.inject(['connection'], …)` 在 connection 就绪后挂路由；卸载时把没写完的记录落盘 |
| `lib/header.js` | `.dwf.js` 头部解析与校验（带大小和行长上限）、`meta` 组装、`save` 用的头部渲染 |
| `lib/args.js` | 参数转换与校验：命令行的 `key=value` 字符串、路由的 JSON 对象，两条入口共用一套规则 |
| `lib/grammar.js` | `/workflow` 的命令语法（分词、`list / run / delete / save [--force]`、裸名字、其余为新建） |
| `lib/names.js` | 名字规则 `[a-z0-9][a-z0-9-]{0,63}` 加 Windows 保留设备名 |
| `lib/store.js` | 两个目录、项目根定位、list / get / save / delete / promote、路径安全（`..`、符号链接、大小写）、原子写；草稿目录 `.dsh/workflow-drafts`（`draftsDirFor` / `ensureDraftsDir`，§9.3） |
| `lib/runs.js` | 运行记录：`runs.json` 读写、上限 200（淘汰的记录交给 `onEvict` 回调）、状态映射、按 `owner.pid` 的重载修正、写失败重试、坏文件留底 |
| `lib/timeline.js` | 运行时间线：把六个引擎事件按 `runId` 归并，先缓冲、启动成功后认领，内存里最多 50 次；每次变化通过 `onChange` 报给落盘方，内存没有时经 `storage.read` 读盘 |
| `lib/timeline-store.js` | 时间线落盘（§9.2）：`<DSH_HOME>/dsh-workflows/timelines/<runId>.json`，防抖 500ms、原子写、end 事件立即写、`flush()` 尽力写、`read` / `remove` |
| `lib/metaeditor.js` | `POST /update-meta`（§9.1）：只重写头部块，`*/` 之后逐字节不动；写前写后各 parse 一次，写坏恢复原内容 |
| `lib/stop.js` | `POST /stop`（§9.1 + lead 修正）：`jobs.kill` 优先，回落到按时间线 childId 逐个 interrupt |
| `lib/runner.js` | 调 `ctx.tools.execute`（后台、不传 `log`）启动运行、写记录、认领时间线、对 `workflow/end` 结算；审批失败时改为交给 Agent |
| `lib/savelog.js` | 从会话日志找最近一次成功的 `workflow` 工具调用（`save <名字>`） |
| `lib/sessions.js` | 用 `sessionController.create({ cwd })` 建会话、加入工作区、命名；会话 cwd 的取法 |
| `lib/messages.js` | 交给 Agent 的消息：用户消息的构造、运行上下文消息、新建流程模板 |
| `lib/locale.js` | Host 侧语言判定 |
| `lib/i18n.js` | 给用户看的全部文字，中英两套 |
| `lib/errors.js` | `DwfError(code, message)` 与错误码到 HTTP 状态的映射 |
| `lib/routes.js` | `/api/dsh-workflows` 十一条路由（`run` 先编译脚本再建会话；`timeline` 先读内存再读盘；`update-meta`、`stop`） |
| `lib/command.js` | `/workflow` handler（任何异常都转成 error 卡片；`save` 的覆盖保护；`create` 先建草稿目录） |

测试：`test/host/{args,grammar,header,i18n,plugin,runs,savelog,store,services,timeline,timeline-store,metaeditor,stop}.test.js`，127 条，全部只依赖 `node:test`、`node:assert` 和临时目录（用完即删），不起任何 DSH 进程。
跑法有两种：全套 `node test/run.cjs`（lead 已改成串行、每进程堆上限 1 GiB，会连界面侧的一起跑）；只跑本侧的是
`node --test --test-concurrency=1 --max-old-space-size=1024 --test-timeout=60000 test/host/*.test.js`。
2026-12-02 13:30 本机结果：`test/host` 127 / 127 通过（v0.3.0 时是 106 条），退出码 0，没有跳过的。同一次全套 `test/run.cjs`：共 276 条，界面侧有 6 条不过，失败内容都是 `client.js` 正在进行的 §9.4 改动（「再次运行」「在对话里修订」、`dwf-meta-form` 等新类名还没有样式规则），与本侧文件无关。

## 2. 第 8 节七条的验证结论

隔离做法照交接文档 2.3：`DSH_HOME`、`DSH_AGENTS_HOME`、`TEMP`、`TMP` 都指到 `%TEMP%\dsh-wf-host-dev\` 下；`DSH_PERMISSION_MODE=danger-full-access`；`DSH_TELEMETRY_DISABLED=1`；清掉继承的 `DSH_PROFILE` 等变量；web 模板加 `--no-open --port 0`。启动脚本 `run-probe.ps1`、`dsh-cli.ps1` 是从上一轮 `dsh-wf-spike\` 复制的，只改了目录名和第 7 节的几条保险。
真实 `~/.dsh` 全程没有被写过（事后核对：真实 home 下没有 `workflows\`、`dsh-workflows\`，隔离实例里 `profileContext.home` 指向隔离目录）。

探针：`%TEMP%\dsh-wf-host-dev\probe-plugin\`，以 `link:` 装进隔离 profile，和真实 bundle（`link:` 到仓库目录）并存。探针在 `loader.await()` 之后驱动真实插件，写 JSON 日志后 `ctx.appExit(0)`。

### 2.1 bundle 在 web 模板的 profile 里能激活 —— 通过

- 步骤：`dsh plugin --profile wfhostweb add <仓库目录>`（pnpm `link:`，自动登记进 `dsh.profile.bundles`）；用 `--patch` 覆盖层给探针传配置后启动。
- 结果：web 模板（`wfhostweb`）和只有 base 的 profile（`wfhost`）都激活，启动日志里没有关于 `dsh-workflows` 的警告或报错；命令可用，路由可用。
- 附带结论：
  - 在 `apply()` 里直接 `ctx.get('connection')` 拿到的是 `undefined`——connection 比本插件晚激活。改成 `ctx.inject(['connection'], (web) => registerRoutes(web, …))` 之后路由正常。没有 connection 的 profile（base、headless）里回调不执行，命令照常。
  - base 组合里 Agent 不绑 preset 也能跑 `workflow` 工具（引擎挂在宿主层）；web 组合里只有 `standard`、`cordis` 预设有，`minimal` 没有。见 2.5。

### 2.2 `/workflow` 注册成功，`commands.list()` 里能看到 —— 通过

- 驱动里对一个绑了 `standard` 预设的 Agent 调 `ctx.commands.list(agent)`，返回 `{ name: 'workflow', description: '运行已保存的工作流，或用一句需求新建', input: { hint: '<名字|需求> [参数=值 …]' } }`。
- `recordInput` 没有设置，用默认值 `true`；会话日志里有 `command/run`、`command/done` 成对出现，数目和命令调用次数一致。
- 没验的：`/` 菜单里的实际渲染（需要有界面的 Desktop，交接文档 2.6 第 9 条）。

### 2.3 handler 里 `ctx.tools.execute` 后台模式运行成功，会话日志有 `tool-workflow/*` 和 `job/*`，之后 resume 不报错 —— 通过

- 驱动用 `ctx.commands.execute(agent, '/workflow echo x=hello n=3', [], signal)` 模拟界面。handler 14–22 毫秒返回 `{ kind: 'success', text: '已启动工作流 echo，…' }`。
- 该会话的事件类型：`command/run`、`tool-workflow/run-start`、`job/registered`、`command/done`、`tool-workflow/run-end`、`job/settled`（各 1，另有命令本身的生命周期事件）。没有 `tool/call`、`tool/result`——不传 `log` 时执行器不写根调用事件，这正是交接文档说的"走完整工具管线但不写坏日志"。
- 之后 `ctx.agents.resume()` 成功，状态 `idle`。
- 启动失败的两条路也验过：Agent 预设没有 `workflow` 工具（`minimal`）时直接返回「当前会话的 Agent 模式没有 workflow 工具，请换到 standard 或 cordis 模式再运行。」，不调用工具。
- 后台运行被禁用（工具改成前台跑完再返回）的情形只有单元测试：命令返回「工作流 x 已跑完…结果：…」，记录是 `completed`。隔离实例里没法关掉这个设置来实跑。

### 2.4 引擎事件 `workflow/end` 在根上的插件里收得到，能对上 `runId` —— 通过

- 本插件在根上 `ctx.on('workflow/end', …)`。命令启动后 `runs.json` 里立刻有一条 `running`，带引擎的 `runId`、`jobId`；运行结束后同一条变成 `status: "completed"`，`endedAt` 写入。三次运行（命令一次、HTTP `run` 两次）都对上。
- `workflow/end` 的第二个参数是 `{ stopReason, error?, agentsStarted }`，没有结果值。`summary` 只在 `stopReason` 不是 `completed` 时存 `error` 文本；`completed` 的留空（见第 5 节"已知限制"）。
- 结算先于记录到达的情况（理论上不会，做了兜底）：先缓存在内存里（最多 32 条，模型自己发起的运行也会发这个事件），记录写入时立刻套用，单元测试覆盖。

### 2.5 `sessionController.create({ cwd })` 从命令 handler 和路由里都能调通，拿到的 agent 能跑 `tools.execute` —— 路由通过；命令 handler 不建会话（按约定）

- 路由：`POST /api/dsh-workflows/run` 经真实 HTTP 到达本插件，插件内 `sessionController.create({ cwd })` → `resolveAgent(sessionId)` → `workspaceRegistry.resolveByPath(cwd)?.attachSession` → `sessionTitle.rename(agent.session, '工作流：<名字>')` → `tools.execute` 后台启动 → 启动成功后 `agent.inject(上下文消息)`。驱动事后核对：新会话 `composedPreset` 是 `standard`，标题是「工作流：greet」，`nextStep` 收件箱里有一条注入的上下文消息、Agent 状态仍是 `idle`（没有唤醒）；会话事件的顺序是 `tool-workflow/run-start`、`job/registered`、`agent/inbox/spliced`，证实注入发生在启动之后；运行记录的 `sessionId` 是新会话的 id。
- 12-02 00:52 那次隔离运行（pid 20104）验了评审提的两条：
  - 脚本编译不过（头部合法、正文少了半个括号）的 `typo.dwf.js`，`POST /run` → `422 invalid_workflow`，message「工作流「typo」的脚本编译不过：SyntaxError: Unexpected token ')'」；运行前后 `sessionController.list()` 都是 20 个会话，没有留下空会话。
  - `cwd` 是不存在的路径 → `400 bad_request`「cwd 必须是已经存在的目录：…」，那个目录没有被建出来。
- 命令 handler 按约定不建会话：`/workflow <需求>` 用 `agent.followup` 交给当前会话，`/workflow <名字>` 在当前会话跑。它的调用栈和路由一样是普通插件 fiber（没有 Remote 调用上下文），研究探针在同样的调用栈里直接调通过 `sessionController.create`，拿到的 agent 能跑 `tools.execute`。
- `attachSession` 只在隔离环境走到"工作区不存在"的分支（`resolveByPath` 返回 `undefined`）；有已注册工作区时的实际挂接没验。

### 2.6 `@deepseek-ai/dsh-llm` 的 `createUserMessage` 能不能从 bundle 里 import —— 不能；已用替代写法

- 探针在 bundle 里 `await import('@deepseek-ai/dsh-llm')`：`ERR_MODULE_NOT_FOUND: Cannot find package '@deepseek-ai/dsh-llm' imported from …\probe-plugin\index.js`。原因：loader 用 `link:` 包的真实路径做原生 ESM 解析，第三方包目录往上找不到 DSH 的 `node_modules`，也没有任何模块解析钩子。
- 替代写法（`lib/messages.js` 的 `userMessage`）：自己构造 `{ id: <uuid>, role: 'user', content: [{ type: 'text', text }], source: { kind: 'user' } }` 并冻结。和 `createUserMessage` 的产物形状一致（源码 `dsh-llm/src/message.ts`：`deepFreeze(structuredClone({ ...input, role: 'user', id: randomUUID() }))`，`MessageId` 只是类型标记）。
- 实跑：`agent.inject` 接受，记为 `agent/inbox/spliced`，不唤醒；`agent.followup` 接受并真的开了一轮，消息被写成 `user/message` 事件（`source.kind === 'user'`，内容就是新建模板），随后模型请求因隔离环境没有凭据而失败、一轮正常结束；会话标题服务也拿它当首条提示生成了标题请求。也就是说替代写法过了真实的 `session.append('user/message')` 校验路径。

### 2.7 `save <名字>` 的取数：能不能从会话日志读到最近一次 `workflow` 工具调用的 `arguments` —— 读路径通过；取数逻辑只有单元测试和源码核对

- 能读：handler 里 `agent.session.snapshotEvents()` 能拿到当前会话全部事件，类型和字段与 `dsh-session/src/types.ts` 一致。本会话没有成功的调用时命令返回「没能从会话记录里取到脚本，请让 Agent 直接写文件。」
- 没能在隔离实例里造出一条真实的 `workflow` 工具调用来验"读到脚本"这一步：
  - 只有模型发起的调用才有 `tool/call`（执行器只有收到 `log` 才写根调用事件）；隔离环境没有凭据，模型请求发不出去，到不了 pre-step。
  - 也不能手工合成：V4 会话格式要求 `tool/call` 必须对应之前某条 `assistant/message` 里宣告过的调用（`dsh-session-format-v3-to-v4/src/relationships.ts` 的 `tool()`，否则 `has no advertised tool lifecycle`）。上一轮"传 `log` 写坏会话"就是这个原因。
- 做了的替代验证：取数逻辑 `lib/savelog.js` 用按 V4 形状构造的事件做单元测试（前台成功、后台成功、最近一次失败往前找、参数不是 JSON、其他工具、缺结果）；成功判据读的是 `dsh-tool-workflow/src/index.ts` 和 `record.ts`（后台运行的 `tool/result` 不是错误，且同一 `runId` 的 `tool-workflow/run-end` 是 `completed`）。
- 实现细节：保存到项目目录 `<项目根>/.dsh/workflows/<名字>.dwf.js`；项目里已有同名就拒绝，提示里写明 `/workflow save <名字> --force`；带 `--force` 才覆盖。头部的 `description`、`whenToUse` 取自调用时的 `meta`，`args` 的类型从示例值推断，全部标 `required: true`。渲染出来的文件先解析一遍再写盘，解析不过按 error 返回、不写。

### 2.8 补充验证（不在七条里，但第 4 节要求的）

在 web 模板 profile 里，从同一进程对 `http://127.0.0.1:<随机端口>/api/dsh-workflows/…` 发真实请求（先用 `connection.authenticatedUrl` 的启动令牌换 cookie）：

- 鉴权栅栏：不带 cookie 的 `GET /health` → `401 unauthorized`；带 cookie → `200 { ok: true, version: "0.1.0" }`。用 `POST` 打只注册了 `GET` 的 `/health` → `404`（落到共享通道）。
- `GET /list?cwd=`：`projectRoot`、`globalRoot` 正确；`items` 项目在前全局在后、按名字排序；坏文件 `valid: false` 且带中文原因；全局同名被项目级遮蔽的 `shadowed: true`。
- `GET /get`：带 `script`；`scope=global` 取全局那份；错误码与状态：`not_found` 404、`invalid_name` 400、`bad_request` 400（相对路径的 `cwd`、非法 `scope`）。
- `GET /runs`：新的在前；`?name=` 过滤；`limit` 不是正整数 → 400；`limit=500` 被截到 200。
- `POST /run`：未声明参数 → `invalid_args` 400；头部坏 → `invalid_workflow` 422；正文编译不过 → `invalid_workflow` 422 且不建会话（12-02 00:52）；`cwd` 不存在 → `bad_request` 400 且不建目录（同上）；正常 → `200 { ok, runId, jobId, sessionId }`。
- `POST /create`：空需求 → 400；正常 → `200 { ok, sessionId }`（会唤醒模型，只验了一次，见 2.6）。
- `POST /promote`：复制到全局 → `200 { ok, path }`；已有同名 → `exists` 409；项目里没有 → 404；项目里是指向目录外的符号链接 → `403 forbidden_path`，全局目录里没有出现那个文件（12-02 00:52）。
- `POST /delete`：先删项目级再删全局，各返回被删路径；都没有 → 404；`name: "../echo"` → `invalid_name`，文件原样。
- `run` / `delete` 的可选 `scope`（12-02 00:25 增量）：`scope: 'project' | 'global'` 传了就只在那一个目录里找，找不到 `not_found`；不是这两个之一 `bad_request`（`null`、空串按没传处理）；不传照旧项目级优先。被同名项目级盖住的全局工作流靠它单独运行和删除。`delete` 的响应带实际删掉的 `scope`。`promote` 不接受 `scope`：请求体里带了会被**忽略**（不报错），理由是别的路由对请求体里的多余字段也都是忽略的，保持一致。判定在 `lib/store.js` 的 `scopeOrder`，`get`、`delete` 共用。这一条只有单元测试。
- 重载修正：12-02 00:04 那次往隔离的 `runs.json` 塞了一条没有 `owner` 的假 `running` 记录后重启实例，插件加载时它已变成 `failed`，`endedAt` 是启动时刻，旧的正常记录原样保留。那之后规则改了（见第 3 节：只有 `owner.pid` 那个进程已经不在的才标 `failed`，`summary` 改成「运行已中断」），新规则只有单元测试：本进程的不动、别的活进程的不动、其余标 `failed`。
- 请求体不是 JSON 对象 → `bad_request` 400。

最后一次隔离运行是 12-02 01:16（pid 16228，单实例、堆上限生效），用的是加了时间线和审批退路之后的代码，结果见下面两条。会唤醒模型的 `POST /create` 那次运行没有做（12-01 20:55 验过一次，之后探针默认关掉）。

**运行时间线（12-02 01:16 增量）**：`GET /api/dsh-workflows/timeline?runId=` 返回 `Timeline`。
- 事件的确切形状读的是源码：`dsh-workflow/src/types.ts`（`WorkflowRunInfo { id, meta }`、`WorkflowAgentInfo { seq, label, phase?, childId }`、`WorkflowAgentEndInfo` 多一个 `outcome`、`WorkflowResultInfo { stopReason, error?, agentsStarted }`）和 `dsh-workflow-ptc/src/host.ts` 的 `agentInfo()`（只透传这几个字段）。
- `workflow/start` 在 `engine.start()` 里同步发出，早于 `tools.execute` 返回，所以按 `runId` 先缓冲；runner 拿到 `runId` 后 `claim`，缓冲的事件归入正式时间线。模型自己发起的运行也会发这六个事件，它们的缓冲在 60 秒后丢掉（最多同时留 20 条），`GET /timeline` 查不到。
- 事件里没有时间戳，一律用收到时的 `Date.now()`。
- `AgentNode.detail` 目前永远不出现：`workflow/agent-end` 只有 `outcome`，没有结果或错误文本。将来引擎若在 agent-end 上带 `error` / `result` 字段，会自动被采信（代码里已经读了）。
- 隔离实例实跑（01:16）：不带 `runId` → 400；不认识的 id → 404；命令启动的那次运行 → `200 { runId, name: "echo", status: "completed", startedAt, endedAt, phases: [], agents: [], log: [{ t, message: "echo run" }] }`，其中 `log` 那行是脚本里 `log('echo run')` 的输出；路由启动的那次同样有。脚本是空跑（没有 `agent()`），阶段和子智能体的归并只有单元测试。

**审批模式的退路（12-02 01:16 增量）**：
- 错误形状读的是源码：`dsh-user-approval/src/index.ts` 的 `request()` 在没有打开的回合时 `throw new Error('approval.request() outside an open turn: …')`；`dsh-tools/src/pipeline.ts` 的 `prepare()` 接住后经 `toolErrorResult()` 变成 `{ isError: true, content: [{ type: 'text', text: 'Error: …' }], error: { message } }`，没有错误身份。用户拒绝或没有审批通道时是另一种形状（`error.info.name === 'ApprovalError'`），那种不触发退路。
- 退路：启动结果满足上面的形状、且手里有 `agent` 时，`agent.followup` 一条消息，告诉 Agent 用 `workflow` 工具运行这个已保存的工作流，给出文件路径（让它读出原文当 `script`）、`meta`、`args` 和 `run_in_background: true`。不写运行记录（没有东西跑起来）。
  - 命令：返回 success，text「当前模式需要审批，已交给 Agent 在本会话里运行工作流「<名字>」：…」。
  - 路由：`200 { ok: true, handoff: true, sessionId }`，没有 `runId`、`jobId`；界面需要识别 `handoff` 并跳到那个会话。
  - `followup` 自己抛错时，按启动失败处理，错误里带上两个原因。
- 隔离实例实跑（01:16）：真实的"自动审查"要先由审查模型判定为 `ask` 才会走到这条路，隔离环境没有凭据，所以探针把 `tools.execute` 临时替换成返回上述形状一次：命令返回上面的 text，Agent 的收件箱里有那条交接消息并真的被唤醒开了一轮（模型请求因没有凭据失败），之后 resume 正常；路由返回 `{ ok: true, handoff: true, sessionId }`，新会话的 Agent 同样收到交接消息；运行记录里没有多出条目；换回真实的 `tools.execute` 后普通启动照常。

## 3. 实现决定（约定没写死的地方）

- **语言**：先看 Host 上有没有显式的界面语言偏好——`ctx.get('settings')?.describe()` 里 `ns === 'locale'` 的 `value.preference`（Settings「语言」行写进 Host 用户设置的那个字段，`dsh-client-locale`）。有就按它（`zh*` → 中文，其余 → 英文）；没有就按 Host 进程的系统区域（`Intl.DateTimeFormat().resolvedOptions().locale`，本机是 `zh-CN`）。缓存在插件实例里，收到 `settings/document-updated`（`locale`）后重算。新建流程的消息模板不按这个走，按 CONTRACT 3.2：需求里含中文用中文模板。
  - 实测：隔离实例里这个偏好是空的（`locale => {}`），命令返回中文，说明走的是系统区域回退。真实 Desktop 上设置了偏好之后的读取只有单元测试覆盖。
- **命令的 `description` / `hint`**：注册时按当时语言生成一次，之后不会跟着语言切换变（命令注册表没有多语言）。
- **`runs.json`**：`<DSH_HOME>/dsh-workflows/runs.json`，`DSH_HOME` 的取法照 `dsh-home-paths`（显式配置 → `$DSH_HOME` → `~/.dsh`），显式配置用 `profileContext.home`。写入串行化（后一次一定落在前一次之后），临时文件加 `rename`。
  - 每条记录带 `owner: { pid }`。加载时：`pid` 是本进程的不动（热重载后运行还在，等它的 `workflow/end`）；是别的进程、且 `process.kill(pid, 0)` 不抛错（或抛 `EPERM`）的也不动；其余（包括没有 `owner` 的旧记录）标 `failed`，`summary`「运行已中断」。
  - 写失败（`rename` 偶发 `EPERM`、`EBUSY`）：记 `dirty`，隔 250 毫秒、1 秒、4 秒各重试一次，之后每次 `persist()` / `flush()` 再试；卸载时 `flush()` 最多再试三次。同一个错误只告警一次。重试用的是 `unref` 的定时器，不会拖住进程；`close()` 取消它。
  - 读不出来（不是 JSON、不是数组）：先改名成 `runs.json.corrupt` 留底（已有就盖掉），再从空列表开始。
- **启动失败也记一条**：脚本不解析、没有 `workflow` 工具这类没真正跑起来的调用，也写一条 `failed` 记录（没有 `runId`），`summary` 是原因。
- **路由 `run` 的顺序**：`cwd` 必须是已存在的目录 → 名字 → 找到文件且头部合法 → `new vm.Script('(async () => {\n' + script + '\n})()')` 编译一遍 → 参数校验 → 建会话 → 启动 → 成功后才注入上下文消息。建了会话又失败时，错误信息末尾带「（会话 <id> 已经建好了）」。前台跑完的情形没有结算通知可等，不注入。
- **路由 `run` 的 signal**：用一个新的、永不中止的 signal，不用 HTTP 请求的。后台运行属于 job，要活过这次响应；浏览器拿到 `sessionId` 就跳走，请求的 signal 随之结束。命令 handler 用 `invocation.signal`，和约定一致。
- **名字和路径**：名字先过正则（含 Windows 保留设备名）再拼路径；拼完用 `path.relative` 核对还在目录内；读之前再用 `realpath` 核对一次，目录里指向外面的符号链接在 `get` / `promote` 里报 `forbidden_path`、在 `list` 里标解析失败，不读内容也不复制。磁盘上的文件名必须和请求的拼写完全一致（对目录列表做精确比对），大小写对不上的不算存在。删除只 `unlink` 两个目录里直接的 `<名字>.dwf.js`（先 `lstat`，目录不碰；删符号链接只删链接本身）。
- **文件系统的错误**：`mkdir`、写临时文件、`rename`、读源文件、`unlink` 的失败都转成 `DwfError('internal')`，消息里带系统错误原文。命令 handler 末尾有兜底：任何抛出的东西都变成 `{ kind: 'error' }`，不会让 handler reject。
- **头部解析的细则**（约定只说"YAML 子集"）：
  - 标记行上 `dsh-workflow` 之后只能是空白或 `#` 注释；块注释在第一个 `*/` 结束。块注释超过 64 KiB、单行超过 4096 个字符直接判失败，不解析。
  - 数字正则写成无歧义的形式 `(?:\d+(?:\.\d*)?|\.\d+)`，长数字串不会回溯爆炸（原来的写法在 4 万位数字上要 2.3 秒，一个坏文件就能卡住 Host）。
  - 缩进只能用空格；同一深度必须用同一个缩进量；最多三层。缩进错乱、键重复、值下面再挂子项都算失败。
  - `required` 只认不带引号的 `true` / `false`；`default` 按字面解析（布尔、数字、`null`、行内 JSON），带引号的一律当字符串。默认值和声明的类型对不上时不判失败，丢弃并给一条 warning。
  - 顶层不认识的键、参数里不认识的字段：忽略并进 `warnings`。脚本里有 `export const meta`：`warnings`（引擎会拒绝运行，列表里提前提示）。
  - `args:` 下面什么都没有或 `{}` 算空；参数名下没有字段算一个可选的 string 参数。
- **渲染头部时**：值里含换行、回车或控制字符的一律加引号（JSON 转义），不然一行就断了。
- **语法**：`list` / `run` / `delete` / `save` 是关键字，想跑同名的工作流要写 `/workflow run list`。第一个 token 是合法名字且其余都是 `key=value` 时按运行处理——找不到报 `not_found`，并提示怎么新建，不改当成新建需求。`save <名字> [--force]`，`--force` 可以放在名字后面任意位置；`delete`、`save` 后面有多余的文字返回用法错误。
- **错误码**：约定列的七个之外加了 `bad_request`（400，请求本身不合法：`cwd` 不是绝对路径或不是已存在的目录、缺 `name`、`scope` 非法、`limit` 非法）和 `unavailable`（503，当前环境没有 `sessionController` 或 Agent 没有 `workflow` 工具）。`invalid_args` 用 400，`invalid_workflow` 用 422。
- **`scope`**：`run`、`delete` 的可选 `scope` 只用来限定查找范围；运行记录里的 `scope` 是实际跑到的那一份的。
- **时间线的归并**：`phase()` 每调一次开一个新阶段（`key` 是 `phase-<序号>`），下一个阶段开始或运行结束时关掉；重复调用当前阶段的名字不新开。子智能体按它带的 `phase` 归到同名的那一个阶段（引擎给的值是它的 `phase` 选项，没有就是当前 `phase()` 的标题），没有 `phase` 的放在顶层 `agents`；`phase` 选项指向一个从没 `phase()` 过的名字时给它单开一条。运行结束时还 `running` 的节点标成 `cancelled`。
- **审批退路的判定**：工具结果是 `isError`，且 `error.message`（没有就取内容文本）里有 `outside an open turn`。这是 `dsh-user-approval` 在没有打开的回合时的原话；以后 DSH 改了措辞，退路就退化成普通的启动失败，不会误触发。

## 4. 和 CONTRACT 不一致或多出来的地方

早先列的几条（`warnings` 字段、`bad_request` / `unavailable`、`run` 不用请求的 signal、`save` 的存法和 `required: true`、启动失败也记一条、`summary` 只在失败时有、`scope`、`save` 的 `--force`、缺 `name` 报 `bad_request`、保留设备名、前台完成时的处理）lead 已经写进约定，不再算偏离。剩下的是约定没写明处的取舍：

1. `promote` 收到 `scope` 时忽略而不是报错（约定给了两种选择，理由见第 2.8 节）。
2. `scope` 传 `null` 或空串按没传处理，不算 `bad_request`。
3. `/workflow list` 在一个工作流都没有时只返回一句提示，不带用法行。
4. 命令 `description` 是「运行已保存的工作流，或用一句需求新建」（中文）/ "Run a saved workflow, or create one from a request"，注册时按当时语言定一次。
5. 头部解析的细则（大小上限、缩进一致、键不重复、`required` 只认不带引号的 `true` / `false`、默认值类型不符只给 warning 等，见第 3 节）比约定写得细。
6. 后台运行被禁用、前台跑完时：路由的响应仍是 `{ ok, runId, sessionId }`（没有 `jobId`），不带结果值——结果只有命令卡片显示；这种运行不往会话里注入上下文消息。
7. 运行记录多一个 `owner: { pid }` 字段（约定第 5 节要求带，但第 4 节的 `RunRecord` 形状里还没列）。
8. `POST /run` 需要审批而交接给 Agent 时，响应是 `{ ok: true, handoff: true, sessionId }`，不是约定的 `{ ok, runId, jobId, sessionId }`；约定里还没写这种情形。
9. `AgentNode.detail` 现在永远是空的：引擎的 `workflow/agent-end` 不带结果或错误文本。
10. 审批交接不写运行记录（约定说"启动就失败的也记一条"，但交接不算失败，而且随后的运行是 Agent 发起的，不归本插件跟踪）。

## 5. 已知限制

- **跑完的结果值拿不到，`summary` 留空**：`workflow/end` 不带值；值只在后台 job 结算后由 `ctx.jobs.read` 交出，而且只交一次——`dsh-tool-jobs` 发结算通知时自己会调 `read`，模型之后 `job_output` 再读。插件如果先 `read` 就会把本该交给模型的结果抢走，所以不读；`jobs.get` / `readAt` 拿不到结果值。失败的运行有 `error` 文本，照存。
- 两个 Host 共用一个 `DSH_HOME` 时会互相覆盖 `runs.json`（约定里已写明）。
- 运行记录里的 `cwd` 取的是会话当前有效目录（`workingDirectory`），没有就取会话头里的。
- `agent.session.snapshotEvents()` 在源码里标了 deprecated（"new calls are prohibited"，是对官方包的要求）；第三方没有等价的同步读法，这里照用。

## 6. 未能核实清单

1. Desktop 真机上：插件启动的运行在时间线上是否渲染成官方「运行工作流」节点；`/` 菜单里命令的样子；从管理页建会话后浏览器是否自动跳过去（界面侧）。
2. 真实模型下的闭环：后台 job 结算唤醒模型 → 模型读 `job_output` → 向用户汇报。隔离环境只验到"结算通知唤醒了 Agent 并开了一轮"，模型请求因没有凭据失败。
3. `save <名字>` 对一条真实模型产生的 `workflow` 调用取到脚本（见 2.7）。
4. 脚本真的调 `agent()` 时的表现：子会话、并发上限、额度消耗。
5. 非 `danger-full-access` 权限模式下，程序化调 `workflow` 工具会不会弹审批；Windows ACL 沙箱下 PTC 能否起进程。隔离实验一直用 `danger-full-access`。
6. 后台运行被禁用时的真实表现（工具改成前台跑完）：只有单元测试。
7. `runs.json` 的写失败重试、坏文件留底、按 `owner.pid` 的重载修正：只有单元测试（含注入的失败文件系统）；真机上 Windows 偶发的 `EPERM` / `EBUSY` 没有复现过。
8. 有已注册工作区时 `attachSession` 的实际效果。
9. 插件在 Desktop 上热重载 / 卸载时 `ctx.inject` 子上下文和路由的清理，以及热重载后本进程的运行是否照常等到 `workflow/end`。
10. Desktop 上显式设置了界面语言后的语言读取。
11. 卸载或升级 bundle 会不会清理 `$DSH_HOME/dsh-workflows/`。
12. 真实"自动审查"模式下的审批交接：审查模型判定为 `ask` 之后的那条路在隔离环境里走不到（没有凭据），只用替换过的工具结果验过交接本身；Agent 收到交接消息后是否照做、审批弹出后的流程，都没验。
13. 有子智能体的运行的时间线：阶段归并、`childId`、并行子智能体的顺序，只有单元测试；真机上 `childId` 能否用来跳转子会话没验。
14. v0.4 的全部新逻辑（`update-meta`、`stop` 的两级、时间线落盘、草稿目录）都只有单元测试，没有在隔离实例里实跑：`ctx.get('jobs')` / `ctx.get('remote')` 在 Desktop 和 web 组合里到底拿不拿得到、`interruptByParent` 这个名字存不存在、`jobs.kill` 之后 `workflow/end` 是不是 `cancelled`，都要真机确认。
15. 时间线文件的退出 flush 只在 `ctx.effect` 的 disposer 里做了；Desktop 真正退出进程时这个 disposer 会不会被调用没验（`runs.json` 同一个问题，第 9 条）。

## 7. 过程记录

**2026-12-01 20:56 的内存耗尽**：20:50–20:57 之间我起过 7 个隔离实例（都在 `%TEMP%\dsh-wf-host-dev\`），第 6、7 个间隔很短。Windows 事件日志在 20:54–20:56 记了四次「虚拟内存不足」，DSH Host 在 20:56:48 退出；lead 查明主要来源是测试进程的内存暴涨，与隔离实例无关。之后按 lead 的规矩：

- 一次只跑一个实例，启动脚本会先查有没有别的 CLI 模式实例（命令行含 `dsh-desktop-host\lib\cli.js`），有就拒绝启动；退出后等 pid 消失才返回；空闲物理内存低于 2.5 GB 也拒绝启动。
- 启动前设 `NODE_OPTIONS=--max-old-space-size=1536`。实测 Electron 的 Node 模式接受：探针里 `v8.getHeapStatistics().heap_size_limit` 是 1632 MB，启动日志没有相关警告。
- 会唤醒模型的路径（`POST /create`）改成探针的可选项，总共只验了一次。
- 单元测试只跑自己的文件，串行、1 GiB、60 秒超时；全套 `test/run.cjs` 等界面侧报全绿再跑。

**2026-12-02 00:38–00:55 评审修改**：按独立评审的十条改完（符号链接的 `promote`、数字正则与头部上限、按 `owner.pid` 的重载修正、`runs.json` 写失败重试、`run` 先编译再建会话、`cwd` 必须已存在、handler 兜底、`save` 的覆盖保护和引号、与约定对齐的几处、`writeAtomic` 清临时文件和坏文件留底）。其中 `promote` 的符号链接和 `run` 的编译检查在隔离实例里实跑过一次（12-02 00:52，pid 20104），其余是单元测试。顺手清掉了 `%TEMP%` 里 564 个 `dwf-*` 测试 fixture 目录（只清本侧的六个前缀），之后测试都用 `t.after` 自己删。

**2026-12-02 01:06–01:18 时间线与审批退路**：插件这时已经以 `link:` 装进用户的 Desktop。核对过 `dsh-hmr` 的模块监听根是空数组（`root: []`），仓库里改文件不会热重载到运行中的 Desktop，要重启才生效，所以开发期间照常改。新增 `lib/timeline.js`、`GET /timeline`、审批失败时交接给 Agent；隔离实例验了一次（12-02 01:16，pid 16228）。lead 已解除"一次一个实例 / 内存不足不起"的限制，但启动脚本里的两道保险留着，无害。

**2026-12-02 13:00–13:20 v0.4 Host 半边**：§9.1–9.3 全部实现，只有单元测试，没有起隔离实例（见第 6 节第 14 条）。lead 中途把 `stop` 改成 `jobs.kill` 优先的两级策略，已照做并记在第 8 节。

## 8. v0.4 增补（§9.1–9.3）的实现决定

**`POST /update-meta`（`lib/metaeditor.js`）**
- 校验顺序：`meta` 不是对象 → `bad_request`；`description` 缺失 / 空白 → `bad_request`；顶层出现 `description` / `whenToUse` / `args` 之外的键 → `bad_request`；`args` 里参数名不合法、`type` 不是四种之一、`required` 不是布尔、`description` 不是字符串 → `bad_request`（文案复用 `header.*`）。这些都发生在读文件之前，坏请求不碰磁盘。之后才 `store.get`（找不到 `not_found`，解析失败 `invalid_workflow`，`scope` 规则同 `get`）。
- **`args` 省略时保留文件里原有的参数表，`args: {}` 才是清空。** 约定没写死；界面的表单总是整表提交，这样写对漏传的调用方更安全。界面侧若要清空请显式传 `{}`。
- `default` 与 `type` 不符：丢弃并进 `warnings`（复用 `header.js` 的 `fitDefault`，现在导出）；参数里不认识的字段：忽略并进 `warnings`。请求阶段的 warning 文件里不会再有，所以和写后重新 parse 的 `warnings` 合并去重后返回。不能 JSON 化的 `default`（函数、循环引用）同样丢弃并 warning。
- 重写方式：`原文件头注释之前的空白 + renderHeader(meta) + 原文件从 */ 之后到结尾的原文`。**没有用 `composeWorkflowFile`**：它会吃掉正文开头的空行并补结尾换行，那样就不是逐字节了。CRLF、末尾没有换行、`*/` 后紧贴注释，都原样保留。
- 写前 parse 一遍（不过 → `internal`，不写盘），`store.save` 原子写后再读回 parse；读回来是坏的就把原文 `store.save` 回去，再抛 `internal`（恢复也失败时消息里带路径）。
- 新 i18n 键：`err.metaRequired`、`err.metaDescription`、`err.metaUnknownKey`、`err.metaBroken`、`err.metaRestoreFailed`。

**`POST /stop`（`lib/stop.js`）—— 偏离 §9.1：实际是两级，`jobs.kill` 优先**
- lead 2026-12-02 的修正（依据 `dsh-jobs/src/index.ts:164`：`kill(id, caller?, reason?)` → `'requested' | 'already-finished'`，同步；对未知或别人的 job 抛错）。
  1. 记录里有 `jobId` 且 `ctx.get('jobs')?.kill` 是函数 → `jobs.kill(jobId, record.sessionId, 'Stopped by the user from the workflow card')`，响应 `{ ok, runId, mode: 'job', kill: <返回值>, interrupted: [], failed: [] }`。这是 DSH 官方的后台任务取消，引擎随后自己结算，`workflow/end` 照常到。这条路不需要 `remote`。
  2. `jobs` 不在、记录没有 `jobId`、或 `kill` 抛错 → 走 §9.1 原文：时间线里 `status === 'running'` 的 `childId`（阶段内 + 顶层，去重），逐个 `remote.subagents.interruptByUser(childId)`，抛错回落 `interruptByParent(childId, sessionId, 'continuable')`，每个只试一次；两种都失败进 `failed: [{ childId, reason }]`（reason 是两条原因）。一个都没有 → `note: '没有在飞的子智能体可停'`。`kill` 抛错后回落时 `note` 写 kill 失败的原因（没有 childId 可停时以「没有在飞」为准）。`mode: 'agents'`。
- 查记录：`runs.list({ limit: 200 })` 里先按 `runId` 再按 `id`，只要匹配到已结束的就 `not_running`（409，文案带工作流名字）；两处都没有 → `not_found`（`err.stopNotFound`）。响应里的 `runId` 一律是引擎的 runId（用记录 `id` 查时换算）。
- 服务检查用 `ctx.get()`，`remote` / `remote.subagents` / `jobs` **都没有进 `index.js` 的 inject 数组**（仍是 `['commands', 'tools']`）。`remote.subagents` 不是对象 → `unavailable` 503；时间线内存和磁盘都没有 → `not_found`（`err.timelineMissing`）。
- 插件不改记录状态，等 `workflow/end`。
- 没在源码里找到 `interruptByParent` 这个 Remote 名（`.tools/dsh-src` 的 `dsh-subagent` 里只有 `interruptByUser` 和 manager 的 `interrupt(target, authority)`）；按约定原样调用、`typeof` 不查，调用失败自然进回落/`failed`。真机上这条路没验（见第 6 节第 14 条）。
- `kill` 的 `caller` 传的是记录的 `sessionId`：`dsh-jobs` 对 caller 做 owner 校验，后台 job 的 owner 就是那个会话。
- 新 i18n 键：`err.stopNotFound`、`err.notRunning`、`err.stopUnavailable`、`stop.nothing`、`stop.jobKillFailed`。新错误码 `not_running` → 409。

**时间线落盘（`lib/timeline-store.js`）**
- 接线：`createTimelineStore({ storage: persister, onChange })`，`index.js` 里 `onChange` 在 `final`（`workflow/end`，或认领时已是结束态）时 `persister.writeNow`，否则 `persister.schedule`（防抖 500ms，同一 run 只留最新快照；`writeNow` 会取消该 run 的待写）。只有认领过的（插件启动的）运行才落盘，模型自发的仍然 60 秒后丢。
- 文件名 `<runId>.json`，内容就是 `Timeline` 原形。**`runId` 来自查询串，先过 `^[A-Za-z0-9_-]{1,200}$`**，不过的没有文件（`fileFor` 返回 `undefined`），所以 `../x`、`a/b` 之类的 id 既写不出也读不到，路由返回 `not_found`。
- `read` 对不是 JSON、不是对象、没有 `runId`、`log` 不是数组的文件一律当没有。
- 落盘失败只 `warn`（每次尝试一条，防抖限制了频率），临时文件由 `writeAtomic` 清掉；`flush()` 把所有待写的同步写一遍，`index.js` 的 effect disposer（就是 `runs.flush` 那个钩子，标签改成 `flush run records and timelines`）里在 `runs.flush()` 之后调用。进程被强杀时最后一次防抖内的快照会丢，这是"尽力"的边界。
- 清理：`RunStore` 加了 `onEvict(records)` 选项，`start()` 淘汰时把被丢的记录交给它（在 `persist()` 之后，抛错只 warn）。`index.js` 把它接到 `persister.remove(record.runId)`；`runs.js` 不 import timeline。
- `GET /timeline`：`timeline.get() ?? timeline.read()`。读盘的那份可能是崩溃前留下的 `running` 快照，插件不修正（卡片的状态灯跟引擎节点走，不用这个）。
- `err.timelineMissing` 的文案改了：不再说"插件重启之后就没了"。

**草稿两段式（§9.3）**
- `store.draftsDirFor(cwd)` = `<项目根>/.dsh/workflow-drafts`；`store.ensureDraftsDir(cwd)` 建目录（失败 → `internal` 写入失败）并在 `.gitignore` 不存在时写 `*\n`。什么都不删草稿。
- `createWorkflowMessage(brief, draftsDir, savedDir)` 多了一个参数：模板里草稿目录是落点，正式目录只作为"不要写进去"的地方被提到一次。`command.js` 的 create 分支和 `POST /create` 都先 `ensureDraftsDir` 再发消息；**建目录失败只 warn、照常交给 Agent**（Agent 自己也能建），所以这条失败不会有 error 卡片。
- `ok.handedOff` 的文案改成「已交给 Agent：它会先写成草稿并试跑，你确认后再用 /workflow save <名字> 存为正式工作流」。`save` 的行为没动。

**踩到的坑**
- `lib/*.js` 顶部 JSDoc 里写 `*/` 字面量会提前结束注释，整个模块 SyntaxError（`metaeditor.js` 第一版就这样）；提到这个符号时写 "star-slash"。
- 不要用 PowerShell 的双引号字符串做文本替换改源码：`$/`、`$'` 会被当成变量展开（这轮把 `messages.js` 里所有 `/` 替换掉过一次，当场恢复并 `git diff` 核对）。改源码只用编辑工具。
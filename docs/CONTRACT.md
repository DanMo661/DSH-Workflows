# DSH-Workflows 接口约定（v0.4）

> Host 侧（`index.js`、`lib/`）和界面侧（`client.js`）都按这份文档实现。要改这里的任何一条，先跟 lead 说，不要单方面改。
> §1–§8 是 v0.1 基线（行为以正文为准），§9 是 v0.4 增补；两处冲突时以 §9 为准。

## 1. 目标

让 DSH 有 ZCode 那样的「工作流」：把编排脚本存成文件，带参数重跑，在一个页面里管理。行为尽量照 ZCode 原生：

- **新建走对话**：`/workflow <需求>`，Agent 写脚本文件并试跑。
- **管理页照 ZCode 的工作流中枢**：列表、运行（填参数）、详情（脚本只读）、运行历史、删除、提升为全局。
- **跑完结果回到对话里，由模型汇报**。用 DSH 原生后台 job 的结算唤醒，不另造轮子。

第一版不做：失败后续跑、修订重跑、定时触发、实时推送、脚本编辑器、按 `whenToUse` 自动触发。

## 2. 工作流文件

- 文件名 `<名字>.dwf.js`。名字规则 `[a-z0-9][a-z0-9-]{0,63}`，另外拒掉 Windows 的保留设备名（`con`、`nul`、`aux`、`com1` 这类）。磁盘上的文件名必须全是小写，大小写对不上的不认。
- 存放位置，同名时**项目级优先**：
  - 项目级：`<项目根>/.dsh/workflows/`。项目根是最近的含 `.git` 的祖先目录，没有就用会话的 cwd。和 DSH 找 skill 的规则一致。
  - 全局：`<DSH_HOME>/workflows/`。`DSH_HOME` 缺省是 `~/.dsh`。
- 文件格式，照 ZCode 的 `.dwf.ts` 头部：

```js
/* dsh-workflow
description: 一句话说明，必填
whenToUse: 什么时候用，可选
args:
  focus:
    type: string          # string | number | boolean | json，默认 string
    required: true        # 默认 false
    description: 这个参数是什么
  maxRounds:
    type: number
    default: 2
*/
// 头后面是纯 JS 脚本正文。只能用全局的 agent、parallel、pipeline、phase、log、args。
// 不要写 export const meta。结尾 return 一个可 JSON 化的结果。
phase('审查')
const report = await agent(`按这个重点审查：${args.focus}`, { label: 'reviewer' })
return { summary: report }
```

- 头部解析规则：
  - 文件的第一个非空白字符起必须是一个块注释，首行是 `/* dsh-workflow`，到 `*/` 结束。
  - 里面是 YAML 子集：两层映射，缩进统一（空格数不限但同级一致）；标量支持不带引号、单引号、双引号；行尾 `#` 注释；`required` 和 `default` 按字面解析布尔和数字。不支持多行折叠。
  - `description` 缺失、缩进错乱、`args` 下不是两层，都算解析失败。
  - 不认识的键忽略，但在解析结果里带上 `warnings`。
- 解析失败不影响其他文件：列表里照常出现，标 `invalid`，带上错误信息。
- 整个文件原文就是脚本的 `script`。传给引擎的 `meta` 是 `{ name, description, whenToUse? }`，其中 `name` 是文件名去掉 `.dwf.js`。

## 3. 命令 `/workflow`

- 命令名 `workflow`，`input.hint` 是 `<名字|需求> [参数=值 …]`，`recordInput` 用默认值。
- `rawInput` 按空白切分，`"双引号字符串"` 算一个 token。语法：

| 输入 | 行为 |
|---|---|
| 空 | 列出工作流，项目在前全局在后，每个带一句话说明，末尾附用法 |
| `list` | 同上。子命令匹配**不分大小写**（`LIST`/`Save` 同效）；run 名仍精确匹配，且名字规则只许小写，所以 `Review k=v` 这类大写名会得到明确的 `invalid_name` 而不是被当成新建 |
| `run <名字> [参数=值 …]` | 在当前会话运行已保存的工作流 |
| `<名字> [参数=值 …]` | 第一个 token 是已保存的名字，且其余 token 都能解析成合法参数时，等于 `run` |
| `<像名字的词> [参数=值 …]` | 第一个 token 像名字、其余都像参数，但没有这个工作流：返回 error，说没找到，并提示怎么新建。**不**当成新建，免得打错一个字母就起一轮写工作流 |
| `delete <名字>` | 删除。项目级优先，只有全局有就删全局。删的是文件，返回被删路径。后面跟多余的文字返回用法错误 |
| `save <名字> [--force]` | 把本会话里最近一次成功的 `workflow` 工具调用存成 `<名字>`；会话里读不到时，回落找项目草稿目录里的 `<名字>.dwf.js`（§9.3）。已存在同名时拒绝，除非带 `--force`。做不到就返回 error 说明原因，见 3.3。后面跟多余的文字返回用法错误 |
| `import <绝对路径>` | 从 ZCode 的 `.dwf.ts` 导入，交给当前会话的 Agent 移植，见 §9.6 |
| 其他任何文本 | **新建流程**，见 3.2（v0.4 起先写草稿，见 §9.3） |

### 3.1 参数解析

- 形如 `key=value`。按头部声明的 `type` 转换：`number` 必须是有限数，`boolean` 只认 `true` / `false`，`json` 用 `JSON.parse`，`string` 原样。
- 缺必填参数、出现未声明的 key、转换失败，都返回 `{ kind: 'error', text }`，text 里说清缺什么、错在哪。
- 有 `default` 的参数没给就用默认值。
- 解析后的 `args` 对象原样传给脚本的 `args`。

### 3.2 新建流程

把用户的需求作为一条用户消息交给当前会话的 Agent。**v0.4 起是两段式（§9.3）**：Agent 先把脚本写成 `<项目根>/.dsh/workflow-drafts/<名字>.dwf.js` 草稿并试跑，向用户汇报名字、参数、草稿路径，用户确认后用 `/workflow save <名字>` 转正——**不再直接写进正式目录**。handler 里拼好消息后 `agent.followup(msg)`，立即返回 `{ kind: 'success', text: '已交给 Agent，跑通后会保存为工作流' }`。

消息模板的最新原文以 `lib/messages.js` 的 `createWorkflowMessage` 为准（zh/en 两份，含草稿目录、试跑、汇报与 save 指引；需求里含中文用中文模板），此处不重复抄录。

### 3.3 `save <名字>`

备用的保存方式。优先级从高到低：

1. 能从会话日志读到本会话最近一次 `workflow` 工具调用的 `arguments`（含 `script`、`meta`、`args`），且对应运行是成功结束的，就把它写成文件。头部的 `args` 声明从调用时的 `args` 示例值推断类型。
2. **v0.4 回落（§9.3 配套）**：会话里读不到时，找项目草稿目录里的 `<名字>.dwf.js`——草稿自带完整头部，meta 和脚本原样采用（不再从示例值推断）。这样换了个会话也能把草稿转正。保存前照 §2 的名字规则做**盘上精确大小写核对**：目标目录里已有仅大小写不同的文件（如 `Zeta.dwf.js` vs `zeta`）按 `exists` 拒绝，不许无 `--force` 覆盖。
3. 两处都读不到就返回 error，text 说明「没能取到脚本，请让 Agent 直接写文件」。

存到项目目录。已存在同名时拒绝，除非命令里带 `--force`，拒绝时的提示要说清怎么覆盖。走第 1 条时推断出的参数声明一律 `required: true`。存完再解析一遍校验，存出来是坏的按 error 返回，不能报成功。渲染头部时，值里含换行或控制字符的必须加引号；值里含 `*/` 的直接报错（块注释无法转义，见 §9.1）。

这一条能不能做到没有验证过，见第 8 节。做不到不影响其余功能。

### 3.4 运行

在**当前会话**运行，走工具的同一条执行路径，这样会话里有运行记录，时间线上有官方的运行节点：

```js
const batch = await ctx.tools.execute({
  calls: [{
    type: 'tool-call',
    id: 'call_' + id,
    name: 'workflow',
    arguments: JSON.stringify({ script, meta, args, run_in_background: true }),
  }],
  signal,
  agent,          // 命令 handler 里的 invocation.agent
})
```

- **后台模式**：工具立即返回 `{ jobId, runId }`，运行作为后台 job 出现在会话里，结算时由 DSH 原生机制唤醒模型汇报结果。
- **不要传 `log`**。传了会把会话日志写坏，实跑确认过。
- **后台运行被禁用时**（DSH 设置里关了 `enableRunInBackground`）：工具会前台跑完再返回。这时照常记一条 `completed`，命令卡片直接显示结果，不要报成启动失败。
- 命令立即返回 `{ kind: 'success', text: '已启动工作流 <名字>，进度看会话里的运行节点，跑完会在这里汇报。' }`。
- 每次运行写一条运行记录，见第 5 节。启动就失败的也记一条 `failed`。
- 经 HTTP 路由启动时不用请求的 signal，后台运行要活过这次响应；命令里用 `invocation.signal`。

## 4. HTTP 路由

全部挂在 `/api/dsh-workflows` 下，用 `ctx.connection.fetch.register`。方法只用 `GET` 和 `POST`。请求和响应都是 JSON。

出错时返回 4xx 或 500，响应体是 `{ "error": { "code": "<机器可读>", "message": "<给人看的>" } }`。`code` 至少包括：`invalid_name`、`not_found`、`invalid_args`、`invalid_workflow`、`exists`、`forbidden_path`、`internal`。另外会有 `bad_request`（400，请求体或查询参数不合法）和 `unavailable`（503，依赖的服务不在）。状态码：`invalid_args` 是 400，`invalid_workflow` 是 422。

安全：

- `cwd` 必须是绝对路径，而且指向一个已经存在的目录。DSH 建会话时会在 `cwd` 上 `mkdir -p`，放任不存在的路径等于让接口在任意位置建目录。
- 所有文件路径都必须落在两个工作流目录之内，解析后核对，挡住 `..` 和符号链接逃逸。
- 名字先过正则再拼路径。

| 方法 路径 | 入参 | 出参 |
|---|---|---|
| `GET /api/dsh-workflows/health` | 无 | `{ ok: true, version }` |
| `GET /api/dsh-workflows/list` | 查询串 `cwd` | `{ projectRoot, globalRoot, items: WorkflowInfo[] }` |
| `GET /api/dsh-workflows/get` | 查询串 `cwd`、`name`、`scope` | `WorkflowInfo & { script }` |
| `GET /api/dsh-workflows/runs` | 查询串 `name`（可选）、`limit`（默认 50，最大 200） | `{ items: RunRecord[] }`，新的在前 |
| `GET /api/dsh-workflows/timeline` | 查询串 `runId` | `Timeline`，见下；内存和落盘都没有的 `runId` 返回 `not_found` |
| `POST /api/dsh-workflows/run` | `{ cwd, name, args, scope? }` | `{ ok, runId, jobId, sessionId }`，或者 `{ ok: true, handoff: true, sessionId }`（审批退路，见下） |
| `POST /api/dsh-workflows/create` | `{ cwd, brief }` | `{ ok, sessionId }` |
| `POST /api/dsh-workflows/delete` | `{ cwd, name, scope? }` | `{ ok, path, scope }` |
| `POST /api/dsh-workflows/promote` | `{ cwd, name }` | `{ ok, path }` |
| `POST /api/dsh-workflows/update-meta` | `{ cwd, name, scope?, meta }` | `{ ok, path, scope, warnings }`，见 §9.1 |
| `POST /api/dsh-workflows/stop` | `{ runId }` | `{ ok, runId, mode, interrupted, failed, note? }`，见 §9.1 |

形状：

```ts
type ArgSpec = { type: 'string' | 'number' | 'boolean' | 'json', required: boolean, default?: unknown, description?: string }

type WorkflowInfo = {
  name: string
  scope: 'project' | 'global'
  path: string             // 绝对路径
  description: string      // 解析失败时为空串
  whenToUse?: string
  args: Record<string, ArgSpec>
  updatedAt: string        // ISO 8601
  valid: boolean
  error?: string           // valid 为 false 时的原因
  warnings: string[]       // 头部里被忽略的未知键之类的提醒，正常时为空数组
  shadowed: boolean        // 全局的某个被同名项目级盖住时为 true
}

type RunRecord = {
  id: string               // 插件自己生成的 id
  runId?: string           // 引擎的运行 id
  jobId?: string
  name: string
  scope: 'project' | 'global'
  args: Record<string, unknown>
  sessionId: string
  cwd: string
  startedAt: string
  endedAt?: string
  status: 'running' | 'completed' | 'failed' | 'cancelled'
  summary?: string         // 只有失败的运行有：错误的开头，最多 2000 字符。成功的运行留空
}
```

```ts
// 一次运行的实时时间线，照 ZCode 的工作流实例面板：按阶段分组，每个子智能体一个节点。
type AgentNode = {
  seq: number
  label: string
  childId?: string         // 子会话 id，有就可以在界面上跳过去
  status: 'running' | 'completed' | 'failed' | 'cancelled'
  startedAt: string
  endedAt?: string
  detail?: string          // 结束时的结果摘要或错误，最多 500 字符。引擎目前不带每个子智能体的结果，这个字段实际总是空的，界面不要依赖它
}

type Timeline = {
  runId: string
  name: string
  status: 'running' | 'completed' | 'failed' | 'cancelled'
  startedAt: string
  endedAt?: string
  phases: { key: string, title: string, startedAt: string, endedAt?: string, agents: AgentNode[] }[]
  agents: AgentNode[]     // 不属于任何阶段的子智能体
  log: { t: string, message: string }[]   // 脚本里 log() 的输出，最多 200 行，旧的先丢
}
```

各路由的行为：

- `list`：`cwd` 所属项目根下的 `.dsh/workflows/*.dwf.js` 加全局目录。按名字排序，项目级排在全局前面。出参只有 `projectRoot`、`globalRoot`、`items`，不带多余字段。
- 请求体缺 `name` 返回 `bad_request`。
- `timeline`：Host 监听引擎的 `workflow/start`、`phase`、`log`、`agent-start`、`agent-end`、`end` 六个事件，按 `runId` 归并成时间线。内存里最多留最近 50 次运行；**v0.4 起同时落盘**（§9.2），插件重启后仍能查到历史运行，内存和落盘都没有才返回 `not_found`。
- `get`：带 `script` 原文。`scope` 省略时按「项目级优先」解析。
- `run`：在 `cwd` 的**新会话**里运行，照 ZCode「在项目的新会话里运行」。
  建会话之前先把脚本编译一遍（`new vm.Script('(async () => {\n' + script + '\n})()')`，和引擎自己的检查一致），编译不过直接返回 `invalid_workflow`，不留空会话。运行启动成功之后才往新会话里放那条上下文消息。建了会话又失败时，错误信息里带上会话 id。
  **审批退路**：会话的权限模式要求审批时（比如「自动审查」），插件在命令和路由里都不在一个打开的回合中，审批请求会直接失败。这时改为把运行交给那个会话的 Agent：发一条消息让它用 `workflow` 工具运行这个工作流，审批就在正常的回合里弹出。命令返回成功并说明「已交给 Agent」；路由返回 `{ ok: true, handoff: true, sessionId }`，不带 `runId`。这种运行不写运行记录，也没有时间线。界面收到 `handoff` 时提示一句并跳到那个会话。
  1. `ctx.get('sessionController').create({ cwd })` 建会话，返回的 `sessionId` 可能和请求的不同，以返回为准。
  2. `resolveAgent(sessionId)` 拿 agent。
  3. `ctx.get('workspaceRegistry')` 存在时 `resolveByPath(cwd)` 然后 `attachSession(sessionId)`，失败只记日志。
  4. `ctx.get('sessionTitle')` 存在时 `rename(agent.session, '工作流：<名字>')`。
  5. 用 `agent.inject(用户消息)` 放一条「运行工作流 <名字>，参数 …」进去，不唤醒模型。这样模型被结算唤醒时知道上下文。
  6. 调 3.4 的运行逻辑。
- `create`：同样建新会话，然后 `agent.followup(新建流程的消息)`，返回 `sessionId`，界面负责跳过去。
- `delete`：项目级优先；只有全局有就删全局；都没有返回 `not_found`。
- **可选的 `scope`**：`run` 和 `delete` 接受 `scope: 'project' | 'global'`。传了就只在那一个范围里找，找不到返回 `not_found`。这是给被同名项目级盖住的全局工作流（`shadowed: true`）用的：列表里能看到它，也要能单独运行和删除。不传就按「项目级优先」解析。`scope` 的值不是这两个之一返回 `bad_request`。`promote` 不接受 `scope`。
- `promote`：把项目级的工作流复制到全局目录。全局已有同名返回 `exists`。

## 5. 运行记录

- 存在 `<DSH_HOME>/dsh-workflows/runs.json`，一个数组，原子写，最多留 200 条。
- 启动时写 `running`；监听引擎事件 `workflow/end`，按 `info.id === runId` 对上，更新 `status`、`endedAt`。`stopReason` 的映射：`completed` 对 `completed`，`cancelled` 对 `cancelled`，`error` 对 `failed`。
- 失败的运行把错误文本存进 `summary`。成功的运行 `summary` 留空：结果值由后台 job 一次性交给模型，插件去读的话模型就拿不到了，所以不读。
- 插件重启后仍在 `running` 的记录这样处理：每条记录带 `owner: { pid }`。`pid` 是本进程的不动（插件热重载后运行还在跑，等它的 `workflow/end` 来结算）；是别的进程、且那个进程还活着（`process.kill(pid, 0)` 不抛错）的也不动；其余标成 `failed`，`summary` 写「运行已中断」。两个 Host 共用一个 `DSH_HOME` 时会互相覆盖这个文件，是已知限制。
- 写文件失败不能丢：Windows 上 rename 偶发 `EPERM`、`EBUSY`。失败时记下还有没保存的改动，带延迟重试，下次写入或卸载时再试。
- `runs.json` 读不出来时不要直接覆盖：先把它改名成 `runs.json.corrupt` 留底，再从空列表开始。

## 6. 界面

挂载方式，出处见交接文档 2.5：

- **和「自动化任务」合成一页**：官方的标题「自动化任务」原样保留，在它右边紧挨着加一个「工作流」标签，样式像一个页签。点「工作流」切到我们的内容；这时标题变淡、可以点，点了回到原页面。不改标题的文字，不加别的。
- DSH 没有给这一页留扩展点，所以用界面集成的方式做，并且保留退路：
  - **集成模式**：`main` 槽仍然注册 key `workflows` 的独立页面组件，但侧栏**不**加单独入口。另有一个常驻的「集成器」：自动化任务面板（`main` 的 key 是 `schedules`）激活时，在它的标题右边挂一个「工作流」标签，标题本身不动。侧栏里「自动化任务」那一行的文字换成「自动化与工作流」/ "Automations & Workflows"，图标不动；找不到那一行就不改。切到「工作流」时隐藏原页面的内容区，把我们的页面主体渲染进同一个位置，右上角的「新建」换成我们的。面板仍然是自动化任务那个，所以侧栏的高亮不变。
  - **退路**：面板激活后一小段时间内找不到页头（DSH 改了页面结构），就什么都不动，改为注册侧栏入口「工作流」，独立页面照常可用。
  - 页头怎么定位要从官方源码里推（`…\dsh-client-ui-schedule\src\client\` 下的页面组件），不要靠猜。所有对官方页面的改动都必须可撤销，面板切走时清理干净。
- 多语言：界面文案的**唯一来源**是 `client.js` 里的一份字典（`zh`、`en` 两个对象），`apply` 里 `ctx.locale.register('dsh-workflows', DICTS)`，组件只用 `t('key')`。原因：浏览器里的 `client.js` 只能 require 平台模块表里的模块，读不到 `locale/*.json`；官方包和 dsh-zui 也都是把字典内联在客户端代码里。`locale/zh.json`、`locale/en.json` 只放 `meta.title`、`meta.description`，那是 Host 侧给插件管理页读的。测试里要有一条守卫：`zh`、`en` 的 key 一一对应，代码里用到的 key 都存在。
- 颜色只用 `--dsw-alias-*`。不 require `@deepseek-ai/dsh-client-ui-primitives`。
- 数据全部走第 4 节的路由。没有推送，用轮询。

页面，照 ZCode 的工作流中枢：

- **顶栏**：标题；项目选择器，列出工作区，默认选当前会话所属的项目，没有就选第一个；「新建」按钮。
- **左侧列表**：筛选「全部 / 项目 / 全局」。每行是名字、一句话说明、范围标记。解析失败的标红并显示原因。
- **右侧详情**：说明、`whenToUse`、参数表（名字 / 类型 / 必填 / 默认值 / 说明）、文件路径、更新时间；脚本只读展示，带「复制」；操作按钮「运行」「提升为全局」（仅项目级）「删除」（二次确认）。
- **运行历史**：当前工作流的记录，列为时间、状态、参数、「打开会话」。有 `running` 记录时每 5 秒刷新一次。打开会话用 `ctx.uiWorkspace.openSession(sessionId)`，拿不到这个服务就只显示会话 id。
- **运行对话框**：按参数声明生成表单，必填项校验。提交 `run`，成功后提示「已启动」并跳到那个会话。
- **新建对话框**：一个多行输入写需求。提交 `create`，成功后跳到新会话。
- **空状态**：说明两种新建方式。
- **加载失败**：显示错误信息，带「重试」。

### 6.1 会话里的工作流卡片，照 ZCode 的工作流实例

用户最在意的就是这个。现在会话里是 DSH 官方那个紧凑的「运行工作流」节点，要换成 ZCode 那种：

- **位置**：替换会话时间线里官方的节点（`conversation.chat.node`，key `workflow-run`）。DSH 的 keyed 槽是 **priority 数字小的赢**，官方这个节点没写 priority（等于 0），我们注册时用 `-1` 顶替。做法参考 dsh-zui 接替 `subagent` / `subagent_fork` 工具卡片的方式。拿不到这个格子（被别人占了，或 DSH 改了结构）就不注册，官方节点照常显示。
- **数据**：节点自带 `{ name, status, phases: [{ key, phase, members: [{ seq, label, childId, status }] }] }。节点的 `node.id` 就是引擎的 `runId`，再拉 `GET /api/dsh-workflows/timeline?runId=<node.id>` 补阶段标题、起止时间和日志：返回 200 才用，运行中每 2 秒刷新；返回 `not_found` 就只用节点自带的数据，不再轮询，只在节点状态变化时再读一次。
- **布局，照 ZCode 的运行摘要卡**：一个横向滚动区，里面按脚本顺序排阶段列，每列宽 168、列间距 24。列顶是节点：状态灯、阶段名（截断）、`已结算数 / 已观察到数`；节点之间画连线，两端都到过的线加深。**列的正下方竖排这个阶段自己的子智能体芯片**，每个芯片 32 高、间距 6，按启动顺序；一个阶段超过 6 个时先钉住 5 个（运行中、失败优先），其余折成「还有 N 个」，点开就地展开。
- **芯片**：20px 圆角方块头像、名字、尾部状态标。头像颜色按子智能体首次出现的顺序取 9 色板，同一个子智能体跨阶段同色，表情随状态变。运行中是转圈，失败和取消是红 ✕，已完成在头像左下角加绿勾徽章。悬停时变底色、出现 ↗；运行中的芯片悬停时尾部出现「停止」，停止失败要显示原因并自动重试一次。点芯片打开行内的小面板：所属阶段、状态、开始时间和耗时（有时间线数据时才有）、「打开会话」（有 `childId` 时）。
- **「脚本」**：DSH 只有全局日志，没有按阶段的脚本步骤，所以「脚本」是一个单独的芯片，放在头部右侧，点开看这次运行的日志（名字能对上一个已保存的工作流时，也可以看脚本原文）。
- **头部**：图标、状态文字（工作流运行中 / 已完成 / 已停止 / 失败 / 已中断）、名字；右边是「N 个阶段 · M 个子智能体」（M 是去重后的个数，运行中显示「M 个子智能体工作中」）、「脚本」芯片、展开收起。折叠时只剩轨道那一行，芯片列不渲染。**不做「恢复运行」和「配置」**，DSH 的引擎没有对应能力。
- **状态灯**：已完成绿实心；失败、取消红实心带光晕；运行中琥珀色脉冲带光晕；未开始灰色空心。
- **滚动**：藏起原生滚动条，溢出的一侧做 40px 渐隐；按 ← / → 滚动一列；运行中的阶段变化时自动滚到那儿。
- **展开状态**：运行中默认展开，结束后沿用用户的选择；同一个节点在一次会话里记住。
- 深浅两套主题都只用 `--dsw-alias-*`。

## 7. 分工和写范围

| 人 | 能写 | 不能写 |
|---|---|---|
| Host 侧 | `index.js`、`lib/**`、`test/host/**`、`docs/HOST-NOTES.md` | 其余一切 |
| 界面侧 | `client.js`、`locale/**`、`icon.svg`、`test/client/**`、`test/vendor/**`（不入库） | 其余一切 |
| lead | `package.json`、`cordis.patch.yml`、`test/run.cjs`、`docs/CONTRACT.md`、`README*`、`.gitignore` | |

- 两侧都**不要**跑 `git commit` / `git add`，lead 统一整合提交。只读的 `git status`、`git diff` 可以。
- 需要改约定里的任何一条，发消息给 lead。
- 测试文件命名 `*.test.js` 或 `*.test.cjs`，放在各自的目录下，由 `test/run.cjs` 统一跑。客户端测试自己搭环境，react 等测试专用依赖放 `test/vendor/`（已 gitignore），做法参考同作者的 DSH-Zui 仓库的 `test/harness.js`。

## 8. 要在隔离实例里先验证的事

Host 侧动手前或动手中，按交接文档 2.3「隔离实验怎么做的」在隔离 profile 里验证，**不要碰正在运行的 Desktop profile**。`%TEMP%\dsh-wf-spike\` 里有上一轮探针的源码和启动脚本，可以复用：

1. 这个 bundle 在 web 模板的 profile 里能激活。
2. `/workflow` 命令注册成功，`commands.list()` 里能看到。
3. handler 里 `ctx.tools.execute` 后台模式运行成功，会话日志里有 `tool-workflow/*` 和 `job/*` 记录，之后 resume 不报错。
4. 引擎事件 `workflow/end` 在根上的插件里收得到，能对上 `runId`。
5. `sessionController.create({ cwd })` 从命令 handler 和路由里都能调通，拿到的 agent 能跑 `tools.execute`。
6. `@deepseek-ai/dsh-llm` 的 `createUserMessage` 能不能从 bundle 里 import。不能的话记下来，找替代写法。
7. `save <名字>` 的取数：能不能从会话日志读到最近一次 `workflow` 工具调用的 `arguments`。

每条的结论写进 `docs/HOST-NOTES.md`。

## 9. v0.4 增补（2026-12-02，P0 改进）

本节是 v0.1 约定的追加，不改动已有条目；冲突处以本节为准。实现分两半并行：9.1–9.3 归 Host 侧，9.4 归界面侧，接口以本节为准，有疑义先问 lead。

### 9.1 新路由

| 方法 路径 | 入参 | 出参 |
|---|---|---|
| `POST /api/dsh-workflows/update-meta` | `{ cwd, name, scope?, meta: { description, whenToUse?, args? } }` | `{ ok, path, scope, warnings }` |
| `POST /api/dsh-workflows/stop` | `{ runId }`（也接受运行记录自己的 `id`） | `{ ok, runId, interrupted: string[], failed: [{ childId, reason }], note? }` |

- **update-meta**：读现有文件并解析，解析失败的文件拒绝改（`invalid_workflow`）。只重写头部块：新头部由 `meta` 渲染（渲染规则同 `save`：值含换行/控制字符必须加引号），`*/` 之后的脚本正文**逐字节不动**。校验前置（都是 400 `bad_request`，不能落到 500）：`meta.description` 缺失/空白/渲染成单行后超长；`whenToUse`、参数 `description`、字符串型 `default` 同样按单行上限校验；值先 trim 再量，各字段按渲染后的整行（含 `description: ` 等前缀）算出实际允许的值长（description 4083、whenToUse 4084、参数说明 4079 一类），报错给出该字段自己的上限；`description`、`whenToUse`、字符串型 `default` 里出现 `*/`（块注释无法转义）；头部总量或参数数超出 §2 的防护上限；`meta` 里出现不认识的顶层键。`whenToUse: null` 视为清空（与 `""` 等价），**省略 `whenToUse` 同样视为清空**（与 `args` 的「省略=保留」刻意不同：description 是必填项永远显式给，whenToUse/args 的语义以本条为准）。`args` 的校验和 warnings 语义照 §2 头部规则（default 与 type 不符时丢弃该 default 并进 `warnings`）。**保真语义（v0.4.1 起）**：`meta` 未提及的顶层未知键（如 `version: 3`）原样保留；省略 `args` 时保留文件里现有的参数表（含参数上的未知字段）；`args` 显式给出时，参数上未在请求里出现的未知字段丢弃并逐条进 `warnings`；文件原标记是 `/* zcode-workflow` 时改写后仍是 `zcode-workflow`；文件正文是 CRLF 时新头部也用 CRLF。原子写；写完重新 parse 一遍校验，坏了恢复原内容并返回 `internal`。新逻辑放新模块 `lib/metaeditor.js`，routes 保持薄。
- **stop**（已实现，形状以本条为准）：在 runs.json 里找 `status === 'running'` 的记录（先按 `runId` 字段、再按记录 `id`），找不到 → `not_found`；已结束 → `not_running`（409）。停止走两级：记录有 `jobId` 且 `jobs` 服务可用时先 `await jobs.kill(jobId, sessionId, reason)`（**必须 await**——kill 若是异步函数，不 await 会把抛错吞成假成功，`kill` 字段固定 `'requested'`；`mode: 'job'`）；kill 不可用或抛错时回落到时间线 childId 的 `interruptByUser(childId)`，失败回落 `interruptByParent(childId, sessionId, 'continuable')`（`mode: 'agents'`，逐个只试一次，失败进 `failed`；**注意 `interruptByParent` 未在 DSH 源码中证实存在，调用失败自然进 `failed`，不算错误**）。kill 抛错回落时 `note` 带原因。kill 抛错且时间线也不可用时 → `unavailable`，`message` 带 kill 失败原因（不许吞成 `not_found`）。**语义是「尽力停止」**：引擎随后自己结算，插件不改记录状态，等 `workflow/end`。时间线查不到且无 job 的 run 返回 `not_found`。`jobs`/`remote`/`remote.subagents` 都不在 → `unavailable`。
- **update-meta 的 args 语义**：`meta` 里**省略 `args` 字段 = 保留文件里现有的参数表不动**；要清空参数必须显式传 `args: {}`。界面侧提交时永远显式带 `args`。
- 错误码新增：`not_running`（409）。

### 9.2 时间线落盘

- §4 的内存策略不变（LRU 50、缓冲-认领、log 200 行）。在此之上，每次事件应用后把该 run 的时间线快照写入 `<DSH_HOME>/dsh-workflows/timelines/<runId>.json`（原子写，写盘防抖 ≤500ms；进程退出时尽力 flush 一次）。落盘失败只记日志，不影响内存时间线。
- `GET /timeline` 先查内存，没有再读盘；两处都没有才是 `not_found`。`Timeline` 形状不变。
- **读盘要校验形状**：`phases`/`agents` 必须是数组、`runId` 与查询一致；不符合（手写的坏文件、`phases: "oops"` 这类）一律当作没有这条时间线，返回 `not_found`——不许让畸形文件把 `/timeline`、`/stop` 炸成 500。
- **防孤儿**：LRU 淘汰一条还在 `running` 的时间线时，先写一次终版快照（status `cancelled`、endedAt 兜底），不留挂着的 running；插件挂载、runs.json 读完后，清扫 timelines 目录里没有对应记录的文件（含 runs.json 被隔离成 `.corrupt` 的场景）。
- 清理：runs.json 淘汰记录（超 200 条）时同步删除对应时间线文件。

### 9.3 新建流程改为「草稿 → 确认 → 保存」两段式

- 新目录 `<项目根>/.dsh/workflow-drafts/`，首用时创建并写入 `.gitignore`（内容 `*`）。**没有任何东西自动删除草稿**。
- **目录归属**：会话的 cwd 解析不出 git 项目根时（回落到了进程 cwd），草稿目录改用 `<DSH_HOME>/workflow-drafts/`——**严禁在 DSH 进程的安装/cwd 下随手建 `.dsh` 目录**。
- §3.2 新建模板改为：① 脚本写成草稿文件 `<名字>.dwf.js` 放 workflow-drafts（命名规则同 §2，重名加 `-2`、`-3`）；② 用小样本试跑验证（同现在）；③ 向用户汇报：名字、每个参数的含义、草稿路径，并明确「确认没问题后运行 `/workflow save <名字>` 存为正式工作流」。**不再直接写进 `.dsh/workflows/`**。
- §3.3 `save` 行为与落点不变（含回落读草稿，见 3.3）。

### 9.4 界面增补（§6 / §6.1 的追加）

- **详情页**：说明、`whenToUse`、参数表可编辑（增删改行）；表单和磁盘不一致时出现「保存元数据 / 放弃更改」栏，提交 `update-meta` 成功后刷新详情；脚本区旁加「复制路径」；操作行加「在对话里修订」（`POST /create`，brief 用模板「请修订工作流「<名字>」（<绝对路径>）：」+ 用户在弹出的多行框里补充的话；global 工作流附一句「保存时保持 scope: "global"」）和「再次运行」（用该工作流最近一次记录的 `args` 预填运行对话框，没有记录就开空表单）。
- **运行历史行**：加「再次运行」（预填该记录的 args）与「在对话里修订」（同上模板）。现有「打开会话」即「查看实例」。
- **卡片（§6.1）**：头部在状态文字右侧加「停止」按钮（**仅 `running` 且时间线可用（非 404）时显示**——第一级 `jobs.kill` 不需要 childId，刚启动、阶段空档、不调 `agent()` 的工作流也必须有地方停；点击 `POST /stop`，进行中显示「停止中…」，之后状态灯随引擎结算变化）；结束态头部下加一行 figure「耗时 · 子代理数 · 阶段数」，拿不到的字段显示 `—`，绝不造 0；`completed` / `failed` 卡加「再次运行」「在对话里修订」两个次级入口（语义同上，args 取该 run 的记录）。**仍然不做「恢复运行」**。
- 所有新文案进 client 内联词典，zh/en 一一对应（守卫测试会查）；样式仍只用 `--dsw-alias-*`。

### 9.5 本节的分工与归属

- 9.1–9.3（含 `save` 回落）归 Host 侧：`index.js`、`lib/**`、`test/host/**`。
- 9.4 归界面侧：`client.js`（卡片节走 staging 拼接）、`test/client/**`。
- 报错文案一律走 `lib/i18n.js` 的 zh/en 词典，不允许把英文句子直接拼进响应（历史遗留的三处英文片段在 v0.4.1 清理）。

### 9.6 `import <绝对路径>` 命令（Host 侧）

- **语法**：`/workflow import <路径>`；路径带空格用双引号，必须是绝对路径（相对路径 → `err.importPathAbsolute`）。其余输入不受影响。
- **行为**：读该文件（≤4 MiB 上限；不存在/读不了/超限/头部缺失各有 error 文案：`import.fileMissing/fileUnreadable/tooLarge/badHeader`），识别两种头部标记：`/* zcode-workflow`（ZCode 原生）或 `/* dsh-workflow`（本插件），用现有 header 解析器提取 `description/whenToUse/args`；然后**照 §3.2 的新建模式交给当前会话的 Agent 移植**：`agent.followup(移植消息)`，命令立即返回「已交给 Agent」。**不做自动 TS→JS 转译**——类型检查、`interface`、泛型这些交给 Agent 处理，插件只负责把已解析的元数据和降级清单喂给它。
- **移植消息模板**（zh/en，照命令当前语言选择，拿不到时按头部 description 是否含中文）必须包含：源文件绝对路径；解析出的头部 meta（JSON）；降级清单（按本仓库早期一次真实移植实测总结的既定策略）：`agent(名,{system})` → system 并入提示词前缀；`ask<T>()` → `{ schema }` 选项；`world.run` → 派一个只读核对子代理；`report({...})` → 收进返回值；`artifact.*` → 收进返回值并在汇报里说明；`hole/channel/future` → 说明无法对应，请重设计或删除；TS 语法（`interface`/`as const`/泛型）→ 改写成纯 JS。要求 Agent：**先写成草稿** `<项目根>/.dsh/workflow-drafts/<名字>.dwf.js`（kebab-case，重名加 `-2`；照 §9.3，不直接进正式目录），改完用小样本跑通，汇报名字、参数、降级了什么，并提示确认后 `/workflow save <名字>` 存为正式工作流。
- **头部别名**：`lib/header.js` 的定位逻辑接受 `zcode-workflow` 作为 `dsh-workflow` 的同义标记（`HEADER_MARKERS`；解析规则完全一致），这样 Agent 移植时若直接抄原头部也能过解析；列表/运行不受影响。
- **隐私**：模板里加一句「源文件若含个人信息，不要把原文贴进汇报」。
- **导入的路径没有目录范围限制**（用户自己的命令，只做 stat、大小上限与头部解析，正文不执行）——已知取舍，记录在 HOST-NOTES。


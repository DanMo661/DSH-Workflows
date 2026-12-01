# DSH-Workflows 接口约定（v0.1）

> Host 侧（`index.js`、`lib/`）和界面侧（`client.js`）都按这份文档实现。要改这里的任何一条，先跟 lead 说，不要单方面改。
> 背景和调研结论见桌面上的 `DSH交接文档-20261201.md` 第 2、3 节，里面有每条 API 的出处。

## 1. 目标

让 DSH 有 ZCode 那样的「工作流」：把编排脚本存成文件，带参数重跑，在一个页面里管理。行为尽量照 ZCode 原生：

- **新建走对话**：`/workflow <需求>`，Agent 写脚本文件并试跑。
- **管理页照 ZCode 的工作流中枢**：列表、运行（填参数）、详情（脚本只读）、运行历史、删除、提升为全局。
- **跑完结果回到对话里，由模型汇报**。用 DSH 原生后台 job 的结算唤醒，不另造轮子。

第一版不做：失败后续跑、修订重跑、定时触发、实时推送、脚本编辑器、按 `whenToUse` 自动触发。

## 2. 工作流文件

- 文件名 `<名字>.dwf.js`。名字规则 `[a-z0-9][a-z0-9-]{0,63}`。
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
| `list` | 同上 |
| `run <名字> [参数=值 …]` | 在当前会话运行已保存的工作流 |
| `<名字> [参数=值 …]` | 第一个 token 是已保存的名字，且其余 token 都能解析成合法参数时，等于 `run` |
| `delete <名字>` | 删除。项目级优先，只有全局有就删全局。删的是文件，返回被删路径 |
| `save <名字>` | 把本会话里最近一次成功的 `workflow` 工具调用存成 `<名字>`。做不到就返回 error 说明原因，见 3.3 |
| 其他任何文本 | **新建流程**，见 3.2 |

### 3.1 参数解析

- 形如 `key=value`。按头部声明的 `type` 转换：`number` 必须是有限数，`boolean` 只认 `true` / `false`，`json` 用 `JSON.parse`，`string` 原样。
- 缺必填参数、出现未声明的 key、转换失败，都返回 `{ kind: 'error', text }`，text 里说清缺什么、错在哪。
- 有 `default` 的参数没给就用默认值。
- 解析后的 `args` 对象原样传给脚本的 `args`。

### 3.2 新建流程

把用户的需求作为一条用户消息交给当前会话的 Agent，让它照 ZCode 的方式写脚本并试跑。handler 里拼好消息后 `agent.followup(msg)`，立即返回 `{ kind: 'success', text: '已交给 Agent，跑通后会保存为工作流' }`。

消息模板（需求里含中文用中文模板，否则用英文模板；`<项目工作流目录>` 由 Host 算成绝对路径）：

```
请帮我新建一个 DSH 工作流，需求如下：
<需求>

做法：
1. 把工作流脚本写成文件，放在 <项目工作流目录>/<名字>.dwf.js。名字用 kebab-case 的英文。
   文件格式：第一段是块注释头，首行必须是 `/* dsh-workflow`，里面写 YAML：
   description（必填）、whenToUse（可选）、args（可选；每个参数写 type、required、default、description，
   type 只能是 string、number、boolean、json）。
   头后面是纯 JS 脚本正文，只能用全局的 agent、parallel、pipeline、phase、log、args；
   不要写 export const meta；结尾 return 一个可 JSON 化的结果。
   需求里会变的输入做成 args 参数，不要写死。
2. 写完后，把整个文件内容原样作为 workflow 工具的 script 参数运行一次来验证，
   meta 用 { name: <文件名去掉 .dwf.js>, description: <头部的 description> }，args 用示例值。
   跑不通就改文件再跑，直到跑通。会起子智能体的工作流验证时用尽量小的样本。
3. 最后告诉我：工作流名字、每个参数的含义、怎么再次运行（/workflow <名字> 参数=值）。
```

### 3.3 `save <名字>`

备用的保存方式。优先级从高到低：

1. 能从会话日志读到本会话最近一次 `workflow` 工具调用的 `arguments`（含 `script`、`meta`、`args`），且对应运行是成功结束的，就把它写成文件。头部的 `args` 声明从调用时的 `args` 示例值推断类型。
2. 读不到就返回 error，text 说明「没能从会话记录里取到脚本，请让 Agent 直接写文件」。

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
- 命令立即返回 `{ kind: 'success', text: '已启动工作流 <名字>，进度看会话里的运行节点，跑完会在这里汇报。' }`。
- 每次运行写一条运行记录，见第 5 节。

## 4. HTTP 路由

全部挂在 `/api/dsh-workflows` 下，用 `ctx.connection.fetch.register`。方法只用 `GET` 和 `POST`。请求和响应都是 JSON。

出错时返回 4xx 或 500，响应体是 `{ "error": { "code": "<机器可读>", "message": "<给人看的>" } }`。`code` 至少包括：`invalid_name`、`not_found`、`invalid_args`、`invalid_workflow`、`exists`、`forbidden_path`、`internal`。

安全：

- `cwd` 必须是绝对路径。
- 所有文件路径都必须落在两个工作流目录之内，解析后核对，挡住 `..` 和符号链接逃逸。
- 名字先过正则再拼路径。

| 方法 路径 | 入参 | 出参 |
|---|---|---|
| `GET /api/dsh-workflows/health` | 无 | `{ ok: true, version }` |
| `GET /api/dsh-workflows/list` | 查询串 `cwd` | `{ projectRoot, globalRoot, items: WorkflowInfo[] }` |
| `GET /api/dsh-workflows/get` | 查询串 `cwd`、`name`、`scope` | `WorkflowInfo & { script }` |
| `GET /api/dsh-workflows/runs` | 查询串 `name`（可选）、`limit`（默认 50，最大 200） | `{ items: RunRecord[] }`，新的在前 |
| `POST /api/dsh-workflows/run` | `{ cwd, name, args }` | `{ ok, runId, jobId, sessionId }` |
| `POST /api/dsh-workflows/create` | `{ cwd, brief }` | `{ ok, sessionId }` |
| `POST /api/dsh-workflows/delete` | `{ cwd, name }` | `{ ok, path }` |
| `POST /api/dsh-workflows/promote` | `{ cwd, name }` | `{ ok, path }` |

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
  summary?: string         // 结果或错误的开头，最多 2000 字符
}
```

各路由的行为：

- `list`：`cwd` 所属项目根下的 `.dsh/workflows/*.dwf.js` 加全局目录。按名字排序，项目级排在全局前面。
- `get`：带 `script` 原文。`scope` 省略时按「项目级优先」解析。
- `run`：在 `cwd` 的**新会话**里运行，照 ZCode「在项目的新会话里运行」。
  1. `ctx.get('sessionController').create({ cwd })` 建会话，返回的 `sessionId` 可能和请求的不同，以返回为准。
  2. `resolveAgent(sessionId)` 拿 agent。
  3. `ctx.get('workspaceRegistry')` 存在时 `resolveByPath(cwd)` 然后 `attachSession(sessionId)`，失败只记日志。
  4. `ctx.get('sessionTitle')` 存在时 `rename(agent.session, '工作流：<名字>')`。
  5. 用 `agent.inject(用户消息)` 放一条「运行工作流 <名字>，参数 …」进去，不唤醒模型。这样模型被结算唤醒时知道上下文。
  6. 调 3.4 的运行逻辑。
- `create`：同样建新会话，然后 `agent.followup(新建流程的消息)`，返回 `sessionId`，界面负责跳过去。
- `delete`：项目级优先；只有全局有就删全局；都没有返回 `not_found`。
- `promote`：把项目级的工作流复制到全局目录。全局已有同名返回 `exists`。

## 5. 运行记录

- 存在 `<DSH_HOME>/dsh-workflows/runs.json`，一个数组，原子写，最多留 200 条。
- 启动时写 `running`；监听引擎事件 `workflow/end`，按 `info.id === runId` 对上，更新 `status`、`endedAt`。`stopReason` 的映射：`completed` 对 `completed`，`cancelled` 对 `cancelled`，`error` 对 `failed`。
- `summary` 能拿到就存，拿不到留空。
- 插件重启后仍在 `running` 的记录，标成 `failed`，`summary` 写「插件重载，运行已中断」。

## 6. 界面

挂载方式，出处见交接文档 2.5：

- `main` 槽，key `workflows`。
- `sidebar.panellist`，id `workflows`，`order: 11`（自动化任务是 10，我们紧跟在它后面），label「工作流」/ "Workflows"。图标自绘。
- 多语言 `ctx.locale.register('dsh-workflows', { zh, en })`，`zh`、`en` 都必须有，文案放 `locale/zh.json`、`locale/en.json`。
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

## 7. 分工和写范围

| 人 | 能写 | 不能写 |
|---|---|---|
| Host 侧 | `index.js`、`lib/**`、`test/host/**`、`docs/HOST-NOTES.md` | 其余一切 |
| 界面侧 | `client.js`、`locale/**`、`icon.svg`、`test/client/**`、`test/vendor/**`（不入库） | 其余一切 |
| lead | `package.json`、`cordis.patch.yml`、`test/run.cjs`、`docs/CONTRACT.md`、`README*`、`.gitignore` | |

- 两侧都**不要**跑 `git commit` / `git add`，lead 统一整合提交。只读的 `git status`、`git diff` 可以。
- 需要改约定里的任何一条，发消息给 lead。
- 测试文件命名 `*.test.js` 或 `*.test.cjs`，放在各自的目录下，由 `test/run.cjs` 统一跑。客户端测试自己搭环境，react 等测试专用依赖放 `test/vendor/`（已 gitignore），参考 `D:\Work_Project\dsh-status-capsules\test\harness.js` 的做法，那个仓库只读。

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

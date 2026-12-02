<div align="center">

<img src="icon.svg" width="88" height="88" alt="DSH-Workflows" />

# DSH-Workflows

**给 DeepSeek Harness 加上 ZCode 那样的工作流**

存成文件的工作流 · 带参数重跑 · 一个页面全管

[![License](https://img.shields.io/badge/license-MIT-2da442)](LICENSE)
[![Version](https://img.shields.io/badge/version-0.4.1-4D6BFE)](package.json)

**简体中文** · [English](README.en.md)

</div>

## 它长什么样

<div align="center">
  <img src="assets/card-timeline-light.png" width="40%" alt="会话里的工作流卡片" />
  <img src="assets/page-detail-light.png" width="58%" alt="自动化任务页里的工作流页签" />
</div>

## 一览

| | 功能 | 一句话 |
| --- | --- | --- |
| 📝 | [新建](#新建工作流) | 一句话说出需求，Agent 写好脚本并试跑 |
| ▶️ | [运行](#运行) | `/workflow 名字 参数=值`，进度在会话里，跑完自动汇报，运行中可以停 |
| 🗺️ | [运行卡片](#运行) | 阶段轨道加子智能体芯片，照 ZCode 的工作流实例 |
| 🗂️ | [工作流页](#工作流页) | 列表、参数、运行历史、删除，就在自动化任务那一页里 |
| 📁 | [项目级和全局](#工作流文件) | 项目里的跟着仓库走，常用的放全局 |
| 🔁 | [导入](#新建工作流) | `/workflow import <路径>`，把 ZCode 的工作流移过来 |

## 新建工作流

在对话里输入 `/workflow <需求>`。Agent 先把工作流写成草稿，放在当前项目的 `.dsh/workflow-drafts/`，用小样本跑通，再告诉你名字和每个参数的含义。你看完觉得没问题，再用 `/workflow save <名字>` 存成正式工作流；草稿不会自动转正。

已经有 ZCode 的工作流（`.dwf.ts` 文件），用 `/workflow import <绝对路径>` 移过来，路径带空格就用双引号括起来。插件读好文件头，Agent 在对话里把它移植成 DSH 的写法，先存成草稿并用小样本跑通，再告诉你改了哪些地方；确认后用 `/workflow save <名字>` 存为正式工作流。

已经存过的，`/workflow <名字> 参数=值` 就能再跑。`/workflow` 不带参数列出全部，`/workflow delete <名字>` 删除。

## 运行

在哪个会话里启动，运行就挂在哪个会话。对话里是一张工作流卡片，照 ZCode 的工作流实例：头部是状态和「N 个阶段 · M 个子智能体」，下面是横向的阶段轨道，**每个阶段节点正下方竖挂它自己的子智能体芯片**，运行中的可以就地停止，点芯片能看耗时、打开它的会话。「脚本」在头部右侧，点开看这次运行的日志。跑完后结果回到对话里，由模型汇报。

运行中，卡片头部有「停止」：尽力把还在跑的子智能体停下，已经完成的子智能体的结果保留，这次运行随后结算为失败或停止。运行结束后，头部下面显示「耗时 · 子智能体数 · 阶段数」，卡片上还有「再次运行」和「在对话里修订」两个入口：前者用这次的参数预填运行对话框，后者在对话里让 Agent 修订这个工作流。

<div align="center">
  <img src="assets/card-running-light.png" width="62%" alt="运行中的工作流卡片" />
</div>

## 工作流页

「自动化任务」页的标题旁边多了一个「工作流」页签，侧栏那一行叫「自动化与工作流」。点进去，左边是当前项目加全局的列表，右边是详情：说明、`whenToUse`、参数表、只读的脚本、运行历史。说明、`whenToUse` 和参数表可以直接改，增删参数行也行，改完点「保存元数据」写回文件，脚本正文不动。

点「运行」填参数，会在该项目的新会话里跑，启动后直接跳过去。项目级的工作流可以「提升为全局」，换个项目也能用。运行历史里的每一条有两个入口：「再次运行」用那次运行的参数预填运行对话框，「在对话里修订」到对话里让 Agent 改这个工作流。点开其中一条，右侧是这次运行的纵向时间线：每个阶段一节，每个子智能体一个节点。

<div align="center">
  <img src="assets/sidebar-automations-light.png" width="62%" alt="侧栏与自动化任务页" />
</div>

<div align="center">
  <img src="assets/run-dialog-light.png" width="49%" alt="运行对话框" />
  <img src="assets/page-detail-dark.png" width="49%" alt="深色主题下的工作流页" />
</div>

## 工作流文件

一个工作流一个文件，照 ZCode 的写法：头部声明说明和参数，后面是脚本。

```js
/* dsh-workflow
description: 审查指定的文件，只报告不修改
args:
  focus:
    type: string
    required: true
    description: 审查重点
*/
phase('审查')
const report = await agent(`只审查这个问题：${args.focus}，列出发现，不要改文件`, { label: 'reviewer' })
return { report }
```

- 存放位置：项目级 `<项目>/.dsh/workflows/`，全局 `<DSH_HOME>/workflows/`——`DSH_HOME` 依次取 profile 配置的 home、`DSH_HOME` 环境变量，都没有才是 `~/.dsh`。同名时项目级优先。运行记录和时间线写在 `<DSH_HOME>/dsh-workflows/`；项目不在 git 仓库里时，草稿放 `<DSH_HOME>/workflow-drafts/`。
- 脚本能用的只有 `agent`、`parallel`、`pipeline`、`phase`、`log`、`args`，和 DSH 自带的工作流工具一样。
- 参数类型：`string`、`number`、`boolean`、`json`，可以设必填和默认值。

## 安装

**让 DSH 会话里的 Agent 装**（最省事）：

```
请用 plugin_manager 的 install_bundle 安装 https://github.com/DanMo661/DSH-Workflows
```

**图形界面**：插件管理 → 添加插件，粘贴仓库地址。

**命令行**：

```bash
dsh plugin --profile desktop add github:DanMo661/DSH-Workflows
```

装完**重启 DSH**，再刷新页面。

## 兼容性与限制

- 在 DeepSeek Harness 0.2.2-rc.5（Windows 桌面版）上开发并实测，Node 用的是 DSH 自带的那份。
- 脚本在本机执行。只运行你信得过的，项目里别人的工作流文件，不看别跑。
- 新建需要 Agent 有写文件的权限，仅可查看模式下写不了。
- 导入 ZCode 工作流不是自动转译：由 Agent 在对话里移植。ZCode 特有的写法（`system` 提示词、`world.run`、`artifact`、`hole` 等）会降级成 DSH 的等价做法，没有对应的会请你重新设计。
- 运行消耗模型额度：每个子智能体各算各的，跑完还有一轮汇报。
- 「停止」尽力而为：优先取消后台任务，必要时中断在跑的子智能体；已完成的子智能体结果保留，这次运行随后结算为失败或停止。需要 DSH 的后台任务/子智能体服务在位。
- `/workflow save <名字>` 优先从本会话最近的试跑取脚本；取不到时回落读项目草稿目录里的同名草稿。
- 不支持失败后续跑（断点恢复），所以卡片上没有「恢复运行」。要修订就在对话里让 Agent 改，改完另存或再跑一遍，已经完成的步骤不会自动复用。也不支持定时触发。
- 「工作流」页签和侧栏改名是在官方页面上做的界面集成。DSH 以后改了页面结构，会自动退回一个独立的侧栏入口，功能不受影响。

## 许可

MIT，见 [LICENSE](LICENSE)。交互设计参照智谱的 [ZCode](https://github.com/zai-org/ZCode)，没有复制它的代码。

## 开发

测试用 DSH 自带的 Node 跑 `node test/run.cjs`，覆盖 Host 侧和界面侧。

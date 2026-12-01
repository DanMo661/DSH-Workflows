/**
 * Messages handed to the Agent (CONTRACT.md sections 3.2 and 4).
 *
 * `@deepseek-ai/dsh-llm` cannot be imported from a third-party bundle (ERR_MODULE_NOT_FOUND in
 * the isolated instance, see docs/HOST-NOTES.md), so `userMessage` builds the same frozen shape
 * `createUserMessage` produces: a `user` role message with a fresh id and one text block.
 */
import { randomUUID } from 'node:crypto'
import { formatArgs } from './args.js'
import { t } from './i18n.js'

const CJK = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF\u3000-\u303F\uFF00-\uFFEF]/

/** Whether the text contains Chinese characters (simplified or traditional, with CJK punctuation). */
export function hasChinese(text) {
  return CJK.test(String(text ?? ''))
}

/** Language of the "create a workflow" message: Chinese template when the request has Chinese, else English. */
export function briefLang(brief) {
  return hasChinese(brief) ? 'zh' : 'en'
}

/** A frozen user message, shape-identical to `createUserMessage({ content, source: { kind: 'user' } })`. */
export function userMessage(text) {
  return Object.freeze({
    id: randomUUID(),
    role: 'user',
    content: Object.freeze([Object.freeze({ type: 'text', text })]),
    source: Object.freeze({ kind: 'user' }),
  })
}

/** Context injected into a fresh session before a background run starts there. */
export function runContextMessage(lang, name, args) {
  return userMessage(t(lang, 'msg.runContext', { name, args: formatArgs(args) }))
}

/** Title of the session created for one run. */
export function sessionTitle(lang, name) {
  return t(lang, 'session.title', { name })
}

/**
 * The message that hands a saved workflow to the Agent when the direct start failed for approval:
 * the Agent calls the `workflow` tool inside a normal turn, so the approval prompt has somewhere to go.
 */
export function approvalHandoffMessage(lang, workflow, args) {
  const meta = { name: workflow.name, description: workflow.description, ...(workflow.whenToUse === undefined ? {} : { whenToUse: workflow.whenToUse }) }
  return userMessage(t(lang, 'msg.approvalHandoff', {
    name: workflow.name,
    path: workflow.path,
    meta: JSON.stringify(meta),
    args: formatArgs(args),
  }))
}

const CREATE_ZH = (brief, dir) => `请帮我新建一个 DSH 工作流，需求如下：
${brief}

做法：
1. 把工作流脚本写成文件，放在 ${dir}/<名字>.dwf.js。名字用 kebab-case 的英文。
   文件格式：第一段是块注释头，首行必须是 \`/* dsh-workflow\`，里面写 YAML：
   description（必填）、whenToUse（可选）、args（可选；每个参数写 type、required、default、description，
   type 只能是 string、number、boolean、json）。
   头后面是纯 JS 脚本正文，只能用全局的 agent、parallel、pipeline、phase、log、args；
   不要写 export const meta；结尾 return 一个可 JSON 化的结果。
   需求里会变的输入做成 args 参数，不要写死。
2. 写完后，把整个文件内容原样作为 workflow 工具的 script 参数运行一次来验证，
   meta 用 { name: <文件名去掉 .dwf.js>, description: <头部的 description> }，args 用示例值。
   跑不通就改文件再跑，直到跑通。会起子智能体的工作流验证时用尽量小的样本。
3. 最后告诉我：工作流名字、每个参数的含义、怎么再次运行（/workflow <名字> 参数=值）。`

const CREATE_EN = (brief, dir) => `Please create a new DSH workflow for me. The request is:
${brief}

How to do it:
1. Write the workflow script to a file at ${dir}/<name>.dwf.js. Use a kebab-case English name.
   File format: the first part is a block-comment header whose first line must be \`/* dsh-workflow\`; inside it, write YAML:
   description (required), whenToUse (optional), args (optional; each argument declares type, required, default and description,
   and type may only be string, number, boolean or json).
   After the header comes the plain JavaScript body; it may only use the globals agent, parallel, pipeline, phase, log and args;
   do not write export const meta; end with \`return\` of a JSON-serializable result.
   Make every input of the request that varies an args argument instead of hard-coding it.
2. Once the file is written, run it once to verify: pass the whole file content verbatim as the \`script\` argument of the workflow tool,
   with meta { name: <file name without .dwf.js>, description: <the header's description> } and example values as args.
   If it fails, fix the file and run it again until it passes. When the workflow starts subagents, verify with the smallest sample possible.
3. Finally tell me: the workflow name, what each argument means, and how to run it again (/workflow <name> arg=value).`

/** The "create a workflow" request handed to the Agent; the template language follows the request (3.2). */
export function createWorkflowMessage(brief, projectWorkflowDir) {
  const lang = briefLang(brief)
  const text = (lang === 'zh' ? CREATE_ZH : CREATE_EN)(brief.trim(), projectWorkflowDir)
  return userMessage(text)
}

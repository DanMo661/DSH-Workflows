<div align="center">

<img src="icon.svg" width="88" height="88" alt="DSH-Workflows" />

# DSH-Workflows

**ZCode-style workflows for DeepSeek Harness**

Saved workflow files · rerun with arguments · managed from one page

[![License](https://img.shields.io/badge/license-MIT-2da442)](LICENSE)
[![Version](https://img.shields.io/badge/version-0.4.1-4D6BFE)](package.json)

[简体中文](README.md) · **English**

</div>

## What it looks like

<div align="center">
  <img src="assets/card-timeline-light.png" width="40%" alt="Workflow cards in the conversation" />
  <img src="assets/page-detail-light.png" width="58%" alt="The Workflows tab inside the Automations page" />
</div>

## At a glance

| | Feature | In one line |
| --- | --- | --- |
| 📝 | [Create](#create-a-workflow) | State the need in one sentence; the Agent writes the script and test-runs it |
| ▶️ | [Run](#run) | `/workflow name key=value`; progress lives in the conversation, the result is reported when done, and a running workflow can be stopped |
| 🗺️ | [Run card](#run) | A phase track and one chip per subagent, like ZCode's workflow instance |
| 🗂️ | [Workflows page](#workflows-page) | List, arguments, run history and delete, right inside the Automations page |
| 📁 | [Project and global](#workflow-files) | Keep project ones with the repo, put the everyday ones in the global folder |
| 🔁 | [Import](#create-a-workflow) | `/workflow import <path>` brings a ZCode workflow over |

## Create a workflow

Type `/workflow <what you need>` in a conversation. The Agent first writes the workflow as a draft under the current project's `.dsh/workflow-drafts/`, test-runs it on a small sample, then tells you its name and what each argument means. When you are happy with it, `/workflow save <name>` stores it as a saved workflow; a draft is never promoted on its own.

Already have a ZCode workflow (a `.dwf.ts` file)? Bring it over with `/workflow import <absolute path>`; double-quote the path if it has spaces. The plugin reads the header, then the Agent ports the workflow to DSH's way in the conversation: it stores a draft, test-runs it on a small sample and tells you what it changed. Once you are happy, `/workflow save <name>` stores it as a saved workflow.

Run a saved one again with `/workflow <name> key=value`. Bare `/workflow` lists them all; `/workflow delete <name>` removes one.

## Run

A run belongs to the session it was started in. The conversation shows a workflow card modelled on ZCode's workflow instance: the status and "N phases · M subagents" on top, a horizontal phase track below, and **each phase node carrying its own subagent chips right under it**. Running chips can be stopped in place; click a chip to see how long it took or to open its session. The **Script** chip sits in the header and opens the run's log. When the run ends the result goes back to the conversation and the model reports it.

While a run is going, the card header has **Stop**: it stops the subagents still in flight on a best-effort basis, keeps the results of the subagents that already finished, and the run then settles as failed or stopped. After a run ends, a line under the header shows "elapsed · subagents · phases", and the card gets two more entries: **Run again** prefills the run dialog with this run's arguments, and **Revise in conversation** has the Agent revise the workflow in a conversation.

<div align="center">
  <img src="assets/card-running-light.png" width="62%" alt="A running workflow card" />
</div>

## Workflows page

The Automations page gets a **Workflows** tab right next to its title, and its sidebar row reads **Automations & Workflows**. Inside the tab, the list for the current project plus the global folder is on the left; the details are on the right: description, `whenToUse`, argument table, the read-only script and the run history. The description, `whenToUse` and the argument table are editable, argument rows included; press **Save metadata** to write the changes back to the file. The script body is left untouched.

Press **Run**, fill in the arguments, and the workflow starts in a new session for that project; the page takes you there. A project workflow can be **promoted to global** so it works in every project. Each row of the run history has two entries: **Run again** prefills the run dialog with that run's arguments, and **Revise in conversation** has the Agent revise the workflow in a conversation. Click a run and the right side becomes that run's timeline: one section per phase, one node per subagent.

<div align="center">
  <img src="assets/sidebar-automations-light.png" width="62%" alt="Sidebar and Automations page" />
</div>

<div align="center">
  <img src="assets/run-dialog-light.png" width="49%" alt="The run dialog" />
  <img src="assets/page-detail-dark.png" width="49%" alt="The Workflows page in dark theme" />
</div>

## Workflow files

One workflow per file, shaped like ZCode's: a header that declares the description and the arguments, then the script.

```js
/* dsh-workflow
description: Review the given files and report only, never edit
args:
  focus:
    type: string
    required: true
    description: What to look for
*/
phase('Review')
const report = await agent(`Review only this concern: ${args.focus}. List the findings and do not edit any file.`, { label: 'reviewer' })
return { report }
```

- Locations: project `<project>/.dsh/workflows/`, global `<DSH_HOME>/workflows/` — `DSH_HOME` is, in order, the profile-configured home, the `DSH_HOME` environment variable, then `~/.dsh`. When both exist, the project one wins. Run records and timelines live in `<DSH_HOME>/dsh-workflows/`; when the project is not a git repository, drafts go to `<DSH_HOME>/workflow-drafts/`.
- The script can use `agent`, `parallel`, `pipeline`, `phase`, `log` and `args`, exactly like DSH's built-in workflow tool.
- Argument types: `string`, `number`, `boolean`, `json`, with optional `required` and `default`.

## Install

**Ask the Agent in a DSH session** (easiest):

```
Use plugin_manager's install_bundle to install https://github.com/DanMo661/DSH-Workflows
```

**GUI**: Plugin manager → Add plugin, paste the repository URL.

**Command line**:

```bash
dsh plugin --profile desktop add github:DanMo661/DSH-Workflows
```

Then **restart DSH** and reload the page.

## Compatibility and limits

- Built and tested on DeepSeek Harness 0.2.2-rc.5 (Desktop, Windows), with the Node that ships with DSH.
- Scripts run on your machine. Run only workflows you trust, and read a project's workflow files before running them.
- Creating a workflow needs the Agent to have write access; in read-only mode it cannot write the file.
- Importing a ZCode workflow is not an automatic translation: the Agent ports it in the conversation. ZCode-only constructs (`system` prompts, `world.run`, `artifact`, `hole`, …) are degraded to the DSH equivalent, and the ones with no counterpart are sent back to you for a redesign.
- Runs consume model quota: every subagent is billed on its own, plus one reporting turn at the end.
- "Stop" is best effort: it cancels the background task first and, if needed, interrupts the running subagents; finished subagent results are kept, and the run then settles as failed or stopped. It needs DSH's background-job / subagent services to be present.
- `/workflow save <name>` takes the script from this session's most recent trial run; when that is unavailable it falls back to a draft of the same name in the project's drafts directory.
- No resume after a failed run (no checkpoint recovery), so the card has no "resume" button. To revise a workflow, have the Agent change it in a conversation, then save it under a new name or run it again; finished steps are not reused automatically. No scheduling either.
- The Workflows tab and the sidebar label are integrated into the official page by the UI. If a future DSH release changes that page, the plugin falls back to its own sidebar entry and everything keeps working.

## License

MIT, see [LICENSE](LICENSE). The interaction design follows Zhipu's [ZCode](https://github.com/zai-org/ZCode); none of its code is included.

## Development

Run the tests, which cover the Host side and the UI, with DSH's own Node: `node test/run.cjs`.

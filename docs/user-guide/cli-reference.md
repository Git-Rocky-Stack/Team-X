# Command Reference

Team-X has one command surface: the **Command Palette**, opened with `Ctrl+K` (Windows, Linux) or `Cmd+K` (macOS). You type what you want in plain words and press `Enter` to have it read. `Enter` again runs it. There is no separate command-line tool.

The [Command Palette guide](./command-palette.md) explains how commands are understood, confirmed and undone. This page is the short list.

---

## Commands

These fourteen commands run directly. The words in brackets are yours to fill in; the phrasing is free.

| To do this | Say something like | Asks first |
|------------|--------------------|------------|
| Hire an employee | "Hire a [role]" | |
| Let an employee go | "Fire [employee]" | Yes |
| Promote an employee | "Promote [employee] to [role]" | Yes |
| Create a ticket | "Create a ticket: [title]" | |
| Assign a ticket | "Assign [ticket] to [employee]" | |
| Close a ticket | "Close [ticket]" | Yes |
| Reopen a ticket | "Reopen [ticket]" | |
| Create a project | "Start a project called [name]" | |
| Create a goal | "Add a goal: [title]" | |
| Call a meeting (only the first active employee attends) | "Call a meeting about [topic]" | |
| End a meeting | "End the meeting" | Yes |
| Check on someone or something | "What is [employee] working on?" | |
| Open a view | "Open the audit log" | |
| Search files | "Find [words] in the files" | |

One command does one thing. "Create a ticket and assign it to Alex" is not two commands; it is a request, and goes the way described next.

## Everything else

Anything that is not one of the fourteen goes to an agent. It can look up employees, tickets, projects, meetings, files and events, and it can propose how to split a project, ask to hand work to an employee and review a deliverable, which can reopen a finished ticket. Work it wants to hand out waits in **Autonomy > Approvals**. Some requests ask for confirmation first: the phrases are listed in [Task Planner](task-planner.md#write-side-gate).

It cannot change settings, budgets, runtimes, routines or approvals. Use **Autonomy** and **Settings** for those.

## Opening a view

`/show` opens a view at once, without a model reading the text:

`/show dashboard`, `autonomy`, `org`, `projects`, `tickets`, `meetings`, `chat`, `files`, `telemetry`, `audit`, `models`, `settings`, `user-guide`

## No command-line tool

- There is no `teamx` program to install and nothing to run from a terminal.
- There is no hosted REST API, login or API key, because there is no hosted service. Team-X runs on your computer.
- There is no Python SDK or PowerShell module.

An earlier developer tool, `ai-cli`, was removed because it printed placeholder figures instead of reading real data.

To connect Team-X to other systems, add an **MCP server** in Settings. Employees can then use its tools, within the permissions you give them. See the [Developer Reference](../developer-guide/api-reference.md#mcp-servers).

---

*Last updated: 2026-12-23*

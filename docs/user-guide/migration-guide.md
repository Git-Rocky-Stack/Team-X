# Migration Guide

How to move work into Team-X from another tool.

---

## What to expect

Team-X has **no importer for other tools**. It does not read exports from Jira, Asana, Trello or other agent platforms, and it has no API to write one against. You bring work over by hand, so bring only what is still to be done.

Two things move without retyping:

- **Files.** Upload them in **Files**. Employees can search them, so an old export is still useful as reference.
- **Whole Team-X workspaces.** **Settings → Data** exports a workspace and imports it on another computer. It leaves secrets out, and lists the ones to enter again.

## What maps to what

| In the old tool | In Team-X |
|-----------------|-----------|
| Agent, freelancer, team member | Employee |
| Task, issue, card | Ticket |
| Project, board | Project |
| Epic, objective | Goal |
| Recurring task, scheduled workflow | Routine, in **Autonomy** |
| Status or list | Ticket status: Open, In Progress, Blocked, Done |
| Tags | Ticket labels |
| Attachments | Files |
| Spending limit | Monthly budget, for a workspace, employee, runtime or routine |

Not carried over: comments, past activity, time logs, custom fields and links between issues.

## Steps

1. **Close what is finished.** In the old tool, close or drop anything you no longer need. What is left is your list.
2. **Export a copy.** Save the old tool's export (usually CSV or JSON) and upload it in **Files**, so nothing is lost.
3. **Set up the workspace.** Add a provider in **Settings → Providers**, set the privacy limit in **Settings → Privacy**, and set a budget in **Autonomy → Budgets** before any work starts.
4. **Hire.** Hire one employee for each kind of work on your list. See [Hiring Employees](./hiring-employees.md).
5. **Create projects and goals**, then the tickets. Give each ticket enough detail to be done without asking: what is wanted, what finished looks like, and which file has the background.
6. **Start small.** Assign two or three tickets and read the results before you assign the rest. An employee starts as soon as a ticket is assigned.
7. **Turn the old tool read-only** once the open work is in Team-X, and keep it for its history.

For a large project, describe the whole project once and ask the Command Palette to break it down into tickets. It asks for confirmation before it creates them.

## Check before you switch over

- [ ] Every open item has a ticket, or was dropped on purpose
- [ ] Every ticket has an employee and a priority
- [ ] Reference files are in **Files**
- [ ] Budgets and the privacy limit are set
- [ ] You have read the first results and they are good enough
- [ ] A backup exists (**Settings → Data**)

## Working differently

- **Write more up front.** An employee works from the ticket. A vague ticket costs a round of questions, or a wrong result.
- **Review early.** Look at the first deliverable, not the tenth.
- **Watch Mission Control** instead of holding a status meeting. It shows who is working, what is waiting and what is blocked.
- **Watch the spend.** Employees cost what their models cost. Telemetry shows it by day, employee and model.

## Help

- **Bugs and questions:** [GitHub issues](https://github.com/Git-Rocky-Stack/Team-X/issues)
- **Next:** [Quick Start](./getting-started/quick-start.md)

---

*Last updated: 2026-12-23*

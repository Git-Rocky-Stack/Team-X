# Command Palette

The Command Palette is Team-X's natural-language command surface. Instead of clicking through menus to hire an employee, assign a ticket, or call a meeting, type what you want and press `Enter`: Team-X classifies the intent, resolves the entities, and shows you how it read the command. `Enter` again runs it, with a confirmation gate for destructive actions.

## Overview

- **One keystroke**: `Ctrl+K` (Windows / Linux) or `Cmd+K` (macOS) opens the palette from any view
- **15 intents**: covers the full spectrum of org operations: hire, fire, promote, assign, create, close, reopen, project, goal, meeting, status, navigation, vault search, and a fallback to the conversational agent
- **Local-first**: classification runs through your configured LLM provider; with a model that Ollama runs on this computer, nothing leaves it
- **Destructive-action gate**: fire, close, end-meeting, and promote require an explicit confirm click before the IPC fires
- **History + audit**: every executed command is written to history (recallable with `ArrowUp`) and appended to the audit log as a `command.executed` event

## Opening the Palette

| Action | Shortcut |
|--------|----------|
| Open the palette | `Ctrl+K` (Win/Linux) or `Cmd+K` (macOS) |
| Close the palette | `Esc` |
| Have the command read | `Enter` |
| Run what the palette read | `Enter` again |
| Confirm a destructive command | `Enter` to move to **Confirm**, `Enter` again to run it |
| Cycle history (from empty input) | `ArrowUp` / `ArrowDown` |

Nothing is sent while you type. The first `Enter` sends the text to your model provider, and the palette shows what it understood. An `Enter` that comes before the reading is there, or less than 0.4 seconds after it, does nothing, so no command runs that you have not seen. If you change the text, its reading is dropped, and the next `Enter` reads the new text. `/show` commands need no reading and open at once.

The keybinding is platform-aware and resolves at runtime in `App.tsx`. There is no per-view variation; the palette is global.

## What You Can Say

Team-X classifies your input into one of 15 intents. Each intent has required and optional entity slots; the palette will ask for clarification when an entity is ambiguous and for confirmation when an action is destructive.

| Intent | Examples |
|--------|----------|
| `hire_employee` | "Hire a senior backend engineer", "We need a CTO" |
| `fire_employee` | "Fire James", "Let go of Sarah Chen" |
| `promote_employee` | "Promote Mike to VP Engineering", "Move Sarah to tech lead" |
| `assign_ticket` | "Assign the auth bug to Sarah", "Give the login bug to James" |
| `create_ticket` | "File a ticket for the login crash", "New ticket: optimize the dashboard query" |
| `close_ticket` | "Close the login bug", "Mark the auth bug as done" |
| `reopen_ticket` | "Reopen the login bug", "The login bug is back. Reopen it" |
| `create_project` | "Start a project called Onboarding Redesign", "New project for Q2 launch" |
| `create_goal` | "Add a goal: ship MVP by end of quarter", "Set a goal for 99.9% uptime" |
| `call_meeting` | "Call a meeting about the launch", "All-hands about the Q3 roadmap" |
| `end_meeting` | "End the meeting", "Wrap up the all-hands" |
| `check_status` | "What is everyone working on?", "Show me the team's status" |
| `show_view` | "Take me to projects", "Open the audit log" |
| `search_vault` | "Find the API spec", "Search vault for onboarding docs" |
| `complex_request` | "Why is the frontend team behind schedule?", "Plan the next sprint based on open tickets" |

`complex_request` is the catch-all: anything ambiguous, multi-step, or below the confidence threshold gets routed to the conversational agent (M31's agentic loop). You will never get a hard "I don't understand" response; you will get a thoughtful one.

`create_ticket` also takes a priority, an assignee and a description when you name them. "P0", "urgent" and "blocker" count as Critical, "P1" as High, "P2" as Medium and "P3" as Low. A word it does not know becomes Medium. `create_project` and `create_goal` also take a description. The palette shows all of it before you press `Enter`.

`call_meeting` reads only what the meeting is about. The meeting starts with the first active employee alone, who also chairs it. The palette names them before you run it, and says that all other work waits until you end the meeting. To choose who attends, call it from **Meetings**.

File creation is handled by employee execution tools, not by a dedicated palette intent. A new workspace starts on **Safe**, where employees write no files: choose **Standard** or **Advanced** in **Settings → Extensions** first. Then ask an employee in chat or on a ticket for deliverables such as Markdown briefs, XLSX trackers, DOCX reports, or PPTX updates. Created files appear in the employee workspace and, when vault storage is available, in **Files** and **Autonomy > Artifacts**.

## Destructive Actions

Four intents are gated by an explicit confirmation step:

- `fire_employee`
- `close_ticket`
- `end_meeting`
- `promote_employee`

When the palette classifies one of these, you will see "Confirm destructive action" and a summary line ("Fire Sarah Chen (Senior Frontend Engineer)?") with a red **Confirm** button and a **Cancel** button. `Enter` moves to Confirm, and `Enter` again runs it; `Esc` closes the palette and Cancel clears the command. Non-destructive actions (`hire_employee`, `assign_ticket`, `create_*`) run on the `Enter` after the reading. A small plate says what happened and closes by itself, with an **Undo** button after a ticket is created. A failure stays until you press **Close**.

The gate is enforced in main-process code (`CommandService.execute` rejects without `confirmed: true` on destructive intents). The renderer cannot bypass it.

## Ambiguous Matches

If the entity resolver finds more than one match for a name or reference, the palette asks you to pick:

- "Sarah" with two Sarahs in the org → palette shows both, you click one. If both have the same full name, it adds the job title, and the date they were hired if the title is the same too
- "the auth bug" matching three tickets → palette shows all three (it never shows more than five)
- "frontend engineer" matching multiple roles in the catalog → palette lists the role names

Use `ArrowDown` / `ArrowUp` to navigate the candidate list, `Enter` to select. Your choice takes the place of the unclear words, and the rest of the command stays as you typed it. The palette reads the command again at once, with your choice. When the palette cannot tell which words those are, it leaves the text alone, still uses your choice, and says which one you chose. Editing the command ends the choice, and the palette asks again. Nothing runs until you go on from there. If no match is found, the palette returns `not_found` and you can refine the input or use a more specific reference (e.g., words exactly as they stand in a ticket's title, full names for employees).

## History

Every typed command that runs is written to history (last 20 per workspace, FIFO), whether it succeeds or fails, and persisted in the `command_history` table. Recall:

- Open the palette with empty input
- Press `ArrowUp` to cycle through your last 20 commands, newest first
- `ArrowDown` to cycle forward
- `Enter` to have it read, and `Enter` again to run it, or edit the recalled text first. Recalling a command sends nothing

History also appears in the **Recent commands** panel on Mission Control and in the Dashboard's **Commands** tab. An action you start with a button of the Copilot was not typed, so only **Audit** has it.

## Slash Commands

For navigation without going through the classifier, use the structured `/show` syntax:

| Command | Action |
|---------|--------|
| `/show dashboard` | Open the Dashboard |
| `/show autonomy` | Open Autonomy |
| `/show org` | Open the org chart |
| `/show projects` | Open Projects |
| `/show tickets` | Open Tickets |
| `/show meetings` | Open Meetings |
| `/show chat` | Open Chat |
| `/show files` | Open Files |
| `/show telemetry` | Open Telemetry |
| `/show audit` | Open Audit |
| `/show models` | Open Models |
| `/show settings` | Open Settings |
| `/show user-guide` | Open the User Guide |

Slash commands bypass NLU entirely: no LLM call, instant navigation. Use them when you know exactly where you want to go.

## Troubleshooting

**"It didn't understand me."** Below the confidence threshold (0.5, or 0.8 for the four destructive intents), the classifier falls back to `complex_request` and routes the input to the conversational agent. The agent will either complete the multi-step request or ask a clarifying question. If you want a deterministic intent resolution, rephrase using a verb the classifier recognizes ("hire", "fire", "assign", "create", "close", "call", "end", "show", "find").

**"I want more intents."** The 15-intent set is intentionally tight; it covers the deterministic operations Team-X exposes today. New intents land alongside new IPC handlers. There is no way to add your own without changing the source.

**"The classifier is slow."** Classification cost depends on the configured provider. Local Ollama on a modest CPU can take 1-3 seconds for the first call, faster on subsequent calls (model stays warm). Cloud providers (Anthropic, OpenAI) typically respond in 200-500ms. If latency matters, choose a faster default model for that provider in Settings > Providers.

**"I get malformed JSON errors."** Smaller local models (Ollama 8B parameter range) occasionally produce invalid JSON. The classifier retries once with a "your previous output was not valid JSON" nudge, then falls back to `complex_request`. Switch to a larger model or a cloud provider for higher reliability.

## Privacy

The text of a command goes to the model when you press `Enter`, or choose between several matches. While you type, recall an earlier command or use `/show`, nothing is sent. v3.5.0 and v3.6.0 also sent it whenever you paused typing.

The classifier runs through your company's system-agent provider, the same resolution path as every other model call, so Settings → Privacy applies: if that provider is above your max tier it is refused and the command goes to the agentic loop unclassified (which is held to the same tier). Under **Local Only**, your text goes only to a provider in the Local tier, and not to a model that runs on Ollama's servers ([new after v3.6.0](./configuring-providers.md#ollamas-cloud-models)). Classification gives up after 15 seconds, and is skipped for a company over a budget hard cap; either way the command still runs through the agentic loop.

No phone-home. No analytics. No third-party telemetry. The command palette honors invariant #7, same as the rest of the app.

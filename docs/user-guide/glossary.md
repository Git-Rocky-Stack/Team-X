# Glossary of Terms

**Team-X terminology and concepts**

---

## A

### Agent
An AI entity that autonomously works on tickets. Agents are powered by LLM providers (Anthropic, OpenAI, Ollama, and six more — see [Provider](#provider)) and use tools to read files, write code, run commands, and collaborate with other agents.

**See also:** [Agent Run](#agent-run), [Employee](#employee), [Provider](#provider)

### Agent Run
A single execution of an agent working on a ticket. Agent runs produce a stream of messages, tool calls, and artifacts. Runs have status (running, completed, failed, cancelled), duration, and cost.

**Example:** "Alex completed the agent run in 2 minutes 34 seconds for $0.87."

**See also:** [Agent](#agent), [Ticket](#ticket), [Artifact](#artifact)

### Approval
A governance mechanism requiring operator confirmation before certain actions execute. Approvals prevent runaway spend, unintended file writes, or breaking changes.

**Types:**
- **Budget approval:** Override spending limits
- **Write approval:** Confirm file write operations
- **Routine approval:** Approve routine-generated tickets

**See also:** [Autonomy Control Plane](#autonomy-control-plane), [Budget](#budget)

### Artifact
Output produced by an agent run. Artifacts include code files, documentation, reports, test results, and other deliverables. Artifacts are linked to tickets for traceability.

**Example:** "The agent run produced three artifacts: Button.tsx, Button.test.tsx, and test-results.txt."

**See also:** [Agent Run](#agent-run), [Ticket](#ticket), [Files & Deliverables](#files--deliverables)

### Assignee
The employee primarily responsible for completing a ticket. Each ticket has one assignee but may have multiple participants.

**See also:** [Participant](#participant), [Ticket](#ticket)

### Autonomy Control Plane
Team-X's governance and runtime health system. Includes runtimes, routines, budgets, approvals, MCP servers, and the Doctor diagnostic tool.

**Components:**
- **Runtimes:** Execution environments for agents
- **Routines:** Automated recurring tasks
- **Budgets:** Spend limits and tracking
- **Approvals:** Governance workflows
- **MCP Servers:** Model Context Protocol extensions
- **Doctor:** Health diagnostics

**See also:** [Runtime](#runtime), [Routine](#routine), [Budget](#budget)

---

## B

### Backup Operator
A secondary operator authorized to manage a workspace during the primary operator's absence. Used for shift handoffs and vacation coverage.

**See also:** [Operator](#operator), [Shift Handoff](#shift-handoff)

### Budget
A spend limit controlling costs. Team-X has multiple budget layers:

- **Monthly budget:** Maximum spend per workspace per month
- **Employee, runtime or routine budget:** Maximum spend per month for that one

Budgets enforce hard stops (no further work) or warnings (notify but allow work).

**See also:** [Autonomy Control Plane](#autonomy-control-plane), [Approval](#approval)

---

## C

### Command Palette
NLU-driven command interface (Ctrl+K / Cmd+K) for natural language interaction with Team-X. Use to create tickets, hire employees, check status, and perform actions.

**Examples:**
- "Create a ticket for fixing the login bug"
- "Show me all open tickets assigned to Alex"
- "What's our spend this month?"

**See also:** [Natural Language Understanding](#natural-language-understanding-nlu), [Ticket](#ticket)

### Company
See [Workspace](#workspace).

### Copilot
Team-X's proactive intelligence analyzer. Copilot monitors system state, surfaces insights, and recommends optimizations. Insights are categorized as Critical, Warning, and Info.

**Insight types:**
- **Operational:** System health, failures, performance
- **Cost:** Spend anomalies, budget alerts
- **Org:** Team structure, staffing, and reporting lines
- **Workflow:** Process improvements, blocked work
- **Anomaly:** Unusual patterns and outliers worth a closer look

**See also:** [Insight](#insight)

---

## D

### Dependency
Something a ticket is waiting for. Team-X has no dependency links between tickets. Set the ticket's status to **Blocked** and say what it waits for in the discussion.

**See also:** [Ticket](#ticket), [Task Planner](#task-planner)

### Doctor
Diagnostic tool in the Autonomy Control Plane. Doctor performs comprehensive health checks, identifies issues, and recommends fixes.

**Checks:**
- Database integrity
- Recovery readiness
- Runtime posture
- Secrets status
- Provider health
- MCP health
- Budget blockers

**See also:** [Autonomy Control Plane](#autonomy-control-plane), [Runtime](#runtime)

---

## E

### Employee
An AI agent with a curated role, specialized skills, personality traits, and work style. Employees are hired to work on tickets.

**Examples:**
- Full Stack Engineer (React, TypeScript, Node.js)
- UI/UX Designer (Figma, design systems)
- Product Manager (roadmaps, user stories)
- QA Engineer (testing, automation)

**See also:** [Agent](#agent), [Role](#role), [Ticket](#ticket)

---

## F

### Files & Deliverables
Workspace storage for artifacts and deliverables, in one list per workspace.

**Contents:**
- Artifacts from agent runs
- Shared templates and libraries
- Client deliverables
- Documentation

**See also:** [Artifact](#artifact), [Vault](#vault)

---

## I

### Insight
A proactive recommendation surfaced by Copilot. Insights identify opportunities, risks, and optimizations.

**Categories:**
- **Critical (red lamp):** Immediate action required
- **Warning (amber lamp):** Attention needed soon
- **Info (unlit lamp):** Informational, no action required

**See also:** [Copilot](#copilot)

---

## M

### MCP (Model Context Protocol)
Open standard for extending LLM capabilities with external tools and data sources. Team-X supports MCP servers for database queries, web browsing, file system access, and custom integrations.

**Examples:**
- **database-query:** SQL queries on local databases
- **filesystem:** Extended file operations
- **web-search:** Search the web from agents

**See also:** [MCP Server](#mcp-server), [Autonomy Control Plane](#autonomy-control-plane)

### MCP Server
An implementation of the Model Context Protocol that extends agent capabilities. MCP servers provide tools, resources, and prompts to agents.

**Management:**
- Add/remove servers in Settings → Extensions
- Configure connection settings
- Monitor server health

**See also:** [MCP](#mcp-model-context-protocol), [Tool](#tool)

### Mission Control Dashboard
The main dashboard showing real-time operations overview. Displays live runs, open and blocked work, approvals, and Copilot insights.

**Panels:**
- Employee queues
- Agent runs
- External runtimes
- Copilot insights
- Recent commands
- Proactive controls
- Telemetry, all time

**See also:** [Copilot](#copilot), [Agent Run](#agent-run)

### Multi-Workspace
Running several company workspaces in one app. Used for agencies managing multiple clients or portfolios with separate products.

**Features:**
- Data isolation between workspaces
- One switcher in the top bar
- Templates to start a new workspace from an existing one

**See also:** [Workspace](#workspace), [Shared Policy](#shared-policy)

---

## N

### Natural Language Understanding (NLU)
Team-X's ability to understand and process natural language commands via the Command Palette. NLP interprets intent, extracts parameters, and executes appropriate actions.

**See also:** [Command Palette](#command-palette)

---

## O

### Operator
A human user managing a Team-X workspace. Operators hire employees, create tickets, approve work, and govern the workspace.

**Responsibilities:**
- Hire and manage employees
- Create and prioritize tickets
- Approve budgets and write operations
- Monitor Copilot insights
- Configure governance policies

**See also:** [Employee](#employee), [Workspace](#workspace)

---

## P

### Participant
An employee added to a ticket for collaboration, not as the primary assignee. Participants receive notifications and can contribute to ticket threads.

**Participant wake semantics:** Adding an employee as a participant "wakes" them and notifies them of ticket activity. Someone you remove stays off the ticket until you add them again or give them the ticket.

**See also:** [Assignee](#assignee), [Ticket](#ticket), [Employee](#employee)

### Provider
An AI model provider that powers agents. Team-X supports nine provider kinds: Ollama (local), Anthropic, OpenAI, Google (Gemini), OpenRouter, Groq, Together AI, Fireworks AI, and any OpenAI-compatible endpoint (`custom-openai`). Native GGUF models in the Models tab are not a provider kind — Ollama is the local agent-provider path.

**Comparison (three common choices):**
| Provider | Models | Strength | Cost |
|----------|--------|----------|------|
| Anthropic | Claude Opus, Sonnet, Haiku | Complex reasoning | $$ |
| OpenAI | GPT models | Balanced | $ |
| Ollama | LLaMA, Mistral (local) | Privacy, free | Free |

**See also:** [Agent](#agent), [Runtime](#runtime)

---

## R

### Role
A curated persona defining an employee's skills, personality, and work style. Team-X offers 57 pre-configured roles across engineering, design, product, marketing, data, and operations.

**Role components:**
- **Skills:** Technical capabilities (e.g., React, Python, SQL)
- **Personality:** Communication style and approach
- **Work style:** Speed vs. quality preference, async vs. sync

**Examples:**
- Full Stack Engineer
- UI/UX Designer
- Product Manager
- Data Analyst
- DevOps Engineer

**See also:** [Employee](#employee)

### Routine
Automated recurring tasks executed on a schedule. Routines perform periodic work like code reviews, data syncs, security scans, and reports.

**Configuration:**
- **Schedule:** Every day, every week, or every few minutes
- **Ticket:** The title, description, assignee, priority and labels of the ticket it opens
- **Budget cap:** Maximum spend per routine per month, set in Autonomy → Budgets

**See also:** [Autonomy Control Plane](#autonomy-control-plane), [Budget](#budget)

### Runtime
The execution environment for an agent. Runtimes provide tools, file access, and command execution capabilities.

**Kinds:**
- **Built-in:** Runs inside Team-X on the providers and models you have set up
- **Command line:** Starts a local program in a working directory
- **HTTP:** Sends work to a runtime behind a URL
- **Codex, Claude Code, Cursor:** Use that tool, through a launch command or an endpoint URL

Set up in Autonomy → Runtimes, and bound there to a workspace or an employee.

**See also:** [Agent](#agent), [Autonomy Control Plane](#autonomy-control-plane)

---

## S

### Shared Policy
A written document that you upload to every workspace. Team-X has no policy feature that spans workspaces.

**Components:**
- Budget policies
- Security policies
- Employee policies
- Documentation policies

**See also:** [Multi-Workspace](#multi-workspace), [Workspace](#workspace)

### Shift Handoff
Knowledge transfer process between operators. Handoffs ensure operational continuity during vacations, schedule changes, or role transitions.

**Components:**
- Pre-handoff validation (Doctor check)
- Handoff documentation (workspace state, active issues, routines)
- Live handoff session (walkthrough and Q&A)
- Post-handoff reintegration (debrief and lessons learned)

**See also:** [Backup Operator](#backup-operator), [Doctor](#doctor)

---

## T

### Task Planner
Breaks a large piece of work into subtasks and suggests who should take each one. Nothing is assigned until you approve it in **Autonomy > Approvals**; the approval creates the ticket and starts the employee.

**Input:** What you want done, and the project it belongs to
**Output:** Subtasks with their order, priority and a suggested assignee

**Example:** "Build a React dashboard" becomes a list of subtasks, each waiting for your approval

**See also:** [Ticket](#ticket), [Dependency](#dependency)

### Ticket
A work unit assigned to an employee. Tickets contain requirements, context, assignee, participants, and status.

**Lifecycle:**
1. **Open:** Created but not started
2. **In Progress:** Agent actively working
3. **Blocked:** Waiting for a person or an unmet precondition
4. **Done:** Completed and approved

**Components:**
- Title and description
- Assignee (primary owner)
- Participants (collaborators)
- Priority (Low, Medium, High, Critical)
- Status (current state)

**See also:** [Agent Run](#agent-run), [Assignee](#assignee), [Participant](#participant), [Dependency](#dependency)

### Tool
A capability available to agents during agent runs. Tools enable agents to read files, write files, run commands, search the web, and interact with MCP servers.

**Built-in tools:**
- **Read:** Read file contents
- **Write:** Create or modify files
- **Bash:** Execute shell commands
- **Search:** Search codebase
- **Grep:** Search file contents

**MCP tools:** Extended tools provided by MCP servers (database queries, web search, etc.)

**See also:** [Agent](#agent), [MCP Server](#mcp-server), [Runtime](#runtime)

---

## V

### Vault
The file storage of one workspace, shown in **Files**. Every file has a SHA256 fingerprint. Vaults are not shared between workspaces.

**See also:** [Files & Deliverables](#files--deliverables), [Multi-Workspace](#multi-workspace)

---

## W

### Workspace
A company container containing employees, tickets, budgets, routines, and deliverables. Workspaces isolate data and resources for different projects or clients.

**Workspace contains:**
- Employees
- Tickets
- Projects
- Budgets
- Runtimes
- Routines
- Files and deliverables
- Audit trail

**Use cases:**
- **Single workspace:** Personal projects or single company
- **Multiple workspaces:** Agency managing multiple clients

**See also:** [Multi-Workspace](#multi-workspace), [Company](#company)

---

## Common Acronyms

| Acronym | Full Term | Definition |
|---------|-----------|------------|
| **AI** | Artificial Intelligence | Computer systems performing tasks requiring human intelligence |
| **API** | Application Programming Interface | Set of protocols for building software |
| **CLI** | Command Line Interface | Text-based interface for interacting with software |
| **CSV** | Comma-Separated Values | File format for tabular data |
| **FTE** | Full-Time Equivalent | Workload equivalent to one full-time employee |
|**JSON** | JavaScript Object Notation | Lightweight data interchange format |
| **LLM** | Large Language Model | AI model trained on vast text corpora |
| **MCP** | Model Context Protocol | Open standard for extending LLM capabilities |
| **NLU** | Natural Language Understanding | AI capability to interpret human language |
| **NPM** | Node Package Manager | Package manager for JavaScript |
| **PDF** | Portable Document Format | File format for documents |
| **RACI** | Responsible, Accountable, Consulted, Informed | Matrix for defining roles in projects |
| **ROI** | Return on Investment | Measure of profitability of an investment |
| **SaaS** | Software as a Service | Software delivery model via cloud |
| **SQL** | Structured Query Language | Language for managing databases |
| **SSH** | Secure Shell | Protocol for secure network communication |
| **UI** | User Interface | Visual interface for interacting with software |
| **UX** | User Experience | Overall experience of using a product |
| **VM** | Virtual Machine | Emulated computer system |

---

## Keyboard Shortcuts

See [keyboard-shortcuts.md](./keyboard-shortcuts.md) for the complete, authoritative keyboard-shortcut reference. The two global shortcuts are `Ctrl+K` / `Cmd+K` (Command Palette) and `Ctrl+Shift+K` / `Cmd+Shift+K` (Copilot drawer).

---

**Still confused?** Check the [Comprehensive User Guide](./comprehensive-user-guide.md) for detailed explanations, or the [Quick Start Guide](./getting-started/quick-start.md) for hands-on introduction.

---

*Last updated: 2026-12-26*

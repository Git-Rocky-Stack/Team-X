# Quick Start Guide

**Get up and running with Team-X in 15 minutes**

---

## Welcome to Team-X

Team-X is your AI-powered workforce desktop application. Hire AI employees with curated roles, assign work through tickets, and watch as agents collaborate autonomously while you maintain oversight through Mission Control.

**What you'll accomplish in this guide:**
1. Install and launch Team-X
2. Create your first workspace
3. Hire your first employee
4. Create and complete your first ticket
5. Navigate Mission Control Dashboard

**Time required:** 15 minutes

---

## Step 1: Install Team-X (2 minutes)

### Download

1. Visit [github.com/Git-Rocky-Stack/Team-X/releases](https://github.com/Git-Rocky-Stack/Team-X/releases)
2. Select your operating system:
   - **Windows 10/11:** Download `Team-X-<version>-Setup-x64.exe`
   - **macOS 13+ (Intel):** Download `Team-X-<version>-x64.dmg`
   - **macOS 13+ (Apple Silicon):** Download `Team-X-<version>-arm64.dmg`
   - **Linux:** Download `Team-X-<version>-x86_64.AppImage` (or `Team-X-<version>-amd64.deb`)

### Install

**Windows:**
```
Double-click Team-X-<version>-Setup-x64.exe
→ Click "Install" → Wait for installation → Click "Finish"
```

**macOS:**
```
Double-click Team-X-<version>-x64.dmg (Intel) or Team-X-<version>-arm64.dmg (Apple Silicon)
→ Drag Team-X to Applications folder
→ Open the Applications folder → Double-click Team-X
```

> **macOS stops the first start**, because Team-X has no Apple certificate yet. Do not move it to the Trash. [macOS does not open Team-X](../troubleshooting.md#macos-does-not-open-team-x) has the steps, also for "Team-X" is damaged.

**Linux (AppImage):**
```
chmod +x Team-X-<version>-x86_64.AppImage
./Team-X-<version>-x86_64.AppImage
```

> **No extra packages needed.** From v3.5.0, the AppImage starts on a stock Ubuntu 22.04 / 24.04 desktop as is.
>
> **On v3.4.0 or earlier**, the AppImage needs **FUSE 2**, which modern Ubuntu no longer installs by default (24.04 renamed the package to `libfuse2t64`). Pick either path:
>
> - **No install (quickest):** `./Team-X-<version>-x86_64.AppImage --appimage-extract-and-run`
> - **Install FUSE 2 once:** Ubuntu 24.04 → `sudo apt install libfuse2t64` · Ubuntu 22.04 / Debian → `sudo apt install libfuse2` · Fedora → `sudo dnf install fuse-libs`

**Linux (.deb, no FUSE required):**
```
sudo apt install ./Team-X-<version>-amd64.deb
```

### First Launch

1. Team-X opens straight away. There is no account and no sign-in
2. It starts with a sample workspace, **Strategia-X**, that has two employees
3. Open **Settings → Providers** and set up a model service: switch on Ollama, or add a cloud provider with its API key

---

## Step 2: Create Your First Workspace (2 minutes)

Your workspace is your company, where employees work, tickets are tracked, and budgets are managed.

### Workspace Configuration

Click the workspace switcher at the left of the top bar, then **Create workspace**:

- **Start with:** a blank workspace, or a template
- **Workspace name:** your company or project name
- **Slug:** a short name, filled in for you

### Click "Create workspace"

The new workspace opens as soon as it exists.

**Set a budget.** Open **Autonomy → Budgets**, click **Create Budget**, and enter a **Monthly cap, USD**. It caps what your LLM provider can bill you through Team-X. $100 is a reasonable start while learning.

---

## Step 3: Hire Your First Employee (3 minutes)

Employees are AI agents with curated roles. Each employee has specialized skills, personality traits, and work styles.

### Hire Your First Employee

1. Click **Hire** at the top of the **Team** rail on the right
2. **Select a role.** Roles are grouped by seniority; type in **Search roles** to narrow the list
3. Enter an **Employee name**, such as Alex
4. Optionally choose who they report to
5. Click **Confirm Hire**

**Recommended First Hire:** Senior Fullstack Engineer (most versatile for general tasks)

### Verify Your Employee

Alex appears in the Team rail. An idle employee has no lamp; one who is busy shows a blue **Working** lamp. Click the name to open a chat.

### Decide What Employees May Do

A new workspace starts on the **Safe** permission level: employees may read Documents, but not write files or run commands. Alex can still answer with the code in the ticket. To get files, and tests that were really run, choose **Standard** in **Settings → Extensions → Extension permissions** first.

---

## Step 4: Create Your First Ticket (3 minutes)

Tickets are how you assign work to employees. A ticket has a title, description, assignee, and priority.

### Create a New Ticket

1. Open **Tickets** in the left rail, or press `Ctrl+K` / `Cmd+K` and type `/show tickets`
2. Click **Create Ticket**
3. Fill in the details:
   - **Title:** Create a simple React component
   - **Description:** what you need, for example:
     ```
     Create a React button component with the following:
     1. Props: text (string), onClick (function)
     2. Styled with Tailwind CSS
     3. Include hover and active states
     4. Write unit tests using React Testing Library
     5. Add JSDoc comments
     ```
   - **Assignee:** Alex
   - **Priority:** Medium
   - **Due date:** optional
4. Click **Create Ticket**

Your ticket appears in the **Open** column of the board.

---

## Step 5: Run Your First Agent (3 minutes)

There is nothing to start. An assigned employee begins work as soon as the ticket is filed.

### Watch the Work

- In the Team rail, Alex shows a blue **Working** lamp
- **Dashboard → Stream** shows the reply as it is written
- Click the ticket to open it. Alex's answer appears under **Discussion**

### Review the Work

1. Read the answer in the ticket. On **Standard**, files Alex created are in **Files** and in **Autonomy → Artifacts**
2. To ask for changes, write in **Add a comment** and press `Ctrl+Enter` / `Cmd+Enter`
3. When you are happy, change **Status** to **Done**

---

## Step 6: Explore Mission Control Dashboard (2 minutes)

Now that you've completed your first ticket, explore the dashboard.

### Key Panels

- **Top row:** Live runs, Open work, Blocked, and Approvals
- **Employee queues:** how many tickets each employee has, by status
- **Agent runs:** command palette, planner, and Copilot runs
- **Copilot insights:** proactive recommendations

### Navigation

Use the left rail to navigate. You can also jump to any view from the Command Palette. Press `Ctrl+K` / `Cmd+K` and type a `/show` command, or simply say where you want to go:

| Panel | Command Palette | Purpose |
|-------|-----------------|---------|
| Dashboard | `/show dashboard` | Mission Control and live activity |
| Tickets | `/show tickets` | Ticket management |
| Org | `/show org` | Org chart |
| Autonomy | `/show autonomy` | Runtimes, routines, budgets |
| Files | `/show files` | Deliverables and artifacts |
| Chat | `/show chat` | Team communication |
| Settings | `/show settings` | Configuration |

The same command opens Projects, Meetings, Telemetry, Audit, Models, and the User Guide. Natural-language navigation ("take me to…") works from the same palette.

---

## Next Steps

You've completed your first ticket! Here's what to do next:

### 1. Hire More Employees

Build a well-rounded team:

**For Product Development:**
- Full Stack Engineer
- UI/UX Designer
- Product Manager
- QA Engineer

**For Agency Work:**
- Frontend Developer
- Backend Developer
- Project Manager
- Content Writer

### 2. Create Complex Tickets

Try multi-step tasks:
- Feature development with multiple components
- Bug fixes with root cause analysis
- Documentation updates
- Code reviews

### 3. Use the Command Palette

Press `Ctrl+K` / `Cmd+K` and type a command in plain words. `Enter` has it read, and `Enter` again runs it:

```
"Create a ticket for fixing the login bug"
"Hire a backend engineer named Sarah"
"Show me all open tickets assigned to Alex"
"What's our spend this month?"
```

### 4. Set Up Routines

Automate recurring work:
- Daily code reviews
- Weekly status reports
- Security scans
- Cost monitoring

### 5. Explore Advanced Features

- **Autonomy Control Plane:** Configure budgets, approvals, and governance
- **Provider Routing:** Switch between Anthropic, OpenAI, and Ollama
- **Multi-Workspace Operations:** Manage multiple client projects
- **MCP Servers:** Extend capabilities with custom tools

---

## Getting Help

### Documentation

- **Comprehensive User Guide:** [Full documentation](../comprehensive-user-guide.md)
- **Real-World Scenarios:** [Learn by example](../scenarios/)
- **Troubleshooting:** [Common issues](../troubleshooting.md)
- **FAQ:** [Frequently asked questions](../faq.md)

### Support

- **GitHub Issues:** [github.com/Git-Rocky-Stack/Team-X/issues](https://github.com/Git-Rocky-Stack/Team-X/issues): Bug reports
- **GitHub Discussions:** [github.com/Git-Rocky-Stack/Team-X/discussions](https://github.com/Git-Rocky-Stack/Team-X/discussions): Q&A and ideas

Team-X is open-source and community-supported; there is no hosted support email or chat server.

### Keyboard Shortcuts

See [keyboard-shortcuts.md](../keyboard-shortcuts.md) for the full list of keyboard shortcuts. The Command Palette (`Ctrl+K` / `Cmd+K`) is the fastest way to navigate and act on anything in Team-X.

---

**Congratulations!** You've completed the Quick Start Guide. You're ready to build your AI-powered workforce.

Happy building!

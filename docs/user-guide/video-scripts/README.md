# Video Tutorial Scripts

**Scripts for Team-X tutorial videos**

---

## Quick Start Walkthrough (15 minutes)

**Target Audience:** New users, first-time Team-X users

**Learning Objectives:**
- Install and launch Team-X
- Create first workspace
- Hire first employee
- Create first ticket
- Run first agent

---

### Script: Quick Start Walkthrough

**[0:00-0:30] Intro**

**Visual:** Team-X logo, desktop screen recording

**Audio:**
"Welcome to Team-X, your AI-powered workforce. In the next 15 minutes, I'll show you how to get up and running with your first AI employee and complete your first ticket. Let's dive in."

---

**[0:30-2:00] Installation**

**Visual:** Download page, installer

**Audio:**
"First, download Team-X from github.com/Git-Rocky-Stack/Team-X/releases. Pick the build for your operating system: Windows, macOS, or Linux. The download is about 100 megabytes.

Once downloaded, open the installer. On Windows, double-click the EXE file. On macOS, open the DMG file and drag Team-X to Applications. Follow the installation prompts.

Installation takes about a minute. When complete, launch Team-X."

---

**[2:00-4:00] Workspace Setup**

**Visual:** Workspace switcher, Create workspace dialog, provider settings

**Audio:**
"Team-X opens straight away: no sign-in, no account. Team-X is a local-first app: your tickets, employees, and conversations all live on this device in a local SQLite database. It starts with a sample workspace called Strategia-X.

To make your own, click the workspace switcher in the top bar, then Create workspace. Enter a name. For this demo, I'll use 'My Startup.'

Next, set a budget. In Autonomy → Budgets, click Create Budget and enter a monthly cap. For new users, I recommend $100. This isn't a charge to Team-X; it's a ceiling on what your LLM provider can bill you for, and Team-X stops work when the workspace hits the cap.

Then head to Settings → Providers and drop in your Anthropic, OpenAI, Google, Groq, or any other supported LLM provider's API key. Or point at a local Ollama daemon for runs that cost nothing at all. Team-X stores keys in your OS keychain via keytar, never in plain text."

---

**[4:00-6:30] Mission Control Dashboard**

**Visual:** Mission Control dashboard, highlighting each panel

**Audio:**
"Welcome to Mission Control, your command center. Let's take a quick tour.

On the left is the rail with every view: Dashboard, Autonomy, Org, Projects, Tickets, Meetings, Chat, Files, Telemetry, Audit, Models, and Settings. On the right is your team. At the bottom, five lamps show the state of the system.

The top row shows live runs, open work, blocked tickets, and approvals. Below it:

Employee queues: how many tickets each employee has. Yours is empty since we haven't hired anyone yet.

Agent runs: what the command palette and Copilot are working on. Also empty for now.

Copilot Insights: proactive recommendations from Team-X AI. They appear once there is work to look at."

---

**[6:30-9:00] Hiring Your First Employee**

**Visual:** Team rail, Hire button, Hire Employee dialog

**Audio:**
"Let's hire our first employee. Click 'Hire' at the top of the team list on the right.

You'll see every role you can hire, grouped by seniority. For your first hire, I recommend the Senior Fullstack Engineer; they're versatile and can handle most development tasks. Type 'fullstack' to find it.

Name your employee. I'll use 'Alex.' Click 'Confirm Hire.'

Alex joins your workspace instantly. You can see them in the team list, ready to work."

---

**[9:00-11:30] Creating Your First Ticket**

**Visual:** Tickets board, Create Ticket button, ticket form

**Audio:**
"Now let's create some work for Alex. Click 'Tickets' in the left rail, then 'Create Ticket.'

Fill in the ticket details:

Title: Let's create a React component. We'll say 'Create a React button component.'

Description: Include requirements. 'Create a reusable button component with props for text, onClick handler, and styling. Include hover and active states. Write unit tests.'

Assignee: Select Alex.

Priority: Medium for this demo.

Click 'Create Ticket.' Your ticket appears on the board."

---

**[11:30-14:00] Running Your First Agent**

**Visual:** Ticket drawer, Team rail, Dashboard Stream tab

**Audio:**
"There is nothing to start. Alex begins as soon as the ticket is filed. In the team list, a blue lamp says 'Working.'

Open Dashboard, then Stream, to watch the reply as it is written. Alex can read files, write code, and run tests when those tools are allowed.

When Alex is finished, the answer is in the ticket's discussion, and the files are in Files. If you want a change, write a comment. When you are happy, set the status to 'Done.'"

---

**[14:00-15:00] Next Steps**

**Visual:** Documentation links, Quick Start guide

**Audio:**
"Congratulations! You've completed your first ticket with Team-X. You hired an employee, created a ticket, and got your first result in under 15 minutes.

Next steps: Hire more employees to build a well-rounded team. Create more complex tickets. Explore the Command Palette by pressing Ctrl+K or Cmd+K to execute natural language commands.

Check out the User Guide at the bottom of the left rail, and Documentation in the Help menu. Thanks for watching, and happy building!"

---

**[15:00] End Screen**

**Visual:** Team-X logo, "Happy Building!" text, links to documentation

---

## Feature Deep-Dive: Command Palette (10 minutes)

**Target Audience:** Existing users who want to be more productive

**Learning Objectives:**
- Master Command Palette syntax
- Learn advanced commands
- Use command history

---

### Script: Command Palette Deep-Dive

**[0:00-1:00] Intro**

**Audio:**
"The Command Palette is the fastest way to interact with Team-X. Press Ctrl+K or Cmd+K from anywhere to instantly access natural language commands. In this video, we'll master the Command Palette."

---

**[1:00-3:00] Basic Commands**

**Visual:** Command Palette opening, various commands being typed

**Audio:**
"Let's start with basic commands. Open the Command Palette with Ctrl+K or Cmd+K.

Type 'create a ticket for the login bug.' Press Enter, and the palette shows what it understood. Press Enter again to run it.

Type 'slash show telemetry' to jump to your spend.

Type 'hire a designer named Lin' to quickly hire a UI/UX designer.

The Command Palette understands natural language. You don't need to memorize exact syntax; just say what you want."

---

**[3:00-5:00] Advanced Commands**

**Visual:** Complex commands with parameters

**Audio:**
"Advanced commands include parameters. For example: 'Create a ticket for Alex to fix the login bug' (this creates a ticket AND assigns it to Alex in one step).

You can also filter: 'Show me all high priority tickets assigned to Alex.'

Some commands ask first. If you say 'Fire Alex' and press Enter, the palette shows a red Confirm button. Press Enter to move to it, and Enter again to go ahead.

The key is to be specific. The more context you provide, the better the Command Palette can help."

---

**[5:00-7:00] Command History**

**Visual:** Command history navigation

**Audio:**
"Press Ctrl+K or Cmd+K, then use the up and down arrow keys to navigate your command history. This is useful for repeating frequently-used commands.

Arrow Up browses your palette history to previous commands, and Arrow Down moves back toward the most recent."

---

**[7:00-9:00] Tips and Tricks**

**Visual:** Tips appearing on screen

**Audio:**
"Tips for Command Palette mastery:

One: Be specific. Instead of 'create ticket,' say 'create a high priority ticket for the login bug.'

Two: Use employee names. 'Assign the login ticket to Alex' works as expected.

Three: Put the details in one sentence. 'Create a high priority ticket for Sarah to fix the login bug.'"

---

**[9:00-10:00] Outro**

**Audio:**
"The Command Palette is your fastest path to productivity. Practice using it for routine tasks and you'll see significant speed improvements. Check the keyboard shortcuts reference for more tips. Thanks for watching!"

---

## Advanced Workflows: Multi-Workspace (12 minutes)

**Target Audience:** Agency users, operators managing multiple clients

---

### Script: Multi-Workspace Operations

**[0:00-1:00] Intro**

**Audio:**
"If you're managing multiple clients or projects, Team-X's multi-workspace feature is essential. In this video, we'll cover creating workspaces, keeping them consistent, and closing them down."

---

**[1:00-3:00] Creating Workspaces**

**Visual:** Workspace switcher, new workspace creation

**Audio:**
"Click the workspace switcher in the top bar, then 'Create workspace.'

Each workspace is isolated: separate employees, tickets, budgets, and data. This is perfect for agencies: one workspace per client.

Start from a blank workspace or a template, and give it a name. The budget comes next, in Autonomy → Budgets."

---

**[3:00-5:00] Keeping Workspaces Consistent**

**Visual:** Settings → Data, Save as template; Files, Upload

**Audio:**
"To start every client the same way, set up one workspace, then open Settings → Data and choose 'Save as template.' You can start the next workspace from it.

Keep your written procedures as files, and upload them to each workspace."

---

**[5:00-7:00] Employees and Workspaces**

**Visual:** Hire Employee dialog in a second workspace

**Audio:**
"An employee belongs to one workspace. If two clients need a designer, hire one in each. Each client's spend stays separate."

---

**[7:00-9:00] Reporting Per Workspace**

**Visual:** Telemetry in two workspaces

**Audio:**
"Telemetry covers the open workspace. To report on every client, switch to each one and note its spend."

---

**[9:00-11:00] Workspace Lifecycle**

**Visual:** Workspace archival, then Settings → Data → Archived workspaces and Restore, then deletion

**Audio:**
"When a project ends, open the workspace settings and archive the workspace. It leaves the list and stops working, and its data stays on your computer.

If the client comes back, open Settings → Data, find it under Archived workspaces, and click Restore.

To remove the data for good, choose Delete instead and type the workspace name. That cannot be undone. Restoring a backup is something else again: it takes the whole app back, with every workspace in it."

---

**[11:00-12:00] Outro**

**Audio:**
"Multi-workspace operations enable you to scale from one client to many while maintaining consistency and control. Check out the multi-workspace scenario documentation for a detailed agency case study. Thanks for watching!"

---

## Additional Video Topics

For future videos:

### Shift Handoff (8 minutes)
- Pre-handoff validation
- Documentation creation
- Live handoff session
- Post-handoff reintegration

### Routine Governance (10 minutes)
- Creating routines
- Budget caps
- Approval workflows
- Monitoring and optimization

### Failure Recovery (12 minutes)
- Detecting failures with Copilot
- Reading the Doctor findings
- Recovery procedures
- Root cause analysis

---

## Production Notes

**Recording Guidelines:**

- **Resolution:** 1920×1080 minimum
- **Frame rate:** 30fps
- **Format:** MP4 (H.264)
- **Audio:** Clear voiceover, background music optional (low volume)
- **Captions:** Include for accessibility

**Editing Guidelines:**

- **Zoom in:** On UI elements for clarity
- **Highlight:** Cursor with yellow circle for visibility
- **Text overlays:** Key shortcuts and commands on screen
- **Chapters:** Include chapter markers for navigation

**Thumbnail Guidelines:**

- **Title:** Clear, bold text
- **Image:** Screenshot of relevant feature
- **Branding:** Include Team-X logo
- **Style:** Consistent across series

---

**Need video content in other languages?** Open a discussion at [github.com/Git-Rocky-Stack/Team-X/discussions](https://github.com/Git-Rocky-Stack/Team-X/discussions) to coordinate localization with the community.

---

*Last updated: 2026-12-23*

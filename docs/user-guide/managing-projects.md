# Managing Projects

Team-X organizes work into a three-tier hierarchy: **Goals** set the direction, **Projects** define the scope, and **Tickets** track the tasks.

## Goals

Goals are company-level objectives that give your AI organization purpose.

### Creating a Goal

1. Open **Projects** in the left rail
2. Switch to the **Goals** tab
3. Click **Create Goal**
4. Enter a title (e.g., "Launch MVP by Q3") and description
5. Optionally set a **Target date** so the goal appears on the schedule calendar
6. Click **Create Goal**

### Tracking Progress

Each goal shows a progress meter: the share of its projects that are completed. As projects complete, the goal's progress advances automatically.

### Goal Detail Panel

Click a goal to open it in a drawer on the right:
- Description, status and target date
- Linked projects
- Overall progress

## Projects

Projects are scoped initiatives linked to a goal, with a project lead and connected tickets.

### Creating a Project

1. In **Projects**, on the **Board** tab, click **Create Project**
2. Fill in:
   - **Title**: a descriptive project name
   - **Description**: scope and context
   - **Goal**: link to a parent goal (optional)
   - **Lead**: assign a project lead from your employees
   - **Target date**: optional deadline that appears on the schedule calendar
3. Click **Create Project**

### The Projects Kanban

Projects are displayed as cards in a kanban-style board with 4 columns:

| Column | Meaning |
|--------|---------|
| Planning | Not yet started |
| Active | Active work underway |
| Completed | Work completed |
| Archived | Removed from active execution without deleting history |

Drag project cards between columns to update their status. In a window narrower than 1280 pixels, the board shows two columns by two.

### Linking Tickets

1. Click a project to open it
2. Under **Tickets**, choose an existing ticket from **Add a ticket**
3. Linked tickets appear in the project and count toward **Finished tickets**

## Tickets

Tickets are the atomic unit of work in Team-X. Agents pick up tickets, work on them, and report back.

### Creating a Ticket

1. Open **Tickets** in the left rail
2. Click **Create Ticket**
3. Fill in:
   - **Title**: concise description of the task
   - **Description**: detailed requirements and context
   - **Priority**: Low, Medium, High, or Critical
   - **Assignee**: optionally assign to an employee immediately
   - **Due date**: optional deadline that appears on the schedule calendar
4. Click **Create Ticket**

### Due Dates and Schedule Visibility

Tickets, projects, and goals can all carry dates:

- Ticket **Due Date** becomes a read-only **Ticket due** entry in the Schedule tab.
- Project **Target Date** becomes a read-only **Project target** milestone.
- Goal **Target Date** becomes a read-only **Goal target** milestone.

Use these source dates when the deadline belongs to the work record itself. Use manual schedule items when you need a separate reminder, follow-up, milestone, or future agent wakeup.

### The Tickets Kanban

Tickets live on a 4-column kanban board:

| Column | Status |
|--------|--------|
| Open | New, unassigned or waiting to start |
| In progress | Agent is actively working |
| Blocked | Agent hit a dependency or needs input |
| Done | Work completed |

Drag tickets between columns, or open a ticket and change **Status**. In a window narrower than 1280 pixels, the board shows two columns by two. Agents also update status automatically as they work.

### Automatic Agent Assignment

When you assign a ticket to an employee, Team-X:
1. Creates a thread for the ticket discussion
2. Sends the ticket details to the assigned agent
3. The orchestrator queues the agent for a run
4. The agent reads the ticket, thinks through its role spec, and responds with its approach or completed work

### Ticket Participants

Ticket assignment is the owner signal, but participants are the collaboration set. Use the **People** section of an open ticket to add or remove employees from an existing ticket thread.

- Adding a participant creates the ticket thread if needed, adds the employee to the thread membership, posts a system note, and wakes that employee into the ticket context.
- Removing a participant removes that employee from the ticket thread. If the removed employee was the current assignee, Team-X clears the assignee and reopens the ticket unless it was already done. The employee stays off the ticket until you add them again or give them the ticket.
- System employees are excluded from participant membership; ticket participants must be regular employees in the same company.
- Participant changes emit `ticket.participantAdded` and `ticket.participantRemoved` events so the UI, audit trail, and ticket caches stay current.

Use this instead of managing durable tasking only from chat. If Iris, Carolyn, or any other employee should stay accountable to a ticket, put them on the ticket.

### Ticket Detail Panel

Click a ticket to open it in a drawer on the right:
- Description and due date
- **Status**, **Priority** and **Assignee**, which you can change here
- **People**: owner and collaborators
- **Files** attached from the vault
- **Discussion** (messages from you and the agents)
- Ticket memory, when the ticket has a thread

### File Deliverables

Agents can create files as part of ticket work when the workspace is on **Standard** or **Advanced**. A new one starts on **Safe**, where they write no files: choose another level in **Settings → Extensions** first. Supported outputs include text files (`.txt`, `.md`, `.csv`, `.json`, `.html`) and Office files (`.docx`, `.xlsx`, `.pptx`). If you ask for legacy `.doc`, `.xls`, or `.ppt`, Team-X creates the modern Office equivalent.

When vault storage is available, generated files are copied into **Files**, tagged `agent-created`, and surfaced in **Autonomy > Artifacts** with the creating employee as provenance. Attach the generated vault file back to the ticket when it should remain part of the ticket record.

### Adding Comments

Type in the **Add a comment** field at the bottom of the ticket. Press **Ctrl/Cmd+Enter** or click **Comment** to send. **Enter** starts a new line.

When a human comments on a ticket, Team-X wakes every employee participant and historical employee author on that ticket thread. That matters for multi-agent ticket work: the wake signal is not limited to the last two people who spoke.

### Ticket Threads From Chat

Open **Threads** at the bottom of the Team rail, or **Chat** in the left rail, to read direct messages, agent conversations, Copilot transcripts, and ticket threads. Ticket threads are listed under **Tickets**. Click one in the Threads drawer to preview the ticket without losing your place in the list.

## Schedule Calendar

The **Schedule** tab under Projects gives operators one calendar for time-bound work. It combines source deadlines with manual scheduled items:

- Source deadlines: ticket due dates, project target dates, and goal target dates.
- Manual entries: tasks, deadlines, milestones, and reminders created with **Schedule Work**.
- Optional assignment: assign a manual schedule item to an employee when Team-X should queue a future agent wakeup.
- Optional links: connect a manual schedule item to a ticket, project, or goal so the calendar item keeps its business context.

The calendar shows one week, with **Overdue** entries above it and entries **After this week** below it. Manual items can be edited, marked done or deleted from the entry itself. Derived ticket, project, and goal entries stay read-only because their source record owns the date.

## Workflow Example

Here's a typical workflow:

1. **Set a goal**: "Ship user authentication system"
2. **Create a project**: "Auth Module" linked to the goal, led by the Tech Lead
3. **File tickets**:
   - "Design auth database schema" assigned to the Senior Database Engineer
   - "Implement JWT token service" assigned to the Senior Backend Engineer
   - "Build login/signup UI" assigned to the Senior Frontend Developer
4. **Set due dates and target dates** so deadlines show on the Schedule tab
5. **Schedule follow-ups** for future checks, reminders, or agent wakeups
6. **Watch the agents work** via the Dashboard stream and timeline views
7. **Add participants** when more than one employee should wake on the ticket discussion
8. **Review and iterate** by commenting on tickets
9. **Track progress** on the goal's meter as projects are completed

The Scheduling and Calendar guide covers the full calendar operating model in more detail.

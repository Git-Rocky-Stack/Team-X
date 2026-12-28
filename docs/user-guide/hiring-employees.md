# Hiring Employees

Team-X ships with 57 curated F10-quality roles: 55 user-hireable roles across 6 hierarchy levels plus 2 hidden system roles. This guide covers hiring, firing, promoting, and managing your org chart.

## The Role Catalog

Open the **Hire employee** dialog with the **Hire** button at the top of the Team rail on the right. The dialog lists every role, grouped by seniority, with a search box:

### Hierarchy Levels

| Level | Count | Examples |
|-------|-------|----------|
| Officer | 5 | CEO, CTO, CFO, COO, CMO |
| Senior Management | 7 | VP Engineering, VP Product, VP Sales |
| Management | 8 | Engineering Manager, Product Manager, Design Manager |
| Supervisor | 5 | Team Supervisor, QA Supervisor |
| Lead | 5 | Tech Lead, Design Lead, Data Lead |
| IC | 25 | Senior Fullstack Engineer, Frontend Developer, Data Scientist, UX Researcher |

### Searching

Type part of a role name in **Search roles** to narrow the list.

## Hiring an Employee

1. Open the dialog
2. Browse or search the role catalog
3. Click a role to select it
4. Enter an **Employee name**
5. Optionally choose a manager under **Reports to**
6. Click **Confirm Hire**

The new employee appears in the Team rail, in the org chart, and is immediately available for chat and ticket assignment.

### The CEO and the Shell

A new workspace starts on the **Safe** level, where nobody has the shell or git. On **Standard** and **Advanced** the CEO has both. To keep the CEO to planning and delegating, turn off **CEO may run shell commands** in **Settings → Extensions → Extension permissions**. See [Authority Grants](./comprehensive-user-guide.md#authority-grants).

### What Happens on Hire

- A new row is inserted into the `employees` table
- An org edge is created linking the employee to their manager
- The role's system prompt is rendered with company and employee context variables
- An event is logged in the audit trail

## The Org Chart

Open **Org** in the left rail to see the full hierarchy.

### Reading the Chart

- Employees are displayed as a tree, grouped by reporting line
- Each person shows a name, a title, and a status lamp when they are not idle
- The tree starts from the top (Officers) and flows down through management to ICs

### Rearranging

- **Drag an employee** onto a new manager to change their reporting line, or click the employee and use **Reports to**
- The org chart prevents cycles: you cannot make someone report to their own subordinate

## Managing Employees

### Promoting

1. Click an employee in the org chart
2. Click **Promote**
3. Choose the new role from the catalog
4. The employee's role specification, level, and system prompt are updated

### Changing Managers

1. Click an employee in the org chart
2. Pick a new manager under **Reports to**
3. The org chart updates immediately

### Firing

1. Click an employee in the org chart
2. Click **Fire**, then type the name to confirm
3. Their name stays on the work they finished, their conversations and their costs
4. Their open tickets, projects and planned items lose their owner, work waiting for them stops, and their reports move up to their manager

## Best Practices

- **Start with a CEO.** Give your organization a strategic leader who can delegate to others.
- **Build depth, not just breadth.** A VP of Engineering managing 3 Tech Leads who each manage 5 engineers creates natural delegation patterns.
- **Match roles to goals.** If your company goal is "Ship the MVP," hire engineers, a product manager, and a QA lead, not 5 VPs.
- **Use the right model tier per level.** Officers benefit from planning-tier models (Claude Opus, GPT-4); ICs work well with development-tier models (Sonnet, GPT-4o).

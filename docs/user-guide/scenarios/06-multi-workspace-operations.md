# Scenario: Multi-Workspace Operations

**Status:** Draft | **Last Updated:** 2026-12-23 | **Version:** 1.0

---

## Executive Summary

This scenario demonstrates coordinating across multiple company workspaces within Team-X. Multi-workspace operations enable separation of concerns (clients, projects, environments) while sharing resources and best practices.

**Scenario Context:** An agency runs 3 workspaces for different clients. They need common operating procedures while keeping each client's data separate.

**Multi-Workspace Outcome:** The same policies and procedures in use in 3 workspaces.

**Learning Objectives:**
- Creating and managing multiple workspaces
- Sharing policies across workspaces
- Staffing and equipping each workspace
- Maintaining data isolation
- Managing workspace lifecycle (create, archive, delete)

---

## Table of Contents

1. [Workspace Architecture](#workspace-architecture)
2. [Shared Standards](#shared-standards)
3. [Resource Coordination](#resource-coordination)
4. [Data Isolation](#data-isolation)
5. [Workspace Lifecycle](#workspace-lifecycle)
6. [Key Takeaways](#key-takeaways)
7. [Related Documentation](#related-documentation)

---

## Workspace Architecture

### Current Workspaces

**Workspace State (3 workspaces):**

| Workspace | Purpose | Employees | Monthly Spend | Owner |
|-----------|---------|-----------|--------------|-------|
| Strategia-X | Internal (main product) | 12 | $280 | Rocky |
| Client A (Ecommerce) | Ecommerce analytics dashboard | 5 | $95 | Rocky |
| Client B (Fintech) | Financial data pipeline | 3 | $67 | Rocky |

**Total Monthly Spend:** $442 across 3 workspaces

---

### Workspace Switching

**Operator Workflow:**

```
Top bar: workspace switcher

Workspace List:
- Strategia-X (current)
- Client A (Ecommerce)
- Client B (Fintech)
- Create workspace

Switching context changes:
- Company name/logo updates
- Employee list filters to workspace
- Tickets filter to workspace
- Projects filter to workspace
- Budgets are workspace-scoped
```

---

## Shared Standards

### Policy Synchronization

**Challenge:** Agency wants standard operating procedures across all client workspaces.

**Approach:** Team-X has no policy feature that spans workspaces. Write the policy once as a document, then upload it to each workspace.

**Step 1: Define Master Policy**

**Operator writes the policy as a file, for example `agency-sop-v1.md`:**

```
Master Policy: Agency SOP v1.0

Budget Policy:
- Per-workspace budget: $100/month minimum
- Approval required for spends > $50
- Quarterly budget reviews

Security Policy:
- Provider keys must be workspace-scoped
- No data export without client approval
- Audit logging enabled for all workspaces

Employee Policy:
- Right-size each workspace: hire the smallest team that can do the work (Team-X has no employee quota, so it's purely an operator-discipline question)
- Roles must be approved by the workspace owner before hiring
- Token-spend logging is automatic per ticket and per employee; review weekly for client work

Documentation Policy:
- All client workspaces must have:
  - Client requirements document
  - Weekly status report template
  - Change request process
```

---

### Step 2: Apply to Client Workspaces

**Operator Action:** In each workspace, open **Files**, click **Upload**, and choose the policy file. Then set up the parts Team-X can enforce:

- **Budget:** Autonomy → Budgets → **Create Budget**
- **Extensions:** Settings → Extensions → Extension permissions
- **Privacy:** Settings → Privacy. The tier is one setting for the whole app, so set it once

Repeat this when the policy changes. Each workspace keeps its own copy.

---

## Resource Coordination

### Cross-Workspace Employees

**Challenge:** Tech lead (Elena) is needed in all 3 workspaces.

An employee belongs to one workspace. Hire an employee with the same role in each workspace that needs one. Telemetry is per workspace, so each client's spend stays separate.

---

### Shared Resources

**Challenge:** Some resources (templates, code libraries) should be shared across workspaces for efficiency.

**Approach:** Every workspace has its own files. Keep the shared templates in a folder on your computer and upload them to each workspace that needs them.

---

## Data Isolation

### Data Separation

All workspaces live in one local database. Every employee, ticket, project, and event belongs to exactly one workspace, and the app shows one workspace at a time.

**Isolation Benefits:**
- Client A cannot see Client B tickets
- Budgets are workspace-scoped (Client A overspend doesn't affect Client B)
- Employees see only their own workspace
- An export holds one workspace

---

### Spend Across Workspaces

The command palette and Telemetry cover the open workspace. For a total across clients, switch to each workspace, note its spend in Telemetry, and add the numbers up.

---

## Workspace Lifecycle

### Creating a New Workspace

**Scenario:** Agency wins new client (Client C: Healthcare analytics).

**Operator Action:** Create new workspace

**Navigate to:** Workspace switcher → **Create workspace**

```
Start with: Blank workspace, or a template
Workspace name: Client C (Healthcare Analytics)

Next steps:
1. Hire employees for Client C workspace
2. Create project for client work
3. Upload the policy and templates in Files, and create a budget
4. Schedule kickoff meeting
```

---

### Archiving a Workspace

**Scenario:** Client A project ends. The workspace is no longer needed in the list.

**Operator Action:** Archive workspace

1. Open **Workspace settings** from the workspace switcher
2. Click **Archive**, then **Archive workspace**

The workspace leaves the list, and its data stays on this computer. Its routines stop, and nobody in it starts new work. Messages that wait for an answer are dropped, and the chat says so. A schedule entry or a routine whose time comes before you restore the workspace does not start. An answer that is being written is finished.

**Operator Action:** Bring the workspace back

1. Open **Settings → Data → Archived workspaces**
2. Click **Restore** next to the workspace

It is back in the workspace switcher, with its employees, tickets and conversations, and its routines run again from their next time on. What it missed is not made up for: send a dropped message again, or give the schedule entry a new time.

**Archive, delete, or restore a backup:**

| Action | What it affects | Can it be undone? |
|---|---|---|
| **Archive** | One workspace leaves the list and stops working. Its data stays, but messages that wait for an answer are dropped | Yes, with **Restore** under **Settings → Data → Archived workspaces** |
| **Delete** | One workspace and all its data are removed for good. You type the workspace name to confirm | No. Only a [backup](../backup-and-restore.md) made before still has it |
| **Restore** a backup | The whole app goes back to the backup, with every workspace in it | See [Backup and restore](../backup-and-restore.md) |

For a workspace that is only archived, do not restore a backup: that takes every other workspace back in time too.

---

## Key Takeaways

### 1. Workspaces Enable Separation of Concerns

Multiple workspaces allow the agency to isolate client data, budgets, and teams while sharing best practices through common documents.

### 2. Written Policies Scale Operations

Writing a policy once and uploading it to every workspace keeps them consistent.

### 3. Hire Per Workspace

Employees do not move between workspaces. Hire the roles each client needs, and spend is tracked per client.

### 4. Data Isolation Is Non-Negotiable

Client A must never see Client B data. Every record belongs to one workspace, and queries are limited to the open one.

### 5. Workspace Lifecycle Matches Client Lifecycle

Creating workspaces for new clients, and archiving or deleting them when projects end, keeps the list short. An archived workspace can come back when the client does.

---

## Related Documentation

- [Workspaces & Companies](../comprehensive-user-guide.md#3-workspaces--companies): Workspace management
- [Settings & Configuration](../comprehensive-user-guide.md#15-settings--configuration): Privacy, extensions, and export
- [Autonomy → Access](../comprehensive-user-guide.md#13-autonomy-control-plane): Operators and invites
- [Files & Deliverables](../comprehensive-user-guide.md#11-files--deliverables): Files in each workspace
- [Backup and restore](../backup-and-restore.md): Copies of the whole app

---

*Scenario: Multi-Workspace Operations, Draft v1.0*

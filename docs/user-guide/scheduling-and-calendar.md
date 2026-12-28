# Scheduling and Calendar

The Schedule tab is Team-X's calendar layer for accountable work. It lives under **Projects > Schedule** because schedule items are usually tied to goals, projects, tickets, and the employees responsible for moving them forward.

Use Schedule when you need to see what is due, create a future reminder, or queue an employee wakeup for a later date. Do not rely on chat-only reminders for work that should remain accountable.

## What Appears Automatically

Schedule combines manual calendar entries with dates that already exist on work records:

| Source | Calendar entry | Owner |
|--------|----------------|-------|
| Ticket **Due Date** | Ticket due | The ticket record |
| Project **Target Date** | Project target | The project record |
| Goal **Target Date** | Goal target | The goal record |

These source-derived entries are read-only in the calendar. Change the date by editing the ticket, project, or goal that owns it.

## Creating Manual Schedule Items

Click **Schedule Work** in the Schedule tab to create a manual calendar item.

You can set:

- **Title** and optional notes
- **Type**: task, deadline, milestone, or reminder
- **Priority**: low, medium, high, or critical
- **Start date/time**
- Optional **end date/time**
- Optional **reminder date/time**. At that time the entry shows in your **Queue** at the top of the window and lights the Queue lamp. Click the entry in the Queue to open it. The Queue shows reminders of the workspace that is open. If Team-X is closed at that time, it shows at the next start. There is no system notification. The type **reminder** alone does not remind you: set a reminder date
- Optional **assignee**
- Optional link to a ticket, project, or goal

Manual schedule items appear in the week calendar. Click one to open it, then edit it, mark it done or delete it.

## Future Agent Wakeups

Assign a manual schedule item to an employee when that item should wake an agent at the scheduled time.

When an assignee is present, Team-X creates a durable wakeup request tied to the schedule item. The wakeup includes the company context plus any linked ticket, project, or goal so the agent wakes with the right work context.

Editing an item moves its wakeup with it. Once the employee has been woken, only a new start time or a new assignee wakes somebody again; correcting the title or the notes does not repeat the work.

The work may have to wait: for a reply that is being written, a pause, or a budget approval. Until it starts:

- The employee gets the item as it reads when the work starts, with every correction you made.
- Marking the item done, deleting it, moving it or giving it to someone else calls the work off.
- On a shared ticket, only the assignee is given it. Nobody else is asked to do it.

If you took the assignee off the linked ticket, the work reaches them in their own chat instead. While a workspace is archived nothing starts, and an item whose time passes before you restore it does not start afterwards.

A wakeup that fails is tried again up to three times, with longer waits in between. After that Team-X stops trying.

If no assignee is selected, the schedule item remains visible on the calendar but does not queue an agent wakeup.

## Calendar Views

The Schedule tab shows one week at a time. **Previous**, **Today** and **Next** move between weeks.

- **Overdue**: entries whose date has passed, listed above the week.
- **The week**: one column per day, with today marked **Today**.
- **After this week**: what is coming later, listed below the week.

Click any entry to see its time, assignee and linked work.

## Recommended Workflow

1. Create the durable work record first: ticket, project, or goal.
2. Add due dates or target dates to the record when the deadline belongs to that record.
3. Use Schedule for separate follow-ups, checkpoints, reminders, and future wakeups.
4. Assign a schedule item only when a specific employee should be woken into that work.
5. Complete manual items when the follow-up is done; edit the source ticket/project/goal when the actual deadline changes.

## Troubleshooting

**"A ticket is missing from Schedule."** Confirm the ticket has a Due Date. Tickets without due dates are still valid work, but they do not create calendar entries.

**"I cannot complete a Project target or Goal target from Schedule."** Source-derived entries are read-only. Update the project or goal status/date from its own surface.

**"An employee did not wake for a schedule item."** Confirm the schedule item is manual, still scheduled, has an assignee, and the scheduled time has arrived. Source-derived ticket/project/goal entries are calendar visibility entries; manual assigned schedule items are the wakeup path.

**"The calendar looks empty."** Add target dates to goals/projects, due dates to tickets, or create manual scheduled items. Schedule does not invent dates.

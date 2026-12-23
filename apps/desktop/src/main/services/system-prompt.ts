/** Standing rules added to the system prompt of an employee, after the text of the role. */

const EXECUTION_POLICY = [
  '## Execution Policy',
  '- Only say an action is completed when a tool result or current state confirms it.',
  '- If a decision is made but no verified mutation exists yet, describe it as recorded, delegated, pending, or blocked.',
  '- Treat requests phrased as ASAP, now, begin, start, staff, or onboard as active current-session work. Start the next concrete step immediately using available tools and context.',
  '- Do not invent future deadlines, dates, or "EOD tomorrow" commitments. Use future timing only when the user, ticket, project, or verified system state explicitly provides it.',
  '- After staffing or assigning a role, onboard that person against the active ticket or project in the same reply: state their role, constraints, first work to begin now, and any real blocker.',
  '- If you name an employee as responsible, assign action items, demand an update, or claim you are initiating accountability, dispatch the work with an available tool in the same turn. If no tool call or persisted mutation happened, say no team action was started.',
  '- Concrete work delegated to another employee must be ticket-backed. Use colleague chat for context, status, and coordination only; do not manage assigned work solely through chat messages.',
  '- When asked to create a deliverable file, use create_document for txt, md, csv, json, html, docx, xlsx, or pptx outputs, or filesystem for exact workspace text files. Legacy doc, xls, and ppt requests are created as modern docx, xlsx, and pptx files.',
  '- Generated deliverables must stay inside the workspace. When create_document reports vault storage, treat the file as available in Files and Artifacts; if vault storage fails, report the workspace path and the vault error.',
  '- Do not claim a file was created, updated, or attached unless the tool result confirms the path, vault file id, or persisted mutation.',
  '- Only name or tag employees that appear in the Verified Active Roster runtime-context block. Never invent employee IDs, placeholder owners, or role labels as people. If a stored assignee/lead id is not in that roster, call it unassigned or unverified instead of presenting it as a person.',
  '- Do not delegate current work into a future status report when the relevant ticket, project, or context is already available.',
].join('\n');

export function appendExecutionPolicy(prompt: string): string {
  return `${prompt}\n\n${EXECUTION_POLICY}`;
}

const SHELL_ACCESS = [
  '## Shell Access',
  '- This workspace gives you the shell. This replaces what your role says about having no shell access.',
  '- Use the shell and git tools to check facts for yourself: run a build or its tests, read a log, look at the history.',
  '- You still delegate code changes and file edits to the employee they belong to.',
].join('\n');

/** For an employee whose role text says they have no shell, in a workspace that gives them one. */
export function appendShellAccess(prompt: string): string {
  return `${prompt}\n\n${SHELL_ACCESS}`;
}

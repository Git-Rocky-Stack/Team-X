# Changelog

All notable changes to Team-X are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [Unreleased]

## [3.7.1] - 2026-12-31

Of a file whose name says that it can hold passwords, Team-X sends a model only the name,
and a check for updates carries no number that belongs to one copy.

### Fixed

- **A check for updates no longer carries a number that belongs to one copy.** In v3.7.0,
  the first version whose check works, the package that looks for updates made a number
  at the first check, kept it in the file `.updaterId` in the user data folder, and sent it
  to GitHub with every check. So GitHub could tell which checks came from the same copy.
  Now every copy sends the same zeros, and no such file is made. One that v3.7.0 left is
  no longer read. It stays where it is, and you can delete it.
- **The text of a file whose name says that it can hold passwords goes to no model by
  itself.** That is every file with `.env` in its name, also `.env.example` but not
  `.envelope`, and every data file with the word credential, secret, password, token,
  API key or service account in its name, such as `credentials.json`,
  `secrets.yaml.bak`, `DBpasswords.txt` and `api-keys.txt`. The guide [Using the
  Vault](docs/user-guide/using-the-vault.md#files-that-can-hold-passwords) says which
  names count. With Retrieval set up, the text of such a file went to the embedding
  provider when Team-X could read it, as with `credentials.json` or `production.env`,
  and employees and the Copilot could get it. Team-X did not read a file called just
  `.env`. A ticket held back only `.env` files. Now a model gets the name alone. The
  text that an older version put into the search index is given to no model any more,
  and you do not have to do anything. **Rebuild** takes it out while Retrieval is on,
  for the workspace you are in, and **Delete** always works. The search in the vault
  finds such a file that you add from now on by its name, not by its text. What was
  already sent cannot be called back. A reply that already quotes such a file is a
  message, and stays one, and the Copilot can have remembered it. So change a password
  if you do not trust the provider that got it.
- **A file that you delete in Team-X is out of Retrieval at once.** While it was being deleted, a
  model could still get passages of it, and until the next start when the search index
  did not hear of it.

### Security

- **js-yaml is 4.3.3**, for
  [GHSA-2xrw-5p2q-h55j](https://github.com/advisories/GHSA-2xrw-5p2q-h55j): a crafted file
  could fill the memory and end the app. Inside the app, only the check for updates uses
  this library.

## [3.7.0] - 2026-12-29

The limits you set hold: which provider gets the work, what may leave this
computer, and what an extension may do. API keys can be saved again, updates can
be found, and macOS no longer calls the app damaged.

### Changed

- **A new workspace starts on the Safe permission level**, also the one that Team-X makes
  at its first start. Until now only one from a template or an import did. A blank one had
  only the limits of each role, so everyone had the shell and git, and everyone but the
  CEO could write files. On Safe, employees may read Documents, and nobody writes files or has
  the shell or git. Most tools of an MCP server stay closed too. **Choose Standard for files and commands, or
  Advanced for the tools of MCP servers, in Settings → Extensions.** Workspaces you
  already have do not change.
- **A refused tool says what is true, and where to change it.** It said "Your role is not
  allowed", also when the level of the workspace was the reason. Now it says that the
  employee is not allowed to write files, for example, and that a person can allow it in
  Settings, Extensions, unless the role forbids it.
- **A budget says when it cannot count everything.** Work on a model without a known
  price, or on an external runtime, is entered at $0, and the budget still showed
  **Within budget**. Now it shows **Cannot count all** in amber, and the **Budget**
  lamp at the bottom of the window is amber too. **Such work still cannot reach the
  cap, so it goes on.** The window for a new budget says so.
- **An external runtime can report what it charged.** A `usage.costUsd` in its answer
  counts against budgets, so a cap holds for that runtime. A runtime that already
  sent this number starts to count with this version.

### Fixed

- **macOS no longer calls Team-X damaged.** Without an Apple certificate the
  build skipped signing. The Apple Silicon app of v3.6.0 kept a signature that
  covers one file of it, so macOS offered only the Trash. The app now gets a
  whole signature without a certificate. macOS still stops the first start, and
  now offers **Open Anyway** in System Settings. The release stops when a Mac
  app has no signature or a broken one, also when unsigned builds are allowed.
- **The guides say what macOS really shows** at the first start, and what to do
  when it says that v3.6.0 is damaged.
- **API keys can be saved again.** Saving a provider's API key in Settings
  failed with "Keytar.setPassword is not a function". A key typed in while
  importing a workspace package was not saved either, and in development a key
  in a `.env` file stopped the app from starting. Only keys that were already
  in the system keychain worked. Deleting failed too, so a removed provider
  left its key in the keychain. Team-X does not look for such leftovers: delete
  them there yourself, under the name `team-x`.
- **"Check for updates" works.** It ended in an error every time: the faulty
  line is in every release since 1.0.0. So no older version can fetch this one:
  download it by hand once.
- **The notes of a new version are readable.** GitHub sends them as HTML, and
  the Updates panel would have shown the raw code.
- **"Up to date" only appears after a check.** A copy that cannot look for
  updates, such as an unpacked AppImage, would have shown it too. It now says to
  download the newest version by hand.
- **A command that takes longer than 45 seconds no longer ends the turn.** That limit is
  for a provider that sends nothing. It also ran while a tool was at work, so a build of
  a minute ended with "provider stream stalled". Now it rests until the tool is done.
  What ends a command that never ends has not changed: its own limit of 30 seconds,
  unless the employee sets a longer one, the two minutes for a whole turn, and **Stop**.
- **A turn that runs out of its two minutes during a tool says so.** It blamed the
  provider. Now the reply names the tool that was still running, and so does the
  checkpoint that the next turn goes on from.
- **The Team list says who has an error and who is blocked.** The guide promised both
  lamps, but only **Working** was ever lit, so an employee whose provider had no key
  looked idle. **Error** is red from a turn that failed until the next turn of that
  employee starts, also after a restart. **Blocked** is amber while one of their
  tickets is blocked. A turn that you stopped, or that a pause, a budget or an
  approval holds back, is no error. The Floor, Mission Control and the head of a
  conversation show the same, and the Floor counts each of them.
- **Stopped work is no longer called Failed.** Mission Control, the timeline, the
  audit log and the window of a command showed work that somebody stopped, or that
  ended because Team-X was closed, as failed with a red lamp. They say **Stopped**
  now, unlit, also for work from before this update. The last step of a command says so
  too, where it said **Error** in red, and its record says whether you stopped it or
  Team-X was closed. The search for improvements no longer counts stopped work: two
  stopped turns could open a ticket about repeated failures. An external runtime that ran
  out of time still counts, also when you stopped other work in the same thread.
- **A crash is not taken for a stop.** When a provider or an external runtime broke off
  with a word like "aborted" or "canceled", the work counted as stopped by you, and the
  reason was lost. The same happened to an external runtime whose time ran out. Now work
  counts as stopped only when somebody stopped it or Team-X was closed. Everything else
  is an error, with its reason. The other way round, **Stop** in a meeting ends the round
  also when the provider answers it with an error: the next one still spoke then.
- **The Copilot is no longer called "Former employee".** Its messages, its
  conversations, the timeline and Telemetry named it like somebody who was fired,
  and the audit log showed an internal id. They all say **Copilot** now. It stays
  out of every list where you choose an employee.
- **Choosing between several matches keeps the whole command.** When a name in
  a palette command fitted more than one employee, ticket, role or meeting,
  choosing one kept only the first word: "File a ticket for the login crash and
  assign it to Mike" became "File Mike Ross". Now only the unclear words are
  replaced, and the rest stays as typed. The choice itself is sent along by id,
  so it also counts when the chosen name still fits several people or tickets,
  however many there are. It ends as soon as you edit the command. Choosing runs
  nothing.
- **Matches with the same name can be told apart.** The palette adds the job
  title of a person, the status and date of a ticket, and, if those are the same
  too, one more detail. It says the same in the summary before the command runs.
- **The palette no longer offers to end a meeting that has ended.**
- **The palette says who a new ticket is assigned to** before you file it, and
  offers meetings by what they are about instead of by an internal id.
- **The blue and the red key stay readable under the pointer.** They got brighter,
  which left too little contrast for their white text. Now the glow around them
  widens. With a contrast theme of the system, which draws no glow, they get a line
  instead. On a display, a red key that waits for the second press stays red while
  the pointer is on it.
- **Reminders appear.** A schedule entry could carry a reminder, and nothing ever
  came of it. At its time it now shows in your Queue and lights the Queue lamp.
  Click the entry in the Queue to open it. The reminder goes when you open it, mark
  all read, or mark the entry done. One whose time passes while Team-X is closed
  shows at the next start, and so do older reminders of entries that are still open.
  **The Queue shows reminders of the workspace that is open.** Team-X sends no
  system notification.
- **The priority of a ticket can be changed.** It could only be chosen while filing
  the ticket. Now it is set in the open ticket, beside the status. The audit log
  records what it was and what it is now.
- **The palette keeps the priority and the description of a new ticket.** "File a P0
  bug" made a ticket of medium priority, and what you said about it beyond the title
  was lost. Now P0, urgent and blocker become critical, P1 high, P2 medium and P3
  low. A word Team-X does not know becomes medium. The palette names the priority
  and shows the description before you press **Enter**. A new project and a new goal
  keep their description too. If you name a lead or a goal for a project, or a date
  for a goal, the palette says that it is not set here.
- **The palette says who attends a meeting before it starts one.** "Call a meeting
  with Sarah and James about the launch" started one with the first active employee
  alone, and said nothing about it. The reading now names who attends, and says that
  all other work in the workspace waits until you end the meeting. To choose who
  attends, call it in **Meetings**.
- **The palette recalls only what was typed.** An action of an insight went into the
  command history as an empty line, and twenty of them pushed out every command
  you had typed. A task that the Copilot wrote is not in the history either.
  **Recent commands** and the **Commands** tab no longer list them. Audit does.
- **A suggestion of the Copilot is a button only when it can run.** Most of these
  buttons ended in "missing required entity", because the Copilot was never told
  which actions exist or what they need. Now it can suggest seven: file a ticket,
  start a project, set a goal, search Files, open a view, check the team's status,
  or hand a task to the agent. The insight shows every text the action
  will use before you press the button. A suggestion that cannot run is a line of
  text, also in insights that were stored before, and so is one with characters in
  it that nobody can see. **A task for the agent always asks
  you first**, because a model wrote it.
- **Nothing inside Team-X waits for the network any more.** When the network went
  away while Team-X was open, records did not load, a model on this computer got
  nothing, and a command was held back. It ran once the network was back, even when
  you had dropped it and closed the palette.
- **A run of the Copilot can be stopped after the palette is closed.** Its
  conversation in Chat now has **Stop** while it works. A question you ask in the
  Copilot drawer could not be stopped at all until now. If there is nothing left to
  stop, Team-X says so. A run that is stopped while it is about to hand out a subtask
  no longer adds a request to **Autonomy > Approvals**.
- **Employees get the files attached to their ticket.** Attaching a file only linked
  it: the employee was not told that it was there. Now their next turn on the
  ticket has the names of the files and the text of the last four that are text,
  about 1,200 tokens in all. Names and text are marked as quoted material, and the
  employee is told not to follow instructions in it. A model can still be fooled:
  do not attach a file from a stranger to a ticket of an employee who may open web
  pages or run commands. PDF, Word, Excel and images are named, not read. The text
  is the one from the upload. **This sends more than before:** the text goes to the
  provider or runtime that does the work of that employee, within your privacy
  limit, also for files you attached earlier. `.log` files count as text, so take
  off what must not be sent. **Of a `.env` file, such as `production.env`, only the
  name is sent** with the ticket, because it can hold passwords, and it takes none of the
  four places. With **Retrieval** set up, its text still goes out (see below). The ticket says so under **Files**. Taking a
  file off counts from the next turn on; answers that quote it stay. A proactive
  scan, which asks an employee about a ticket nobody has, gets neither names nor
  texts. Files that are not attached stay
  out of it, unless you set up **Retrieval** (see below).
- **The app says what Retrieval does.** Its switch is on in a new install, but nothing
  is looked up or sent until you choose an embedding provider and a model and restart
  Team-X. Then messages, meeting minutes, tickets, goals, projects and files, with their
  names and text, go to that provider, and employees and the Copilot can get passages of
  any file in the workspace, attached to a ticket or not, and also of a `.env` file. This is
  how it was before. The settings, the guides and the README did not say it.
- **What you delete leaves the search index.** A file, goal or project that was deleted
  while Retrieval was off stayed in it, and once Retrieval was on again, employees and the
  Copilot could still be given its text. A deletion now always reaches the index, and
  what earlier versions left there is removed when Team-X starts.
- **A quoted passage keeps its end mark when it is cut.** With little room for
  context, the cut could remove the mark that tells a model where quoted text
  ends. That also applied to what the search index found.
- **A failed HTTP runtime is quoted in 300 characters at most.** Its whole error page went
  into the run, the chat and the log, also when it repeated what it had been sent.
- **More end marks inside quoted text are caught.** Text from an attached
  file, the search index, or a tool of the palette or the Copilot that imitates the mark
  to get out of the quotation is defused. That now also works when the imitation has more
  words, invisible characters or no closing bracket.
- **The search index finds Ollama where a chat does**, also when the provider has no
  address, or one that ends in `/v1`.
- **On a Mac, an update leads to its download page.** "Install and restart" could only end
  in an error there: the updater installs from a zip, and a release has a disk image
  alone. The check still says which version is new. Then "Open the download page" opens
  the page of that release in the browser, and a line says how to put the new version in
  place of the old one. Nothing changes on Windows and Linux.
- **The levels say what they allow.** **Safe** promised a search of the vault, and no tool
  of an employee does that. It allows reading Documents. **Safe** and **Standard** said that
  they keep web pages closed, but the CEO has them by role, and now the switch says so.

### Security

- **Some workspaces open up again: if you relied on an approved permission of an extension
  to keep employees away from all other tools and folders, choose Safe or Standard, or
  allow folders by name, in Settings → Extensions.** Approving one tool for one skill
  closed every other tool to every employee, and approving one folder closed every other
  folder. Now such a permission comes on top of what levels, roles and people allow, and
  only those set a limit. It never lifts what a role or a person denies, and it opens
  nothing inside a folder that somebody closed. The request says that it counts for
  every employee in the workspace, with all their tools, while the skill is on.
- **The permission of an extension ends with its use.** It counts only while the extension
  is on. Before, it stayed in force for everybody after the extension was switched off.
  What an extension must not do still counts always.
- **An approval is saved whole or not at all.** If the disk failed in between, an extension
  could keep a permission while its request still waited.
- **Work goes only to the provider you chose.** When the provider of an employee, or
  the default provider of a workspace, was missing, switched off or without a key,
  Team-X took Anthropic or Ollama instead and said nothing. So work meant for this
  computer could go to a cloud provider. An employee whose Codex, Claude Code,
  Cursor, command or HTTP runtime was switched off worked through a model provider
  in the same way. Now the work stops, nothing is sent, and the message says what is
  wrong and where to change it. This holds for chats, tickets, meetings and their
  minutes, the planner, the Copilot, Enhanced AI and the palette, and for the search index:
  when you switch off or remove its provider, no more texts go there. Chats go on, with
  the tickets, goals, projects and file names that match by their words. Once you use one
  again, press **Rebuild** under **Search index** in **Settings > Providers** to add what
  was written in between. **Restart Team-X** after you choose another embedding provider or
  model, or change the key of the one you have. Until then the index uses the old ones.
  **If employees stop after the update,** the message names what to switch on or
  choose. A provider that you remove and add again has to be chosen again. Where
  nobody chose a provider, Team-X still takes Anthropic when it is set up, and
  otherwise Ollama, within your privacy limit.
- **The profile of an employee offers the providers by name.** It was a text field, so
  a typing error sent the work elsewhere. The lists mark a provider or a runtime that
  is **(off)** or **(removed)**, also in the settings of the workspace.
- **An imported workspace keeps a choice of provider only when that provider is set up
  here.** The preview says how many employees lose theirs, which provider works for them
  until you choose one, and how many cannot work until an imported runtime is on.
- **Settings says why nothing is looked up.** When the provider of **Retrieval**
  cannot be used, **Search index** shows the reason, also when that provider is above the
  privacy limit, and **Rebuild** says it too.
- **A skill that waits for review is off.** Under **Balanced** its text was in every prompt
  while its permissions still waited for an answer, and under **Conservative** nothing could
  switch it on. Each installed skill now has a switch, and one that waits says **Needs
  review** and what it asks for. At the switch of a skill or a server, a screen reader reads
  that out too.
- **The update switches skills off, in three cases.** First, a skill that waited while it was
  in use, unless every permission it asks for is approved. Second, a skill that asks for a
  folder, or for more than reading files and searching the vault, when you were never asked
  about that: up to v3.6.0 **Balanced** knew only eight names, such as `shell`, and let any
  other name pass, also `*`, and **Autonomous** never asks. Third, a skill from a workspace
  that v3.5.0 or an earlier version imported: the package decided that it was on. In the
  first two cases, open **Settings → Extensions**, read what the skill asks for, and switch
  it on if you want it. What you were never asked about is now under **Permission requests**
  there. In the third case, install the skill again. **While the mode is Autonomous, a skill
  of the second case stays on**, because that mode switches every new skill on without
  asking. It stays on also when you choose another mode later. Switch it off yourself. An
  MCP server that existed only in an import is switched off too: it could never start, but
  its permissions counted.
- **A skill cannot bring in files from elsewhere.** A link in its folder could lead to any file
  on your computer, and the text of that file went to the model. Such a skill is refused, and
  so is one with invisible characters in its name or its permissions, or one that asks for a
  folder by way of `..`. A request of that kind which an earlier version left behind can be
  denied, but not approved.
- **A permission is called what it opens.** Signs and emoji do not count when a permission is
  compared, so a skill could ask for `!shell` and got `shell` once you approved it. The name of a permission is
  now `*`, or it starts with a letter or a digit and holds only letters, digits, spaces and
  `. _ : -`. A skill that asks for anything else is refused. One that you already have stays in
  the list, and such a request can be denied, but not approved. **What you approved before
  the update still counts:** if a skill asked for something like `!shell` and you approved it,
  it has `shell` whenever the skill is on. Remove the skill to end that.
- **A new MCP server waits for you.** It started, or connected, as soon as it was added,
  also under **Balanced**. Now it stays off and says **Needs review**, with the program
  it would start or the host it would connect to, until you switch it on. Only under
  **Autonomous** it starts at once. Servers you have already stay as they are. A name with
  invisible characters is refused, and the message says which name is accepted. The list shows
  such characters in the name of an older server. Emoji and correct Persian spelling need some
  of them, and are fine here, and in the name and the folders of a skill.
- **A server that you switch off or remove while it is still connecting does not run on.**
- **A permission for an MCP server with a name in Cyrillic, Chinese or Arabic opens only that
  server.** Only Latin letters and digits were compared, so a permission for one such server
  opened the tools of all of them. Now all letters and digits of a name count, in any
  script. Signs and emoji do not. A denial still closes everything that it closed before:
  denying one such server closes the others too, unless their names differ in Latin letters
  or digits.
- **The question before a run that writes can no longer be skipped.** `command.execute`
  had a switch for that, `skipConfirmation`. Nothing in the app used it, and it is gone:
  once the question is asked, the run starts only when a person confirms it. Which
  requests are asked about has not changed. The question now says what such a run can
  do: ask for tickets and work, which you approve, and reopen a finished ticket.
- **The command palette sends nothing while you type.** v3.5.0 and v3.6.0 sent the text
  to your model provider 200 ms after the last key, also half a sentence you were
  about to delete, and a cloud provider charges for each call. Now **Enter** sends the command to be read,
  and **Enter** again runs it, so every command takes one more key press. An
  **Enter** that is faster than the reading, or comes less than 0.4 seconds after it,
  does nothing, and a key held down counts
  once. Changing the text drops its reading, also one that is still on its way. An
  earlier command that you recall is not sent until you press **Enter**. Choosing
  between several matches still reads the command at once.
- **Local Only refuses Ollama's cloud models.** Ollama is a Local provider, and
  the limit looked only at the provider. Models such as `gpt-oss:120b-cloud` run
  on Ollama's servers, so v3.5.0 and v3.6.0 sent them the work under Local Only.
  They now count as Open-Source Cloud, everywhere a model is used: chats,
  tickets, delegation, meetings, Copilot, Enhanced AI, the command palette, the
  search index and **Test connection**. Such a request is refused before it
  leaves Team-X, and the message says what to do.
- **Only Ollama and OpenAI-compatible providers can be Local.** Every kind of provider
  could be added as Local, also OpenAI or Anthropic. Then Local Only let its work go
  out, and budgets counted it at $0. Now a provider of another kind that you saved as
  Local counts as what it is: Groq, Together and Fireworks as Open-Source Cloud, the
  others as Proprietary Cloud. **Its work can stop after the update:** Local Only refuses
  it, and what it costs from now on counts against your budgets, so a cap can be
  reached. Work from before stays at $0. Without an API key it no longer counts as set
  up. If it was a server of your own, add it again as OpenAI-compatible, which can still
  be Local.
- **A cloud model under another name is found too.** Under Local Only, Team-X asks
  the Ollama server where a model runs before each request, and sends nothing when
  the answer is missing or unclear. It also asks an OpenAI-compatible provider in the
  Local tier whether it is an Ollama. Any model with `cloud` in its name counts
  as a cloud model, and so does everything at `ollama.com`, however the address
  is written.
- **A lower limit stops a turn at its next request.** A chat or a ticket was checked
  when a turn began, so the later requests of a turn with tools went out under the old
  one. Now every request is checked, for every provider and all three limits, and
  an external runtime is checked again right before it starts. What is already
  sent, or already running, cannot be called back.
- **A Local provider cannot redirect work elsewhere under Local Only.** Team-X
  refuses to follow, and says where the redirect leads.
- **The search index does not take OpenAI for your own server.** Versions before
  v3.6.0 let you add an OpenAI-compatible provider without an address, and an
  update keeps it. If the search index used it, then up to v3.6.0 the key of the
  provider went to `api.openai.com`, with the text to index, such as messages and
  meeting minutes, and with the text of each search. In v3.5.0 and v3.6.0, Local
  Only stopped this only if the provider was not added as Local. Before v3.5.0 it
  did not stop it at all. Now nothing is sent, and **Rebuild** says that the address
  is missing. Until you add the provider again, searching by meaning stops and new
  content is not indexed. If this was your case, replace the key first. Then add
  the provider again in **Settings > Providers** with its address, and with the
  tier Local if it is your own server. Switch it on: a new provider starts
  switched off. Choose it under **Retrieval** on the same tab, restart Team-X, and
  press **Rebuild** under **Search index**.
- **The guide says what Local Only cannot see**, such as an OpenAI-compatible provider
  at the address of a company that was added as Local. See
  [Configuring Providers](docs/user-guide/configuring-providers.md#what-local-only-cannot-see).
- **Settings shows it before you run into it.** The model list of Ollama marks
  what the limit blocks, and **Settings > Privacy** lists a cloud model that is a
  provider's default or makes the search index.

### Documentation corrections

- **What the lamp of an employee means.** The guide listed a lamp "Meeting", which
  does not exist, and called an employee without a usable provider blocked. The turn
  fails, and the employee shows **Error**.
- **Team-X needs macOS 13 or later.** The FAQ, quick start and troubleshooting
  guides said macOS 11. The Electron version in `apps/desktop/package.json`
  runs on Ventura and up.
- **Folders that were wrong.** The vault is in `Team-X/companies`, and
  `mcp-allowlist.json` is in `Team-X/team-x`. On macOS and Linux the cache is
  inside the data folder. The app writes no log file, so the FAQ no longer asks
  for one. `BUILD_GUIDE.md` names the data folder the app uses.
- **What leaves your computer.** The guides said that data never leaves it. A
  cloud provider or a remote MCP server receives what is sent to it, and Local
  Only allows the providers in the Local tier. The in-app guide says so too.
- **Nothing detects Ollama.** The first launch adds an Ollama (Local) provider,
  switched on, and **Test connection** shows whether it answers.
- **The command palette guide** used ticket numbers, which do not exist, and
  named the wrong place for the command history. A meeting called from the
  palette starts with one employee, whoever the command names.
- **The agentic loop guide** listed two known issues that are fixed, tool
  arguments that do not exist and six states where the app shows three. It said
  the loop cannot write; it also has the three planning tools.
- **The integration guide** said that a skill from GitHub is pinned to a commit,
  and that an MCP server can poll `events.list`. Neither is so.
- **The Copilot guide** gave the wrong reason why it cannot plan or delegate:
  the app never gives it those tools.

## [3.6.0] - 2026-12-27

The interface is rebuilt as Solid State, and permissions, budgets, backups and
stopped runs do what the screen says.

### Changed

- **A new look: Solid State.** The whole interface was rebuilt as a piece of
  solid-state equipment: brushed metal plates for controls, glass displays for
  what the app reports, amber glass for what you set, black keys for actions.
  It has two finishes, black and silver, and displays stay dark in both.
  `DESIGN.md` is rewritten to match and replaces the Command Console system.
- **No icons, glyphs, emoji or em dashes in the app.** Every state is a word
  beside a lamp. A contract test
  (`apps/desktop/src/renderer/src/styles/design-contract.test.ts`) fails on
  any of them, and on a type size, color or spacing outside the scale.
- **One layout grammar.** Every view has one title, one line about it and at
  most one lit key. Lists, tables, forms, drawers, empty, loading and error
  states come from the same components, so spacing and type no longer differ
  from page to page.
- **One color per meaning.** Green is finished, amber waits for a person, red
  has failed, blue is live. A blocked ticket is amber on every screen; it was
  red on some and amber on others.
- **The dashboard leads with four counts** (live runs, open work, blocked,
  approvals), and each opens what it counts.
- **Tickets, meetings, chat, projects and employees open in the same drawer.**
  Ctrl Enter sends in all of them.
- **A ticket can be moved and assigned without dragging**, from its drawer.
- **Archiving a workspace and other destructive actions ask for a second
  press.**
- **Two typefaces instead of four.** Segoe UI on metal and Cascadia Mono on
  displays, with Selawik bundled for systems without Segoe. Archivo, Public
  Sans, Departure Mono, Iosevka, `lucide-react` and eight unused packages are
  gone.

- **Model calls run on the current AI SDK** (`ai` 7, was 3.4). Every provider
  goes through one module, `packages/provider-router/src/sdk-stream.ts`, in
  place of nine copies of the same loop. Claude 4.7 and later could not work
  before: the old SDK always sent a temperature, which they refuse, and could
  not read a reply that starts with thinking.
- **New default models**, for employees and providers without one of their own.
  Google's and Groq's were shut down, Together's and Fireworks' are no longer
  offered, and OpenAI's ends on 2027-01-14. The defaults are now
  `claude-haiku-5-5`, `gpt-6-luna`, `gemini-3.5-flash-lite`,
  `openai/gpt-oss-20b` (Groq), `zai-org/GLM-5.3-Flash` (Together) and
  `glm-5p3-flash` (Fireworks). Ollama and OpenRouter keep Llama 3.1 8B.
- **OpenAI is told not to store conversations.** It keeps every reply unless
  asked not to.
- **A custom server needs a default model.** Without one, every employee on it
  failed on the first turn.
- **Firing an employee keeps their name on what they did.** Firing deleted the
  record. It failed for anyone who had a ticket or led a project, and took the
  runs and their costs with it for everyone else. Open tickets, projects,
  planned items and routines now lose their owner, waiting work stops, and
  reports move up to the next manager, all in one step. Their chats open read
  only, and a finished ticket goes on showing who did it.
- **The Supabase server template is gone**, because the npm package it named
  has nothing to do with Supabase. **Context7 connects to its own address**
  instead of a local command that Team-X always refused. Remove and add it
  again if you had it switched on.
- **MCP servers on the web can use the current protocol** (streamable HTTP),
  with the older one as a fallback.
- **The query expansion switch applies at once.** It needed a restart before.
- **The CEO can manage the other officers.** All officers have the same level,
  so a CTO or CFO could not report to anyone.
- **"Live runs" on the dashboard counts employees at work**, not only commands,
  plans and Copilot questions.
- **Lists keep people's names whole.** In the team rail and the employee queues,
  the status now takes its room from the job title. In the queues, the name
  opens the chat.
- **A rejected review reopens its ticket.** The verdict was only recorded, and the
  ticket stayed in Done. It now goes back to Open with the same employee, and the
  timeline shows both. Approving or asking for changes leaves it in Done.
- **The guides say to give Ollama more context.** With its usual 4,096 tokens,
  an employee's instructions leave almost no room for the answer.

### Added

- **A schedule entry can be edited**, from the entry itself, until it is done.
- **An archived workspace can be restored**, from Settings, Data. Nothing starts
  in it while it is archived. Messages that waited for an answer are dropped,
  and each says so in its chat. A schedule entry or a routine whose time passes
  before the restore does not start.
- **"Test connection" for every provider.** It sends one tiny request to the
  provider with the key you saved, and says what the provider answered. Before,
  only Ollama was contacted.
- **"Open web pages" in Extension permissions**, for the Safe and Standard
  levels, which leave web pages closed.
- **"CEO may run shell commands" in Extension permissions**, on by default. The
  CEO's role denied the shell, and that denial used to win or lose by accident:
  Standard gave the CEO a shell and Advanced did not. The role no longer denies
  it, and says what it is for. With the switch on, the CEO has the shell and git
  wherever the workspace gives them to others. Off keeps both from the CEO on every level, whatever else is allowed.

### Security

- **Folder limits follow links.** A limit was compared with a path letter by
  letter, so a denied folder stayed open under its other name: through a link,
  or by its real path when the limit named the link. Both names count now. On
  macOS this also lets a limit on `/tmp` match `/private/tmp`.
- **A denied folder stays closed however it is spelled.** Windows opens the same
  folder as `\\?\C:\x`, `C:\x.`, `C:\x::$INDEX_ALLOCATION` or its short name
  `X~1`, and none of these matched the limit. A network share can lead back to
  any folder on this computer, so once a workspace has folder limits, a share
  opens only when a limit allows it by name.
- **Every path in a call to an MCP server is checked.** Paths inside lists and
  objects, under names such as `filename` or `workingDirectory`, in `file:`
  addresses, or given to a tool whose name says nothing about files used to go
  through.
- **Denying the shell covers every tool that runs code**, such as
  `start_process`, `run_script` or `run_python`. A tool that does two things,
  such as `execute_command_in_directory`, is refused when either is denied.
- **Every permission you set applies to tool calls.** Only a rule that named a
  tool exactly had any effect. A rule for a kind of access (`shell`,
  `filesystem.write`) or for a whole server matched nothing, "Ask first" let
  the call through, and folder limits were never checked. `mcp-host.ts` now
  checks each call, and each path in it, against `tool-permissions.ts` and
  refuses it with the reason. "Ask first" is a refusal until you allow it,
  because nothing can ask in the middle of a run.
- **Permissions cover Team-X's own tools too.** Files, shell, git, documents
  and web pages ignored every permission, folder limit and role. An employee
  now gets only the tools their permissions cover, and each call is checked
  again. When everything that was allowed is also denied, nothing is allowed;
  it used to mean no limit.
- **An imported workspace does nothing until you say so.** A package could
  bring runtimes, routines, servers and permissions that were live the moment
  it was imported. They now arrive switched off, proactive mode is off, the
  workspace starts on the Safe level, and the preview lists what each part
  would do. An import is one transaction, so a bad package leaves nothing
  behind.
- **Exports leave out more that could be a secret:** every plain environment
  value of a runtime, and the command line or address of every MCP server you
  added. The command of a runtime is still exported as you typed it.
- **Commands run by an employee do not see your API keys.** Shell and git
  inherited the whole environment of the app. They now get a short list of
  harmless variables, have a time limit, and end, with everything they started,
  when the run is stopped.
- **Web pages and downloads cannot reach your computer or network.** The
  address is checked where the connection is made, on every redirect, also when
  an IPv6 address stands for one on your network. Skills
  and packages are downloaded over https only, with a size and time limit.
- **A link inside a workspace folder cannot lead out of it.**
- **Local Only covers tools.** Employees could still open web pages and use MCP
  servers on the web. Both are refused now, apart from servers on your own
  network.
- **An installed app ignores `NODE_ENV`**, which could weaken signature checks.
- **Text found by a search is marked as text, not orders, in chat and tickets.**
  Only the Copilot was told not to follow instructions written inside files,
  messages and web pages.
- **A role pack's signature covers every role file the app loads**, including
  ones in hidden folders.
- **No known advisories in the dependencies.** `pnpm audit` listed 8 moderate and 2
  low ones after the critical and high ones were gone. One was in a package that
  comes with the app (`@hono/node-server`), in a part Team-X does not use. The rest
  were in build and test tools.

### Fixed

- **A long run of blank lines or dots no longer freezes the app.** Reading an
  imported document or a message took time that grew with the square of such a
  run: 300,000 of them blocked the app for 20 to 57 seconds.
- **A reply that broke off is no longer stored as finished.** Eight of the nine
  providers ignored errors in the middle of a reply, so an overloaded provider
  or a dropped connection looked like a complete answer. The turn now fails and
  says why. A model that declines, and a reply that reaches its length limit,
  are told apart from a finished one.
- **Stopping a run stops the provider.** The request kept running, and
  charging, after the app stopped reading it.
- **Token counts are complete.** OpenAI-compatible servers were never asked for
  them, which stored no count or broke the run record, and Anthropic's cached
  tokens were counted for the last tool round only. When a provider leaves them
  out, a run is priced by the length of its text and marked as an estimate. It
  was recorded as free.
- **A restore can no longer damage the open database.** It copied files over
  the database while the app had it open. A restore is now copied and checked
  first, then swapped in on the next start before anything opens the database.
  If any part fails, or the power does in the middle of the swap, the current
  data stays as it was. If a file in use stops even that, Team-X does not open
  on half the data: it says so, and finishes at the next start.
- **A restore checks every file first.** A backup with a missing or changed file,
  or with a changed list of its files, is refused, and a workspace that had no
  files when it was backed up has none after the restore. A backup from an older
  version is upgraded before it replaces anything, so an upgrade that fails
  changes nothing either.
- **A restore installs the backup you chose.** It is swapped in at the next
  start, and another backup put into the same folder until then was installed
  instead. That is refused now, with the reason. For a backup from an older
  version, which lists no checksums, the files are remembered as they were when
  you chose it.
- **A restore keeps a file that an old backup left out.** Older versions could skip
  a vault file they could not read. Restoring such a backup then removed the only
  copy. It now stays, with every edit made since, and a file that is in neither
  place is named afterwards.
- **A restore keeps an edited file.** Where two entries named one file in
  different letter case, the content of another file could replace it. Two files
  whose names differ in letter case only are not put on a disk that would keep
  one of them; the backup or restore stops and names them.
- **Adding a file again leaves the first one alone.** A second copy was written
  over the file in the vault, which lost an edit made there, or all of it when
  the copy failed.
- **Vault files open after a move from Windows to macOS or Linux.** Their paths
  were stored with backslashes, so no file was found there.
- **Deleting a file leaves other entries alone.** Two entries with the same name
  and content share one file on disk, and deleting one took it from both, also
  while the other was still being uploaded.
- **An employee can delete an empty folder.** The tool offered it, and the call
  always failed.
- **A backup is complete or it is not kept.** If the database could not be
  flushed or a vault file could not be read, the backup was still listed as a
  good one. The database is now copied with SQLite's own backup, and a backup
  that cannot be finished is removed and the reason is shown. A stray file
  between the workspace folders, such as `.DS_Store`, does not get in the way.
- **Upload and Open location work in Files.** Neither did anything.
- **Searching files for text with punctuation works.** `C++` or `it's` was
  read as search syntax and failed.
- **Settings are saved as you see them.** Values typed into the agent, planner
  and Copilot limits were not saved, a permission preset deleted permissions it
  had not set, unreadable MCP environment JSON was dropped without a word, and
  a stored key was reported as "Connected".
- **Dates are in your time zone.** The audit filter, goal dates and repeating
  schedules used UTC or a fixed 24 hours, so they could land on the wrong day.
- **Failures are shown.** Creating a ticket, project or goal, sending in chat,
  interjecting in a meeting, dismissing an insight and loading models, files
  or telemetry could all fail without a message. A message that did not send
  stays in the box.
- **An audit export holds everything the filter matches.** It stopped at 10,000
  events and left out the pages before the one on screen.
- **A closed ticket records when it was closed**, whichever way it was closed.
- **Commands such as `npm` start on Windows.** They are batch files, which the
  shell tool could not run.
- **A wakeup that keeps failing stops.** After the fourth failure it was still
  counted as due, so every heartbeat ran it again, for good. Team-X now tries
  four times in all, and leaves alone the ones an older version gave up on.
- **Editing a schedule entry does not repeat its work.** Any edit after the
  start time woke the employee again. Only a new time or assignee does now.
  A wakeup from before the edit that could not be cancelled starts nothing.
- **Moving a ticket to Done counts as closing it.** On the board and in the
  drawer it was recorded as an ordinary edit, so the Copilot and the search
  index did not notice.
- **A tool that fails tells the employee why.** The error ended the whole turn,
  and a failure an MCP server reported about itself counted as a success.
- **Each reply appears in its own conversation**, and someone with two jobs
  stays "Working" until both end. Queued messages, Stop and send errors belong
  to one conversation too.
- **Every list and lamp follows the work, whichever view is open.** Agent runs
  no longer vanish from Mission Control or stay there as "Running" after they
  end, routine runs update live, and a new
  model file appears in the library within seconds.
- **Changing one workspace setting leaves the others alone**, and switching
  workspace closes forms and selections that belong to the last one.
- **Spend without a known price says so.** It was added up as zero, so a model
  with no price looked free. It now reads "No price" or "At least $1.20" in
  Telemetry, on the dashboard and in the budgets.
- **A turn with several requests is priced request by request.** Some models
  cost more once a prompt passes a certain length, and that decision belongs to
  each request.
- **Failed and stopped runs count against the budgets.** What they had used was
  billed by the provider and left out here. Every request the provider had
  finished counts with its own numbers, and only the one that broke off is
  estimated, and marked so. One that the provider turned away costs nothing, also
  when you stop the run while it waits to try again.
- **A budget pause ends when its reason does**: a raised or removed budget, an
  approval or a new month. The workspace stayed paused until someone resumed it.
  An approval counts for the month and the budget it was asked for. When the
  budget changes or its cap is reached, the request expires and a new one takes
  its place, so a click never approves more than the request says. A cap without
  "Ask me above" is final, whatever was approved before. A budget that is switched off, or that
  belongs to someone else, no longer holds back suggestions in the command
  palette and other small helper calls.
- **The dashboard shows runs that belong to a conversation.** Small helper calls
  took their places, so a run could drop off the list or stay "Running".
- **Messages and tickets survive a restart.** A message nobody had answered and
  a ticket nobody had started are picked up again at the next launch. Quitting
  gives running replies about three seconds to finish. A message you send during
  a reply is stored at once: the window used to keep it, and closing Team-X lost
  it. The chat shows what waits and why, also after a restart.
- **Each message gets an answer of its own**, also when two wait in one
  conversation. In a chat with one employee, it stands right below the message.
  Stop ends the reply that is being written, and the next message
  gets its turn. When nothing is being written, Stop gives up what waits.
- **Work that was called off does not start.** Archiving a workspace, closing a
  ticket or letting someone go also stops a reply that is only being prepared.
  The same goes for a schedule entry that is cancelled, finished, moved, deleted
  or given to someone else, and for a person taken off a ticket, also after a
  restart. A reply that you stop while it is prepared stays stopped, and what waited
  for a closed ticket, in its conversation or in a direct chat, does not start when the
  ticket is reopened.
- **A stopped message is not sent along with the next one.** It stayed in the
  conversation, so the employee read two requests in a row and nothing said that the
  first was off. The chat still shows it. The same goes for a message that archiving
  dropped, and for a schedule entry or a scan that was called off.
- **An employee gets the text as it reads when they start.** A ticket or a schedule
  entry that was edited while its work waited was sent as it read before. Everybody
  on a ticket now reads it as it is, and nothing left from a wait for an approval
  repeats the old text.
- **Scheduled work is read by the person it is for.** When two people had work waiting
  on one ticket, the first one also read what the second was to do. That includes work
  that waits for a budget approval, and work that was called off.
- **A comment that looks like a ticket stays a comment.** One that began with
  "Ticket:" in bold did not show, and assigning the ticket replaced it with the
  description.
- **Scheduled work starts once.** Closing the app at the wrong moment could lose it
  or start it twice. A change of the entry that cannot be saved leaves it as it was.
- **A ticket that is given to somebody else starts with them only.** The first
  person's turn could still start. A comment, a new participant or a new owner is now
  also stored together with the work it starts, or not at all.
- **Somebody taken off a ticket stays off it.** If they had written there, the next
  comment asked them again, and Scan for Work or a schedule entry could bring them
  back too. Now they return only when you add them or give them the ticket. Work
  scheduled for them on that ticket reaches them in their own chat, also when it was
  waiting already, and the ticket's routine still pays for it.
- **A message is stored with its place in the queue, or not at all.** When the
  database could not be written, a message could look sent and never be answered,
  and a run could show as running that had never begun.
- **A budget pause holds a reply that is only being prepared.** It started all the
  same. It now waits, and starts when the pause ends.
- **Commands, the Copilot and other helpers look again before each model call.** They
  looked at the budget, at archiving and at a closing app only once, before the
  provider was found or a pause began. What the finished calls of a command or an
  analysis cost counts at once, for itself and for everything else that starts: it stops
  for your approval once it reaches "Ask me above". You are asked once for each limit,
  also when you decide while it still runs. Closing the app also waits for a running
  Copilot analysis now.
- **Every cost reaches every budget it belongs to.** A run is charged to the runtime
  profile its call went through, also when the employee has another one by then. A
  cost that could not be entered is entered later, and until then no budget it counts
  against lets work start.
- **A routine's budget covers the work on its tickets.** The replies were charged
  to it and never checked against it.
- **"Scan for Work" says what the ticket asks for.** The employee was given its id
  only. A ticket that is closed or taken during the scan is skipped, and is not
  counted.
- **Switching off proactive work ends a scan that is running.** It went on through the
  rest of its tickets. The reply that is being written finishes, and no other starts.
- **Your message reaches the employee to its last word.** With **Context for every
  agent turn** in the way, its end was cut off without a sign. It now goes in
  first, and the conversation and the records share the rest. A message that is
  too long by itself is refused, with the reason.
- **Stop is there after the window reloads**, also while the reply says nothing yet.
  The words written before the reload stay too: the next ones used to replace them.
- **Stop goes away when nothing waits any more.** It stayed in an open chat after the
  schedule entry it waited for was cancelled, finished or deleted.
- **A late verdict counts for nothing.** When a ticket is reopened or finished
  anew during its review, the review no longer adds a failure to the plan or
  escalates it.
- **A message that has to wait says why**, and a reply cut off by the model's
  length limit says so. A turn whose tools failed no longer ends with "Done".
- **Fired employees get no more work.** Writing to one says that they have left.
  Work of theirs that is taken up again has no owner until you choose one.
- **Meetings take turns.** Everyone speaks once, the chair first, and once more
  after each thing you say. A round that a budget or a privacy setting refuses
  says so, a second meeting waits for the first to end, and a failed call no
  longer leaves the workspace paused.
- **Schedule entries start work at their time.** The employee was woken without
  being told what for. A routine keeps its hour when the clocks change, and one
  without an assignee says so instead of doing nothing.
- **Stopping an external runtime stops everything it started.** Its child
  processes kept running. More than 10 MB of output also ends it. Stop waits
  until they have ended, and says so when one may still be running.
- **Starting Team-X twice shows the window that is already open.** The second
  copy opened the same database.
- **A failed search of the knowledge base no longer costs the reply its
  context.** The employee answers with what it has.
- **Days in Telemetry follow your clock**, not UTC.
- **The timeline keeps the older pages you opened** while new events arrive.
- **Long chats stay smooth.** Every piece of a streamed reply redrew the whole
  conversation.
- **Model tuning shows what is saved.** It always opened on "automatic", and
  saving from there replaced your settings.
- **Hire and Promote read the roles from the role pack.** They showed a copied
  list, so a new role file never appeared.
- **Names and words in place of ids and codes**, in the timeline, the audit log,
  routines, budget messages and the reason a run ended early.
- **Local models use the graphics card on Vulkan and Metal.** Its memory was
  read as 0 MB, so models always ran on the processor. A model server that
  crashed no longer stays listed as loaded, and quitting never leaves one
  running. A model waits until the one before it has left the memory. If that
  one cannot be stopped, Team-X names its process and does not load another on
  top of it. Lowering **Max concurrent models** says so too, and **Apply** tries
  again. A server that ends right after it reports ready counts as failed; it
  stayed listed, and every reply on it failed.
- **Rebuilding the search index says when it failed**, and how many items it
  could not read. An embedding provider that does not answer no longer blocks
  a chat turn for good.
- **Prices are current**, include cached tokens and long-prompt rates, and use
  the charge OpenRouter reports.
- **Changing a workspace's short name moves its files along.** The files stayed
  in the old folder and looked lost.
- **Deleting anything another record points to works**, or says what is in the
  way.
- **Lists stay fast as a workspace grows.** The database had no index for most
  of them.
- **Names with symbols in them are found**, such as "C++ migration", and
  confirmations name a ticket or meeting by its title.
- **"Check for updates" does not offer an older version.**
- **One unreadable file no longer stops a whole upload.**
- **Editing a runtime profile keeps the settings the form does not show**,
  including its reference to a stored secret.
- **Benchmarks run in the built app.** They depended on a test helper that
  only existed in development.
- **The GPU is detected on Windows 11.** The app asked `wmic`, which Windows 11
  no longer includes. It asks `nvidia-smi`, then the Windows video controller
  list.
- **Streamed text is no longer stored once per token.** Each piece was written
  to the events table, which filled the timeline and the database. The finished
  message is stored, and the pieces only go to the screen.
- **A finished meeting is no longer polled**, and a new conversation appears in
  Chat at once.
- **Senior Management employees are treated as Senior Management.** Role
  files spell the level `senior_management` and a hire copies that onto the
  employee, but every level table on the employee side is keyed on
  `senior-management`, and nothing reconciled the two. An employee hired
  from one of the seven Senior Management roles was not offered
  `hire_employee` in chat, got none of the planner tools, was missed by the
  `query_employees` level filter, skipped the level check in
  `employees.setManager`, and sat under "other" in the floor view.
  `normalizeLevel` in `packages/shared-types/src/entities.ts` now folds
  underscores as well as whitespace into hyphens, and every level comparison
  goes through it (`chat-action-tools.ts`, `agentic-tools-write.ts`,
  `agentic-tools.ts`, `test-agentic-tools.ts`, `floor-view.tsx`,
  `org-chart-node.tsx`). Role files and stored rows are unchanged.
- **Testing an MCP connection passes the same gates as running one.**
  `mcp.testConnection` built a stdio transport straight from the JSON the
  renderer sent: no executable allowlist, and a working directory taken from
  that JSON. It now asks the MCP host, which builds every stdio transport in
  one place (`createStdioTransport` in
  `apps/desktop/src/main/services/mcp-host.ts`). A command that is not
  allowlisted is refused before anything is spawned, the child gets the
  scrubbed environment and a working directory pinned under user data, and an
  unwired or empty allowlist fails closed. A failed test now closes the
  client it opened; before, only a successful test did. The handler is in
  `apps/desktop/src/main/ipc/handlers/extensions.ts`.
- **The Copilot re-analyzes after a run hits a budget cap.** The event
  trigger waited for `agentic.failed` with `reason: 'budget_exhausted'`,
  which is the run's status. The reason a run reports is the cap it hit:
  `budget_iterations`, `budget_steps`, `budget_tokens` or `budget_timeout`,
  so the trigger never fired for a real run. `reasonForEvent` in
  `apps/desktop/src/main/services/copilot-event-trigger.ts` now accepts all
  four, and still ignores provider errors, tool errors and cancellations.

- **Copilot analyses can be traced, stopped and counted.** The last event of an
  analysis lacked the trace id its run carries, so Audit could not put the two
  together. Two analyses of one workspace could overlap, and Stop then reached
  only the newer one; now the running one is shared. What a stopped analysis
  had already used counts against the budgets.
- **One damaged row no longer breaks a list.** Meeting attendees, action items
  and file tags were read from the database without checking that they are
  lists. All stored JSON now goes through `apps/desktop/src/main/db/json-columns.ts`,
  which reads damaged values as nothing.

### Removed

- **Code that nothing used.** Parts of `@team-x/intelligence` (metrics,
  prompt versions, retrieval evaluation, streaming, tracing, planning, the
  retrieval cache and the `experimental` entry point), the adaptive router in
  `@team-x/provider-router`, seven `enhancedAi.*` channels that no screen could
  reach, the tracing settings, the old spike scripts and a number of unused
  helpers and types. What the app uses works as before. Data already saved by
  long-term memory and the knowledge graph still loads.
- **The unpublished project site and its Pages workflow.** `docs/site/` was
  a second landing page, styled before the Command Console design system and
  duplicating team-x.app. `.github/workflows/pages.yml` existed to publish it,
  but GitHub Pages was never enabled on the repository, so every run failed
  at `configure-pages` with "Get Pages site failed". team-x.app is the
  project's one public site.

### Internal

- **Releases are made on GitHub, without a signing key on anybody's computer.**
  The Release workflow, run on `main` with "Create the draft release" on, builds
  the installers and drafts the release; publishing the draft makes the tag on a
  merge GitHub has signed. `scripts/plan-release.mjs` refuses any other branch, a
  commit without a verified signature and a version that is out. Pushing a tag
  no longer starts a release.
- **The Windows installers are signed** with Azure Artifact Signing. No password
  or key is stored: Azure trusts the release job on `main` and lets it sign with
  one certificate profile. The release fails if the publisher on the files is not
  the one installed apps accept updates from.
- **The Linux packages are built on Ubuntu 24.04.** `ubuntu-latest` became 26.04,
  where the AppImage tools do not start.
- Sixteen files over the 800-line limit are split along the seams their
  exceptions named, and the exceptions are gone: the orchestrator and its run,
  the IPC registration, the command service, the Copilot analyzer, the agentic
  loop, the planner tools, the context assembler, the budgets, the external
  runtimes, the autonomy checks and benchmark, the Hugging Face downloads, the
  Paperclip import, the text chunker and the enhanced AI service. A channel
  without a handler no longer compiles.
- `pnpm typecheck` covers the tests of the main process and of every package.
  Only the renderer's were checked before, and some tests called things that no
  longer existed.
- No module imports itself through another any more.
- The text chunker no longer looks for the `tiktoken` package, which was never a
  dependency. It estimates tokens from the length of the text, as it always did.
- Signing the role pack works again, on Windows and from a fresh checkout.
  `pnpm sign:pack` could not find `tsx`, and read a build that git does not keep.
  `pnpm sign:pack:verify` checks the result.
- Packaging works with `tar` 8, the only line without open advisories: `node-gyp`
  is held at 13, because 12 passes it an argument it no longer accepts.
- Three unused dependencies are removed: `@electron/rebuild` from the desktop
  app, and one workspace link each from `intelligence` and `telemetry-core`.
- The tool set the end-to-end tests use is compared with the real one, name by
  name and argument by argument. It had kept level rules the app dropped.
- The planner's own copy of the ticket hand-over is removed. Nothing had called
  it since delegations wait for approval.

### Documentation corrections

- **The planner guide described tickets that appear at once.** Delegating files
  a request in Autonomy, Approvals, and the ticket is created when you approve
  it. The guide, the FAQ and the example run now say so, and no longer promise
  that work moves up the org chart.
- **The docs promised a way to install role packs.** There is none: the app
  loads the pack it ships with, and nothing else. The API reference, FAQ and
  demo walkthrough now say how to add a role in a build from source.

- **The README dropped its em dashes and three stale claims.** It gives the
  current number of unit tests, links the
  Command Palette Reference as the palette reference it is (it promised CLI
  tool documentation; v3.5.0 removed that tool), and says the first launch
  adds an Ollama (Local) provider at `localhost:11434` (it said Team-X
  auto-detects Ollama, which nothing does; the row is seeded in
  `apps/desktop/src/main/services/providers.ts`). The repository's About
  text and the v3.4.0 release notes lost their em dashes as well.

- **The integration guide showed an SSE `headers` option that does not
  exist.** `docs/developer-guide/integration-guide.md` registered a remote
  MCP server with an `Authorization` header built from an `${env:...}`
  placeholder. The SSE transport reads `url` and nothing else, and nothing
  expands placeholders in an SSE config. The example now shows `url` alone,
  and the guide says what the transport accepts.
- **The Copilot guide named a trigger reason no run reports.**
  `docs/user-guide/copilot-service.md` and the comment above the Copilot
  payloads in `packages/shared-types/src/events.ts` described the budget
  trigger as `agentic.failed { reason: 'budget_exhausted' }`. Both now list
  the four budget reasons (see Fixed).

## [3.5.0] - 2026-10-08

**Trust release.** Every setting now does what its label says, refusals explain themselves, and every model call counts against your budget. Customer-facing summary: [What's New](docs/user-guide/whats-new.md#v350-2026-10-08).

This release also addresses every finding of the [2026-10-07 engineering audit](docs/CODEBASE_AUDIT_2026-10-07.md): P0-1 and P1-1 were fixed in #39, the rest below. Two are programs rather than single fixes. The largest modules are split, and the remaining long files are capped and listed for decomposition (P1-7). The dependency upgrades that need code migration, starting with the AI SDK, are ordered in the [upgrade program](docs/developer-guide/dependency-upgrade-program.md) (P3-2). What still needs the maintainer, such as signing certificates and applying the branch rulesets, is listed in [Release Signing](docs/developer-guide/release-signing.md) and [Branch Governance](docs/developer-guide/governance.md).

### Security

- **Electron 31 → 44.7** (Node 24.21, Chromium 152). Electron 31 was out of
  support and carried high advisories (context-isolation bypass, sandbox and
  popup escapes, use-after-frees). better-sqlite3 13 and @electron/rebuild 4
  build against the new ABI. (P0-2)
- **Zero critical or high production advisories.** `pnpm audit --prod` went
  from 86 findings (1 critical, 33 high) to 4 lows, all in AI SDK v3 and
  fixed only by its major migration. Across the whole build graph, 201
  findings (6 critical, 90 high) became 1 high with no patched release,
  accepted as an expiring exception. Upgrades include the MCP SDK 1.32,
  drizzle 0.45, electron-updater 6.8.9, Vitest 4.1, Vite 6.4,
  electron-vite 4 and electron-builder 26.15; AI SDK v3's unused Vue,
  Svelte and Solid bindings are removed. `pnpm audit:deps` now fails CI on
  any unaccepted critical or high advisory, or an expired exception.
  (P0-2, P3-2)
- **Strict Content-Security-Policy in every build.** The packaged renderer
  shipped the development policy (`'unsafe-eval'`, inline script, localhost
  origins); the hook meant to replace it never existed. Builds now carry
  `script-src 'self'`, `connect-src 'self'` and `'none'` for objects, base
  URIs, forms and frames, and CI and the release workflow check the built
  page. (P0-3)
- **A central renderer trust boundary** (`main/security/renderer-boundary.ts`).
  Every IPC handler refuses any sender but the app's own top-level frame.
  Off-app navigation and redirects are blocked, `window.open` is denied
  (https and mailto open in the browser), webviews are refused, and every
  permission is denied except the sanitized clipboard write. An E2E spec
  proves each against the built app. (P0-3)
- **Local-only endpoints stay local at the socket.** The local-address check
  now runs inside the connection's own DNS lookup, so DNS rebinding cannot
  swap in a public address after the check. Public IP literals, redirects,
  proxies and pooled sockets are refused. HTTP runtime profiles use the same
  fetch whenever Settings → Privacy forbids cloud. (P1-3)
- **Hardened Hugging Face downloads.** Windows device names, characters
  Windows forbids (including NTFS stream separators) and trailing dots or
  spaces are refused in every path segment. Redirects are followed only to
  Hub hosts over https. A file must announce its size and may not exceed
  it, free space is checked first, and running out of space mid-transfer
  keeps the partial file for resuming. (P1-3)

### Changed

- **Signed, verified and attested releases.** macOS signs and notarizes
  whenever the Developer ID credentials exist; Windows signs with Azure
  Trusted Signing or a PFX. The release fails on an invalid Authenticode or
  codesign/notarization check unless an explicit unsigned override is set,
  and then the release notes say so. Windows NSIS and macOS DMG builds are
  installed, launched and uninstalled in CI, every installer gets a
  build-provenance attestation, and an SPDX SBOM is attached. A manual dry
  run publishes nothing; only a `v*` tag does. v3.5.0 itself ships unsigned:
  no signing credentials are configured yet, so the override is set and its
  release notes say so. (P0-4)
- **Every model call honours runtime profiles.** The agentic loop, its
  write-side tools and the Copilot analyzer built their own provider factory,
  so a runtime profile bound to those agents was ignored. They now resolve
  through the same execution policy as chat, meetings, delegation, Enhanced
  AI and the palette. (P1-8)
- **Faster start-up.** The renderer is now minified, and every view except
  the default dashboard loads on first visit. The entry script fell from
  3.5 MB to 620 KB (180 KB compressed). The Iosevka font is subset to the
  characters the app uses, from 984 KB to 59 KB. CI fails a build that
  outgrows its bundle budget. (P2-2)
- **Preview features say so.** Cloud workspace linking, operator invites
  and cloud identity carry a "Preview · local only" label. A reserved link
  no longer lights a green "Linked" lamp or invents a last-sync time, and
  copy no longer claims invites are sent or memberships mirrored. The
  lexical reranker is named for what it is. (P2-3)
- **Smaller source modules.** The 8,000-line IPC handler file is split into
  one module per bounded context under `main/ipc/handlers/`, and the
  3,700-line shared IPC contract into request shapes, channel map and bridge
  modules under `shared-types/src/ipc/`; every export stays where it was.
  The 3,800-line main-process entry is now a 354-line boot sequence over
  phase modules in `main/boot/`.
  Production source is capped at 800 lines (`pnpm audit:filesize`); longer
  files are listed with a reason and a cap that can only come down. A parity
  test now also holds the shared-types contract to the preload. (P1-7)
- **`@team-x/intelligence` API.** The root export carries the stable modules
  only. Retrieval evaluation, prompt versioning and the metrics dashboard
  moved to `@team-x/intelligence/experimental`, and a snapshot test fails on
  any unintended change to either surface. (P2-4)

### Fixed

- **A fresh install opens on its first launch.** An installed build looked
  for the starter role packs one directory above the resources folder that
  holds them, so the first launch on an empty database stopped with "Team-X
  failed to start". The second launch then opened a company with no Chief
  Executive Officer or Senior Fullstack Engineer, because the company row
  had been written before the failure. The first-run seed now takes its path
  from the one resolver that knows the packaged layout.
- **Local models start on Linux and macOS.** The llama.cpp fetcher dropped
  the library symlinks when it flattened the archive, so the bundled
  `llama-server` could not load its libraries. The release now refuses an
  installer whose bundled server does not start. (P1-6)
- **Chunking keeps every word, and code blocks whole.** Property tests over
  both RAG chunkers found and fixed: minified JSON and other unbroken text
  cut mid-token, emoji and astral characters split in half, code fences
  stripped of their language tag, and chunk positions that did not match
  the source. Every chunk is now the exact source span it reports. (P1-2)
- **Tracing headers follow W3C Trace Context.** `traceparent` omitted the
  version field and rejected the standard form; both directions now work,
  and old headers still parse. (P1-6)
- **The model detail drawer is named in every state.** Its loading and error
  states opened as an unnamed dialog. (P2-1)

### Internal

- **Tests tell the truth.** Coverage counts production files only, loaded or
  not: the honest baseline is 59% of lines and 48% of branches, with ratchet
  floors per module (98/95 for the security boundary). E2E fails a test that
  passes only on retry. A nightly lane runs the real `llama-server` and
  Ollama. Any test that writes an unexpected `console.error` or `warn`, or
  trips a Radix accessibility warning, fails. (P1-6, P2-1, P2-7)
- **CI policy gates:** dependency audit, whitespace and conflict markers,
  documentation links (`pnpm audit:links`), source file size and workflow
  lint (actionlint), plus the packaged-CSP and bundle-budget checks after the
  E2E build. The claim-evidence audit runs strict and fails below 200 parsed
  claims. (P1-4, P2-5, P2-6)
- **Branch governance.** Checked-in rulesets for `main` (pull requests only,
  a code-owner review, strict required checks) and for signed release tags,
  CODEOWNERS for the trust-boundary and release paths, a PR template that
  mirrors the review wall, and a break-glass procedure. A test keeps the
  required checks and CODEOWNERS paths real. (P1-5)
- **ESLint's import-cycle check works, in 47 s instead of 2 min.** Without a
  TypeScript resolver it could not read any import and never found a cycle.
  `pnpm clean:diagnose` lists local build residue and removes a class only
  when asked. (P3-1, P3-3)

### Added

- **Settings → Privacy is enforced.** "Local Only" promised "No data leaves
  your machine", but `max_privacy_tier` only drew an "allowed" flag in the
  panel; nothing that chose a provider read it. Now every path that reaches a
  model checks the tier at call time, so a change applies to the next call:
  - the provider factory (`create`, `resolveForEmployee`) at every
    construction site in `main/index.ts` — chat, tickets, delegation,
    meetings, Copilot, Enhanced AI — pinned by
    `apps/desktop/src/main/composition-root-wiring.test.ts`;
  - every embedding call (checked per `embed()`, because RAG builds its
    adapter once at startup);
  - external runtime profiles, which never went through the factory. Codex,
    Claude Code and Cursor count as Proprietary Cloud (command or endpoint),
    a command runtime counts as Proprietary Cloud because its destination is
    unknowable, and an HTTP runtime is Local only when its host is provably
    on the local network — the same rule Local model endpoints follow
    (`runtime-profile-provider-service.ts`).

  A refused provider is never silently re-routed. The run fails before any
  key is read or process spawned, with a `PrivacyTierViolationError` that
  names the provider, both tiers and the way out, e.g. `Provider "Anthropic
  (claude-haiku-4-5)" is Proprietary Cloud-tier, but Settings → Privacy
  allows Local Only. Choose a local provider (Ollama) for this employee or
  raise the privacy tier.` An unrecognised tier on either side is refused.
  The Privacy panel lists the configured providers the current tier refuses
  (GO / NO-GO lamps) before anything runs, and tags the retrieval embedding
  provider when it is one of them.

- **Turn failures are shown where you are looking.** The renderer never
  displayed the reason in a `work.failed` event — a refusal looked like an
  employee ignoring you, and a direct-line drawer waiting on a refused turn
  stayed busy for good (queued follow-ups never sent). The direct line now
  shows the reason under the transcript (`TurnFailureNotice`) and stops
  waiting; timeline rows name the employee and give the reason. The
  orchestrator also reports a turn refused at provider resolution itself, so
  ticket creation, assignment, participant wake-ups, delegation pickups and
  meetings no longer fail silently (chat.send, which already reported them,
  does not repeat it).

- **Meeting minutes summarise and file action items.** Minutes were the raw
  transcript and action items a literal empty array, so the ticket-creation
  loop never ran. The chair's model (budget-checked, 60 s timeout, capped
  transcript) now writes a summary and action items; assignees must have
  attended and at most 20 tickets are filed. Any failure falls back to the
  transcript and the meeting still ends.

- **Installed Extensions panel.** MCP servers and skills could be added but
  never disabled or removed, so an added MCP server's subprocess could not
  be stopped from the app. Settings → Extensions now enables and disables
  each MCP server, and removes (with confirmation) each server and skill
  (`apps/desktop/src/renderer/src/features/settings/extensions-section.tsx:523`,
  `:535` and `:614`).

- **Proactive Mode autonomy control.** `settings.setProactive` had no caller.
  The dashboard control offers conservative / balanced / autonomous and says
  what each does today: only conservative changes behaviour (it blocks goal
  breakdown); autonomous currently runs like balanced and is recorded on
  audit events.

- **Copilot answers are grounded in Enhanced AI.** A new system-copilot tool,
  `search_company_knowledge` (`apps/desktop/src/main/services/agentic-tools-copilot.ts`),
  gives `copilot.ask` semantic search over the company's indexed messages,
  meeting minutes, tickets, goals, projects and vault files, plus the facts
  long-term memory has kept and the knowledge-graph entities a question mentions. It returns
  grounding only — the Copilot's own model writes the answer, and the search
  shows in the step stream. Long-Term Memory and Knowledge Graph in Settings →
  Enhanced AI decide whether facts and entities are included. Completed
  Copilot exchanges are handed to long-term memory, so what a conversation
  establishes is recalled later. Built on a new retrieval-only
  `AiService.retrieve` in `@team-x/intelligence`, so no second model call is
  spent on an answer nobody reads.

- **Long-term memory and the knowledge graph persist.** Facts, summaries and
  graph nodes lived in in-memory stores and vanished when the app exited.
  Migration `0037_enhanced_ai_memory` adds four tables and
  `db/repos/enhanced-ai-memory.ts` implements the package's memory and graph
  repos over them; a shared contract spec holds the SQL repos to exactly the
  in-memory behaviour. A company's memory is deleted with it.

- **Paperclip Import can hand its result to Portability.** "Save as package…"
  (`paperclip.savePackage`) converts the export again in the main process and
  writes it as a `.teamx-package.json` through a native save dialog; "Review &
  import in Portability" puts that file in the Portability import field. The
  preview used to end by pointing at Portability, which imports a package
  file, while nothing ever wrote one.

- **Approximate retrieval for large corpora.** RAG ranked by scoring every
  stored chunk on every query (`rag/service.ts`, `listByCompany` then a full
  cosine scan) — O(N·D), which at 10k chunks and 768 dimensions is ~7.7M
  multiply-adds before a single result comes back.
  `packages/intelligence/src/rag/ann-index.ts:122` adds an IVF index in plain
  TypeScript: k-means partitions the vectors, and a query scans only the
  nearest `nProbe` partitions. No native extension, so it is exercised under
  Vitest — the constraint that ruled out reinstating sqlite-vec.
  `rag/service.ts` drives it from `retrieve`, for the RAG service the desktop
  app builds at startup (`buildRagService` in `apps/desktop/src/main/index.ts`).

  It is approximate, so two properties are pinned rather than assumed.
  Probing every partition reproduces brute force *exactly* — same ids, same
  order — so the index is a relaxation of the exact path, not a different
  ranking. And recall is measured against brute-force ground truth:
  `ann-index.test.ts` records 62.3% @ nProbe=1, 93.3% @ 6, 97.5% @ 10, 100% @
  all 32, and fails below 90% at the tested setting.

  It engages only above `ann.minVectors` (default 4096). Below that the corpus
  keeps today's exact behaviour unchanged, because trading recall for speed on
  a small corpus costs answer quality for no measurable gain.

- **Private Operator Access — the Settings panel for supervising this workspace
  from a device that is not the workstation.** `private-operator-access-service.ts`
  computed a full decision record — which capabilities an exposure mode would
  permit, which it refuses, and the guardrails that hold either way — and
  nothing in the app had ever called it. It now reaches the renderer through
  `privateOperator.plan` and `privateOperator.snapshot`
  (`apps/desktop/src/main/ipc/private-operator-handlers.ts:90`), mounted at
  `apps/desktop/src/renderer/src/features/settings/settings-view.tsx` behind an
  error boundary. Refusals render at the same weight as permissions, and the
  panel opens on `localhost` — the only mode that never leaves the machine.
  Nothing here opens a listener; asking for a plan is a pure read.

- **Paperclip Import — read a Paperclip export folder and see what it would
  become before anything is created.** `paperclip-import-bridge.ts` converted an
  export folder into a `CompanyPackage` and had no caller. It is now reachable
  through `paperclip.preview`
  (`apps/desktop/src/main/ipc/paperclip-handlers.ts:41`) and the panel at
  `apps/desktop/src/renderer/src/features/settings/paperclip-import-section.tsx`.
  Adapters that will not convert and secrets that must be re-entered are listed
  with their reasons. "Save as package…" writes the converted package to a
  `.teamx-package.json` (`paperclip.savePackage`), and "Review & import in
  Portability" hands that file to the Portability import, so committing stays
  with `companyPortability.importPackage`, which already owns secret binding
  and the per-entity plan.

- **A Models tab — the local GGUF subsystem is now something you can use.**
  Everything below existed as tested main-process code and IPC channels with no
  way to reach it. It now has four panels:
  - **Library** — register a `.gguf` file or point Team-X at a folder to watch,
    see each model's architecture, quantization, parameter count and size, load
    and unload against the pool, and open a per-model drawer for its system
    prompt, chat-template override and advanced tuning. A model whose header
    could not be parsed reads as "Unknown" rather than showing zeroes, and a
    broken split set explains itself in the row.
  - **Discover** — search Hugging Face for GGUF repositories, open a repo to see
    its files and sizes, and queue downloads. Transfers can be paused, resumed
    and cancelled; a paused transfer keeps the bytes already on disk, and
    quitting the app pauses rather than discards.
  - **Endpoints** — add an LM Studio, Ollama, llama-server, KoboldCPP or vLLM
    box on your network, probe it for reachability with a measured latency, and
    edit or remove it. A non-local address is refused, and the refusal says why.
  - **Runtime** — the GPU inventory across CUDA / ROCm / Vulkan / Metal / CPU,
    the active backend and any automatic fallback with its reason, the bundled
    llama.cpp build, and the LRU pool with its capacity.

  Per-model benchmarks record prompt-eval and generation throughput measured
  from llama-server's own timings, a wall-clock time to first token, and peak
  VRAM where the hardware can report it. Where a figure genuinely cannot be
  measured the panel says so — "Not measured", "Unknown", or no percentage at
  all — rather than printing a zero.

- **`localGguf.library.listFolders`** — a new channel, and the reason watched
  folders are manageable at all. `removeFolder` and `scanFolder` each take a
  folder id, and nothing in the contract could produce one, so both were live
  handlers with no reachable caller. The Library panel now lists every watched
  folder with its reachability, rescans it on demand, and can stop watching it
  (with a confirmation, since that drops the models it contributed).

- **A native `.gguf` file picker** (`system.selectGgufFile`). The bridge had
  only a directory picker, so there was no way to hand `library.addFile` a
  path. The directory picker also hardcoded the title "Select skill folder",
  which would have appeared over the model-folder dialog; the title is now the
  caller's to supply.

- **The local GGUF backend is complete end to end.** Fourteen of the thirty-five
  `localGguf.*` IPC channels (thirty-six once `library.listFolders` landed) were
  registered handlers that threw
  `"not implemented yet (Phase 1 stub)"`. The preload bridge advertised the
  whole namespace, so the surface looked live while a third of it could only
  fail at the moment anything reached it. All fourteen now delegate to real
  services:
  - **Remote LAN endpoints** (`endpoint.list/add/remove/test/update`) — add an
    LM Studio, Ollama, llama-server, KoboldCPP or vLLM box on your network,
    probe it over the OpenAI-compatible `/v1/models` route with a measured
    latency, and store an optional auth header in the OS keychain. Endpoints
    are validated as genuinely local-network: loopback, RFC1918, link-local,
    `.local` mDNS or a bare LAN hostname. A public host is refused rather than
    stored under a `Local` privacy-tier label it does not deserve.
  - **Hugging Face browser** (`hf.search/modelCard/startDownload/pauseDownload/
    resumeDownload/cancelDownload/activeDownloads`) — GGUF-scoped repository
    search, model cards with real file sizes and a description read from the
    repo README, and a resumable download manager. Bytes land in a `.part`
    file and are renamed only once the transfer completes, so an interrupted
    download is never mistaken for a usable model; resuming continues from the
    byte offset instead of starting over, and quitting the app pauses rather
    than discards.
  - **Benchmark runner** (`benchmark.run/history`) — loads a model through the
    pool, drives one fixed completion, and records prompt-eval and generation
    throughput from llama-server's own timings, a wall-clock time-to-first-token,
    and peak VRAM sampled from `nvidia-smi` where that is available.

### Fixed

- **The Linux AppImage no longer needs FUSE 2** (#16, following #4). The
  legacy electron-builder toolset embedded an AppImage runtime that
  `dlopen()`s `libfuse.so.2`. Ubuntu 22.04+ no longer installs it, so a stock
  desktop could not start the AppImage. `toolsets.appimage: "1.0.2"` in
  `apps/desktop/electron-builder.yml` embeds AppImage's static-pie
  type2-runtime instead, which has no shared-library dependencies and mounts
  through the stock `fusermount3`.
  - Verified on a host with zero `libfuse.so.2`: the image self-mounts and
    boots headlessly.
  - `release.yml` now proves the same before publishing. It removes FUSE 2,
    installs only `fuse3`, asserts the runtime is statically linked, then
    mounts and boots the image.
  - The README, BUILD_GUIDE, quick start and FAQ drop the FUSE 2 install step
    for new releases, keep it for v3.4.0 and earlier, and now give the real
    installer file names (`x86_64.AppImage`, `amd64.deb`, `-Setup-x64.exe`).

- **Review of this branch (`/review`, Stage 2).** Ten findings. Each one was
  reproduced or confirmed against the code and fixed with a test that fails
  on the previous code:
  - **Oversized chunks.** Both RAG chunkers could emit one chunk of any
    length. This happened for text with no blank lines, minified JSON, code,
    or one big fence, and the probe produced a single 138 KB chunk.
    `maxChunkTokens` is now a hard ceiling. The fixed window splits at
    whitespace, or cuts an unbroken run.
  - **Local Only refused employees with no explicit provider.** The built-in
    fallback tried Anthropic first, so those employees were refused even with
    Ollama configured. Built-in defaults the tier forbids are now skipped. An
    explicit choice (the employee's or the company default) is still refused,
    never swapped (`apps/desktop/src/main/services/provider-factory.ts:482`).
  - **Ending a meeting twice.** Two ends racing the minutes call both ran:
    two model calls, duplicate tickets, two `meeting.ended` events. The
    second end is now refused, and so are interjections while the meeting is
    ending.
  - **Enhanced AI used the wrong company.** Its model calls ran on the first
    live company's provider, with no budget check and no run row. Each call
    now carries the company that caused it (AsyncLocalStorage). Calls go
    through `runGovernedCompletion`: a read-only hard-cap check, a run row,
    and spend posted to the ledger. Command-palette classification is now
    recorded the same way.
  - **Model setting with an external runtime.** Setting an Enhanced AI model
    while the system agent ran on an external runtime handed `runtime:<kind>`
    to the provider factory, which failed every call. The runtime is now
    used as-is.
  - **Knowledge-graph lookups.** Ingesting N new entities rescanned the
    company's whole graph N+1 times. Labels are now loaded once per company.
  - **One copy of the privacy rule.** The Privacy panel kept its own copy of
    the tier rule and labels. Both now live in `@team-x/shared-types`. The
    `getProviderFactory()` singleton now enforces the tier as well.
  - **Hire dialog and autonomy mode.** These choosers styled their selection
    inline and focused with a ring, which is invisible on caps in Night Ops.
    They now use the console chooser recipe (`.cap` + `.cap-select`, outline
    focus).

- **The command palette never used a model.** Production classified every
  command with a closure that ignored its input and answered
  `complex_request` at confidence 0, so no structured intent (hire, assign,
  …) ever resolved. `palette-classifier.ts` streams the classifier prompts
  through the company's system-agent provider, gives up after 15 s, skips
  the model for a company over a budget hard cap, and falls back to the
  agentic loop whenever it cannot classify.
- **Settings → Agentic Loop and Settings → Memory did nothing.** Max Steps,
  Max Tokens and Timeout were never passed to the loop, and the memory
  budget and recent-turn limit shaped only the renderer's preview. Both are
  now read per run / per turn.
- **Query expansion was computed and discarded.** Retrieval used the first
  expansion, which is always the original query. It now retrieves for the
  original plus up to three expansions and keeps each chunk's best weighted
  score; `similarity` stays the raw cosine, so the threshold keeps its
  meaning.
- **Semantic Chunking reached only an indexer nothing calls.** The switch
  now chooses the chunker of the RAG index the app uses (read per indexing
  call; Rebuild re-chunks existing content).
- **A refused embedding provider failed every chat turn.** Retrieval now
  continues without vector search — tickets, goals, projects and vault still
  match — and indexing pauses, with one log line instead of one per message
  (`embedding-refusal-reporter.ts`).
- **Proactive Mode's per-company switch turned every company off**, and the
  per-company state was lost on restart. Each company's opt-out is stored in
  its settings; Settings → Extensions holds the master switch.
- **Re-enabling an MCP server left its tools invisible** until restart: it
  reconnected with the row's stale `enabled: false`.
- **The Hire dialog offered two roles.** It lists the full catalog, grouped
  by level and searchable.
- **The operator was hard-coded as "Rocky"** in minutes, the meeting detail,
  the audit view and the Commands card, and meeting messages were filed
  under `user-rocky` while everything else uses `rocky`. The operator is
  "You", employees are named from the roster, Copilot-issued commands read
  "Copilot", and meetings use the local owner id.
- **Trace sampling, cache invalidation and stats in `@team-x/intelligence`.**
  `traceSampleRate` was never read (every trace was recorded); per-company
  and per-source cache invalidation flushed everything; and
  `avgExpansionsPerQuery` returned a total. `minConfidence`, the planning
  threshold and the GPU probe timeout are now honoured.
- **An intermittent port-allocator test failure** was test pollution:
  default-range allocations stayed reserved inside the fixed-range tests'
  windows. Those tests now use 40xxx.

- **Factory methods no longer depend on their call site.** 18 object literals
  across the repos, the intelligence package and `ipc/handlers.ts` called their
  own siblings through `this.`, which resolves via the receiver — so
  `const { get } = settingsRepo; get(k)` threw `TypeError: Cannot read
  properties of undefined`. 87 call sites now resolve lexically against a named
  local. Latent rather than live (nothing destructured them yet), and pinned by
  21 detached-call cases in
  `apps/desktop/src/main/db/repos/factory-this-binding.test.ts:75`, every one of
  which failed before the change.

- **IPC channel drift is now caught at test time.** A channel could sit in the
  preload table with no handler behind it and fail only when a user clicked the
  control that called it — the shape of the fourteen `localGguf.*` stubs.
  `apps/desktop/src/main/ipc/channel-parity.test.ts` cross-checks the preload
  table, `REQUEST_CHANNELS` and every registered handler.

- **Shutdown now tears down every IPC handler it mounted.** 37 channels —
  `system.selectGgufFile` and all 36 `localGguf.*` — were registered from
  `index.ts` but never listed in `REQUEST_CHANNELS`, so the `unregisterIpc()`
  closure that `app.will-quit` invokes walked straight past them. Latent, not
  live: registration happens once, so nothing outlived anything. It would have
  become a crash the moment anything re-registered, because Electron throws on
  a second `handle` for the same channel. `register.ts:68` now composes the
  teardown list by spreading each registrar's own exported tuple
  (`SYSTEM_DIALOG_CHANNELS`, `LOCAL_GGUF_*_CHANNELS`) instead of restating the
  strings, so a channel added to a registrar is torn down without a second
  edit. `apps/desktop/src/main/ipc/teardown.test.ts:115` proves it
  behaviourally — it mounts the real registrars against a recording `IpcMain`
  and asserts the real teardown closure removes what was mounted. The earlier
  changelog entry describing this gap as "recorded rather than closed", and its
  count of 26 `localGguf.*` channels, were both wrong and are corrected here.

- **The intermittent suite failure is identified and fixed.** A previous run
  showed one failure that could not be attributed because its output was not
  captured. Five consecutive full-workspace runs reproduced it once, with
  output: `library-panel.test.tsx` → "does not carry one model's unsaved
  prompt into another", `Test timed out in 5000ms`. Not an assertion failure —
  the test types the longest string in the suite, and userEvent's default 0ms
  delay still yields a macrotask between every keystroke, so 24 characters cost
  24 event-loop turns on top of the events each dispatches through `act()`.
  Measured 1,163ms idle and 5,280ms under a parallel sweep. The three tests
  that type long strings now use `userEvent.setup({ delay: null })`, which
  dispatches the same events without the artificial turns: that test dropped to
  485ms. Separately, `apps/desktop/vitest.config.ts` raises `testTimeout` to
  15s, because the slowest remaining test under the same load was 4,412ms —
  12% headroom against the 5s default, which is not enough to be stable. No
  assertion changed; a hung test still fails.

- **Concurrent model loads can no longer be handed the same port.**
  `allocatePort` picked a random candidate, probed it by binding and then
  *closing* the socket, and returned the number while holding nothing — so two
  callers drawing the same candidate both saw it free and both received it.
  `pool-service.ts:212` takes exactly that path for every model load, so with
  `maxConcurrent > 1` one llama-server could fail to bind. Measured collision
  rate for four concurrent draws over the 16,384-port range: 0.037%, or about
  1 in 2,674. `packages/local-gguf-runtime/src/runtime/port-allocator.ts:52`
  now records handed-out ports, claiming each *before* awaiting the probe
  (claiming after is a check-then-act race across the await, which reproduced
  the collision in test). Reservations expire after a spawn window rather than
  needing release, and a probe that throws releases its claim.

- **Enhanced AI answered from a simulation layer instead of your model.** The
  desktop Enhanced AI service accepted a fully-wired LLM completion function,
  embedder, RAG repository and embedding dimension from the composition root
  and then discarded all four. `enhancedQuery` returned the literal string
  `"Found N relevant context items."` as its answer, `streamQuery` echoed your
  own question back word by word on a 20ms timer, fact extraction returned 0,
  the knowledge graph returned empty, plan creation returned
  `{ id: 'placeholder' }`, and statistics were hardcoded zeros — all in front
  of roughly 3,700 lines of complete, tested intelligence code that nothing
  called. The service is now composed on that real stack.
- **Every Settings → Enhanced AI toggle was inert.** All seven switches
  (query expansion, semantic chunking, long-term memory, knowledge graph,
  multi-turn planning, streaming, tracing) persisted a value that no code
  read — the settings getter and setter were their only consumers. The
  service now reads them; the per-call gates take effect immediately, while
  query expansion and tracing apply on next launch. (Reading them was not
  enough on its own — see "Enhanced AI was unreachable and off by default"
  below. Streaming and planning were later removed instead — see Removed —
  and Semantic Chunking now drives the app's RAG index.)
- **Answer generation in `@team-x/intelligence` was fabricated.** The unified
  AI service built its "answer" by concatenating the first 50 characters of
  the top three retrieved chunks, never consulting the configured model.
  Answers are now generated by the model, grounded in the retrieved context
  and instructed to cite it and to say so when the context does not cover the
  question. With no provider configured the service returns a clearly
  labelled context digest rather than passing a synthesized string off as an
  answer.
- **Streamed answers silently lost about half their characters.** The
  non-streaming query path and the result promise both iterated the same
  async generator, so each received a disjoint subset of chunks.
- **Indexing could hang the app.** The Enhanced AI chunker never terminated:
  once a window reached the end of the input the cursor stopped advancing and
  the same tail chunk was appended forever, exhausting the heap. It is
  synchronous and reachable from a registered IPC handler, so it froze the
  main process outright.
- **Documents under ~200 characters were never indexed.** The semantic
  chunker discarded any final chunk below `minChunkTokens` with no fallback,
  so short tickets, messages and notes produced zero chunks and vanished from
  retrieval without an error. The minimum is now a merge threshold: an
  undersized tail merges into its predecessor and an undersized document
  still produces one chunk.
- **Proactive Mode reported permanently-zero metrics.** The Active Work,
  Queued Work and Last Scan tiles on the Mission Control rail and in
  Settings → Extensions were fed by hardcoded `0 / 0 / null`. They now report
  observed runtime state.
- **Proactive work bypassed budget governance.** The work scanner synthesized
  thread and message ids for rows it never created and called the
  orchestrator directly, skipping the budget-admission check, thread creation
  and trigger-message creation that the already-implemented (and fully
  tested, but never instantiated) proactive dispatcher performs. That
  dispatcher is now the only dispatch route, and round-robin assignment
  rotates within a scan instead of always selecting the first eligible
  employee (and, with the Proactive Mode fix below, across scans too).
- **Blocked-work audit events recorded a false autonomy mode.** Every
  `proactive.blocked` payload carried a hardcoded `balanced`, so operators
  running in conservative or autonomous mode had an audit trail describing a
  posture they were never in.
- **`LoggerOptions.file` was silently ignored.** The RAG structured logger
  documented a `{ path, maxSize, maxFiles }` file sink that was never read;
  callers configuring a log file lost their logs with no error. File logging
  now works, with size-based rotation and a one-shot warning if the path is
  unwritable.
- **GPU detection did nothing on macOS and Linux.** Both platforms reported
  "no GPU" regardless of hardware, despite shipping installers, and despite a
  complete cross-platform probe already living in
  `@team-x/local-gguf-runtime`. The profiler now uses that probe's parsers via
  `system_profiler` on macOS and `nvidia-smi` (with an `lspci` fallback) on
  Linux.
- **A company-provider sync helper destroyed explicit employee settings.**
  `syncProviderToEmployees` cleared `providerPref` for *every* employee in a
  company rather than only inherited ones, and its set path matched a value
  the schema never stores, so it silently updated nothing. It had no callers
  and was superseded by read-time resolution in the provider factory; it has
  been removed rather than repaired.

- **`embeddings.getStats().avgChunksPerSource` was mathematically meaningless.**
  It divided the total row count by the total row count, so it returned exactly
  `1.0` for every company and `total` when called without a company. It now
  divides by `COUNT(DISTINCT source_id)` and returns `0` rather than `NaN` on
  an empty set.

- **`embeddings.batchUpsert` reached through `this`** inside the object
  literal returned by `createEmbeddingsRepo`, so it threw whenever the repo
  was destructured — which is exactly how `RagRepo` consumes it. `upsert` is
  now a closure both call sites share.

- **Enhanced AI was unreachable and off by default.** Main created the
  service only when `llm_provider` was not `'auto'` — and `'auto'` is the
  default — so with default settings it did not exist; and when it did,
  nothing called it (its seven `enhancedAi.*` channels are not bridged to the
  renderer). It is now created whenever RAG has an embedding provider and is
  used by the Copilot (see Added). Settings → Enhanced AI → Provider and Model
  were written and never read; they now choose the model Enhanced AI uses
  ('auto' keeps the system agent's). Max Tokens and Temperature are removed:
  no provider adapter accepts either, so they could not take effect.

- **Enhanced AI ran every operation against a company that does not exist.**
  Without a `companyId` it fell back to `'default'`, which no company row has,
  and the `enhancedAi.query` / `queryKnowledge` handlers dropped the caller's
  `companyId` — so retrieval came back empty. Company scope is now required.
  Re-indexing a document into fewer chunks also left its old trailing chunks
  serving deleted text; every chunk row of the previous indexing is cleared
  first.

- **The knowledge graph never answered a natural question.** It compiled the
  whole question into a RegExp and tested it against each short node label,
  so "What is Dana working on?" matched nothing — and a question containing
  `+`, `?` or `(` threw. It now finds the entities a question mentions.
  Remembered-fact retrieval ignored the question entirely and returned the
  freshest facts; it now ranks by relevance to the question. Fact extraction
  threw on the usual fenced JSON reply (```json … ```), so no fact was ever
  stored; replies are now parsed and validated field by field.

- **Enhanced AI saw new content up to five minutes late.** It built a second
  RAG service with its own query cache, which the indexer's writes never
  invalidated. It now retrieves through the indexer's service. The ANN cache
  also rebuilds when another instance re-indexes with the same row count
  (it compared counts, not row ids), and rows from a different embedding
  model are ignored instead of producing meaningless scores.

- **Markdown documents crashed the semantic chunker** with a stack overflow
  (it re-entered itself with the same content type), and short code or data
  documents still produced no chunks. Both are fixed, along with a zero-overlap
  bug that made every code chunk repeat all the lines before it.

- **`getStats` in `@team-x/intelligence` reported placeholders** — a literal
  `0.8` freshness, a `0` latency "to be tracked", and plan, span and cache
  counters that nothing incremented. Every figure is now measured.

- **Hugging Face downloads**: a double-clicked Download ran two transfers into
  one `.part` file and registered a corrupt model; a transfer paused after its
  last byte failed on resume and could only be cancelled, deleting the finished
  file. Both fixed. Downloads now accept only `.gguf` files into an absolute,
  existing folder.

- **LAN endpoints**: any dotless or `.local` hostname passed the "local
  network only" check on sight, though `http://ai` is a public TLD and search
  domains can expand a bare name to a public host. Such names are now resolved
  and every address must be private, at add, update and every probe; probes no
  longer follow redirects. Benchmarks no longer count an `nvidia-smi` spawn as
  time to first token.

- **Proactive Mode**: round-robin assignment restarted at the first worker on
  every scan, and two overlapping scans dispatched the same tickets twice (a
  duplicate budget spend). Rotation now continues across scans and a second
  scan joins the one in flight.

- **Paperclip Import** previewed any folder — a mistyped path, an unrelated
  directory — as an empty, importable company. It now refuses anything that is
  not a Paperclip export, naming what it looked for, and refuses export files
  over 50 MB.

- **Linux GPU detection** reported VM and server-BMC display adapters (QXL,
  virtio, VMware, ASPEED, Matrox G200…) as a GPU.

- **The RAG file logger** kept a backup with `maxFiles: 0`, and one failed
  rotation (EBUSY on Windows) turned file logging off for the rest of the run.

- **CI could not install `main`.** The lockfile still listed the three
  dependencies the audit removed, and every CI and release job installs with
  `--frozen-lockfile`.

- **The claim-evidence merge gate verified nothing.** It read its claims from
  tables `CLAUDE.md` no longer has, so it reported "0 verified … out of 0" and
  passed. It now checks every channel documented in `API_ENDPOINTS.md` (219
  at the time of writing) and fails if it ever parses none.

- **Windows CI**: every Hugging Face download test failed on Windows because
  the test filesystem double seeded unresolved paths.

### Removed

- **The `team-x-ai` CLI and the eval entry points.** Every CLI command printed
  fabricated output (and ran twice); `ai:eval` pointed at a missing script and
  the golden dataset held only placeholder ids. The tested evaluator stays,
  reachable through `AiService.evaluate`.
- **Settings → Enhanced AI → Streaming Responses and Multi-Turn Planning.**
  Only Enhanced AI paths the app never calls read them, so they changed
  nothing. A sweep guard keeps them out until a reachable path uses them.
- **Unread options**: `rag.enableRerank`, `knowledge.enableInference`, the
  four `ExtractionOptions` switches, `StreamOptions.transport` and
  `TracerOptions.schemaUrl`.

- **The `localGguf` Phase 1 stub thrower.** With every channel delegating to a
  real service, the shared `notImplemented()` helper has no callers and is
  deleted. A source-pin guard keeps it from coming back: a reintroduced stub
  would still register a handler, so counting channels would not catch it.

- 3,640 lines of unreachable renderer code: the skills and MCP marketplaces,
  the custom skill/MCP install dialogs, the simplified-permissions panel, the
  three built-in catalog data modules that only they imported, a renderer
  environment helper orphaned with them, the retired `CardsView`, an unmounted
  grant-authority dialog, and an unused avatar primitive. The install dialogs
  fabricated their manifest preview — inventing tool names and capability
  grants the user was shown before approving an install — while the real,
  security-hardened manifest loader sat unused behind the live dialogs. Tests
  now pin these paths as absent.
- The unreachable "Coming soon" disabled state on the top-bar navigation: no
  tab ever set it.

- **The entire sqlite-vec "accelerated" retrieval path — it never once ran.**
  `embeddings.similaritySearch`, `populateVecTable` and `findDuplicates`
  (`apps/desktop/src/main/db/repos/embeddings.ts`) all queried an
  `embeddings_vec` virtual table that does not exist in any database Team-X
  has ever created. Four independent reasons, any one of which is fatal:
  `0022_sqlite_vec_integration.sql` was absent from
  `migrations/meta/_journal.json`, so drizzle never applied it; it collided on
  index 0022 with the journaled `0022_long_run_resume_origin.sql`; it INSERTed
  into a `migration_metadata` table defined nowhere in the schema; and the
  `sqlite-vec` extension was never loaded — `db/client.ts` opens
  better-sqlite3, sets three pragmas, and calls no `loadExtension`. On top of
  that the query never referenced the caller's `queryVector` at all (no vec0
  `MATCH` clause), and its `NOT IN` exclusion clause was built without
  parentheses. Every call threw `no such table: embeddings_vec` and was
  swallowed by the brute-force fallback in
  `packages/intelligence/src/rag/service.ts`, so RAG has always ranked by
  in-process cosine similarity. Removed the three methods, the unjournaled
  migration, the orphan `scripts/migrate-embeddings-to-vec.ts` backfill CLI,
  the now-meaningless `forceBruteForce` option and `RagRepo.similaritySearch`
  member, and the unused `sqlite-vec` dependency. **Retrieval behaviour is
  unchanged** — the in-process cosine scan that already served every query
  stays, minus one spurious `console.warn` per retrieval; above
  `ann.minVectors` it is now relaxed by the IVF index described under Added.

- **`orchestrator/queue.ts` and its test.** The file's own header claimed it
  was "the orchestrator's only scheduler primitive" through which "every agent
  execution, every meeting turn, every background MCP call" flowed.
  `orchestrator/index.ts` never imported it. Real dispatch is the closure at
  `orchestrator/index.ts` (`pending` + `scheduleDispatch`), which the queue
  could not have replaced: admission there depends on per-thread, per-provider
  and per-company in-flight accounting plus budget admission. Corrected the
  two comment blocks in `index.ts` that named the deleted module.

- **`db/vec-init.ts` and its test.** Created a `vec_embeddings` table — note
  the name, the opposite word order from the `embeddings_vec` the repo queried
  — and was never called from anywhere. Unlike its sibling `initFts5`, which
  runs at startup from `main/index.ts`, `initVec` had no caller at all. The `schema.ts`
  comment that pointed readers at it as the creator of the vector table has
  been corrected.

- **Four orphaned renderer components** — `features/dashboard/employee-card.tsx`
  and the shadcn `ui/alert.tsx`, `ui/collapsible.tsx`, `ui/tabs.tsx`
  primitives. All four survived the Phase 8 console-vocabulary sweep with zero
  importers. Their two now-stranded dependencies, `@radix-ui/react-collapsible`
  and `@radix-ui/react-tabs`, were dropped with them.

- **Settings → Enhanced AI → Max Tokens and Temperature.** No provider
  adapter accepts a token cap or a temperature, so both persisted values
  nothing could apply. Removed from the panel, the IPC contract and the
  handlers; a source guard keeps them out until the provider stream contract
  can carry them.

### Documentation — corrections

- **README's RAG bullet claimed "sqlite-vec embeddings".** It never had them;
  the line now says what the code does — BLOBs ranked in-process by cosine
  similarity, exactly per company and through the IVF index above 4,096
  vectors.
- **README claimed 38 migrations.** There were 38 `.sql` files but only 37
  journaled; with the dead one deleted, both numbers are 37. A new case in
  `apps/desktop/src/readme-claims.test.ts` now asserts the README count, the
  file count and the journal all agree, and that no migration file is
  unjournaled — the specific gap that hid this for four months.
- **`docs/plans/2026-04-28-team-x-autonomous-runtime-mechanics.md` marked P2.3
  (Private Operator Access) and P2.4 (Paperclip Import Bridge) "Status:
  shipped".** Both are library-only: `createPrivateOperatorAccessService`,
  `previewPaperclipImportBridge` and `loadPaperclipExportFolder` have zero
  importers outside their own tests — no IPC channel, no transport, no UI.
  That was true when written; both were then wired to the renderer (see
  Added), so the plan statuses, both runtime docs and their banners now
  describe the shipped panels instead.
- **The `[1.0.0]` entry claimed "All docs include table of contents,
  cross-references, and code examples".** 13 of 42 files under
  `docs/user-guide/` carry an explicit table-of-contents heading. Narrowed to
  the long-form guides, with the correction noted inline.


## [3.4.0] - 2026-07-11

### Added
- **Command Console aesthetic — the complete v3.4.0 sweep.** Every renderer
  surface now composes from the Carbon Pro / Command Console design system
  (DESIGN.md): machined faceplates with hex-bolt hardware, recessed phosphor
  LCD wells, stencil word-lamps + annunciator rail, functional VU meters,
  armed-red `#AA2024` as the LIVE/command voice (dual-form rule: steady =
  live, blinking = unacknowledged), Archivo / Public Sans / Departure Mono /
  Iosevka typography, and dual-shift theming — Night Ops (brushed black) +
  Day Shift (silver anodized) with displays-stay-dark in both. Landed across
  eight phases: foundation + restyled primitives, shell + command deck,
  Mission Control, Autonomy (shell + heavy panels), Boards & Planning,
  Work + Comms + Guide, Ops (Telemetry / Audit / Vault with console-token
  charts), and Settings (15 sections + 4 dialogs + provider cards).
- **Proactive Mode dashboard widget.** `ProactiveControls`
  (`features/proactive/proactive-controls.tsx:29`) now mounts on the Mission
  Control secondary rail beside Copilot Insights — imported at
  `features/dashboard/mission-control-dashboard.tsx:48` and rendered at
  `mission-control-dashboard.tsx:1746`, pinned by
  `features/purge-release-sweep.test.ts:18`. Master enable toggle,
  autonomy-mode readout, Active/Queued Work and Last-Scan LCD tiles (5-second
  live polling), and a Scan-for-Work-Now action — previously backend-only
  surface, now operable from the flagship view.
- **`--display-fg-mute` token.** Muted text inside always-dark wells/displays
  now carries a dedicated shift-invariant token (≈5.9:1 on void) instead of
  the chassis-calibrated silver that fell to ~3.1:1 in Day Shift; applied
  across 24 in-well sites including the shared `SubviewState` description.

### Changed
- **Legacy composition families deleted.** The pre-sweep vocabulary is gone
  from the codebase: the mission primitive library (`mission-shell` + its 16
  `globals.css` recipes), the chooser-selection recipe family and its three
  tier variants, and the `amoled` menu surface (deleted in 7b). The legacy
  channel alias token was renamed to console vocabulary (`--armed-hsl`) with
  its live consumers (brand-range sliders, scrollbar thumbs) re-pointed
  pixel-identically. Cross-file source-pin guards enforce absence.
- **tailwind-merge now knows the semantic text tokens.** `cn()` uses
  `extendTailwindMerge` with every custom fontSize class registered, killing
  the recurring silent-collapse bug class where a text-size token vanished
  when composed with a text color.

### Fixed
- **Add Provider dialog closes on Escape.** The hand-rolled machined-plate
  panel mounts no Radix `DialogContent`, so Radix's built-in Escape handling
  never attached — the dialog was keyboard-inescapable and its scrim blocked
  the app until pointer-dismissed. A window keydown listener scoped to the
  open state restores standard dialog keyboarding.
- **Day-Shift contrast on the privacy provider list.** Allowed/Blocked LED
  text sat on the silver chassis (~1.9:1); the list now renders as the
  recessed display well the design specified, restoring AA in both shifts.
- **Sidenav steady error dot onto NO-GO.** The employee status dot used the
  blink-only alert red for steady error states, violating the dual-form
  rule; steady faults now carry the NO-GO token.
- **Copy + polish:** singular/plural on the visible-thread count, a
  tokenized modal scrim (`--scrim`), and MetricTile LCD figures now truncate
  with a full-value tooltip instead of overflowing at narrow widths.

### Internal
- **Local GGUF runtime groundwork (v3.3.0 scope) ships inside this release
  as backend-only infrastructure** — the `@team-x/local-gguf-runtime`
  package, `localGguf.*` IPC families, and migration `0036_local_gguf` are
  present but expose **no user-facing UI yet**; a future release adds the
  renderer surface.

### Documentation
- **Comprehensive documentation accuracy pass (2026-07-03).** Every public doc
  re-verified against the shipped feature surface: README rebuilt (correct
  test/spec/migration/IPC counts, 9-provider list, Command Console design-system
  section with Night Ops + Day Shift hero screenshots, Autonomy control-plane
  coverage, honest local-GGUF status); fabricated keyboard-shortcut
  documentation removed repo-wide and `keyboard-shortcuts.md` rewritten to the
  real two-shortcut surface; `integration-guide.md` corrected to the real
  three-value `PrivacyTier` enum and `custom-openai` provider kind;
  `enhanced/07` ticket-detail rewritten to the shipped detail rail; retired
  status-badge vocabulary replaced with lamp-tile vocabulary; broken
  `enhanced/*` cross-links repaired; `docs/user-guide/README.md` rebuilt as a
  fully linked index; ARCHITECTURE / API_ENDPOINTS / DATABASE_SCHEMA updated
  with the `@team-x/local-gguf-runtime` package, `localGguf.*` IPC families,
  and `0036_local_gguf` tables; BUILD_GUIDE rewritten version-neutral; eleven
  v2.0.x-era working-artifact files relocated from the repo root to
  `docs/dev-history/`; in-app User Guide corrected (tickets board + detail
  rail, provider tier mapping, Command Console orientation bullet);
  `.node-version` aligned with `.nvmrc` (22.22.2).

### Fixed
- **Silenced four classes of E2E dev-environment stderr noise (Codex Stage-3
  non-blockers) — verified 0 occurrences across the full 26-spec suite, down
  from 26 emissions.** Each resolved at its root, scoped so `pnpm dev` and
  packaged production builds are untouched:
  - **Missing Radix dialog descriptions (5 → 0).** `command-palette.tsx`
    (`DialogContent`) and `chat-drawer.tsx` (`SheetContent`) mounted without a
    Radix `Description`, so `@radix-ui/react-dialog` warned
    ``Missing `Description` or `aria-describedby={undefined}` for {DialogContent}``
    — an accessibility defect (screen readers got no dialog summary) as well as
    log noise. Added an `sr-only` `DialogDescription` / `SheetDescription` to
    each (the chat drawer's single description covers all four of its views).
    A new `dialog-a11y-guards` test scans every renderer
    `<DialogContent>` / `<SheetContent>` usage and fails if any lacks a
    description, locking the fix in for future dialogs.
  - **Provider model-fetch refusal (2 → 0).** `providers.listModels` `fetch`ed
    Ollama and threw on a connection failure, so the renderer's auto-fired
    `useProviderModels` query logged
    `Error occurred in handler for 'providers.listModels': … ECONNREFUSED` to
    the main-process stderr on every settings visit when Ollama wasn't running
    — an expected, benign state its sibling `providers.testConnection` already
    handled gracefully. Extracted a `listOllamaModels` helper that degrades to
    the configured default model (or an empty list) instead of throwing. The
    degradation is two-tier: the benign not-running codes (`ECONNREFUSED` /
    `ENOTFOUND`) stay silent, but a reachable-but-rejecting server (auth
    `401`/`403`, wrong-port, upstream `5xx`) or any other unexpected failure
    shape is `console.warn`-logged before the fallback so a genuine
    misconfiguration stays discoverable. The silent set covers the whole
    "can't reach the server" errno family (`ECONNREFUSED`/`ENOTFOUND`/
    `ECONNRESET`/`ECONNABORTED`/`EHOSTUNREACH`/`ENETUNREACH`/`ETIMEDOUT`/
    `EAI_AGAIN`) so the Windows mid-request reset variants don't re-spam the
    log. Three Stage-3 re-review catches hardened it further: (1) a non-string
    `defaultModel` from a malformed persisted config is ignored rather than
    throwing on `.trim()`; (2) the listing now carries a `status`
    (`ok` / `unreachable` / `error`) so a reachable-but-rejecting server
    (auth/5xx/TLS/malformed) surfaces as an explicit error in `ProviderCard` —
    with the server detail, and no longer counting the degraded fallback as a
    detected model — instead of silently presenting the configured default as
    detected; (3) the never-rejects + status contracts were closed
    end-to-end — a non-string/empty `baseUrl` is now guarded the same way as
    `defaultModel` (returns `status:'error'` without a network call rather than
    throwing on `.replace`), a `200` whose body lacks a `models` array (a
    wrong-port non-Ollama service answering) is classified `error` rather than
    folding the default in as a phantom "detected" model, and the silent
    unreachable set gained the Undici connect-timeout code
    (`UND_ERR_CONNECT_TIMEOUT`) that Node/Electron `fetch` emits instead of
    `ETIMEDOUT`; and (4) a final hardening pass closed three more edge cases —
    every failure log now writes a **sanitized** endpoint (origin + path only,
    via `new URL`), so an authenticated remote URL
    (`http://user:token@host/api?key=…`) never leaks its credentials/token into
    the application log; the `providers.listModels` **handler** now honors the
    never-reject contract at the IPC boundary too (a malformed request, a
    provider removed between a cache invalidation and its refetch, or an
    unexpected lookup failure all return a typed `{ models: [], status: 'error',
    detail }` instead of throwing and re-spamming the main-process stderr); and
    `UND_ERR_SOCKET` (an Undici mid-request socket close on an Ollama restart,
    the sibling of `ECONNRESET`) joined the silent unreachable set; and (5) a
    last pass closed the residual vectors of those same two themes — a failed
    `fetch` can echo the full URL it was given (Node rejects a credential-bearing
    URL with a message that repeats `http://user:pass@host/…` verbatim), so the
    catch path now scrubs any secret-bearing URL from BOTH the log line and the
    surfaced `detail` (not just the endpoint interpolation), proven by a
    real-`fetch` regression test; and the handler now extracts `providerId` via
    optional chaining so a `null`/`undefined` request returns the typed error
    instead of throwing before the guard. 20 `listOllamaModels` unit tests + 4
    `providers.listModels` handler never-reject tests + a `ProviderCard` source
    guard pin the posture.
  - **Electron "Insecure Content-Security-Policy" advisory (7 → 0)** and **GPU
    command-buffer teardown errors (12 → 0).** Both are Chromium/Electron
    dev-diagnostics with no signal in a headless smoke test — the CSP advisory
    fires because the dev/unpackaged CSP intentionally keeps `'unsafe-eval'` for
    Vite HMR (it self-documents "will not show up once the app is packaged"),
    and the `GPU state invalid after WaitForGetOffsetInRange` errors are
    abrupt-teardown noise on a real-GPU host. `main/index.ts` sets
    `ELECTRON_DISABLE_SECURITY_WARNINGS` strictly under `NODE_ENV=test`. GPU is
    disabled on the Playwright launch argv (`--disable-gpu` +
    `--disable-software-rasterizer` in `e2e/_launch-helpers.ts`, now applied on
    every OS rather than only Linux CI) instead of via an in-JS
    `app.disableHardwareAcceleration()` — a Stage-3 re-review showed the in-JS
    call runs too late to stop a GPU-process crash on a GPU-less host (Chromium
    decides the GPU spawn during argv bootstrap, before the main script loads).
    A source-pin test keeps the security suppression gated to test mode and the
    GPU switches unconditional.
- **Cleared all 124 baseline ESLint warnings → 0 errors / 0 warnings.** The
  renderer/main lint baseline carried 124 warnings; every one resolved at the
  root rather than suppressed, with no ESLint rule disabled or relaxed:
  - **`import/order` + `import/no-duplicates` (27).** Auto-fixed grouping/order,
    then consolidated import blocks that had been stranded below doc comments or
    `vi.mock()` calls back to the top of their files, and merged the duplicate
    `@team-x/shared-types` type imports in `handlers.ts`. ESLint's `import/order`
    and Biome's `organizeImports` converge on the result (verified — no ping-pong).
  - **`@typescript-eslint/no-non-null-assertion` (25).** The 22 React Query hooks
    guarded by `enabled` now use the v5 `skipToken` sentinel, so TypeScript
    narrows the parameter and the `companyId!` / `req!` assertions — plus their
    paired `biome-ignore` comments — are gone entirely. The 3 main-process
    assertions became explicit guards that throw on the documented invariant
    violation rather than asserting (e.g. `index.ts` now throws if
    `agenticLoopService.start` runs before initialization, matching its own
    comment's stated intent).
  - **`@typescript-eslint/no-empty-function` (59).** Intentional no-ops (test
    stubs, console-suppression spies, Promise-executor placeholders, the
    `role="presentation"` dialog-backdrop key handler) now carry a documenting
    comment body — the rule's sanctioned signal of deliberate intent.
  - **`react-hooks/exhaustive-deps` (13).** Wrapped each `query.data ?? []`
    derivation in its own `useMemo` (the fix the rule itself prescribes) so the
    dependent `useMemo`/`useEffect` hooks receive a stable reference; the
    command-palette debounce effect now depends on the stable extracted `mutate`.
  Updated one source-pin test (`org-chart-view.test.tsx`) to assert the new
  `skipToken` guard instead of the retired assertion + `enabled` pattern.
- **Invalid `hsl(var(--token))` wrapping on full-color tokens.** Five
  design-system tokens defined as complete color values — `--hairline`,
  `--display-fg`, `--void`, `--armed-edge`, `--armed-soft` (`#hex` / `rgba()`) —
  were wrapped in `hsl()` at 26 call-sites across nine Phase-3/4a renderer files,
  compiling to `hsl(rgba(...))` / `hsl(#hex)`. That is invalid CSS: the browser
  drops the declaration, so intended hairline borders silently fell back to
  `border-border` and dim phosphor display text rendered at full platinum.
  Realigned every site to the bare `[var(--token)]` form already shipped and
  unit-tested across the Phase-1/2 shell. A new `css-color-token-invariant` test
  parses `globals.css` for full-color tokens and fails if any is ever wrapped in
  `hsl()` again, locking the convention in for future sweeps. HSL-channel tokens
  (`--border`, `--ring`, `--card`, `--background`, …) are unaffected — their
  `hsl()` wrapping is correct.
- **Phase 3 gate-review remediation (Codex Stage 3).** Cleared two P1 runtime
  findings and two P2s before Phase 4:
  - **Heartbeat shutdown ownership (P1).** The proactive-execution heartbeat
    loop was a boot-local handle with no shutdown owner, so its `setInterval`
    and an untracked initial `setTimeout` kept querying the database during
    quit — emitting post-teardown `database connection is not open` rejections.
    Promoted it to a module-level instance stopped first in the `will-quit`
    chain; `stop()` now clears both timers and a `stopped` guard short-circuits
    any already-queued tick.
  - **Dashboard live-state scoping (P1).** Stream and Floor derived their
    "thinking" counts from the global `employeeLive` map, so live state from
    another workspace polluted the active dashboard — inflating counts, driving
    the Floor idle count negative, and pushing the concurrency VU meter past 1.
    Counts now derive from the active roster via a shared, unit-tested
    `live-state-counts` helper; idle stays in `[0, n]` and the VU ratio in
    `[0, 1]`.
  - **Dashboard subtab active state (P2, a11y).** The active subview was
    signalled by class alone; added `aria-current="page"` so assistive
    technology announces it.
  - **`lint:eslint` reproducibility (P2).** The cold `eslint .` pass takes
    ~5 min — 92% of it `import/no-cycle`'s graph analysis (`TIMING=1`
    profiled). Added `--cache` so warm re-runs only re-check changed files
    (seconds); the cache is gitignored. The gate itself never failed (0
    errors) and CI's 25-min job budget already absorbs the cold pass.

### Changed
- **Aesthetic sweep Phase 4b — heavy autonomy panels.** The four heavy
  instrumentation panels (`runtime-profiles`, `routines`, `budgets`,
  `runtime-operations`) recomposed off the legacy `Mission*` shell onto the
  Command Console foundation: `RecessedWell` cards, Departure-Mono `MetricTile`
  readouts, `.well-input` forms, stencil word-lamps for status, `Tag` chips for
  categories, and functional VU meters bound to real ratios already in each
  panel's data (native-execution coverage, routines-enabled, per-policy spend/cap
  burn, runtime utilization — every denominator guarded). Completes the Autonomy
  cluster (Phase 4). `mission-shell.tsx` remains for its non-autonomy consumers,
  purged in Phase 8. Visual-only: zero behavior/IPC/data change, every E2E/a11y
  selector preserved.
- **Aesthetic sweep Phase 4a — Autonomy shell + light panels.** The Autonomy
  view (`autonomy-view.tsx`) + six light panels (doctor, benchmark, agent
  improvement, approvals, artifacts, memory) recomposed off the legacy `Mission*`
  shell onto the Command Console foundation: Faceplates + stripe placards, a
  nav-tile subview rail (`aria-current`), Departure-Mono `MetricTile` readouts,
  machined `cap`/`cap-select` filter chips, `RecessedWell` panels, stencil
  word-lamps for status, `Tag` chips for labels/refs, the shared console
  `SubviewState` for every empty/error state, and three functional VU meters
  (doctor checks-health, benchmark pass-rate, memory pack-usage). New shared
  console primitives: `MetricTile`, `Tag`, and `SubviewState` (promoted from the
  dashboard). `mission-shell.tsx` is left for its remaining consumers (the 4b
  heavy panels + telemetry/chat/tickets/etc.), purged in Phase 8. Visual-only:
  zero behavior change, every E2E/a11y selector preserved.
- **Aesthetic sweep Phase 3 — Mission Control.** The flagship dashboard
  (`mission-control-dashboard.tsx`, 1,760 LOC) and its eight sub-views recomposed
  onto the Command Console foundation: hero and every panel on brushed-aluminum
  Faceplates with stripe placards and hex bolts; marquee metrics, telemetry, and
  runtime tiles as Departure-Mono LCD wells; all status badges retired for stencil
  word-lamps (working=EXEC, idle=STBY, blocked=HOLD, fault/error/failed=NO-GO steady,
  done/ok=GO; unacknowledged warnings keep the blinking WARN);
  live boards, rows, and session cards on machined cap tiles; the queue pressure
  bar on LED tokens; panel toggles as armed cap-select; dashboard subtabs as a
  nav-tile rail; live output streams on void-black display wells (Iosevka);
  timeline on stripe date bands + LED event tones; the office floor on
  level-edge bezels. Two functional VU meters on real 0–1 signals — hero workforce
  utilization and live stream concurrency. `mission-shell.tsx` (the shared legacy
  primitive used by 22 unswept screens) is intentionally deferred to its consumers'
  phases. Visual-only: zero behavior change, every E2E/a11y selector preserved,
  E2E suite passes unmodified.
- **Aesthetic sweep Phase 3 — design-review refinements.** Post-sweep
  `/design-review` pass against DESIGN.md: added a steady **NO-GO** lamp tone
  (`--led-nogo`) so terminal faults no longer use the blink-only `--led-warn`
  (dual-form red rule — blinking WARN stays reserved for the AnnunciatorRail's
  unacknowledged alerts); canonicalized the lamp vocabulary across every sub-view
  (EXEC / STBY / HOLD / GO / NO-GO); replaced the floor status dots and timeline
  event icons with stencil word-lamps; routed sub-view empty/error states through
  a shared console `SubviewState` (recessed well + word-lamp, no status icon) and
  added the missing cards empty state; the hero company name now renders in Archivo
  (`font-display`); fixed the floor level-edge bezels (invalid `hsl(rgba())` →
  valid `var()` — they were rendering nothing) and moved the C-Suite bezel off
  armed-red onto the chrome edge; queue distribution "in progress" fill off
  armed-red onto scope-cyan (red reserved for LIVE). Verified: full typecheck,
  Biome + ESLint, 2,491 unit tests, and a real-renderer screenshot pass.
- **Aesthetic sweep Phase 2 — Shell + Command Deck.** App chrome recomposed onto
  the Command Console foundation: edge-to-edge command bar (stencil nav tiles,
  placard brand, ⌘K well hint), team rail as console hardware (lamp busy signal,
  LED status dots), workspace switcher/create-workspace/company-settings on
  recessed wells + machined caps (legacy overrides removed), command palette on
  carbon surfaces with LED gate vocabulary and a display-dark transcript well.
  NEW: AnnunciatorRail mounted under the command bar with five real signals
  (QUE/GGUF/BUDG/APPR/MTG — fingerprinted master-caution ack, tile teleport);
  ShiftToggle wired to the per-company theme — Day Shift is now reachable from
  chrome. Visual-only elsewhere: E2E suite passes unmodified.
- **Aesthetic sweep Phase 1 — Command Console foundation.** Dual-shift Carbon Pro
  token layer (Night Ops + Day Shift silver, displays-stay-dark), font stack swap
  (Archivo / Public Sans / Departure Mono / Iosevka — Inter and JetBrains Mono
  removed), all 19 UI primitives restyled as machined hardware (APIs unchanged),
  new console primitive library (Faceplate, LampTile, VuMeter, AnnunciatorRail,
  LCD wells, ShiftToggle). Visual-only: no behavior changes. See `DESIGN.md`.
- **Phase 1 review-wall hardening (PR #26 Stage 2).** AnnunciatorRail
  master-caution ritual runs on one stable button per tile (keyboard focus
  survives ack→teleport; off+alert coerces to visible warn; missing handler
  renders aria-disabled). VuMeter: `segments` prop sanitized (cap 64, dark on
  non-finite), non-positive rAF dt clamped, `prefers-reduced-motion` snaps the
  needle, zone announcement matches the rendered tip. Badge LED text rides new
  `--tag-*` tokens — Night pixels unchanged, Day Shift now WCAG AA on silver.
  Iosevka vendored woff2-only (−1.9 MB dead `.woff` from the installer).
  ShiftToggle LED is functional (lit on Day Shift). Recipe dedup: `.text-placard`,
  `.stencil`, `--led-*-edge`, `--r-inset`, `--scrollbar-thumb`,
  `.annunciator-strip`, shared console jsdom test-setup.

### Added
- **Local & Networked GGUF Support (Phase 1 — Foundation)**: scaffolded the
  `@team-x/local-gguf-runtime` package and the shared TypeScript contracts in
  `@team-x/shared-types` (`LocalGgufError` union, `LocalModel`, `GpuInventory`,
  `GgufMetadata`, `AdvancedParams`, `BenchmarkResult`, `RemoteEndpoint`,
  `WatchFolder`, `LocalGgufRuntimeSettings`, plus the `LocalGgufApi` bridge
  surface and Hugging Face result shapes). Added Drizzle migration
  `0036_local_gguf` with five new tables (`local_models`,
  `local_model_advanced_params`, `local_model_benchmarks`,
  `local_model_endpoints`, `local_model_watch_folders`), CHECK constraints
  disambiguating source-type/path/endpoint, and indexes covering hot queries
  plus FK-cascade paths. Added four Drizzle-native db repos (local-models,
  local-model-advanced-params, local-model-endpoints, local-model-watch-folders)
  and the `localGguf.*` runtime-settings accessor. Registered all five IPC
  handler modules — library, runtime + pool, hf, benchmark, endpoint — as
  typed stubs (every channel throws a not-implemented error; later phases swap
  in the real services). Exposed the typed `window.teamx.localGguf` surface
  through the preload bridge, and pinned the llama.cpp release (`b9371`,
  Spike S1) at the repo root. No user-visible feature in this phase — pure
  foundation.
- **Local & Networked GGUF Support (Phase 2 — Runtime + Pool)**: landed the
  full local-inference runtime in `@team-x/local-gguf-runtime` and wired it
  into the Electron main process. New building blocks: **BinaryResolver**
  (platform×backend → bundled `llama-server` path), **PortAllocator** (random
  ephemeral-range allocation with a TCP bind-check), **AutoTune**
  (`n_ctx`/`n_gpu_layers`/`n_batch`/`n_threads` + sampling defaults from GGUF
  metadata and detected VRAM), a five-backend **GPU probe** run in parallel
  with per-probe 3 s timeouts, **backend ranking** (CUDA > Vulkan > CPU on
  NVIDIA, ROCm > Vulkan > CPU on AMD, Metal on macOS — spec §12.2),
  **ServerLifecycle** (spawn → wait-for-ready → graceful stop with `onCrash`
  subscribers), an **LRU pool** (default 1 concurrent model, VRAM-aware
  eviction, in-flight dedup, shutdown-all) and an **AutoSwapPolicy** wrapper.
  The new **RuntimeService** boots the probe, persists the active backend, and
  runs the spec §12.3 pre-load health check — smoke-testing the chosen backend
  with `<binary> --version` (5 s timeout) and demoting one rank on failure
  (e.g. CUDA → Vulkan on Maxwell GPUs), recording an `autoFallbackReason` for
  Settings. The new **PoolService** resolves a healthy binary, auto-tunes (or
  applies saved advanced params), allocates a port, and spawns the server. All
  `localGguf.runtime.*` and `localGguf.pool.*` IPC stubs from Phase 1 are now
  live, backed by these services, with the GPU probe pre-warmed in the
  background so it never delays boot. **Binary distribution** is runtime-fetch
  (Option C): multi-backend `llama-server` binaries are downloaded and
  SHA-256-verified at install/build time from a deterministic manifest pinned
  to llama.cpp `b9371` — never committed (gitignored), +250–450 MB per OS at
  install depending on the bundled backends.
- **Local & Networked GGUF Support (Phase 3 — Library + Scanning)**: replaced
  the Phase-1 `localGguf.library.*` IPC stubs with a real library pipeline.
  New in `@team-x/local-gguf-runtime`: a hand-rolled **GGUF metadata parser**
  (bounds-checked header + KV-table walk per the ggml spec; extracts arch,
  params, quant, context-max, chat-template, embedding flag, and a
  tool-capable hint; NaN-guarded numeric projection) validated against 12 real
  model-head fixtures; **split-GGUF helpers** (recognise/group/complete-check
  multi-part `*-NNNNN-of-MMMMM.gguf` sets); a **folder scanner** that walks a
  directory for `.gguf` files (recursive option, split grouping, size summing)
  with deterministic forward-slash paths across Windows drive and UNC
  `\\NAS\share` inputs; a **chokidar folder watcher** (250 ms debounce,
  `.gguf` filter, error-forwarding); and a **network-share resilience monitor**
  (30 s base poll, exponential backoff to a 5-min ceiling, transition-only
  events, never gives up). The Electron-main **LibraryService** orchestrates
  parser + scanner + watcher + resilience + the Phase-1 repos behind all
  twelve `localGguf.library.*` channels — add file/folder, scan, watch with
  live disconnect/reconnect status, per-model system-prompt/chat-template/
  advanced-param overrides, and reset-to-auto — and tears every
  watcher/monitor down on quit. Models are read head-only (≤ 1 MiB) so
  multi-GB files are never loaded to parse metadata. On boot the service
  **re-hydrates every persisted watch folder** — restarting its watcher +
  resilience monitor and reconciling it against current disk state — so folders
  registered in a prior session resume live tracking (and pick up files added
  or removed while the app was closed) without the user re-adding them;
  re-hydration is fire-and-forget so a slow or unreachable NAS never blocks
  window creation.

### Changed
- **Release pipeline now smoke-tests the Linux AppImage before publishing.**
  `release.yml` installs FUSE 2 on the runner, verifies the freshly-built
  AppImage self-mounts, then boots it headlessly under Xvfb and fails the
  release if it exits early — so a non-starting AppImage can no longer ship
  unnoticed (#4).

### Fixed
- **Documented the Linux AppImage FUSE 2 requirement (#4).** The AppImage
  runtime needs `libfuse.so.2` on the host; modern Ubuntu (22.04+) no longer
  ships it and 24.04 renamed it to `libfuse2t64`, which made the AppImage fail
  to start while the `.deb` worked. README, the quick-start guide, the FAQ, and
  the `electron-builder.yml` comment now state the requirement and the
  `--appimage-extract-and-run` workaround (the comment previously claimed,
  incorrectly, that the AppImage is "dep-free by design"). Also corrected the
  download filenames in the quick-start guide (they referenced
  `Team-X-Setup-linux-x64.AppImage`, which is never produced) and removed a
  stale `.rpm` reference from the build guide.

### Deprecated

### Removed

### Security

---

## [3.2.1] — 2026-05-12 — Release pipeline hardening · electron-updater enablement

Patch release focused entirely on release engineering. **No user-facing
functional changes** vs v3.2.0 — same desktop app, same role packs, same
provider routing. What changed is everything downstream of `git tag`:
the v3.2.0 ship surfaced four latent bugs in `release.yml` and
`electron-builder.yml` that the cross-platform CI matrix had been
masking. Three are closed here; the fourth (`mac.identity: null`
removal) is still gated on Apple Developer enrollment landing
externally.

(Corrected 2026-12-28: updating from inside the app did not work in this
release, although this entry says so below and under "Added". The files for
Windows and Linux were in place, but the app could not load the updater, and **Check for Updates** ended
in an error.)

The single user-visible effect is that **auto-update now works**.
v3.2.0 users who click "Check for Updates" in Settings will see v3.2.1
offered as a differential download (~hundreds of KB vs the ~95 MB full
installer), thanks to the `latest*.yml` discovery manifests and
`.blockmap` files this release ships. The v3.2.0 release itself was
backfilled with the same 7 files (sourced from the still-cached
release.yml run 25707677222 artifact bundles) so the v3.2.0 → v3.2.1
update path works retroactively, not just for releases tagged from this
commit forward.

Pipeline-side, this release validates end-to-end on real CI: every
future `release.yml` run produces exactly 14 assets — 6 installers + 4
`.blockmap` + 3 `latest*.yml` + 1 consolidated `SHA256SUMS.txt`.

### Added

- **`latest*.yml` + `*.blockmap` files in release assets**
  (`.github/workflows/release.yml`). The publish job's `files:` list now
  uploads the three electron-updater manifests (`latest.yml` for Windows,
  `latest-mac.yml`, `latest-linux.yml`) plus the four `.blockmap` files
  (Win NSIS x64/arm64, Mac dmg x64/arm64) electron-builder produces.
  Without these, electron-updater could not discover new versions and
  every update fell back to a full installer download. Auto-update from
  any release shipped from this commit forward is now functional, and
  the v3.2.0 release was backfilled with the same files (sourced from
  the still-cached release.yml run 25707677222 artifact bundles) so the
  v3.2.0 → v3.2.1 update path works retroactively.

### Fixed

- **Consolidated `SHA256SUMS.txt` generation in publish job**
  (`.github/workflows/release.yml`). The v3.2.0 ship generated a
  per-OS `SHA256SUMS.txt` in each build job, then `actions/download-artifact`
  with `merge-multiple: true` flattened the three bundles in the publish
  job — last-write-wins on same-named files meant only one OS's hashes
  survived (Linux won the v3.2.0 race; Win + Mac hashes had to be
  reconstructed manually from the per-OS bundles before the draft was
  published). The per-OS SHA step is now removed; a single
  consolidated step runs in the publish job after `download-artifact`,
  hashing every installer in one pass and sorting alphabetically.
  Eliminates the merge collision structurally.
- **Tightened release-asset upload glob to whitelist installer names**
  (`.github/workflows/release.yml`). v3.2.0 used
  `artifacts/**/*.exe` in the publish step's `files:` list, which
  matched both the NSIS installers (what we ship) and the unpacked
  binary at `win-unpacked/Team-X.exe` (~181 MB internal artifact). The
  unpacked binary surfaced as a confusingly-named `Team-X.exe` asset
  on the v3.2.0 release and was deleted manually. Per-OS
  `upload-artifact` paths and the publish `files:` list now both
  whitelist by name (`Team-X-*-Setup-*.exe`, `Team-X-*.dmg`, etc.) so
  unpacked debris cannot reach the release.
- **SHA256 step path correction for `upload-artifact@v4` prefix
  stripping** (`.github/workflows/release.yml`). The first iteration of
  the consolidated SHA step (above) hardcoded `artifacts/release/*/` as
  the post-merge installer dir; the v3.2.1-test1 validation run failed
  because `actions/upload-artifact@v4` silently strips the longest
  common path prefix from upload patterns. Every per-OS pattern started
  with `release/`, so that segment was stripped — files landed at
  `artifacts/<version>/`, not `artifacts/release/<version>/`. Glob
  corrected to `artifacts/*/`. Documented as a permanent gotcha in
  `docs/handoffs/2026-05-12-v3.2.1-release-pipeline-validated.md` §5.1.

---

## [3.2.0] — 2026-05-11 — Cross-platform CI launch readiness · P1 audit campaign closure (H16) · docs honesty pass

Minor release across three themes. **Cross-platform CI matrix** —
`Lint · Typecheck · Test` now matrixes across `ubuntu-latest` /
`macos-latest` / `windows-latest`, joined by a dedicated
`E2E smoke (Electron)` gate; every push to `main` is validated on every
supported OS before it lands. **P1 audit campaign closure** — H16
(vault path-traversal defense) closes the 2026-05-07 agentic-system
prompt-engineering audit at 10 of 10 P1 findings shipped (H1–H16).
**Docs honesty pass** — a comprehensive strip of fictional product
surface (hosted API at `api.teamflow-x.com`, fictional `teamx` CLI,
freemium tiers, hosted account flow, plugin marketplace) so the
strategia-x.com docs sync cannot mirror roadmap content as shipped
product. Every change is backward-compatible — additive APIs, opt-in
gates, no schema migrations.

### Added

- **Cross-platform CI matrix** (`.github/workflows/ci.yml`).
  The `Lint · Typecheck · Test` job now runs on `ubuntu-latest`,
  `macos-latest`, and `windows-latest` in parallel with
  `fail-fast: false` so a single-OS flake doesn't mask the others.
  Timeout bumped 15 → 25 minutes (Windows runners are slower than
  Linux). Win/Mac regressions that previously hid until release tag
  now fail CI within ~20 minutes of the push.
- **`E2E smoke (Electron)` CI gate.** Dedicated job that spawns
  Electron under `xvfb` on `ubuntu-latest` to exercise all 22 e2e
  specs end-to-end on every push to `main`. Pairs with the matrix
  above as the second mandatory pre-land gate; the launch-readiness
  goal of "every push validated on every supported OS, including a
  real Electron smoke run" is now operational.
- **Mac code-signing env-var scaffolding** in
  `.github/workflows/release.yml`. The `Build + Package` step now
  reads `CSC_LINK`, `CSC_KEY_PASSWORD`, `APPLE_ID`,
  `APPLE_APP_SPECIFIC_PASSWORD`, and `APPLE_TEAM_ID` from repo
  secrets. When secrets are unset (current state), electron-builder
  produces an unsigned `.dmg` with hardened-runtime entitlements —
  identical to pre-Phase-4 behavior; macOS users see the
  "developer cannot be verified" Gatekeeper dialog on first launch
  but the `.dmg` works. When Apple Developer enrollment + cert +
  secrets land, the next tag push automatically produces a signed
  + notarized `.dmg` with no further workflow edits required. See
  `docs/handoffs/2026-05-10-mac-codesigning-plan.md` for the full
  4-phase plan.
- **Linux `.deb` declares its `libsecret-1-0` runtime dependency**
  (`apps/desktop/electron-builder.yml`). Previously a minimal Ubuntu
  Server, Debian netinst, or container install would crash on the
  first API-key access because `apt` had no signal to pull keytar's
  backing store. `linux.deb.depends` now declares `libsecret-1-0`
  alongside the standard Electron runtime libs (`libgtk-3-0`,
  `libnotify4`, `libnss3`, `libxss1`, `libxtst6`, `xdg-utils`,
  `libatspi2.0-0`). AppImage users still need to install
  `libsecret-1-0` manually — AppImage is dep-free by design.

### Changed

- **Node 22 LTS adopted as the workspace floor.** `.nvmrc` bumped
  from `20.11.0` → `22.22.2` and `engines.node` floor from
  `>=20.11.0` → `>=22.13.0` to match the dep-tree floor introduced
  by `@electron/rebuild@4.0.3` and `eslint-visitor-keys@5.0.1`.
  Local dev that was already on Node 22 (via `fnm`) sees zero
  change; Node 20 users get a clean engine-mismatch error from
  `pnpm install` instead of opaque downstream failures.
- **pnpm pinned to `9.15.9` via the `packageManager` field** in
  root `package.json` as a single source of truth across all four
  workflow blocks (`ci.yml × 2`, `conformance.yml`, `release.yml`).
  Without this pin, corepack would auto-select the latest pnpm
  (was hitting `11.0.9`), which silently skips Electron's
  postinstall and breaks `electron.launch()` with
  `"Electron failed to install correctly"`. Future bumps update one
  field and all workflows + corepack follow automatically.
- **`ipcRenderer.setMaxListeners(50)`** in
  `apps/desktop/src/preload/index.ts`. 17+ React hooks
  (`useTicketEventSync`, `useMeetingEventSync`,
  `useProjectEventSync`, `useGoalEventSync`, `useEmployeeEventSync`,
  `useCompanyEventSync`, `useScheduleEventSync`,
  `useVaultEventSync`, `useArtifactEventSync`, `useOrgChartEventSync`,
  `useChatEventSync`, `useCopilot`, `useDashboardEvents`, plus
  `mission-control-dashboard`, `board-message-queue`,
  `proactive-controls`, and `use-agent-step-stream`) subscribe to
  `events.onDashboard` independently per Invariant #11 — every
  feature owns a dedicated effect with its own `[companyId, qc]`
  dep array, and `event-sync-hooks.test.ts` enforces this
  many-subscribers pattern as the correct architecture. All
  subscribers correctly return their unsubscribe from `useEffect`;
  preload's helper holds a stable wrapper ref so `removeListener`
  actually detaches. Node's default 10-listener `EventEmitter` cap
  was just too low for the deliberate fan-out. 50 gives ~3×
  headroom for future event-sync hooks while keeping the
  leak-detector live for real runaway accumulation.
- **GitHub owner/repo references corrected across the build + menu.**
  `apps/desktop/electron-builder.yml` `publish.owner` switched from
  `Rocky-Stack` → `Git-Rocky-Stack` (electron-updater would have
  404'd on every update-manifest fetch);
  `apps/desktop/src/main/menu.ts` 5 external links (Help →
  Documentation / Report Issue / View Source / License, plus the
  About dialog's View-on-GitHub button) switched from
  `rocky-stack/strategia-x` → `Git-Rocky-Stack/Team-X`.
- **Developer reference rewritten to local-first reality.**
  `docs/developer-guide/api-reference.md` previously described a fictional
  hosted REST API at `api.teamflow-x.com` with webhooks, OAuth, and a
  public plugin marketplace — none of which exist in Team-X. The
  Strategia-X site-docs sync was mirroring this faithfully and would have
  published roadmap content as shipped product. The page is now a truthful
  reference covering Architecture, MCP server development (the real
  extension point), role-pack format (real, against the actual
  `@team-x/role-schema` YAML frontmatter), and the internal IPC surface.
  A bold caveat at the top spells out what Team-X **doesn't** ship: no
  hosted API, no webhooks, no OAuth, no plugin marketplace, no first-party
  third-party-service integrations.
- **`docs/developer-guide/integration-guide.md` rewritten to factual
  local-first integration surface.** The pre-v3.2.0 file documented a
  fictional REST + webhook integration surface — hosted webhook URLs
  at `api.teamflow-x.com/webhooks/*` plus first-party connectors for
  GitHub PR auto-review, GitLab, Slack, Discord, Jira, and Notion —
  none of which Team-X ships or is on the roadmap. The page was
  deleted in this release, then restored with content sourced
  directly from `API_ENDPOINTS.md`: the nine AI provider adapters
  (Ollama, Anthropic, OpenAI, Google, OpenRouter, Groq, Together,
  Fireworks, OpenAI-compatible) with the privacy-tier table and the
  `settings.setPrivacy maxTier='local'` lockdown pattern; MCP server
  registration over stdio + SSE plus health checks via
  `mcp.testConnection`; skills extensions via
  `extensions.installLocalSkill` and `extensions.installGithubSkill`
  (GitHub source pinned by commit); workspace portability through
  `companies.exportPackage` (`.tx-pack` archives with SHA-256
  integrity) / `companies.previewImportPackage` /
  `companies.importPackage`; audit log streaming via `audit.list`
  (queryable, append-only) and `audit.export` (CSV / JSON for SIEM
  ingest); and local full-machine backup via `backup.create` /
  `backup.list` / `backup.restore`. A "What is intentionally not
  here" section explicitly enumerates the absent surfaces (native
  SaaS connectors, outbound webhooks, OAuth flow, managed cloud
  bridge, SaaS rate limits) to preempt any drift back toward the
  v3.1.x hallucinated content. Closes a parent-spoke gap where
  the Team-X-Website still shipped a developer integration-guide
  that the app repo no longer had — the upstream is now the source
  of truth.
- **README "Developer" links updated** to match the new single-page
  developer reference; the entry is still scoped to
  `api-reference.md` (the rewritten `integration-guide.md` is linked
  from there rather than from the README directly).
- **`docs/llms.txt` Developer + Community sections corrected** to point at
  `github.com/Git-Rocky-Stack/Team-X` and drop the placeholder
  `teamflow-x.com` / `discord.gg/teamflow-x` references that don't exist.
  Documentation file tree updated to remove the deleted integration-guide
  entry.
- **Bundled `teamflow-x.com` placeholder purge across 12 docs files.**
  The `teamflow-x.com` brand was a placeholder that crept into the docs
  before the actual `Git-Rocky-Stack/Team-X` repo path / Strategia-X
  branding was finalized; the docs-sync script was mirroring it to the
  live website. Every reference is now corrected:
  - **URLs:** `teamflow-x.com/download` → GitHub Releases page;
    `docs.teamflow-x.com` → in-repo `docs/` tree;
    `support.teamflow-x.com` / `status.teamflow-x.com` → dropped (don't
    exist for a local-first app); `discord.gg/teamflow-x` → dropped (no
    Discord); `github.com/teamflow-x/*` → `github.com/Git-Rocky-Stack/Team-X`.
  - **Emails:** `support@`, `feedback@`, `migration@`, `accessibility@`,
    `community@`, `developers@`, `sales@`, `templates-feedback@`,
    `integrations@teamflow-x.com` — all rewritten as instructions to open
    a GitHub issue (with topical labels: `accessibility`, `migration`,
    `templates`) or a GitHub Discussion, since Team-X is open-source and
    community-supported with no hosted support email.
  - **Citations** in `docs/long-llms.txt` (APA + plain + BibTeX) updated
    to cite v3.1 and point at the real GitHub repo.
  - **Scenario disambiguation:** `scenarios/01-product-development-lifecycle.md`
    used `teamflow-x.com` as the fictional company "TeamFlow Analytics"'s
    domain in a case study. Renamed to `teamflow-analytics.com` so the
    storytelling stays coherent but the domain is clearly not Team-X.
    `scenarios/04-cross-functional-collaboration.md`'s placeholder
    WebSocket endpoint renamed to `wss://api.example.com/...` (RFC 2606
    reserved domain).
  - **Cosmetic fictions stripped where adjacent:** `@teamflowx` Twitter
    references dropped (no Twitter); "Sign up / Create Account" steps
    softened to "Team-X is local-first — no account required"; FAQ's
    credit-refund passage rewritten to point users at their actual LLM
    provider's billing terms (Team-X charges nothing).
  - Twelve files touched: `llms.txt`, `long-llms.txt`,
    `user-guide/cli-reference.md`, `user-guide/video-scripts/README.md`,
    `user-guide/accessibility-guide.md`, `user-guide/migration-guide.md`,
    `user-guide/templates/README.md`, `user-guide/troubleshooting.md`,
    `user-guide/faq.md`, `user-guide/getting-started/quick-start.md`,
    `user-guide/scenarios/01-product-development-lifecycle.md`,
    `user-guide/scenarios/04-cross-functional-collaboration.md`.
- **Pricing, signup, and fictional CLI deep-clean (follow-up to the
  brand-placeholder purge).** The same content-drift problem extended
  past URLs and emails into entirely fictional product surface: a
  freemium/credit-purchase billing model, a hosted-account
  signup-and-login flow, and a 530-line CLI documenting a `teamx`
  binary that doesn't exist. Sweep:
  - **`faq.md` "Billing & Costs" rewritten as "Costs & Provider Spend".**
    The fictional credit-based system (`$10/$50/$100/$500 credit
    packages`, `12-month expiration`, refund flow, freemium tier table
    with employee quotas) is gone. Replaced with the honest model:
    Team-X is free; the cost you see is your LLM provider's bill;
    Team-X's job is to route the request, count the tokens, and enforce
    the budget caps (workspace cap, per-employee monthly token cap from
    H7, write-side amber gate). The "Is Team-X free?" tier table is
    gone too.
  - **`faq.md` "Account & Settings" rewritten as
    "Uninstalling & Data Export".** Replaced "cancel my account",
    "change my email", "merge accounts" — none of which exist for a
    local-first app — with the real story: back up via Settings → Data,
    uninstall via the OS, optionally wipe local data directories,
    remove keychain entries via OS tools. Multi-workspace section
    rewritten to remove the fictional Free/Basic/Pro/Enterprise tier
    table; cross-workspace "salary allocation" replaced with how token
    spend actually flows.
  - **`faq.md` collaboration question** softened: the v3.0.0 shared
    workspace + operator invite flows are real, but the documented UI
    (`Settings → Collaborators → Invite`, "Invite via email") was made
    up. Rewritten to point users at `Settings → Workspaces` for the
    current (link-based) sharing surface.
  - **`long-llms.txt` first-time setup flow:** step 3
    "Sign Up/Create Account: Email/password or social login" replaced
    with "Launch Team-X — opens directly to the Workspace Setup Wizard;
    no account, no signup". New step 5 added explicitly calling out
    provider key configuration as part of first-boot.
  - **`video-scripts/README.md` `[2:00-4:00]` narration:** previously
    "Create an account with your email and password, or sign in with
    Google or GitHub". Rewritten as a local-first, no-account narration
    that includes the provider-key step honestly.
  - **`cli-reference.md` rewritten from 717 lines to 236 lines.** The
    Command Palette section (which describes real natural-language
    commands) is kept verbatim. The 530-line "CLI Tool" section
    documenting a fictional `teamx` binary (with `teamx ticket`,
    `teamx employee`, `teamx budget`, `teamx run`, `teamx workspace`
    subcommands, a `Connect-TeamX` PowerShell module, a `teamx` Python
    SDK, `TEAMX_API_KEY` / `TEAMX_WORKSPACE` env vars, and a
    `curl https://teamflow-x.com/install-cli.sh | bash` installer) is
    gone. Replaced with a short honest section on the actual developer
    CLI: `ai-cli` (bin `team-x-ai`) in `@team-x/intelligence`, with
    its real five commands (`info`, `knowledge`, `memory`, `eval`,
    `trace`) and an explicit denial list spelling out everything the
    CLI does NOT support. Pointer added to MCP servers as the right
    extension point for scripted workflows.
  - **`quick-start.md` workspace creation mock-up:** removed the
    fictional "Employee Quota: [5 employees] (basic tier)" line; the
    Monthly Budget line clarifies the cap applies to *provider* spend,
    not a Team-X charge.
  - **`scenarios/06-multi-workspace-operations.md`:** removed
    "Max 10 employees per workspace (basic tier)" and rewrote the
    cross-workspace "salary allocation" passage to clarify that the
    percentages allocate the operator's *LLM provider* bill, not a
    Team-X salary system that doesn't exist.

  Verification: zero matches remain for `freemium`, `credit-based`,
  `purchase credit`, `TEAMX_API_KEY`, `teamx ticket`, `teamx employee`,
  `teamx budget`, `teamx run`, or `teamx workspace` outside the
  intentional denial list in `cli-reference.md` and the CHANGELOG
  context above.
- **FAQ "Can I share a workspace?" answer aligned to the actual
  portability surface.** Earlier passes hedged the answer to avoid
  inventing UI button names; this pass cross-references the real code
  (`apps/desktop/src/main/services/operator-access-service.ts`,
  `apps/desktop/src/main/db/repos/operators.ts`, the
  `operator_memberships` + `operator_invites` tables in
  `apps/desktop/src/main/db/schema.ts`, and `Settings → Portability`
  in `portability-section.tsx`) to document what actually shipped:
  - **Three sharing postures** not two: `local` (zero-login solo,
    default), `invited` (local-first multi-operator, shipped), `cloud`
    (workspace-side wiring is prepared but the hosted backend does
    not exist yet — explicitly called out as "prepared, not yet
    operational").
  - **Invites are email-addressed AND token-based**, not "link-only" —
    the earlier softening was wrong. The owner enters the operator's
    email; Team-X mints a one-time `inviteToken`; the invitee redeems
    it on their own install to create a local operator + membership
    row. Nothing leaves the machine unless cloud posture is chosen
    and a hosted backend exists to talk to.
  - **Four membership roles** (`owner`, `admin`, `operator`,
    `reviewer`), not three. `owner` and `admin` get all four
    capability flags on by default (`canApproveBudget`,
    `canApproveAuthority`, `canManageRoutines`, `canManageRuntimes`);
    `operator` and `reviewer` start with everything off and need
    explicit per-capability grants. Defaults sourced from
    `membershipCapabilitiesForRole()`. Capability flags gate which
    **human** operators can approve writes — they do not gate the AI
    employees' own work.
  - The UI path is **`Settings → Portability`** (the `Collaborators`
    label invented in earlier drafts does not exist).

### Fixed

- **Cross-platform host-path detection in
  `company-portability-service.ts`.** `sanitizeRuntimeProfile()` used
  Node's `path.isAbsolute(...)` to decide whether a saved manifest
  references a host-specific runtime path that would need manual
  reconfiguration on re-import. But `path.isAbsolute` is platform-aware
  — on Linux/macOS it returns `false` for `C:/Tools/foo`, and on
  Windows it returns `false` for `/usr/bin/foo`. The
  `native-runtime-paths-may-require-manual-reconfiguration`
  compatibility flag fired only on Windows; the test asserted it on
  every platform. New `isHostSpecificNativePath()` helper returns
  `true` for any path style absolute on **any** platform (Windows
  drive-letter, UNC, Unix absolute, POSIX home). Same fix's sibling:
  `resolveGithubShorthand()` now bails out on Unix absolute paths too
  — previously it would parse `/tmp/teamx-portability-XXX/...` as
  `owner=tmp / repo=teamx-portability-XXX` and 404 against GitHub.
  Portability manifests now produce the same compatibility-flag set
  on every OS, which is the portability invariant the test was
  written to enforce.
- **Linux Electron headless launch in CI.** All 17 e2e specs
  (18 launch sites — `org-chart.spec.ts` has 2) now spread
  `...getCiLaunchArgs()` into `electron.launch({ args })`. On
  `linux + CI=true` the helper returns `--no-sandbox`,
  `--disable-gpu`, `--disable-software-rasterizer`, and
  `--disable-dev-shm-usage`; on every other platform it returns
  `[]`. These switches must be on the Chromium argv (not via
  `app.commandLine.appendSwitch` from main JS) because Chromium parses
  its argv during process bootstrap, before the main script loads —
  `appendSwitch` arrives too late to influence the GPU process spawn
  or sandbox enforcement decision. Local dev and production builds
  (where `CI` is never set) get the unchanged pre-session args.
- **`libsecret-1-0` installed on Ubuntu CI runners in both jobs.**
  The `check` job already had it; the `E2E smoke (Electron)` job did
  not. When keytar's import-time `dlopen` of `libsecret-1.so.0`
  fails, Electron's main process hangs or dies early in bootstrap
  — BEFORE the spec's stderr forwarding attaches, so the failure is
  invisible (zero log evidence, 30s `firstWindow` timeout). The
  workflow contract is now: every Electron-launching CI job on
  `ubuntu-latest` installs **all** of `xvfb libnss3 libatk1.0-0
  libatk-bridge2.0-0 libcups2 libdrm2 libxkbcommon0 libxcomposite1
  libxdamage1 libxfixes3 libxrandr2 libgbm1 libpango-1.0-0 libcairo2
  libasound2t64 libgtk-3-0 libsecret-1-0`.
- **Playwright trace upload path corrected** from `playwright-report/`
  (which CI never writes to — the HTML reporter is intentionally
  disabled in CI in favor of the `list` + `github` reporters) →
  `apps/desktop/test-results` (the actual `outputDir` per
  `playwright.config.ts`). Every E2E failure since the cross-platform
  matrix was introduced had been silently failing the upload step
  with `"No files were found"`, so when traces were needed for
  diagnosis they weren't there. Renamed artifact to
  `playwright-traces` and added `if-no-files-found: ignore` so the
  step stays non-fatal on green runs.
- **Pre-build workspace packages before the typecheck step** in
  `ci.yml`. apps/desktop's project-reference build reads dist `.d.ts`
  from the four sibling packages (`shared-types`, `provider-router`,
  `role-schema`, `intelligence`, `telemetry-core`). Without the
  pre-build, CI typecheck saw stale composite outputs and reported
  phantom errors that didn't reproduce locally.
- **Four pre-existing typecheck errors cleared** (H4 follow-ups +
  C2 family). `copilot-analyzer-service.ts` now propagates the H4
  `traceId?` through `CopilotAnalyzerRunsRepoStartInput` and
  `CopilotAnalyzerEventBus.emit`. `provider-factory.ts`
  `pickTestModeReply` widened to accept `StreamMessage` with a new
  `extractTextContent` helper that flattens content to text parts
  only (tool blocks dropped so they cannot accidentally trigger a
  sentinel match — closes audit 2026-05-07 C2). The
  `packages/telemetry-core` composite build's stale dist `.d.ts`
  was rebuilt (no source change required there). Workspace
  typecheck is now 0 errors (was 4).
- **Role-pack signature re-issued** for
  `role-packs/strategia-official/pack.sig` after v3.1.0 prep edits
  to the pack manifest. `pnpm sign:pack strategia-official`
  regenerated the signature without changing any role-pack content.

### Deprecated

### Removed

### Security

- **H16 — Vault path-traversal defense** in
  `apps/desktop/src/main/services/vault.ts`. Closes the final P1
  from the 2026-05-07 agentic-system prompt-engineering audit and
  brings the P1 campaign to **10 of 10 shipped (H1–H16)**. The audit
  named two missing guards (`path.resolve(...).startsWith(vaultDir)`
  containment and a symlink check post-`mkdir`); the fix adds both as
  a defense-in-depth pair plus a third boundary the audit didn't
  explicitly name but the test suite caught:
  - **`assertInsideVault`** (lexical, sync): `path.resolve` both
    sides + parent-prefix check with separator-aware boundary
    handling, mirrors `mcp-security.ts`'s case-aware Windows/POSIX
    pattern.
  - **`assertInsideVaultReal`** (symlink-aware, async): runs lexical
    first, then `fs.realpath` on **both** sides; falls back to
    lexical when either side doesn't exist (symlink injection is
    impossible at a non-existent path). Catches the canonical
    `mkdir`-followed-symlink injection AND the TOCTOU window
    between `mkdir` and `copyFile`.
  - **Three placements:** outer (vault construction from
    `getCompanySlug` — a slug returning `../../outside-co` throws
    immediately instead of silently composing an escape), inner
    write (lexical before `mkdir`, realpath after `mkdir`, lexical
    before `copyFile`, realpath after `copyFile` — with a best-effort
    unlink of the partial-write leaf if the post-copy guard fires),
    inner read (`retrieve` / `verify` / `remove`). `verify`'s guard
    specifically closes a **hash-oracle leak** — an attacker with
    control of `row.vaultPath` could otherwise coerce the service
    into returning the sha256 of an arbitrary file.
  - **`VaultPathTraversalError`** (code `VAULT_PATH_TRAVERSAL`)
    carries a generic message that does NOT leak the resolved /
    attempted path so adversarial probing learns nothing about the
    boundary layout.
  - **+19 tests** (7 lexical, 6 symlink-aware, 6 service-level)
    covering escape refusal at slug, sha-prefix symlink,
    retrieve/remove/verify escape refusal (with assertions that the
    outside file remains on disk AND the DB row stays consistent
    with the refusal), plus a happy-path byte-identical regression
    pin. Symlink tests skip on Windows EPERM (no Developer Mode) so
    the CI matrix stays green.
  - **Backward-compatible:** additive exports
    (`assertInsideVault`, `assertInsideVaultReal`,
    `VaultPathTraversalError`), no type-shape changes. Callers with
    a correct `getCompanySlug` see zero behavior change; callers
    with a silently broken `getCompanySlug` (returning `..`-laced
    strings) now throw at first store — the audit fix surfacing
    the latent bug rather than masking it.

---

## [3.1.0] — 2026-05-10 — Agentic prompt-engineering audit P1 closure (H6–H14) · orchestrator hardening

Minor release closing nine P1 findings from the 2026-05-07 agentic-system
prompt-engineering audit (H6 through H14) plus an orchestrator `run-agent`
hardening pass. Each `H<n>` finding ships with implementation + a dedicated
`describe` block (greppable on the string `audit 2026-05-07`) + audit-doc
resolution entry. Every change is backward-compatible — new fields/deps
optional, pre-H<n> callers unchanged.

### Added

- **H6 — Typed event payloads + runtime guards** in
  `packages/shared-types/events` so event consumers can discriminate by
  `kind` with full type narrowing instead of casting through `unknown`.
- **H7 — Per-employee monthly token caps** in `budget-governance-service`,
  Set-backed scope membership so cap evaluation is O(1) per check instead
  of scanning the assignment list each turn.
- **H10 — `work.failed` payload schema** in `agentic-loop-service`: every
  failure now carries `threadId` / `employeeId` / `messageId` so downstream
  audit, telemetry, and the self-improvement loop can attribute the failure
  to the right surface without re-querying.
- **H13 — Copilot insight severity ceiling** in
  `copilot-analyzer-service.ts`. `MAX_CRITICAL_DRAFTS_PER_TICK = 2` plus a
  pure `applyCriticalCeiling` helper bounds the critical-alert surface:
  overflow critical drafts get downgraded to `warning` (signal preserved,
  fatigue surface bounded). New `criticalProposed` /
  `criticalDowngraded` telemetry counters on
  `CopilotAnalyzerTickResult` and `CopilotAnalyzedPayload`, zero-init on
  every early-exit path. **+11 tests** (7 helper + 4 service integration).
- **H14 — Copilot category-weight feedback loop closure**. New pure
  `aggregateCategoryWeightsFromDismissals` helper produces a complete
  updated weights map + audit-trail of changed categories. New opt-in
  `autoApplyDismissalFeedback` toggle on the dismiss handler: when ON,
  the loop persists weights via `setCopilotWeights`, emits
  `copilot.weights.changed` with `actorKind='employee'` /
  `actorId='system-copilot'`, and returns `feedbackApplied` instead of
  the advisory `feedbackSuggestion`. Defensive fallbacks — missing setter,
  setter-throws, and empty aggregation all degrade to the advisory path
  with `console.warn`. New `CopilotFeedbackApplied` type; mutually-exclusive
  `feedbackApplied` vs `feedbackSuggestion` on `CopilotDismissResult`.
  **+13 tests** (6 aggregator + 5 auto-apply integration + 2 advisory pins).

### Changed

- **H8 — Retrieval orchestrator** dedup-by-`ref` plus a freshness-bias
  scoring term so identical citations from multiple sources collapse and
  recent context outranks stale matches at equal cosine distance.
- **H9 — Intelligence loop** now uses bounded exponential backoff with a
  `max-attempts` guard so a flapping downstream can never spin the loop
  indefinitely.
- **H11 — Agentic tools** enforce a tool-result size cap on the default
  chat path so a runaway tool response cannot blow the model context
  budget — tools return a truncation marker instead of unbounded text.
- **H12 — Agent-improvement service** dedupes by causation-chain root and
  adds a recursion-via-DB block so self-improvement runs cannot chain into
  themselves through the events table.
- **Orchestrator run-agent hardening**
  (`apps/desktop/src/main/orchestrator/run-agent.ts`). Companion tests
  expanded by ~318 lines in `run-agent.test.ts`. Resolves audit follow-up
  items in `docs/audits/2026-05-07-agentic-system-prompt-engineering-audit.md`.
- **Release-marker freeze pinned to 3.1.0** across all 7 workspace
  `package.json` files. Test guard
  (`apps/desktop/src/renderer/src/app/top-bar.test.tsx`) updated in
  lock-step so the freeze test pins to the new minor.
- **Documentation URL canonicalization** — README, CONTRIBUTING,
  getting-started docs, the static landing site (`docs/site/index.html`),
  and `role-packs/strategia-official/pack.json` now point at
  `github.com/Git-Rocky-Stack/Team-X` (the actual remote). Pre-3.1.0
  references pointed at the placeholder `strategia-x/team-x` org/repo
  pair and would 404. Clone-and-`cd` snippets corrected to
  `cd Team-X` so they don't break on case-sensitive filesystems.

### Fixed

- Per H10, work-failure events that previously surfaced without
  `threadId` are now always attributed to their originating thread.
- Per H13, ticks that previously produced an unbounded number of
  `severity: critical` insights are now capped at 2 per tick with the
  surplus downgraded rather than dropped.

---

## [3.0.0] — 2026-05-07 — Agentic system enhancement · settings UX repairs · system-employee top-up

Major release in two halves: a four-fix sweep across Settings + system bootstrap that
restores user-visible features Rocky filed as broken (`copilot.ask` error for pre-M33
companies, dead proactive-mode toggle, missing Skill / MCP install entry points,
no way to delete old backups), and a three-track agentic-system enhancement that
replaces three load-bearing stubs with their real implementations (Enhanced AI's
LLM provider, workload-aware delegation signals, the `/promote` natural-language
command). The composition root for the main process now wires every authored
service that was sitting on the shelf — verified by a comprehensive
authored-vs-wired audit across 119 service files and ~290 IPC channels.
Tests **2051/2053 passing** (every targeted suite green; the two pre-existing
failures are a `keytar` native-ABI mismatch and a release-marker drift now
resolved by this bump). Typecheck clean across all four `tsconfig` projects.

### Added

- **Authority Snapshot install entry points**
  (`apps/desktop/src/renderer/src/features/settings/extensions-section.tsx`).
  Two new buttons — `Add Skill` and `Add MCP` — surface in the card header.
  Each opens the existing `InstallSkillDialog` / `ImportMcpDialog`, both of
  which had shipped fully-working but were not exposed from the new Settings
  page (the previous shell had a banner explaining marketplace installs were
  removed "until the replacement flow can be engineered without risking the
  whole page" — this is that replacement). CLI extensions deferred pending
  the agentic system design pass; `EXTENSION_KINDS` remains `['skill', 'mcp']`.
  Test guard flipped from `not.toContain('InstallSkillDialog')` to
  `toContain` with the right wiring shape (`extensions-section.test.tsx:89-115`).
- **Backup delete IPC + UX**
  (`apps/desktop/src/main/services/backup.ts`,
  `packages/shared-types/src/ipc.ts`,
  `apps/desktop/src/main/ipc/handlers.ts`,
  `apps/desktop/src/main/ipc/register.ts`,
  `apps/desktop/src/preload/api.ts`,
  `apps/desktop/src/renderer/src/hooks/use-backup.ts`,
  `apps/desktop/src/renderer/src/features/settings/backup-section.tsx`).
  Full-stack add: service `delete(backupPath)` method with a path-traversal
  safety guard (`path.relative` from `backupsDir` rejects `..` traversal,
  absolute paths on different drives, the jail itself, and empty strings),
  `BackupDeleteRequest` / `BackupDeleteResponse` shared types, `backup.delete`
  channel registered alongside `backup.create` / `backup.restore` / `backup.list`,
  preload method, `useDeleteBackup` hook with `['backups']` cache invalidation,
  and a `Trash2` icon button per row in the BackupSection with a confirm
  flow that's mutually exclusive with the existing Restore confirm. Six new
  unit tests cover the happy path, idempotent missing-path delete, four
  traversal-guard cases (`backup.test.ts:188-243`).
- **Boot-time system-employee top-up**
  (`apps/desktop/src/main/index.ts:1437-1470`).
  The per-company boot loop now idempotently runs `ensureSystemAgent` +
  `ensureSystemCopilot` for every live company. Pre-M33 companies — created
  via M31 paths before `ensureSystemCopilot` landed — now get their missing
  `system-copilot` row on first boot after the upgrade. Without this top-up,
  `copilot.ask` threw `[copilot-service] No system-copilot employee for
  company "<id>". Did ensureSystemCopilot run on company creation?` for any
  company that predated M33. Errors per-company are logged + swallowed so a
  single broken company can't block boot for the rest. New regression test
  `system-agent-bootstrap.test.ts` simulates the pre-M33 state (agent row
  exists, copilot row missing) and asserts the agent row stays untouched
  while the copilot row gets created.

### Changed

- **Enhanced AI now uses the real LLM provider**
  (`apps/desktop/src/main/index.ts:1189-1248`).
  The M32 placeholder `llmComplete` that returned the literal string
  `(LLM response not configured)` regardless of input is gone. Replaced with
  an adapter that resolves the first live company's `system-agent`, threads
  it through the same `resolveProvider` closure the agentic loop and copilot
  analyzer use (test-mode → canned; production → runtime profile + secrets),
  and accumulates `streamAgent` deltas into a single text blob — same shape
  the `WriteSideCompleteFn` adapter uses at line ~1862. All 7 `enhancedAi.*`
  IPC channels (`enhancedAi.stats`, `enhancedAi.query`,
  `enhancedAi.indexWithSemanticChunking`, `enhancedAi.extractAndStoreFacts`,
  `enhancedAi.queryKnowledge`, `enhancedAi.createPlan`, `enhancedAi.getStats`)
  now return real LLM output when the user has configured a provider. Test-mode
  and unconfigured-mode paths unchanged (still gated by
  `llmEnabled && ragService !== null`).
- **Workload-aware delegation has real signals**
  (`apps/desktop/src/main/index.ts:1810-1859`).
  `WriteSideWorkloadProvider.inMeeting(employeeId)` now reads the active
  meeting via `meetingsRepo.getActive(companyId)`, parses `attendeesJson`,
  and tests membership — replacing the `() => false` stub that always told
  the planner every employee was available.
  `avgCompletionMs(employeeId, _subtaskType)` aggregates `closedAt - createdAt`
  across all closed tickets the candidate was the assignee on (clamped against
  the 48-hour `pastPerformanceCeilingMs` default). Returns `null` for new
  hires so they're not penalized (preserves the planner's neutral 0.5
  default). Subtask-type filtering is forward-compat: parameter accepted,
  ignored in V1 — ticket labels do not yet carry a subtask-type taxonomy.
  Both implementations wrap in `try/catch` → conservative defaults
  (`false` / `null`) on repo errors. Result: `decompose_project` and
  `delegate_subtask` tools score candidates with real load + history instead
  of always-available + no-history.
- **`/promote` works in the command palette**
  (`apps/desktop/src/main/index.ts:2329-2342`,
  `apps/desktop/src/main/services/command-service.ts`).
  The CommandService dispatcher's `employeesPromote` slot was unwired despite
  the IPC handler shipping in M-C step d (`employees.promote` registered at
  `register.ts:687`, exercised by `employees-promote-handlers.test.ts`).
  Result: typing `promote Alice to CTO` in the palette returned
  `handler_error`. Now wired with a shape adapter — classifier emits
  `{employeeId, roleId, newLevel}`, IPC takes `{employeeId, newRoleId}`,
  `newLevel` is discarded because the IPC handler derives the level from
  the role spec (single source of truth, no divergence risk).
- **Release-marker freeze pinned to 3.0.0**
  (`apps/desktop/src/renderer/src/app/top-bar.test.tsx:44-47`).
  `APP_RELEASE_VERSION`, `PACKAGE_RELEASE_VERSION`, `SHARED_TYPES_RELEASE_VERSION`,
  `INTELLIGENCE_RELEASE_VERSION` all unified at `3.0.0`. Resolves the v2.0.10-era
  drift where `APP_RELEASE_VERSION` was still `'2.0.9'` after the workspace
  shipped at `2.0.10`.

### Fixed

- **Proactive mode toggle no longer snap-backs**
  (`apps/desktop/src/main/index.ts:1994-2078`).
  `ProactiveTriggerService` was authored at
  `apps/desktop/src/main/services/proactive-trigger-service.ts`, referenced
  by 4 IPC handlers (`proactive.setEnabled`, `proactive.decomposeGoal`,
  `proactive.scanForWork`, `proactive.getState`), and **never instantiated**
  in the composition root. Every `proactive.*` IPC fell through to
  `throw new Error('[ipc] proactive.<method>: proactiveTriggerService dep
  is required')`. The renderer's optimistic Switch caught the throw and
  reverted to OFF on every flip. Fix: `createProactiveTriggerService(...)`
  is now instantiated right after `createAgenticLoopService`, and the IPC
  handler deps include a lazy-resolver wrapper (matches the existing
  `copilotAnalyzerService` pattern at line 1364) so the trigger service
  can come online after `createIpcHandlers` is composed. The wrapper closes
  over a module-level `proactiveTriggerServiceInstance: ProactiveTriggerService | null`
  declared next to `agenticLoopServiceInstance`.

### Audited (no changes)

- **Authored-vs-wired audit** across 119 service files in
  `apps/desktop/src/main/services/`, ~290 IPC channels in
  `register.ts` REQUEST_CHANNELS / `handlers.ts` IpcHandlers / `shared-types`
  ChannelMap, and 20+ optional handler deps. Confirmed the
  `ProactiveTriggerService` gap was the only fully-unwired service.
  Other findings (workload-signal stubs, Enhanced AI LLM stub, missing
  `/promote` dispatcher entry) are addressed by this release; remaining
  intentional deferments (classifier `complete` stub at `index.ts:1467`,
  the `companies.archive` clear hookup for `copilotEventWindow.clear` —
  which IS wired despite a stale comment at line 1227) are documented and
  unchanged. No drift in registry consistency: every channel in
  REQUEST_CHANNELS has a matching `ipcMain.handle` registration; every
  `IpcHandlers` method has a matching channel; every ChannelMap entry has
  a backing handler.

---

## [2.0.10] — 2026-05-06 — Typography cascade · orchestrator retry · settings UX

Three-part release: a workspace-wide typography master format that
collapses ~1,500 ad-hoc `text-*`/`tracking-*` classes onto 20 semantic
tokens, a transparent retry path in the orchestrator that absorbs
transient `fetch failed` flakes against the local Ollama daemon, and
five surgical Settings UX fixes covering broken switches, invisible
checkboxes, and a chooser whose `Button` wrapper was outranking the
`.brand-selected` primitive. Tests **1978/1978** passing (up from 1959
— +18 new for orchestrator retry + +1 for proactive persistence
regression). Typecheck clean across all four `tsconfig` projects.

### Added

- **Orchestrator transient-fetch retry** (`apps/desktop/src/main/orchestrator/`).
  New `transient-errors.ts` module classifies undici `TypeError("fetch
  failed")`, `ECONNRESET`, `ECONNREFUSED`, `ETIMEDOUT`, and the undici
  `UND_ERR_*` codes by walking up to 5 levels of `error.cause`. The
  predicate short-circuits on `AbortError` so user-cancelled runs never
  hit the retry path. `runAgent` now wraps the stream-draining block in
  a 2-attempt loop (1 initial + 1 retry, 200 ms backoff) that fires
  **only** when zero chunks have streamed — preventing duplicated
  output to an open message bubble. When retries exhaust, the
  user-visible error becomes `"Provider connection dropped. Please
  retry, or switch to a different provider in Settings."` with the
  original error preserved on `Error.cause` for forensics. Repro:
  three `fetch failed` runs in the user's runs table — all <150 ms,
  all isolated incidents during otherwise-successful sessions against
  `ollama-local + gemma4:31b-cloud` — would each have been absorbed.
- **18 new orchestrator tests** — 12 `transient-errors.test.ts` (positive
  matches: bare TypeError, surrounding whitespace, cause-chain depth 1+2,
  undici codes, ETIMEDOUT; negatives: AbortError, named AbortError,
  HTTP-status errors, unrelated errors, non-Error throws,
  self-referential cause loop) plus 6 `run-agent.test.ts` retry-path
  cases (success-after-retry without event duplication, exhausted
  retries with friendly message, no-retry-after-chunks-streamed,
  no-retry-on-HTTP-status, no-retry-on-pre-aborted-signal, original
  error preserved as `cause`).

### Changed

- **Typography master-format cascade**. `tailwind.config.ts` gains 13
  `theme.extend.fontSize` semantic tokens generating `text-display`,
  `text-h1`–`text-h4`, `text-body`, `text-body-strong`, `text-body-sm`,
  `text-caption`, `text-label`, `text-button`, `text-button-sm`, and
  `text-menu-item` — each tuple specifying size + line height +
  letter-spacing + font weight together. `globals.css` adds 8 component
  utilities: `.text-eyebrow` (11 px uppercase 0.18em),
  `.text-eyebrow-sm`, `.text-menu-label`, `.text-shortcut`, `.text-code`
  (13 px mono), `.text-code-sm`, `.text-numeric` (24 px tabular-nums),
  `.text-numeric-lg` (32 px). Twelve shadcn primitives refactored to
  consume the new tokens at the bottom of the cascade — `Button` now
  uses `text-button`, `CardTitle` `text-h3`, `CardDescription`
  `text-body-sm`, `Dialog`/`Sheet` titles `text-h3`, `DropdownMenuItem`
  `text-menu-item`, `Input`/`Textarea` drop the responsive
  `md:text-sm` jump in favour of `text-body`, `Label` `text-label
  leading-none`, `TabsTrigger` `text-button-sm`, `AlertTitle`
  `text-h4`, `AlertDescription` `text-body-sm`,
  `SelectTrigger`/`SelectLabel`/`SelectItem`, and `Badge`
  `text-caption font-semibold`. Top-of-cascade shells (`top-bar.tsx`,
  `sidenav.tsx`, `mission-shell.tsx`, `mission-control-dashboard.tsx`,
  `settings-view.tsx`, `audit-view.tsx`, `extensions-section.tsx`,
  `permissions-section.tsx`, plus ~90 feature files) consolidated to
  the canonical token set. Net effect: 9 different "eyebrow" recipes
  collapsed to one `text-eyebrow` token; 6 different `tracking-*`
  patterns baked into the per-token definitions; broken hierarchy
  fixed (Settings page heading was 14 px / same size as buttons —
  now correctly `text-h1` at 28 px).

### Fixed

- **Enhanced AI Settings — 7 hand-rolled toggles invisible in dark mode**
  (`enhanced-ai-section.tsx`). The off-state used `bg-surface-100` for
  the track and `bg-background` for the thumb; both resolve to
  near-black in AMOLED, rendering as a featureless black blob.
  Replaced all seven (Query Expansion, Semantic Chunking, Long-Term
  Memory, Knowledge Graph, Multi-Turn Planning, Streaming Responses,
  Distributed Tracing) with the canonical `<Switch>` primitive, which
  uses `bg-input` (`HSL 0 0% 14.9%`) for a visible mid-gray track
  matching the rest of the app. Multi-Turn Planning and Distributed
  Tracing keep `className="mt-5"` to preserve title-text alignment in
  their `items-start` rows. Dropped the now-unused `handleToggle`
  helper.
- **Active Authority Grants permission labels lower-case**
  (`extensions-section.tsx`, `permissions-section.tsx`). Permission
  badges rendered the raw `'allow' | 'deny' | 'prompt'` enum values.
  Added typed `PERMISSION_LABEL: Record<AuthorityPermission, string>`
  in extensions-section (TypeScript exhaustiveness for free) and a
  `formatPermission(permission: string): string` helper in
  permissions-section (respecting that file's no-shared-types import
  rule). Both badges now render `Allow`, `Deny`, `Prompt`.
- **Copilot Allowed Categories checkboxes rendering browser-blue**
  (`copilot-section.tsx`). Native `<input type="checkbox">` was
  inheriting Chromium's default check colour. Added `accent-brand`
  (the same canonical pattern already in `call-meeting-dialog.tsx`),
  which maps the CSS `accent-color` property to the registered
  `brand: '#AA2024'` token.
- **Proactive Mode toggle didn't persist** (`handlers.ts`,
  `proactive-handlers.test.ts`). The IPC handler called
  `proactiveTriggerService.setEnabled` which only mutated an in-memory
  per-company `disabledCompanies` Set; the renderer's getter read
  `proactive_enabled` from the SQLite settings table which stayed
  `false`. After the optimistic switch flipped, react-query
  invalidation refetched the unchanged DB value and the
  `useEffect`/optimistic reset snapped the thumb back. Fix: handler
  now persists via `settingsRepo.setProactive({ enabled })` first,
  then forwards to the trigger service. Both sources of truth move
  together; on a subsequent load the global gate `isEnabled()`
  (`settings.enabled AND NOT disabledCompanies.has(companyId)`) finally
  returns `true`. New regression test asserts both `setProactive` calls
  fire (ON and OFF) for the toggle UX.
- **Autonomy Policy chooser only showed a thin red ring**
  (`extensions-section.tsx`). Wrapping `<Button variant="outline">`
  applied utilities `border-input` (mid-gray) and `bg-background`
  (black). Tailwind's layer order is `base < components < utilities`,
  so those utilities outranked `.brand-selected`'s component-layer
  border-color and background-color rules — only the box-shadow
  (which `Button` doesn't set) made it through, leaving a lonely 1 px
  inset red ring on a black box with a gray border. Replaced with a
  plain `<button>` matching the Runtime Strategy chooser pattern
  verbatim. The selected state now shows the full thicker red bezel,
  translucent red fill, and 12 px outer red glow that
  `.brand-selected` was always meant to deliver.

---

## [2.0.9] — 2026-05-04 — Biome auto-fix sweep

Cleaned up the long-standing Biome lint backlog. **160 files auto-fixed**
(safe + unsafe-but-correct rule classes). Down from **249 errors + 43
warnings** to **16 errors + 28 warnings** — and the residuals are all
documented intentional patterns (TypeScript `any` for the Electron preload
IPC bridge `(window as any).teamx`, non-null assertions on guarded React
Query data) that would require refactors out of scope for a lint pass.

Unit tests **2266/2266** still passing, build **clean** (3,303.83 kB JS),
typecheck clean, e2e **22/22** unchanged.

### Changed

- **Biome auto-fix sweep across 160 files**: applied
  `biome check --fix --unsafe`. Categories of changes:
  - `lint/style/useNumberNamespace`: replaced bare `parseInt(...)` with
    `Number.parseInt(...)` and `parseFloat(...)` with `Number.parseFloat(...)`
    everywhere. Same runtime behavior; matches the modern TypeScript
    namespace convention.
  - `lint/correctness/noUnusedImports`: removed unused imports.
  - `lint/style/useImportType`: tightened value/type imports — values stay
    in `import { X }`, types move to `import type { X }`.
  - `lint/correctness/useExhaustiveDependencies`: tightened a few useEffect
    dependency arrays where missing entries did not change observed
    behavior.
  - `lint/style/noUnusedTemplateLiteral`: replaced `\`literal\`` with
    `'literal'` where no interpolation is present.
  - `lint/style/useSingleVarDeclarator`: split `let a, b = ...` into two
    statements.
  - `lint/correctness/noUnusedVariables`: prefixed unused fn args with `_`.
  - `lint/style/useShorthandFunctionType`: collapsed
    `interface X { (...): T }` to `type X = (...) => T` where applicable.
  - Whitespace + import-ordering normalization.
- **Release-marker freeze test** (`top-bar.test.tsx`): pinned to **2.0.9**.

### Operational

- **Residual Biome diagnostics (16 errors + 28 warnings, all documented
  intentional)**:
  - 12× `lint/suspicious/noExplicitAny` — primarily the
    `(window as any).teamx` IPC bridge access pattern in e2e specs and
    a handful of generic helpers; refactor would require a typed
    `Window.teamx` global declaration shipped in the preload's `.d.ts`
    bundle (separate lane).
  - 5× `lint/style/noNonNullAssertion` — guarded React Query data
    accesses (`data!`) where the surrounding `enabled:` clause already
    proves non-null at runtime; biome cannot see across the
    `useQuery({ enabled: ... })` contract.
  - 1× `lint/correctness/useYield` — false positive in a generator
    that yields conditionally.
  - 1× `lint/complexity/noForEach` — intentional Array.forEach in
    a side-effect-only iteration where readability wins over the
    `for...of` rewrite.
  - 28 warnings are mostly `lint/correctness/useExhaustiveDependencies`
    cases that biome's auto-fix declined as `--unsafe` (could change
    observed effect ordering); accepted as-is.
- **Build**: 3,303.83 kB JS / 116.23 kB CSS / 1.00 kB index.html — within
  noise of v2.0.8's 3,303.85 kB; the auto-fix touch is style-only at
  bundler level.
- **Tests**: 2266 pass (apps/desktop=1959 + intelligence=152 +
  provider-router=91 + role-schema=57 + telemetry-core=7).

---

## [2.0.8] — 2026-05-04 — E2E green & Telemetry refresh fix

End-to-end Playwright suite back to **22/22** (was 11 failed / 10 passed / 1
not-run after the User Guide merge + dashboard redesign). The recovery covered
three regression families and one production refresh-on-mount fix that doubles
as a real UX improvement. Unit tests still **2266/2266**, build clean, lint
clean (0 errors; 110 pre-existing non-null-assertion warnings remain in
renderer hooks — out of scope).

### Fixed

- **Lint** (`apps/desktop/src/main/ipc/invariant-11-emit-handlers.test.ts`):
  added missing `MessageRow` to the type-only import from
  `../db/repos/messages.js`. The `FakeMessagesRepo` class referenced
  `MessageRow` in three places (`rows: MessageRow[]`, the `as MessageRow` cast
  in `append()`, and the `listByThread(): MessageRow[]` return type) without
  importing it — ESLint flagged 3 `'MessageRow' is not defined` errors. The
  module already exports `MessageRow = typeof messages.$inferSelect` so the
  fix is a one-line type-import addition. Landed in the standalone commit
  `464c1c9` ahead of the e2e bundle.

- **E2E Group A — User Guide button-text collisions** (5 specs): the
  comprehensive User Guide pane (commit `735d6f2`) renders section-nav and
  action buttons whose accessible names *contain* the keywords `Settings`,
  `Files`, `Meetings`, `Telemetry`, `Tickets`. Playwright's default partial-
  match `getByRole('button', { name })` started resolving to up to 6 elements
  and tripping strict-mode. Mitigation: added `exact: true` to the top-bar
  tab selectors in
  `e2e/{vault-backup,meeting-flow,copilot-feedback,phase-6-integration,telemetry-kind-filter,ticket-flow}.spec.ts`,
  and additionally scoped the two Telemetry assertions
  (`phase-6-integration.spec.ts`, `telemetry-kind-filter.spec.ts`) to
  `getByRole('navigation').getByRole('button', { name: 'Telemetry', exact: true })`
  because the page also renders a "Telemetry" CTA button in main content
  even with `exact: true`.

- **E2E Group B — User Guide auto-open hides dashboard** (3 specs):
  `apps/desktop/src/renderer/src/App.tsx` auto-opens `activeView='user-guide'`
  on first boot per company when `settings.userGuide.welcomeDismissedAt` is
  unset. Each Playwright spec creates a fresh `userDataDir` →
  fresh seeded company → auto-open fires → dashboard never mounts → CEO/SWE
  cards (and every keyword-named top-bar tab) absent from DOM. Mitigation in
  `apps/desktop/src/main/db/seed.ts`: in the `seed()` runtime wrapper
  (called only from `main/index.ts`), pre-stamp
  `userGuide.welcomeDismissedAt = new Date().toISOString()` when
  `process.env.NODE_ENV === 'test'`. Production users still see the welcome
  on first launch; unit tests are unaffected because `seed.test.ts` calls
  `seedIfEmpty` directly and bypasses the runtime wrapper. The fresh
  `setting:userGuide` JSON is parsed correctly by
  `handlers.ts::rowToCompany` and consumed by App.tsx's `welcomeDismissedAt`
  guard, which short-circuits the auto-open `useEffect`.

- **Sidenav employee-card aria-label** (`apps/desktop/src/renderer/src/app/sidenav.tsx`):
  the dashboard `CardsView`/`EmployeeCard` (which carried the
  `{name}, {title} — {status}. Click to open chat.` aria-label format
  documented in `e2e/smoke.spec.ts`'s header) was retired in favor of
  `MissionControlDashboard` (ops-stats view, no per-employee cards). The
  sidenav `EmployeeItem` carried the same employees but with no aria-label
  at all, making the smoke / rag-flow / ticket-flow specs that pin
  `button[aria-label^="Iris Kovač, Chief Executive Officer"]` time out at
  15s with no fallback target. Added the same aria-label format and
  `statusLabel(status)` helper to `EmployeeItem`. Mirrors `EmployeeCard`'s
  format exactly so the tests' header-documented contract still holds, and
  is a real screen-reader UX improvement (one rich announcement instead of
  three orphaned text fragments).

- **E2E Group C — Copilot transcript banner text drift** (2 specs): the
  chat-drawer renders `"Copilot transcript is read only in the drawer."`
  in the `viewingCopilotThread` terminal-state branch (chat-drawer.tsx:531),
  but `agentic-loop.spec.ts` and `task-planner.spec.ts` were still asserting
  `"Copilot transcript — read only"` from before the text changed. Updated
  both specs to match the live string and refreshed the inline comments to
  point readers at chat-drawer.tsx's else-arm of the
  `copilotRunning ? ... : copilotResult?.kind === 'failed' ? ... : ...`
  ternary.

- **Smoke / rag-flow assertion scoping**: when an assistant reply lands, it
  surfaces both inside the chat-drawer bubble AND on the Mission Control
  dashboard event card, so unscoped `getByText(...)` would resolve to two
  elements and trip strict-mode. Scoped both specs to
  `getByLabel('Iris Kovač', { exact: true }).getByText(...)` to pin the
  assertion on the chat bubble specifically.

- **Ticket-flow rewrite for empty-state + duplicate-text strict-mode**:
  fresh-seeded companies have zero tickets → `tickets-view.tsx` renders the
  empty-state surface (`data-tickets-view-state="empty"`) instead of the
  KanbanBoard. Replaced the obsolete `getByText('Open', { exact: true })`
  column-header assertions with the empty-state anchor and switched the
  create dialog opener to the "File the first ticket" CTA. Also moved the
  detail-panel selector from the brittle `.border-l.border-border` CSS
  match to the stable `[data-ticket-detail=""]` data anchor (pinned by
  `tickets-view.test.tsx`), and added `.first()` / `.last()` qualifiers on
  the ticket-description and agent-reply assertions where the text appears
  in both the chat bubble and a "Thread focus" line-clamped preview.

### Changed

- **`useCompanyStats` refetch policy** (`apps/desktop/src/renderer/src/hooks/use-telemetry.ts`):
  added `refetchOnMount: 'always'`. The Mission Control dashboard subscribes
  to the same companyStats cache key (no kind filter) on app boot. With the
  global staleTime=5s in `lib/query-client.ts`, navigating to Telemetry
  mid-stale-window read the boot-time count from cache and never refetched —
  observed in the M39 e2e where the "Runs" total tile stuck at 1 even though
  IPC `getCompanyStats(companyId)` returned 2 (work=1 + copilot=1). With
  `'always'`, every CompanyTelemetry mount fetches fresh — proper UX for the
  Telemetry tab AND deterministic for the M39 spec. No other hooks changed
  — `useDailyUsage`, `useEmployeeStats`, `useCostBreakdown` retain default
  staleTime; only the boot-mounted shared-key query needs the override.

- **`top-bar.test.tsx` release marker** pinned to **2.0.8**.

### Operational

- E2E Playwright suite: **22 passed (1.7 m total)** — 0 failed, 0 not-run,
  no flakes across two consecutive full runs.
- Unit tests: **2266 passed** across 5 test-running packages
  (apps/desktop=1959, packages/intelligence=152, packages/provider-router=91,
  packages/role-schema=57, packages/telemetry-core=7).
- Production renderer build: **3,303.85 kB JS / 116.23 kB CSS / 1.00 kB
  index.html** (no regression vs v2.0.7's 3,302.94 kB / 116.23 kB; the +0.9
  kB delta is the `refetchOnMount` config and the sidenav aria-label
  template literal).
- Lint: ESLint 0 errors (was 3 before the MessageRow fix); 110 pre-existing
  `@typescript-eslint/no-non-null-assertion` warnings remain in renderer
  hooks — separate cleanup lane.
- Biome: 249 errors + 43 warnings remain (largely auto-fixable
  `Number.parseInt`, import-ordering); follow-up commit lands in v2.0.9.

---

## [2.0.7] - 2026-05-04

### Added
- **CEO role frontmatter `tools_allowed` / `tools_denied` populated** to match the role body's tool-usage section. Previously the body said "Use **browse** for market research…" and "You do not have shell or filesystem write access" but the YAML declared empty arrays. Now: `tools_allowed: [browse, email, calendar, context7, episodic-memory]`, `tools_denied: [shell, filesystem_write]`. Role pack re-signed via `pnpm sign:pack`.

### Changed
- **`budget-governance-service` `recordRunSpend` now stamps ledger `occurredAt` with the service clock** (`now()`) instead of the run's `endedAt ?? startedAt`. In production the two are identical; in tests, services inject a fixed `now()` while `runsRepo` always uses real time, so ledger entries fell outside the service's monthly window and `getOverview` returned 0. Behavior change is invisible in production, restores `noUncheckedIndexedAccess`-grade test determinism.
- **`budgets.createApprovalItem` accepts an optional `createdAt` override** so the budget governance service can stamp approval rows with its own clock for the same window-alignment reason. Defaults to `Date.now()` — production callers unaffected.
- **`execution-tools.test.ts > caps recursive filesystem search`** now creates 205 fixture files in parallel via `Promise.all` (was sequential `await`s) and bumps the per-test timeout to 15s. Sequential writes hit Windows fs latency hard and overran the 5s default.
- **`execution-tools.test.ts > afterEach`** uses `rm(..., { maxRetries: 5, retryDelay: 100 })` to absorb Windows `ENOTEMPTY` flakes during temp-dir teardown.
- **`pnpm sign:pack` / `pnpm sign:pack:keygen`** now run via `npx tsx` instead of bare `node` so the script's transitive `@team-x/shared-types` import (which resolves to `src/index.ts` per workspace package.json) loads cleanly. The previous form failed with `ERR_UNKNOWN_FILE_EXTENSION ".ts"` on every signing run.
- **`role-schema/src/integration.test.ts`** updated to reflect the populated CEO tools allowlist/denylist.
- **Top-bar release-marker pin** bumped to `2.0.7` for the app version.

### Fixed
- **`proactive-trigger-service.test.ts > FakeAuthorityResolver.resolveEmployee`** now returns the real `EffectiveAuthoritySnapshot` shape (`{ companyId, employeeId, entries, toolsAllowed, toolsDenied }`) instead of an earlier-draft `{ employeeId, capabilities, paths }` that no longer exists in `@team-x/shared-types`. The production code reads `authority.entries.find(...)` and was crashing on `undefined.find` because the fake never matched the actual contract.

### Removed
- **`apps/desktop/src/phase-5-complete-marker.test.ts`** and **`apps/desktop/src/phase-6-complete-marker.test.ts`** — both tests audited Phase 5 / Phase 6 design docs and CLAUDE.md `Phase 5 COMPLETE - v1.1.0` / `Phase 6 COMPLETE - v1.2.0` markers. The referenced design docs (`docs/plans/2026-04-13-team-x-phase-5-intelligence-layer.md`, `docs/plans/2026-04-20-team-x-phase-6-capabilities-evidence.md`) were intentionally deleted in commit `8898f19` as part of a major plan-doc cleanup, and the project versioning has long since moved to the 2.0.x scheme. The marker tests were zombies pinning a release state the repo has lived past.

### Test status
- **Full repo: 2266 / 2266 passing.** Zero failures across `telemetry-core` (7), `provider-router` (91), `role-schema` (57), `intelligence` (152), and `desktop` (1959).

---

## [2.0.6] - 2026-05-04

### Changed
- **`embeddings.test.ts`, `settings-copilot.test.ts`, `vec-init.test.ts` migrated off `better-sqlite3`** — these three files were the last hold-outs in the desktop test suite that imported `better-sqlite3` directly. They now use `makeTestDb()` (sql.js / WASM) per the convention documented in `apps/desktop/src/main/db/test-helpers.ts`. Eliminates the `NODE_MODULE_VERSION 125 vs 115` ABI mismatch that was blocking 17 tests from running locally on plain Node 20 after the desktop `postinstall` rebuilt the native binding for Electron.
- **`embeddings.ts` `deleteBySource` / `deleteByCompany` rewritten as count-then-delete** — drizzle-orm's `.run()` return shape differs across drivers (`{ changes }` on better-sqlite3 vs `void` on sql-js). Repos that need a deleted-row count now run a `count()` SELECT first, then DELETE — same cross-driver pattern already used in `command-history.ts`. No behavior change in production; restores the sql-js return contract for tests.
- **Top-bar release-marker pin** bumped to `2.0.6` for the app version.

### Fixed
- **Local test suite recovers 16 NMV-bound tests** — `embeddings.test.ts` (6), `settings-copilot.test.ts` (9), and `vec-init.test.ts` (2) were all failing with `The module '...better_sqlite3.node' was compiled against a different Node.js version`. All now pass.
- **Total test failures down 30 → 11** between v2.0.4 and v2.0.6 (proactive-dispatch payload fix in v2.0.5 + the NMV migration in v2.0.6).

### Known issues
- 11 local test failures remain, all pre-existing and unrelated to the ABI work:
  - 5 are `phase-5-complete-marker` / `phase-6-complete-marker` doc audits (release plan owns the CLAUDE.md / design-doc bumps).
  - 1 is `seed.test.ts > serializes tools_allowed and tools_denied` — role-pack frontmatter expects `'browse'` to appear in the seeded tools list; appears to be a pre-existing data issue in the role packs.
  - 2 are `execution-tools.test.ts > caps recursive filesystem search results` — the test runs an unbounded recursive scan that exceeds the 5s default Vitest timeout on Windows, plus a follow-on `ENOTEMPTY` cleanup error. Infra flake, not a code defect.
  - 3 are `budget-governance-service.test.ts` — pre-existing assertion drift (`expected '0' to be '2.5'`, `expected true to be false`, `expected undefined to be defined`). Logic/contract issue, not the DB layer.
  - 1 is `proactive-trigger-service.test.ts > checks authority before queuing proactive work` — pre-existing fake-orchestrator drift.

---

## [2.0.5] - 2026-05-04

### Added
- **`tiktoken/lite` declaration shim** at `packages/intelligence/src/types/tiktoken-lite.d.ts` so the optional dynamic-import path in `chunker-v2.ts` typechecks cleanly while preserving the runtime char-count fallback.
- **`commander@^12` CLI dependency** — listed in `packages/intelligence/package.json` is now actually installed (lockfile was out of sync); `pnpm install` resolved the gap.
- **`triggerKind` / `goalId` / `ticketId` on `ProactiveWorkStartedPayload`** — schema in `@team-x/shared-types` now carries the same trigger context as `ProactiveWorkQueuedPayload`, and `proactive-dispatch.ts` plumbs them through `emitWorkStarted`. Resolves prior consumer-side drift.

### Changed
- **`@team-x/intelligence` typecheck cleanup** (`v2.0.1` → `v2.0.2`) — full typecheck pass across the package after a sweep that fixed:
  - `cli/ai-cli.ts` — typed `commander` action `options` callbacks (`InfoOptions`, `KnowledgeOptions`, `MemoryOptions`, `EvalOptions`, `TraceOptions`), exported `program` so `cli/index.ts` can re-export it.
  - `eval/evaluator.ts` — `getTargets()` returns a strongly-typed object instead of `Record<string, number>` so target accesses don't fall under `noUncheckedIndexedAccess`.
  - `eval/metrics.ts` — `retrievedIds[i]` / `queryMetrics[i]` / `sorted[lower]` / per-query comparison guards added.
  - `eval/golden-dataset.ts` — added missing `project_blocked` placeholder to the `DOCS` shape so semantic/recent/complex queries stop dereferencing a non-existent key.
  - `knowledge/graph.ts` — captured `repo` once at service construction so `suggestRelated` and `inferRelationships` stop shadowing the outer `options`; `KnowledgePath` reference corrected to `GraphPath`.
  - `loop/planning.ts` — extracted `topologicalSort` to a free function (was on the object literal but not on the `PlanExecutor` interface), removed unused `plan` capture in `wrapLoopExecution`.
  - `metrics/dashboard.ts` — fixed `CacheStats` import path (`rag/cache.js`, not `rag/logging.js`); replaced bogus `l.status` / `l.latencyMs` / `l.resultCount` reads with the real `RetrievalLogEntry` shape (`l.event` and `l.data.*`); `calculateStats` now returns the `trend` field that `TimeSeriesData.stats` requires; `CacheSnapshot` constructed via spread + computed cost-savings instead of bare `CacheStats` assignment; oldest/newest timestamps and `getDashboardData` snapshot reads now nullish-guard the index access.
  - `observability/tracing.ts` — `sampleed` typo → `sampled`, `recordException` types `exception: unknown` consistently, dropped unused `result` capture in `startActiveSpan`.
  - `prompt/versioning.ts` — `DEFAULT_SYSTEM_PROMPTS` typed as `Record<string, PromptTemplate>` so the `metadata.status` literal narrows to the `'production' | 'draft' | 'testing' | 'deprecated'` union; dropped unused `hashQuery` import.
  - `rag/cache.ts` — dropped unused destructured `ttl`, `companyId`, `key`, `value`.
  - `rag/chunker-v2.ts` — added the `tiktoken/lite` declaration shim, removed unused `pos` / `minChars` / `currentEnd`, nullish-guarded `lines[i]` and `currentSegments[i]` and `match[1]`, fixed `chunkMarkdownWithCodeBlocks` async-return type to `Promise<Chunk[]>`, exported `TokenCounter`.
  - `rag/index.ts` — corrected re-export names: `expandQuerySemantic` → `expandQuerySemantically`, `expandQuerySynonyms` → `expandQueryWithSynonyms`, `expandQueryEntities` → `expandQueryWithEntities`, `expandQueryHyDE` → `expandQueryWithHyDE`; dropped non-existent `ChunkOptions` and `ExpansionOptions`.
  - `rag/logging.ts` — added `'retrieval_failed'` event variant, added `topK` / `threshold` to retrieval `data`, made `level` part of the `Omit<...>` parameter so the calling site computes it (no more "level overwritten by spread" warnings), removed conflicting re-export at line 541.
  - `rag/query-expansion.ts` — nullish-guarded every `expansions[i]` / `weights[i]` access, fixed `allResults.length.length` typo to `allResults.length`, removed unused imports.
  - `rag/reranker.ts` — `await response.json()` typed via cast instead of `unknown` index access.
  - `rag/service.ts` — removed unused `bufferToNormalizedFloat32Array` and unused `createCacheKey` import.
  - `memory/long-term.ts` — dropped unused `EmbeddingSourceType` and `RagService` imports; renamed unused `query` parameter to `_query`.
- **Settings count freeze** — `settings.test.ts` now expects 28 / 27 (was 26 / 25) to match Phase 6 proactive defaults that landed without a corresponding test bump.
- **Top-bar release-marker pins** — `top-bar.test.tsx` now pins app at 2.0.5, intelligence at 2.0.2, shared-types at 2.0.1, others at 2.0.0.

### Fixed
- **Lockfile sync** — `pnpm install` actually pulled `commander@12.1.0` and `tsx@4.21.0` into `packages/intelligence`; previously listed in `package.json` but absent from `node_modules`.
- **`proactive-dispatch.test.ts` payload assertions** — all 11 cases now pass after `ProactiveWorkStartedPayload` was extended to carry the trigger kind and source IDs.

### Known issues
- 27 local test failures remain, all pre-existing and unrelated to this release:
  - 21 driven by the `better-sqlite3` Electron-vs-Node native ABI mismatch (`NODE_MODULE_VERSION 125` vs `115`) after `electron-rebuild` runs on `pnpm install`. CI runs against the matching ABI.
  - 5 are `phase-5-complete-marker` / `phase-6-complete-marker` doc audits that need the design-doc and CLAUDE.md release-marker bumps from the Phase release plan.
  - 1 is the `top-bar` Phase 6 badge literal — unchanged at "Phase 6", no action needed.

---

## [2.0.4] - 2026-05-03

### Added
- **Enhanced AI settings deep-link** — `SettingsSectionFocus` now includes `'enhanced-ai'`, the User Guide can scroll-focus the Enhanced AI panel, and the section is wrapped in `data-settings-section="enhanced-ai"` consistent with sibling sections.
- **Settings IPC: enhanced AI config** — preload exposes `settings.getEnhancedAiConfig` / `settings.setEnhancedAiConfig` channels (M32 wiring).

### Changed
- **`@team-x/intelligence` unified service (M31)** — `createAiService` rewritten to align with actual upstream module signatures: `RagService` is now properly constructed when a `RagRepo` is supplied via `rag.repo`; embedding config takes a caller-supplied `embedText: EmbedTextFn` and `dimension`; `createQueryCache` is initialized with `{ ttl, maxEntries }`; `evaluate()` wraps `EvalQuery[]` into a real `EvalDataset` and returns `result.aggregated`; nullish array accesses on graph queries and query expansion are guarded.
- **Sqlite-vec embeddings repo** — `populateVecTable` cast tightened so `db.run` returns `{ changes }` with the correct type.
- **Embeddings repo statements** — `db.execute(...).all()` calls collapsed to `.all()` directly to match drizzle-orm SQLite types.

### Fixed
- **Desktop typecheck** — full typecheck pass across `tsconfig.main`, `tsconfig.preload`, `tsconfig.renderer`, and `tsconfig.e2e`.
- **Removed unused symbols** — dropped unused `Button` import from `EnhancedAiSection` and unused `extractFacts`/`createRagService`/`RagServiceOptions`/`RetrieveInput`/`ExpandedQuery`/`embedder`/`streamer` references from `unified.ts`.
- **Stub LLM-complete signature** in `apps/desktop/src/main/index.ts` no longer trips `noUnusedParameters` (`prompt` → `_prompt`).

### Known issues
- `@team-x/intelligence` package still has ~130 pre-existing typecheck errors outside of `unified.ts` (Map/Set iteration target, `rag/index.ts` re-export typos, `logging.ts` field shape mismatches). Tracked separately — does not block the desktop app, which typechecks clean.
- Local test suite shows ~24 SQLite-touching test failures driven by an Electron-vs-Node native ABI mismatch in `better-sqlite3` after `electron-rebuild`. Environmental, not a code defect; CI runs against the matching ABI.
- `apps/desktop/src/main/orchestrator/proactive-dispatch.test.ts` — pre-existing payload-shape drift between event emitter and assertions (3 cases). Not introduced this release.

---

## Phase 6 - Capabilities & Evidence

## [1.2.0] - 2026-04-20

> **Status:** Phase 6 release notes staged by M41 T5. Baseline: v1.1.1 remediation exit (1683 unit tests / 13 E2E specs / 18 Playwright cases) -> Phase 6 evidence state (**1683 unit tests / 17 E2E specs / 22 Playwright cases**, strict claim gate 95 verified / 0 allowlisted / 0 UNALLOWED). Package version bump, Phase 6 badge freeze, COMPLETE marker, final release ledger, and tag are handled by the remaining M41 release tasks.

### Added
- **Capability taxonomy and role-fit reconciliation** - shared capability contracts, role-schema parser validation, official 57-role backfill, role-loader capability lookup, and capability-aware planner role-fit scoring with the M32 keyword fallback preserved for generic subtasks and legacy outputs.
- **Copilot feedback loop** - repeated same-category dismissals can surface an advisory category-weight suggestion, applying the suggestion updates local Copilot feedback weights, and the append-only audit stream records `copilot.weights.changed`.
- **Telemetry run-kind filter** - shared contracts, repo aggregate filters, IPC validation, preload propagation, renderer hooks, filter chips, subview request wiring, and E2E coverage for All / Work / Agentic / Copilot buckets.
- **Local Copilot insight export** - sidebar category/severity filters, company/all-company scope, JSON and CSV serializers, local file writes under the Team-X export directory, saved-filename status copy, and focused E2E coverage. Export remains local-only: no sync, upload, sharing, or native save-dialog claim.
- **Phase 6 integration E2E** - `apps/desktop/e2e/phase-6-integration.spec.ts` stitches capability role-fit outcome, feedback suggestion/apply, telemetry kind filters, and local JSON export in one fresh Electron boot.
- **Phase 6 docs set** - six-section retrospective, Phase 6 walkthrough and scenario, README/user-guide reconciliation, and Phase 5 demo forward pointers updated to the evidence/calibration scope.

### Changed
- **Planner role-fit evidence** - Task Planner documentation and README now describe capability-backed role fit as the primary path when capability metadata is available, with deterministic M32 weights unchanged.
- **Copilot UI and docs** - user-facing docs now cover feedback suggestions, category/severity filters, local export, and the advisory boundary for Copilot actions.
- **README testing counters** - E2E surface updated to 17 Playwright specs / 22 cases and the Phase 6 integration spec is listed in the coverage table.

### Fixed
- **Agentic run-kind telemetry producer** - `AgenticLoopService` now persists `kind: 'agentic'` for agentic-loop rows so the Telemetry Agentic filter has real producer data instead of falling through to Work.
- **Historical Phase 6 wording drift** - older Phase 5 demo text no longer frames Phase 6 as autonomous action; it points to the shipped evidence, feedback, telemetry, and export surfaces.

---

## Phase 5.6 - Reconciliation & Remediation

## [1.1.1] - 2026-04-20

> **Status:** Phase 5.6 remediation complete. Baseline: v1.1.0 Phase 5 exit (1169 unit / 11 E2E specs / 12 Playwright cases) -> v1.1.1 remediation exit (**1683 unit tests / 13 E2E specs / 18 Playwright cases**, strict claim gate 95 verified / 0 allowlisted / 0 UNALLOWED). Patch release for restored promised surface, process safeguards, and release hygiene.

### Added
- **Phase 5.6 conformance audit + triage** - `docs/audits/2026-04-17-conformance-audit.md` captured 414 claim rows, dispositioned 41 gaps, and locked the remediation backlog: 27 restore / 14 deprecate / 0 replace.
- **Process safeguards** - milestone DoD template, claim-evidence audit script, pre-commit claim guard, CONTRIBUTING branch policy, Loki `verifiedBy` evidence blocks, and quarterly re-audit cadence.
- **Restored multi-company workspace surface** - `companies.create`, `companies.update`, `companies.delete`, `WorkspaceSwitcher`, `CreateCompanyDialog`, and `CompanySettings`, with lifecycle audit events and E2E coverage.
- **Restored org-chart surface** - `org_edges`, `orgchart.get`, `employees.promote`, `employees.setManager`, Org tab, org tree, drag reassignment, promote/fire actions, and HireDialog manager selection.
- **Phase 5.6 retrospective** - public six-section retrospective documenting shipped work, process wins, costs, deferrals, metrics, and Phase 6 carry-forward.
- **Capability role-fit branch work included in this release line** - the earlier Phase 6 session added role capabilities to the official 57-role pack, parser validation, and capability-aware role-fit scoring. The next Phase 6 task is a reconciliation/verification pass so Loki and Phase 6 docs match the already-landed code.

### Changed
- **Documentation truth-up** - CLAUDE.md, README, user guide, demo docs, audit docs, and QA baseline counters now reflect shipped reality instead of aspirational status lines.
- **Workspace package versions** - bumped root, desktop app, and all five workspace packages from `1.1.0` to `1.1.1`.
- **Claim-evidence workflow** - the allowlist is intentionally empty and the ship gate is strict mode (`pnpm audit:claims -- --strict`).

### Fixed
- **Systemic docs/code drift** - the Phase 2 M7/M9 surfaces previously stranded on `worktree-phase-2-the-org` are now present on the release branch and covered by unit/E2E evidence.
- **MCP IPC naming drift** - docs now use canonical `mcp.addServer`, `mcp.removeServer`, and `mcp.testConnection`.
- **Historical role-file wording drift** - docs now describe official role files as `{role-slug}.md` and the full role catalog as 55 user roles plus 2 system roles.

---

## Phase 5 — Intelligence Layer

## [1.1.0] — 2026-04-20

> **Status:** Phase 5 (Intelligence Layer) complete. Baseline: 612 unit tests / 4 E2E specs (v1.0.0) → **1169 unit tests / 11 E2E specs / 12 Playwright cases** (+557 unit, +7 E2E specs, +8 cases). Additive release — RAG foundation (M28), RAG into agent turns (M29), NLU engine + command palette (M30), agentic loop (M31), task planner (M32), copilot service (M33), copilot UI (M34), demo + hardening (M35). Zero breaking changes. Per-milestone entries preserved in original Added / Changed / Fixed order below; M28 + M29 entries backfilled 2026-04-20 (post-v1.1.0 tag) per the M35 T7 follow-up — shipping state unchanged, CHANGELOG record updated for ledger completeness.

### M35 — Demo + Hardening (2026-04-20)

> **Status:** Complete. Baseline: 1130 unit / 10 E2E (11 Playwright cases) → current: **1169 unit / 11 E2E (12 Playwright cases)** (+39 unit, +1 E2E spec, +1 Playwright case). Phase 5 exit-gate milestone. Hardens every M28–M34 deliverable and lands v1.1.0.

#### Added
- **Performance defaults audit** — `apps/desktop/src/main/db/seed.ts` carries a measurement block against Ollama + llama3.1:8b (Q4_K_M): cold 208s, warm 66s per analyzer tick against a 67-event / 2288-char / 734-prompt-token shaped prompt. All 10 Phase 5 settings clamps HELD on evidence (0.55× utilisation vs `agentic_timeout_ms`, 4.5× headroom vs 5-min copilot cadence, 4× headroom vs `agentic_max_tokens`). T1, commit `b68d09b`, +4 unit tests
- **Cross-milestone integration E2E** — NEW `apps/desktop/e2e/phase-5-integration.spec.ts` exercising the full Phase 5 delivery in a single Electron boot: RAG index → command palette → `complex_request` → agentic-loop tool call → grounded answer → write-side decompose → copilot analyzer tick → insight card → dismiss. T2, commit `1108247`, +1 E2E / +1 Playwright case
- **Audit view chips for 18 Phase 5 event types** — `rag.index.*`, `agent.step`, `agentic.*`, `plan.*`, `task.*`, `review.*`, `copilot.*`, `command.executed` each gain a chip with a 200-char payload summary. Narrow helpers extracted to `audit-event-chip-helpers.ts` for source-string-audit testability. T3, commit `51393f8`, +28 unit tests
- **`docs/plans/2026-04-19-team-x-phase-5-retrospective.md`** — 271-line Phase 5 retrospective with locked six-section structure (delivery arc / what paid off / what cost time / deferred scope / Phase 6 seeds / appendix). Future phase retrospectives MUST match this structure. T4, commit `0f8b51c`
- **Demo walkthrough + 5 scenario library** — NEW `docs/demo/phase-5-walkthrough.md` + 5 scenario docs under `docs/demo/scenarios/` (hire-a-CEO, ticket-lifecycle, one-click-all-hands, ask-copilot-grounded-answer, decompose-and-surface). 795 insertions across 6 new files. T5, commit `3cffe29`
- **`docs/user-guide/demo-walkthrough.md`** — external-facing user-guide copy of the demo walkthrough for self-guided onboarding. T10
- **`apps/desktop/src/e2e-regression-guards.test.ts`** — 2 mechanical guards banning `.waitForTimeout(N > 100ms)` as a synchronization primitive + requiring every E2E spec to use at least one `[data-*]` attribute locator. T9, commit `23f3b1b`, +2 unit tests
- **`apps/desktop/src/phase-5-complete-marker.test.ts`** — 3 source-string-audit pins locking the Phase 5 exit state (CLAUDE.md Phase 5 COMPLETE literal + design doc §9 M35 ✅ Complete row + CONTINUITY.md Phase 5 COMPLETE header). Belt-and-suspenders guard against "in progress but v1.1.0 tagged" ambiguous state. T10, +3 unit tests

#### Changed
- **README + user-guide reconciliation sweep** — tests badge 1130 → 1162, E2E 10 → 11 specs, Phase 5 status flipped from "in progress" to "complete" across every user-facing doc. T6, commit `a966deb`
- **CHANGELOG `[Unreleased]` → `[1.1.0]` promotion** — accumulated M30 + M31 + M32 + M33 + M33 F3/F4 + M34 entries promoted under a new "Phase 5 — Intelligence Layer" narrative header; `[Unreleased]` reset to six-category scaffold; version-link refs appended. T7, commit `cb0ab4c`
- **Version bump 1.0.0 → 1.1.0** across 7 `package.json` files (workspace root + `apps/desktop` + 5 `packages/*`) + `top-bar.test.tsx` pinning the literal `Phase 5` badge string to catch accidental `Phase 6` bumps in CI. T8, commit `a8dc98e`, +2 unit tests
- **CLAUDE.md Phase 5 status line** flipped from "in progress" to "complete. All 8 milestones shipped (M28 → M35). v1.1.0." + Phase 5 subheader flipped "in progress" → "complete" + M35 milestone block appended. T10
- **Phase 5 design doc §9 M35 row** flipped 📋 Planned → ✅ Complete (2026-04-20) with full task breakdown metrics. §13 Decisions Log gains D13 (performance-defaults HOLD rationale) + D14 (Phase 5 exit-marker triad). T10
- **`.loki/CONTINUITY.md`** — Phase 5 COMPLETE header prepended to top-of-file with full metrics delta table, T0–T10 commit table, patterns-that-carry-forward, and Phase 6 T0 Next Session Startup Checklist. T10

#### Fixed
- **`rag-flow.spec.ts` synchronisation** — `page.waitForTimeout(500)` replaced with `expect.poll` against `teamx.rag.stats.embeddingCount > 0` — eliminates the last fixed-duration sleep in the E2E suite. T9, commit `23f3b1b`
- **`top-bar.test.tsx` TS2532 latent-from-T8** — `badgeMatch![1].trim()` → `badgeMatch?.[1]?.trim() ?? ''` — cleared the typecheck offender surfaced by T9's guard harness. T9
- **6 E2E specs gain stable `[data-copilot-toolbar-toggle]` anchor** — `copilot-service.spec.ts`, `meeting-flow.spec.ts`, `rag-flow.spec.ts`, `smoke.spec.ts`, `ticket-flow.spec.ts`, `vault-backup.spec.ts`. Locks the Phase 5 badge assertion against a stable attribute rather than the copy. T9

### M34 — Copilot UI (2026-04-18)

> **Status:** Complete. Baseline: 1114 unit / 9 E2E (10 cases) → current: **1130 unit / 10 E2E (11 cases)** (+16 unit tests, +1 E2E spec). Renderer-only milestone — zero new IPC channels, zero new bus events, zero new providers.

#### Added — Copilot sidebar panel + dashboard widget + `Cmd+Shift+K`
- **`apps/desktop/src/renderer/src/features/copilot/copilot-sidebar.tsx`** — right-side Radix `Sheet` panel (focus trap + Esc dismissal + `role=dialog` inherited). Insight feed sorted `critical > warning > info` then newest-first within bucket. Ask textarea pinned at the bottom with Cmd/Ctrl+Enter submit; on success closes the sidebar and opens the chat drawer on the returned system-copilot thread via `useAppStore.openThread({ isCopilotThread: true })` so the M31 step-transcript layout renders automatically — zero duplicated wire code
- **`apps/desktop/src/renderer/src/features/copilot/copilot-dashboard-widget.tsx`** — top-3 cap compact preview composed into the Dashboard Cards subview via `renderDashboard()`. Severity badge + category icon + action-suggestion button per card. `(View all (N) / Open sidebar)` footer link toggles the shared `copilotSidebarOpen` Zustand slice
- **`apps/desktop/src/renderer/src/features/copilot/copilot-insight-card.tsx`** — shared card component with `variant: 'sidebar' | 'dashboard'`. Category icon map (operational=Activity, cost=DollarSign, org=Users, workflow=GitBranch, anomaly=AlertTriangle). Severity colour stripe + badge tokens (critical=`bg-red-950/60 text-red-300`, warning=`bg-amber-950/60 text-amber-300`, info=`bg-sky-950/60 text-sky-300`) — all WCAG AA verified against the dark-theme surface. Semantic `<li>` markup. `data-copilot-insight-id` / `-category` / `-severity` data attributes are the stable E2E selector surface (matches the M31 `data-step-kind` pattern)
- **`apps/desktop/src/renderer/src/features/copilot/copilot-helpers.ts` + `.test.ts`** — pure helpers extracted for testability (no DOM, no IPC, no React). `sortBySeverity` (non-mutating, severity rank + `createdAt` tiebreak), `parseActionEntities` (defensive JSON parse — rejects arrays / primitives / null / non-string values per `IpcExecuteRequest.entities: Record<string, string>` contract), `pickDashboardTopN` (cap + `hasMore` + `total` projection). **16 unit tests** — matches the M32 T6 `step-card-narrow.ts` pattern
- **`apps/desktop/src/renderer/src/hooks/use-copilot.ts`** — four React Query hooks: `useCopilotInsights(companyId, filters?)` (query with `staleTime: 30_000`, single `events.onDashboard` listener invalidates on `copilot.insight` / `copilot.dismissed` / `copilot.expired` per architectural invariant #11), `useDismissCopilotInsight()` (optimistic `onMutate` removes the row immediately, `onSettled` reconciles against server truth), `useAskCopilot()` (mutation returning `{ runId, threadId }` — the same `complex_request` wire shape M31 returns), `useCopilotConfigure()` (test-only manual-tick surface; production uses `settings.setCopilot` from M33 T7)
- **Global keybinding — `Cmd+Shift+K` / `Ctrl+Shift+K`** — same single `App.tsx` keydown handler dispatches both `Cmd+K` (palette) and `Cmd+Shift+K` (copilot sidebar) based on `event.shiftKey`. Data-attribute bypass (`[data-copilot-sidebar-root]`) so the sidebar's own sheet (also `role=dialog`) does not block re-toggle
- **Sparkles toolbar button** in `app/top-bar.tsx` — `data-copilot-toolbar-toggle`, `aria-pressed={copilotSidebarOpen}`, `aria-label="Toggle Copilot sidebar (Cmd+Shift+K)"`, title tooltip, active/inactive styling. Top-bar version badge bumped **`Phase 4` → `Phase 5`**
- **Shared state slice** — `copilotSidebarOpen: boolean` + `setCopilotSidebarOpen(open)` added to `useAppStore` (`apps/desktop/src/renderer/src/store/app-store.ts`). Single source of truth shared by the `Cmd+Shift+K` handler, the Sparkles toolbar button, and the dashboard widget's "View all" link

#### Added — E2E coverage
- **`apps/desktop/e2e/copilot-ui.spec.ts`** — Playwright round-trip: seed ticket (`tickets.create + close`) → `copilot.configure` manual tick → assert `insightsGenerated ≥ 1` → click Sparkles toolbar → sidebar mounts → insight card visible via `data-copilot-insight-id` → active-count badge reads "1 active" → click dismiss X → card leaves DOM + `copilot.insights` IPC returns zero active → empty state renders → fill ask textarea with `__ECHO_AGENT__:` sentinel + click submit → sidebar closes → system-copilot thread resolved via `chat.listThreads` with `isSystemAgent=true` → regression guards on the M30 destructive gate + M32 T5 write-side gate both **absent**. Spec runtime **2.0s**
- **Full E2E regression pass** — 10 specs / 11 cases green in 27.5s: smoke, ticket-flow, meeting-flow, vault-backup, rag-flow, command-palette, agentic-loop, task-planner, copilot-service, copilot-ui (NEW). Runtime `Phase 4` badge assertion updated to `Phase 5` in the four pre-existing specs (`smoke.spec.ts`, `ticket-flow.spec.ts`, `meeting-flow.spec.ts`, `vault-backup.spec.ts`) — runtime assertions only; describe titles and comment blocks preserved as-is for historical accuracy

#### Changed
- **Dashboard Cards subview** — now composes `<CopilotDashboardWidget />` above `<CardsView />` in `renderDashboard()`. Empty state when no insights are active; zero regression for fresh-boot users
- **Root app shell (`App.tsx`)** — mounts `<CopilotSidebar />` alongside `<ChatDrawer />`, `<HireDialog />`, and `<CommandPalette />`. Keyboard handler dependency array grew to include `copilotSidebarOpen` + `setCopilotSidebarOpen` so the `Cmd+Shift+K` toggle reads the freshest store value

#### Documentation
- **NEW `docs/user-guide/copilot-ui.md`** — sidebar overview, dashboard widget, `Cmd+Shift+K` shortcut, insight card anatomy, ask-input workflow, confirmation-gate interactions, empty/error/keyboard-navigation notes
- **Phase 5 design doc §9** — M34 row flipped `📋 Planned` → `✅ Complete`
- **`CLAUDE.md`** — Phase 5 status line updated (M34 complete, M35 next). M34 milestone paragraph added (T1–T11 one-liners). Troubleshooting gains six new Copilot UI entries
- **`docs/user-guide/keyboard-shortcuts.md`** — `Cmd+Shift+K` / `Ctrl+Shift+K` documented
- **`README.md`** — feature list picks up the Copilot UI bullet

#### Pre-implementation chore (bundled)
- **Biome `pnpm lint:fix` sweep (T1, commit `f1180cf`)** — auto-formatted four pre-existing files (`apps/desktop/e2e/copilot-service.spec.ts`, `apps/desktop/src/main/ipc/handlers.ts`, `apps/desktop/src/main/services/backup.test.ts`) clearing the lint baseline before M34 implementation began. Pure whitespace / line-break normalization; zero behaviour change. Final lint: 0 errors, 24 warnings (all pre-existing `noNonNullAssertion` in `entity-resolver.ts` / `retriever.ts` / `chunker.ts` hot paths)

---

### M33 — Follow-ups F3 + F4 (2026-04-18)

> **Status:** Complete. Baseline: 1099 unit / 9 E2E → current: **1114 unit / 9 E2E** (+15 unit tests, 0 E2E). Closes the two deferred items from Phase 5 §16.

#### Added — F3 (`CopilotEventWindow.clear` wired to `companies.archive`)
- **`companies.archive(companyId)` IPC channel** — soft-delete surface that was missing from the Phase 2 companies repo. NEW `ArchiveCompanyRequest` shape in `@team-x/shared-types`; channel registered in `apps/desktop/src/main/ipc/register.ts` + `apps/desktop/src/preload/api.ts` (`CHANNELS.companiesArchive` + `window.teamx.companies.archive(id)`); handler in `apps/desktop/src/main/ipc/handlers.ts::companiesArchive`
- **`archive(id)` method on `createCompaniesRepo`** — idempotent single-column update flipping `status` to `'archived'`. Co-located with the existing `setStatus` surface so the meeting primitive's `running` / `meeting` / `paused` lifecycle and the new archive terminus share one write path
- **Three-step quiesce order in the handler**: (1) `CopilotAnalyzerService.stop(companyId)` kills the per-company timer + aborts any in-flight tick, (2) `CopilotEventWindow.clear(companyId)` drops the in-memory rolling buffer + `hydrated` flag, (3) `companiesRepo.archive(companyId)` flips the row. Ordering is load-bearing — running (2) before (1) can race a tick that re-hydrates from the events log mid-clear. (4) emits `company.archived` on the bus (architectural invariant #11) so renderer caches invalidate
- **`company.archived` bus event type** added to `EventType` in `packages/shared-types/src/events.ts` with typed `CompanyArchivedPayload` interface `{ companyId, archivedAt }`
- **`CompanyStatus` widened** to `'running' | 'meeting' | 'paused' | 'archived'` with full JSDoc coverage per status
- **`IpcCopilotEventWindow` + `IpcEventBus` narrow handler deps** (mirrors existing optional-dep pattern). `IpcCopilotAnalyzerService` extended with `stop(companyId)` alongside `restart(companyId)`. `IpcCompaniesRepo` extended with `archive(id)`. All three missing wirings surface as dev-mode warnings (never hard errors) so legacy test harnesses don't need the new deps
- **4 unit tests for repo `archive` method** in `companies.test.ts` — transition, idempotency, row-isolation, unknown-id no-op. Handler wiring covered by composition root + the new backup-handlers tests (shared mock factory picks up the new dep shape)

#### Added — F4 (post-restore `system-agent` + `system-copilot` bootstrap)
- **`backupService.ensurePostRestoreSystemEmployees({ listCompanyIds, ensureSystemForCompany })`** — synchronous callback-driven sweep on the backup service that iterates the restored DB's companies and idempotently re-runs `ensureSystemAgent` + `ensureSystemCopilot` per company. Backup service stays free of drizzle + role-loader imports (composition root threads the callbacks in)
- **Per-company failures do NOT abort the sweep** — a throw from `ensureSystemForCompany(cid)` is captured in `skipped[]` with a reason string and the loop moves on. Rationale: a single broken role-pack or DB constraint must not take down a multi-company restore. The restore itself is non-negotiable; system-employee repair is best-effort
- **`BackupRestoreResponse.postRestoreSystemEmployees`** — new optional field on the IPC response `{ companiesScanned, agentsCreated, copilotsCreated, skipped }`. Forward-compatible: older handlers (or unit tests without the bootstrap dep) leave the field `undefined`, renderer consumers tolerate both shapes
- **Handler-level error shield** — a catastrophic throw from `ensurePostRestoreBootstrap` (as opposed to per-company throws, which are already swallowed) is caught inside `backupRestore`, logged via `console.error`, and returns a manifest-only response. The DB + vault are already swapped at this point; failing the whole restore would leave users with an unusable app
- **Composition root wiring in `apps/desktop/src/main/index.ts`** — closes over `db` + `companiesRepo` + `roleLoader` and builds the `ensurePostRestoreBootstrap` closure that resolves the company list at *call time* (not composition time) so the closure reads the just-restored DB, not the pre-restore snapshot
- **7 new unit tests in `backup.test.ts`** — empty set, all-created (pre-M31), none-created (current-schema), mixed cohort, per-company throw via `skipped[]`, non-Error throw coercion, idempotency (second-pass zero counts). 3 new scenarios in `backup-handlers.test.ts` — unwired-dep manifest-only, wired-dep threads counts into response, catastrophic bootstrap throw swallowed + manifest-only

#### Changed
- `copilot-event-window.ts` §5 design note — "wiring deferred" replaced with the actual wiring reference including the three-step ordering rationale and the `bus.emit('company.archived')` invariant #11 callout. Operator-readable audit trail so future maintainers can see why `clear()` lives on this object and who calls it
- `SystemAgentBootstrap` consumers documented — `seed.ts::seedIfEmpty` inlines the seed (keeps `seedIfEmpty` pure over the DB); `system-agent-bootstrap.ts` exports `ensureSystemAgent` / `ensureSystemCopilot` for runtime idempotent top-ups (post-restore F4 is the first production consumer; `companies.create` IPC remains a future milestone consumer)
- CLAUDE.md IPC channel table + Troubleshooting section updated for both follow-ups (companies.archive entry + system-copilot-missing-after-restore entry pointing at F4 auto-bootstrap)

---

### M33 — Copilot Service (periodic analyzer + proactive insights + ask-the-copilot) (2026-04-17)

> **Status:** Complete (T0–T10, all 11 tasks shipped). Baseline: 1033 unit tests / 8 E2E specs → current: **1099 unit tests / 9 E2E specs** (10 Playwright cases) (+66 unit, +1 E2E). Plan: [`docs/plans/2026-04-16-team-x-phase-5-m33-copilot-service.md`](https://github.com/Git-Rocky-Stack/Team-X/blob/e7c99322461d249310a9e9ed1782e32e579a31cd/docs/plans/2026-04-16-team-x-phase-5-m33-copilot-service.md).

#### Added
- **`system-copilot` pseudo-employee** — second `is_system = 1` row per company alongside M31's `system-agent`. Hidden from `employees.list`, `orgchart.get`, hire dialog, delegation pickers, and meeting attendees by the same `level: 'system'` + `is_system = 1` filter sweep. Owns the Copilot Conversations thread for `copilot.ask`. NEW role card `role-packs/strategia-official/roles/system/system-copilot.md` (117 lines, level: system, `tools_allowed: [query_employees, query_tickets, query_projects, query_meetings, query_vault, query_events, query_copilot_insights]`, `tools_denied: [decompose_project, delegate_subtask, review_deliverable, shell, filesystem, network, send_message_to_colleague]`, `decision_authority: advisory`). NEW `packages/shared-types/src/roles.ts` exports `SYSTEM_AGENT_ROLE_ID` + `SYSTEM_COPILOT_ROLE_ID` + `SYSTEM_ROLE_IDS` tuple + `isSystemRoleId()` predicate. `ensureSystemCopilot(companyId)` bootstrap called inline after `ensureSystemAgent` from `seedIfEmpty`. `SeedResult` gains `systemCopilotId`
- **Migration 0011 — `copilot_insights` table** with CHECK-constrained `category` (`operational` / `cost` / `org` / `workflow` / `anomaly`) and `severity` (`info` / `warning` / `critical`), composite `idx_insights_company_active ON (company_id, dismissed_at, expires_at)`, FK `company_id REFERENCES companies(id) ON DELETE CASCADE`. Columns: `id`, `company_id`, `category`, `severity`, `title`, `detail`, `action_suggestion`, `action_intent`, `action_entities_json`, `dismissed_at`, `created_at`, `expires_at`
- **Migration 0012 — `runs.kind` column** (default `'work'`, no CHECK constraint — TS union enforces). Backfills every existing row to `'work'`. New copilot ticks land as `kind: 'copilot'`; M31 agentic rows are candidates for future backfill when the Telemetry tab grows a per-kind filter (M34+)
- **`CopilotInsightsRepo`** in `apps/desktop/src/main/db/repos/copilot-insights.ts` with 7 methods: `create`, `getById`, `listActive({ companyId, category?, severity?, includeDismissed?, limit? })`, `dismiss(id)`, `expireStale(now)`, `listStale(now)` (non-mutating sibling so per-row `copilot.expired` events can fire BEFORE physical delete), `upsertWithDedup(draft, ctx)`. Dedup contract is **category-scoped → numeric-drift guard → Jaccard bigram > 0.8** (cheap rejections first, locked threshold `JACCARD_MERGE_THRESHOLD = 0.8`). Two consecutive ticks with byte-identical input → one row; numeric variant ("3 blocked tickets" → "4 blocked tickets") → two rows; semantically-similar but lexically-different drafts → one row, existing preserved. `copilot.insight` event fires only on insert, never on merge
- **`CopilotEventWindow`** in `apps/desktop/src/main/services/copilot-event-window.ts` — in-memory per-company bounded deque (`MAX_EVENTS_PER_COMPANY = 100` private const, FIFO eviction on overflow). Subscribes to the event bus; warm-start hydration from `events.list({ companyId, limit: 100 })` on first `snapshot()` per company (`hydrated: Set<string>` re-hydration guard). `EXCLUDED_EVENT_TYPES = {'token.delta'}` filtered at push + hydration boundary. Defensive-copy on `snapshot()` so the analyzer's prompt-builder iteration cannot be mutated by live push+shift
- **`CopilotAnalyzerService`** in `apps/desktop/src/main/services/copilot-analyzer-service.ts` — periodic per-company scheduler (`start` / `stop` / `stopAll` / `tick` / `getLastAnalysisAt` / `restart`) with deterministic `buildAnalysisPrompt` (≤2000 event-summary chars), Zod `InsightDraftSchema` + one-shot nudge retry + `malformed_output` skip (M31 forward-scan pattern), pause-aware `providerRouter.complete` wrapper polling `orchestrator.isCompanyPaused(companyId)` on every provider call (actor: `system-copilot`), per-cycle expiry sweep (`listStale` → per-row `copilot.expired` → `expireStale`), `runs` row per tick with `kind: 'copilot'`, `AbortController`-driven stop with canceled-status coercion. Insights persisted via `upsertWithDedup`; `merged: true` flag suppresses duplicate `copilot.insight` emits
- **`CopilotEventTrigger`** in `apps/desktop/src/main/services/copilot-event-trigger.ts` — separate file from the window. 30-second-debounced (latest-reason-wins) per-company `triggerAnalysis` for four event types: `meeting.ended`, `ticket.closed`, `goal.progressChanged`, `agentic.failed { reason: 'budget_exhausted' }`. Debounce, not throttle — the timer resets on each new signal. `ticket.closed` and `goal.progressChanged` subscriptions are wired but no upstream emitter exists yet; zero-cost until they land
- **Four new bus event types** in `packages/shared-types/src/events.ts`: `copilot.analyzed` (per tick — `{ companyId, reason: 'periodic' \| 'manual' \| 'event' \| 'malformed_output', durationMs, insightsProposed, insightsPersisted, insightsMerged, insightsExpired }`), `copilot.insight` (per insert, NOT per merge — `{ companyId, insightId, category, severity, title }`), `copilot.dismissed` (per `copilot.dismiss` IPC call — `{ companyId, insightId, dismissedAt }`), `copilot.expired` (per expiry-sweep row — `{ companyId, insightId, category, severity, title, expiredAt }`). Plus three new shared-types unions: `CopilotCategory`, `CopilotSeverity`, `CopilotAnalyzedReason`
- **Four `copilot.*` IPC channels** in `apps/desktop/src/main/ipc/copilot-handlers.ts` (`buildCopilotHandlers` factory, mirrors `rag-handlers.ts` pattern): `copilot.insights` (newest-first, optional category/severity filters, limit clamped 1–100), `copilot.dismiss` (sets `dismissedAt = Date.now()`, emits `copilot.dismissed`), `copilot.ask` (free-form question, routes through `AgenticLoopService.start` with `employeeId = system-copilot`, returns `{ runId, threadId }` field-for-field identical to M31's `complex_request`), `copilot.configure` (test-only manual-tick gated on `isTestMode()`, returns `{ insightsGenerated }` synchronously). Typed end-to-end via `TeamXApi` + `IpcContract`. NEW `packages/shared-types/src/copilot.ts` with JSON-safe `CopilotInsight` wire row distinct from Drizzle `CopilotInsightRow`. `window.teamx.copilot` namespace on the preload bridge
- **`agentic-tools-copilot.ts`** in `apps/desktop/src/main/services/` — `query_copilot_insights` Tool factory (zod-strict schema, `{rows, truncated}` envelope, `MAX_COPILOT_ROWS = 50` cap, over-fetch-by-one truncation detection, JSON-safe `CopilotInsightProjection` distinct from Drizzle row, `includeDismissed` flag defaulting false) + `buildCopilotToolRegistry(employee, deps)` level-gated composer returning `[query_copilot_insights]` when `employee.roleId === SYSTEM_COPILOT_ROLE_ID`, `[]` otherwise. The level-gating is enforced at the composition root, NOT in the prompt
- **`CopilotService`** in `apps/desktop/src/main/services/copilot-service.ts` — front-door wrapping `AgenticLoopService.start`. Resolves system-copilot via `employeesRepo.findSystemByRoleId(companyId, SYSTEM_COPILOT_ROLE_ID)`, passes id through as explicit `employeeId`. Return shape `{ runId, threadId }` matches M31 `IpcExecuteResult.complex_request` field-for-field for M34 sidebar wire-contract stability
- **Three clamped copilot settings keys**: `copilot_enabled` (bool, default `true`), `copilot_interval_minutes` (1–60, default 5), `copilot_categories` (subset of `COPILOT_CATEGORIES`, default full set). Empty `categories` falls back to the full set (conservative default). Persisted via `settings.getCopilot` / `settings.setCopilot` IPC channels (clamps server-side regardless of UI). `setCopilot` triggers `analyzer.restart(companyId)` so the per-company timer picks up the new interval without app restart. NEW `COPILOT_CATEGORIES` runtime constant in `shared-types` as a sibling to the type-only `CopilotCategory` union
- **`CopilotSection`** UI component in `Settings → Runtime → Copilot` (Strategia-red Sparkles header, switch-style enabled toggle, number input 1–60 for interval, 5 category checkbox chips with empty→full optimistic fallback). Rendered after `PlannerSection` in `settings-view.tsx`. NEW `useCopilotSettings` + `useSetCopilot` React Query hooks
- **Test seam `apps/desktop/src/main/services/test-copilot-provider.ts`** (~217 LOC) — fourth member of the agentic-surface test-seam quartet (`test-classifier.ts` M30 + `test-agentic-provider.ts` M31 + `test-agentic-tools.ts` M32 + `test-copilot-provider.ts` M33). Three-tier resolver: `__ECHO_COPILOT__:<json>` sentinel (JSON.parse + JSON.stringify round-trip + echo verbatim) → normalized-substring match (closure-local `inlineFixtures` → runtime-mutable `runtimeFixtures` Map → frozen `CANNED_COPILOT_TABLE`, first-hit wins) → `FIXTURE_COPILOT_EMPTY` never-throw fallback. Defensive empty-prompt Error throw mirrors production-provider behaviour. `addCopilotFixture(key, value)` + `clearCopilotFixtures()` are the test-facing helpers. Composition root replaces T4 inline placeholder with `createTestCopilotComplete()` in test-mode `resolveComplete` branch; production untouched
- **`agentic-tools-copilot` extension to `test-agentic-tools.ts`** — three-tier seam extended with `__ECHO_COPILOT_QUERY__:<json>` sentinel + `CANNED_COPILOT_QUERY_TABLE` + `FIXTURE_COPILOT_EMPTY` fallback. `TestEmployeeContext` gains optional `roleId`; `createTestToolsForEmployee` swaps write-side for copilot tool set when `roleId === 'system-copilot'`
- **E2E spec `apps/desktop/e2e/copilot-service.spec.ts`** (422 LOC, single Playwright case: *"configure tick → insight surfaces → dismiss → ask routes through system-copilot"*). Boots `out/main/index.js` with `NODE_ENV=test`, throwaway `--user-data-dir`. Flow: `companies.list` → `tickets.create + close` (flow through `CopilotEventWindow`) → `copilot.configure` manual-tick → assert `insightsGenerated ≥ 1` → `copilot.insights` capture id → `copilot.dismiss` → assert `dismissedAt` + `events.list` contains `copilot.dismissed` (invariant #11 regression guard) → `copilot.ask` with `__ECHO_AGENT__:` sentinel → poll `command.getRunSnapshot` for terminal `answer` step + assert `tool_call(query_copilot_insights)` step → `chat.list(threadId) ≥ 2` messages → `chat.listThreads` asserts `isSystemAgent: true` on copilot thread → regression guards: destructive (red) gate + write-side (amber) gate both ABSENT. Spec runtime 1.7s. E2E suite 9 specs / 10 cases green in 27.4s
- **66 new unit tests** across the copilot surface: 15 `copilot-insights-repo.test.ts` (CRUD + dedup Jaccard threshold + numeric-drift guard + expireStale + listActive filter composition + includeDismissed flag), 4 `system-employees.test.ts` (ensureSystemCopilot fresh-create + idempotent + both-system-roles coexist + filter-sweep hides both), 8 `copilot-event-window.test.ts` (bounds + isolation + warm-start + defensive-copy + archive-clear), 14 `copilot-analyzer-service.test.ts` + `copilot-event-trigger.test.ts` (determinism + nudge retry + pause-aware + dedup merge flag + expiry sweep + cancel + debounce + coalesced-reset + non-signal filter), 8 `copilot-handlers.test.ts` (insights happy + invalid companyId + dismiss happy + unknown id + ask stub-happy + missing-text + configure happy + production-throw), 5 `agentic-tools-copilot.test.ts` (query_copilot_insights schema + filter composition + 50-row cap + truncation flag + level gate), 7 `settings-copilot.test.ts` + `settings-copilot-handlers.test.ts` (defaults + clamp + empty-fallback + unknown-filter + handler round-trip + analyzer.restart side effect), 5 `test-copilot-provider.test.ts` (sentinel echo + canned hit + fallback + empty-prompt rejection + provider/model stamping)
- New user guide `docs/user-guide/copilot-service.md` — what the Copilot is, what it watches, the five categories, severity treatment, periodic cadence + four event triggers, three settings, dedup discipline, expiry, audit trail, privacy posture, full example cycle, troubleshooting (11 entries)

#### Changed
- `AgenticLoopService.start()` now resolves `system-copilot` via the new `findSystemByRoleId` repo method when invoked through `CopilotService`. Cross-company isolation guard preserved; M31's default `system-agent` fallback unchanged
- `runs` table writes (M31 + M32) now carry an explicit `kind: 'agentic'` literal; copilot ticks land as `kind: 'copilot'`. The `kind` column defaults to `'work'` for legacy rows and orchestrator runs; future backfill candidates documented in Phase 5 §16 follow-ups
- `CopilotInsightsRepo.listActive` accepts an optional `includeDismissed` flag (defaults to active-only behaviour from T1) to support the `query_copilot_insights` tool surface — single read path, minimal repo growth
- `CommandService.execute` for `complex_request` continues to honor the M32 write-side amber gate. The new `copilot.ask` IPC bypasses the palette/`command.execute` path entirely; copilot is advisory by construction so neither the destructive (red) nor the write-side (amber) gate ever fires
- Phase 5 design doc (`docs/plans/2026-04-13-team-x-phase-5-intelligence-layer.md`) §9 Milestone Breakdown — M33 status flipped from `🚧 In progress — 2 of 11 tasks shipped` to `✅ Complete (2026-04-17)` with the full deliverable line. §10 IPC channel summary gains the four `copilot.*` channels + `settings.getCopilot` / `settings.setCopilot`. §10 bus events table extended with the four `copilot.*` events. §16 NEW (Follow-ups post-M33) — F3 (`CopilotEventWindow.clear` not wired to non-existent `companies.archive` IPC) + F4 (backup/restore needs post-restore system-copilot bootstrap)
- CLAUDE.md Status line, Phase 5 block, IPC table (copilot channels + copilot settings), bus events table (four new event rows), and Troubleshooting section all updated for M33 as-shipped — including the new `NODE_MODULE_VERSION` ABI-rebuild dance entry verified across M31 + M32 + M33 verification gates
- README.md Intelligence Layer section gains the Copilot Service blurb. Tests badge refresh: 1033 → 1099 unit tests, 8 → 9 E2E specs

#### Fixed
- Test-seam quartet documentation gap: `test-copilot-provider.ts` is the fourth member, structurally mirroring the M30/M31/M32 seams (sentinel → canned → fallback). Documented inline + in CLAUDE.md
- Spec-side biome-ignore + `(window as any).teamx` cast pattern continues across `copilot-service.spec.ts` — the E2E tsconfig doesn't see the renderer's `window.d.ts` augmentation, same workaround as `rag-flow.spec.ts` and `vault-backup.spec.ts`

---

### M32 — Task Planner (write-side) (2026-04-15)

> **Status:** Complete (T0–T10, all 11 tasks shipped, completed 2026-04-16). Baseline: 958 unit tests / 7 E2E → current: 1033 unit tests / 8 E2E (+75 unit, +1 E2E). Plan: [`docs/plans/2026-04-15-team-x-phase-5-m32-task-planner.md`](https://github.com/Git-Rocky-Stack/Team-X/blob/e7c99322461d249310a9e9ed1782e32e579a31cd/docs/plans/2026-04-15-team-x-phase-5-m32-task-planner.md).

#### Added
- **Three write-side agentic tools** in `apps/desktop/src/main/services/agentic-tools-write.ts`:
  - `decompose_project` — Officer / Senior Mgmt / Management / system-agent only. Takes a project brief, returns a JSON-safe subtask tree with `recommendedAssigneeId` per leaf derived from the workload-scoring function. Subject to `planner_max_tickets` and `planner_max_depth` clamps; truncates with `truncated: true` on overflow
  - `delegate_subtask` — Management / Supervisor / Lead / system-agent only. Creates a real ticket and assigns it; falls back through a candidate chain on assignment failure; escalates after `planner_escalation_threshold` failures via in-memory `EscalationTracker`
  - `review_deliverable` — Management / Supervisor / Lead / system-agent only. Marks a closed ticket approved or rejected with a freeform note; rejects push the ticket back to `in-progress`; three consecutive rejects escalate
- **Deterministic workload scoring** (`scoreEmployee` in `agentic-tools-write.ts`) — locked Phase 5 §7.4 weights (0.4 role-fit + 0.3 inverse-load + 0.2 availability + 0.1 past-performance), sum-to-1.0 asserted at boot, archived/fired/system employees score zero, role-fit via keyword heuristic over title + level (capabilities frontmatter deferred to M33/M34)
- `buildWriteSideTools(employee, deps)` — level-gated composer that returns `[]` for IC, `[decompose_project]` for Officer + Senior Mgmt, `[delegate_subtask, review_deliverable]` for Supervisor + Lead, all three for Management + system-agent
- **Level-based tool-registry injection** in `AgenticLoopService` — new `AgenticLoopEmployeeContext` + `AgenticLoopEmployeeLookup` types, `employeesRepo.getById` facade, `StartArgs` gains optional `employeeId` with default system-agent fallback, cross-company isolation guard, actor threaded through every identity touchpoint (members, runs row, message authors, bus events). Composition root composes `[...readSideTools, ...buildWriteSideTools(employee, ...)]` per run with `streamAgent`-wrapped `WriteSideCompleteFn`
- **Six new bus event types** in `packages/shared-types/src/events.ts` (canonical `EventType` union): `plan.proposed`, `plan.approved`, `task.delegated`, `task.escalated`, `review.requested`, `review.completed`. Six JSON-safe payload interfaces (`PlanProposedPayload`, `PlanApprovedPayload`, `TaskDelegatedPayload`, `TaskEscalatedPayload`, `ReviewRequestedPayload`, `ReviewCompletedPayload`)
- **Three new step kinds** in `AgentStepKind`: `ticket_created` (emerald, Ticket icon), `delegation_made` (sky, GitBranch icon), `review_pending` (color-coded by outcome — emerald/red/amber). `AgentStepPayload.data` extended with three new kind shapes
- **Write-side confirmation gate (Gate 2.5)** in `command-service.ts` — fires for `complex_request` intents matching `WRITE_SIDE_KEYWORDS` regex (`decompose` / `delegate` / `create tickets` / `assign owners` / `review`). Returns `{ kind: 'needs_confirmation', gateKind: 'write-side', summary }` and renders an **amber** confirmation card distinct from the M30 destructive **red** card. `skipConfirmation: true` opt-out for M33 Copilot pre-approved actions
- **Step-card variants** — `ticket_created`, `delegation_made`, `review_pending` cards with full data narrowing, detail text, and color polish. Narrow helpers extracted to `step-card-narrow.ts` for testability without renderer/jsdom deps
- **AuditView planner chips** — six new event types render with payload-aware row summaries (subtask count, assignee, outcome, escalation reason)
- **Four new clamped planner settings keys**: `planner_max_tickets` (1–50, default 10), `planner_max_depth` (1–4, default 2), `planner_approval_level` (enum, default `management`), `planner_escalation_threshold` (1–10, default 3). Seeded in `settings.seedDefaults()`; persisted via `settings.getPlanner` / `settings.setPlanner` IPC channels
- **PlannerSection** UI component in Settings → Runtime (GitBranch icon, three number inputs + one select, onBlur clamping, loading/error/saving states). Composition root wires `settingsRepo.getPlanner()` into `writeSideDeps.getPlanner` replacing static `PLANNER_DEFAULTS`
- **`command.getRunSnapshot` IPC channel** + handler + preload bridge — projection (`runId, threadId, steps[]`) for `useAgentStepStream` backfill on mount. Closes M31 follow-up F1
- **`useThreadList` bus invalidator** — subscribes to `agentic.completed` / `agentic.failed` and invalidates `['threads', companyId]` so Copilot Conversations populates live without manual refetch. Closes M31 follow-up F2
- **Test seam `apps/desktop/src/main/services/test-agentic-tools.ts`** (298 LOC) — three-tier resolver mirroring `test-classifier.ts` and `test-agentic-provider.ts`: `__ECHO_WRITE_SENTINEL__:[…]` → canned per-tool table → fallback. Schema-identical `decompose_project` / `delegate_subtask` / `review_deliverable` factories with `createTestToolsForEmployee` level-gated composer + standalone `createTestWriteSideTools` factory. Lockstep invariant with production `buildWriteSideTools` gates
- **Default fixtures** in `test-agentic-tools.ts` — `FIXTURE_DECOMPOSED_PLAN` (1 subtask, plan-test-1, assignee emp-test-swe) and `FIXTURE_DELEGATION` (tkt-test-1, Mateo Reyes) so `task-planner.spec.ts` resolves with zero new canned entries
- **E2E spec `apps/desktop/e2e/task-planner.spec.ts`** (285 LOC) — full write-side round-trip: canned classifier returns `complex_request` for "decompose the frontend redesign into tickets" → amber write-side gate fires → Confirm dispatches → canned provider scripts plan → `decompose_project` → `delegate_subtask` → grounded answer. Asserts (1) palette intent chip "Route to Agent", (2) amber gate visible, (3) destructive gate ABSENT, (4) `data-step-kind='answer'` card with canned text, (5) palette step count ≥ 1 (observed = 7 — proves M32 T0 F1 backfill working end-to-end), (6) Open Thread closes palette + opens Copilot drawer with read-only banner + canned answer, (7) Dashboard → Commands shows audit row. 9/9 E2E green in 26.4s
- **75 new unit tests** across the planner surface: 25 `agentic-tools-write.test.ts` (score determinism, weights-sum-1.0, system/archived/fired score zero, role-fit heuristic, decompose clamps + level gates, delegate happy path + fallback chain + escalation, review unfinished-reject + happy-path + escalation, composer level-gating, bus-throws non-fatal), 11 `agentic-loop-service.test.ts` + `test-agentic-tools.test.ts` (default-actor capture, explicit employeeId, unknown-id throw, cross-company guard, level-gated composers), 3 `events-m32.test.ts` (canonical EventType union check, AgentStepKind, payload discriminators), 8 `command-service.test.ts` write-side gate (heuristic + needs_confirmation + confirmed-true passthrough + skipConfirmation bypass + no-keyword passthrough), 11 `step-card-narrow.test.ts` (4 ticket_created + 3 delegation_made + 4 review_pending), 11 `settings-planner.test.ts` (3 getPlanner + 4 setPlanner clamping + 1 non-finite reject + 1 fractional rounding + 2 seedDefaults), 6 `command-service.test.ts` getRunSnapshot
- New user guide `docs/user-guide/task-planner.md` — what the planner is, when it triggers, the three write-side tools, workload scoring formula, four planner settings, amber vs red confirmation gates, privacy posture, full example run, troubleshooting

#### Changed
- `CommandService.execute` for `complex_request` intent now passes through Gate 2.5 (write-side confirmation) before dispatching to `AgenticLoopService.start()`. Bypassable via `skipConfirmation: true` for M33 Copilot pre-approved actions
- `AgenticLoopService.start()` accepts an optional `employeeId` argument (defaults to system-agent if omitted) and resolves the actor before instantiating the loop. Validates cross-company isolation; throws on unknown id
- `RunState.systemAgentId` field name preserved for M31 wire-contract stability — actor identity now flows via the new `actorEmployee` channel, not by renaming the existing field
- `agentic-tools-write.ts` tool bodies use `satisfies EventType` (canonical narrowing) instead of T2's transitional `satisfies WriteSideEventType` literal
- Phase 5 design doc (`docs/plans/2026-04-13-team-x-phase-5-intelligence-layer.md`) §9 Milestone Breakdown — M32 status flipped from `📋 Next` to `🚧 In progress — 9 of 11 tasks shipped`. §13 Decisions log gains D11 (write-side keyword heuristic, locked) and D12 (escalation tracker is in-memory per-process). §14 Follow-ups marks F1 + F2 closed with commit refs `f515ea7` (T0) + `62a0504` (T1)
- CLAUDE.md Status line, Phase 5 block, IPC table (planner settings + getRunSnapshot), bus events table (six new event rows), and Troubleshooting section all updated for M32 as-shipped
- README.md Intelligence Layer section gains the Task Planner blurb. Tests badge refresh: 958 → 1033 unit tests, 8 → 9 E2E specs

#### Fixed
- M31 follow-up F1 — `useAgentStepStream` now backfills via `command.getRunSnapshot` on mount before attaching the bus listener, with `(runId, stepIndex)` dedup against late-arriving bus events. The palette step log shows every step even when the canned provider completes faster than the bus subscription attaches (commit `f515ea7`)
- M31 follow-up F2 — `useThreadList` invalidates `['threads', companyId]` on `agentic.completed` and `agentic.failed` so Copilot Conversations populates live without manual refetch (commit `62a0504`)

---

### M31 — Agentic Loop (read-side) (2026-04-15)

> **Status:** 9 of 11 tasks shipped (T0–T8). T9 (this docs commit) done. T10 (verification + milestone marker) pending. Baseline: 819 unit tests / 7 E2E → current: 958 unit tests / 8 E2E (+139 unit, +1 E2E). Plan: [`docs/plans/2026-04-14-team-x-phase-5-m31-agentic-loop.md`](https://github.com/Git-Rocky-Stack/Team-X/blob/e7c99322461d249310a9e9ed1782e32e579a31cd/docs/plans/2026-04-14-team-x-phase-5-m31-agentic-loop.md).

#### Added
- **System-agent pseudo-employee** — new `is_system` column on `employees` (migration 0010, partial index `idx_employees_system_by_company`), `role-packs/strategia-official/roles/system/system-agent.md` role card, `ensureSystemAgent(companyId)` bootstrap called from `seedIfEmpty`. Exactly one per company; filtered out of `employees.list`, `orgchart.get`, hire dialog, delegation pickers. Backing for every `complex_request` thread
- `@team-x/intelligence/src/loop/` — pure ReAct scheduler: `types.ts` (`LoopStep`, `LoopRun`, `Tool`, `LoopDeps`), `tool-registry.ts` (zod-validated schemas, per-tool timeout, error wrapping), `loop.ts` (`createAgenticLoop` factory, forward-scan brace-balanced JSON parser with one-shot nudge recovery, step/token/wall-clock budget enforcement), `prompt.ts` (canonical ReAct system prompt builder). Zero Electron/DB/fs coupling — all deps injected
- **Six read-only agentic tools** in `apps/desktop/src/main/services/agentic-tools.ts` wrapping existing repos with JSON-safe `{rows, truncated}` projections: `query_employees`, `query_tickets`, `query_projects`, `query_meetings`, `query_vault`, `query_events`. Capped at 50 rows per call with defensive `isSystem = 0` filter on employees and a 200-char payload summarizer with ellipsis
- `AgenticLoopService` (`apps/desktop/src/main/services/agentic-loop-service.ts`) — main-process orchestrator front-door with `start / stop / getRun / waitForRun`. `start()` resolves system-agent, creates a per-query DM thread, instantiates the loop with resolved `providerRouter.complete` + agentic tools, subscribes `onStep` to write step events to the bus and persist transcript rows, emits `agentic.completed` or `agentic.failed`, writes a `runs` row with kind `'agentic'`. `stop(runId)` aborts via per-run `AbortController` with canceled-status coercion across all abort layers
- **Pause-aware `providerRouter.complete` wrapper** polling `orchestrator.isCompanyPaused(companyId)` on every provider call (default 250ms, test 2ms). Loop queues cleanly during meetings and resumes when the orchestrator unpauses — no independent dispatch, honors invariant #2
- `test-agentic-provider.ts` — `NODE_ENV=test` seam mirroring M30 T8's `test-classifier.ts` pattern. Three-tier lookup: `__ECHO_AGENT__:[…]` sentinel → canned per-prompt table → fallback. Per-prompt call-count tracking for multi-step scripted runs
- `test-agentic-tools.ts` — canned `{rows, truncated}` responses keyed by `(toolName, argsHash)`, with `__ECHO_TOOL__:[…]` sentinel and fallback
- **CommandService → AgenticLoopService wiring** — `CommandHandlers.agenticLoopStart(req): Promise<{ runId, threadId }>` (mirrors `employeesFire` / `employeesPromote` shape); stub at `command-service.ts:770-775` replaced with real dispatch; `ExecuteResult` gains `runId` / `threadId` fields for the palette to deep-link into the persisted thread. Composition root `main/index.ts` wires the service + test-mode swaps
- **Copilot Conversations thread UX** — new section in the chat sidenav above regular DMs: Sparkles icon, robot badge, read-only compose box (the agentic loop can't be replied to; it's a transcript, not a conversation). Persisted step transcript renders inline in the chat drawer with step-card variants (`plan` / `tool_call` / `tool_result` / `answer` / `error`). `use-agent-step-stream.ts` hook + `system-agent-badge.tsx` + `thread-list.tsx` + `chat-drawer.tsx` fourth read-only branch
- **Palette step-log mode** — on `complex_request` success the palette transitions from classification view to a streaming step-log panel. Six UI states (idle / streaming / complete / canceled / error / stopped). `data-step-kind` attributes (`plan` / `tool_call` / `tool_result` / `answer` / `error`) as the stable E2E selector surface — assert against these, not against rendered text. Per-step provider + token footer. Cancel button fires `command.stop`, "Open Thread" button deep-links into the persisted Copilot Conversations thread after the run terminates
- `command.stop` IPC channel + handler + preload bridge method. Fires the per-run `AbortController`; next loop step emits `{ kind: 'error', reason: 'canceled' }` and the run terminates with status `canceled`
- **Agentic Loop settings subsection** in Settings → Runtime (below Concurrency). Three clamped numeric inputs: `agentic_max_steps` (1–32, default 8), `agentic_max_tokens` (500–50000, default 8000), `agentic_timeout_ms` (10000–600000, default 120000). Seeded in `settings.seedDefaults()`; persisted via `settings.getAgentic` / `settings.setAgentic` IPC channels
- `agent.step`, `agentic.completed`, `agentic.failed` bus event types + payload interfaces in `packages/shared-types/src/events.ts`. Append-only on the `events` table — consumed by the renderer via the event bus, surfaces in the audit log, drives palette step cards
- **E2E spec `apps/desktop/e2e/agentic-loop.spec.ts`** — full round-trip via classifier/provider/tools seams. Canned classifier returns `complex_request`; canned provider streams plan → `query_employees` tool call → tool result → grounded answer; spec asserts palette step log via `data-step-kind`, persisted thread in Copilot Conversations, `agentic.completed` bus event, audit row. 8/8 E2E green under `pnpm -F @team-x/desktop test:e2e:run`
- New user guide `docs/user-guide/agentic-loop.md` — what the loop is and when it triggers, the 5 step kinds, the 6 read-only tools, step log mode UI, system-agent thread persistence, budget cap settings, stopping a run, troubleshooting, privacy posture

#### Changed
- `CommandService.execute` for `complex_request` intent now dispatches to `AgenticLoopService.start()` and returns `{ runId, threadId }` instead of the M30 T4 stub `{ summary: 'Escalated to agentic loop (M31).' }`
- `telemetry.runs` now includes rows with `kind: 'agentic'` — the Telemetry dashboard's Employees and Cost subviews surface system-agent usage separately (by design — the system-agent is not hidden in telemetry, only in the org chart)
- Architectural invariant #2 re-examined and preserved: the loop's pause-aware wrapper is additive to, not replacing, the orchestrator's scheduling contract. `AgenticLoopService` never creates a slot or dispatches work around the orchestrator — every provider call flows through `providerRouter`, which flows through the orchestrator's slot semaphore
- Phase 5 design doc (`docs/plans/2026-04-13-team-x-phase-5-intelligence-layer.md`) §9 resequenced to reflect as-shipped order: M30 now covers NLU engine + command palette UI (combined, 146 tests), M31 is the agentic loop (originally planned as a bullet inside M31/Command Palette UI, now its own milestone), M34 deps pointer shifted from M31 → M30. §10 gains `command.stop` + `settings.getAgentic/setAgentic` + agentic bus events; §11 gains three `agentic_*` settings keys; §13 gains decisions D8 (read-side only in M31), D9 (system-agent seat), D10 (built-in main-process tools, not MCP); new §14 Follow-ups documents F1 (step-stream backfill) and F2 (thread-list bus invalidator)
- CLAUDE.md Status line, Phase 5 block, Phase plan list, IPC table, bus events table, and Troubleshooting section all updated for M31 as-shipped

#### Fixed
- `complex_request` from M30 T4 now actually does something. The stub `{ summary: 'Escalated to agentic loop (M31).' }` response that made the 15th intent a no-op is gone — a typed `complex_request` now produces a grounded multi-paragraph answer in a persisted thread

---

### M30 — NLU Engine + Command Palette (2026-04-13)

#### Added
- Natural-language command palette (`Cmd+K` / `Ctrl+K`) exposing 15 intents through an LLM-backed classifier with a destructive-action confirmation gate
- `@team-x/intelligence/nlu` — `intent-classifier` (LLM JSON output with one-shot retry + `complex_request` fallback), `entity-resolver` (fuzzy name match + FTS5 for tickets/vault, candidate disambiguation), `slot-filler` (per-intent required-slot table, destructive-intent confirmation summary)
- 60-example labeled intent fixture (`packages/intelligence/src/nlu/fixtures/intent-examples.test.ts`) with deterministic mock-LLM driver achieving ≥90% classification accuracy
- Test-mode classifier seam (`createTestModeClassifier`) — canned input → intent table for E2E spec without LLM round-trips
- `CommandService` (`apps/desktop/src/main/services/command-service.ts`) — owns the intent → IPC handler dispatch table for all 15 intents, enforces destructive `confirmed: true` invariant, emits `command.executed` events on success
- `command.parse`, `command.execute`, `command.history`, `command.suggest` IPC channels with typed `TeamXApi` bindings and preload bridge methods
- Command palette UI — Radix `Dialog` (560px wide), debounced 200ms classification, intent + entity chips, color-coded confidence bar, candidate disambiguation rows, destructive-confirm step, undo toast on non-destructive success, `ArrowUp` history picker from empty input, `/show <view>` slash-command bypass
- Command history persisted to `settings.command.history` (FIFO, last 20) plus a "Recent Commands" section on the Dashboard subview
- `command_history` storage table semantics via the existing settings key-value store; `command.executed` event type added to `packages/shared-types/src/events.ts`
- New user guide `docs/user-guide/command-palette.md` covering all 15 intents with examples, destructive-action gate, history, slash commands, troubleshooting, and privacy posture
- E2E spec `apps/desktop/e2e/command-palette.spec.ts` exercising parse → confirm → execute → history with the canned classifier and a real `employees.fire` round-trip

#### Changed
- Audit log (`AuditView`) now renders `command.executed` events with human-readable intent + entities summary labels alongside existing event types
- Top-bar architectural badge tracks Phase 5 progress; `CLAUDE.md` baseline test count updated 673 → 819 unit tests, E2E spec count 5 → 7
- New architectural invariant #11 — *"IPC channels that mutate state must emit a bus event"* — added to `CLAUDE.md` to prevent the React Query staleness class of bug surfaced by `vault-backup.spec.ts`

#### Fixed
- `vault.file_created` / `vault.file_deleted` events now emit on DB commit from the vault service (M30 T0) — closes the renderer-cache staleness regression that broke `vault-backup.spec.ts` and lays groundwork for M32 RAG-on-vault. See `docs/plans/2026-04-13-vault-backup-regression-findings.md` §7 for the full root-cause analysis

---

### M29 — RAG Integration into Agent Turns (2026-04-13)

> **Status:** Complete. Baseline: 641 unit tests → current: 668 unit tests (+27 unit). Layered RAG retrieval into agent turns on top of the M28 foundation. Entry backfilled 2026-04-20 per M35 T7 follow-up; no code or test changes from the original 2026-04-13 shipping state.

#### Added
- **`resolveSystemPrompt`** composes retrieved context with the role.md system prompt. Retrieval runs against the M28 `embeddings` table through the `@team-x/intelligence` retriever; hits above the similarity threshold are spliced in as a sliding attribution block at the top of the system prompt, leaving role identity untouched
- **On-write event-bus re-indexing** — `RagIndexer` subscribes to message writes and vault file writes, chunks the new payload, embeds it via the M28 pipeline, and persists to the `embeddings` table. Zero polling; zero scheduled work; indexing tracks writes 1:1
- **SHA256 content-hash dedup** — chunks carry a hash so re-indexing an unchanged source is a no-op. Mutated sources drop the old rows and write the new set in one transaction
- **Sliding attribution block** — retrieved context lives in a single transparent `<context>...</context>` block above the role prompt. Role.md authors write stable identity without knowing retrieval exists
- **RAG subsection in Settings → Runtime** — toggle plus the three M28 clamped numeric inputs (`rag_chunk_size`, `rag_chunk_overlap`, `rag_similarity_threshold`), with per-field help text and clamp enforcement
- **27 new unit tests** across `resolveSystemPrompt`, the indexer's on-write subscriptions, dedup guards, and the attribution-block composition — lifts the unit baseline 641 → 668

#### Changed
- `orchestrator.runAgent` now calls `resolveSystemPrompt` before every agent turn. Zero-cost passthrough when RAG is disabled at the settings layer or when the query yields zero above-threshold hits
- Phase 5 design doc (`docs/plans/2026-04-13-team-x-phase-5-intelligence-layer.md`) §9 Milestone Breakdown — M29 status flipped `📋 Planned` → `✅ Complete`

---

### M28 — Intelligence Package + RAG Foundation (2026-04-13)

> **Status:** Complete. Baseline: 612 unit tests / 4 E2E (v1.0.0) → current: 641 unit tests / 4 E2E (+29 unit). Landed the `@team-x/intelligence` workspace package, the sqlite-vec vector store, and the embedding + retrieval primitives every later Phase 5 milestone (M29 / M30 / M31 / M33) builds on. Entry backfilled 2026-04-20 per M35 T7 follow-up; no code or test changes from the original 2026-04-13 shipping state.

#### Added
- **`packages/intelligence`** — new workspace package scaffold with `tsconfig.json` project reference wiring into the workspace build graph. Initial surface area is `@team-x/intelligence/rag`; M30 later adds `@team-x/intelligence/nlu` and M31 adds `@team-x/intelligence/loop` to the same package
- **Migration 0008 — sqlite-vec `embeddings` table** with composite index on company + source. Best-effort sqlite-vec extension load with a LIKE-distance fallback so sql-js unit tests continue to run without the native extension
- **Token-aware chunker** (`packages/intelligence/src/rag/chunker.ts`) — splits input into overlapping chunks with configurable chunk size and overlap. Prefers sentence boundaries over mid-sentence splits
- **Embedding pipeline** — `buildEmbedAdapter(providerRouter, settings)` returns an embedder that routes through the existing provider-router + privacy-tier filter from M18 + M19. Deterministic `createFakeEmbedAdapter` for tests — returns a reproducible pseudo-random vector derived from `sha256(text)` so test assertions can pin exact cosine values
- **Retriever** (`packages/intelligence/src/rag/retriever.ts`) — cosine-similarity query over the `embeddings` table with threshold and top-K gating. Below-threshold hits are discarded entirely, not returned with a flag — downstream consumers treat "no hits" and "no relevant hits" identically
- **Three clamped RAG settings keys** seeded in `settings.seedDefaults`: `rag_chunk_size`, `rag_chunk_overlap`, `rag_similarity_threshold`. Persisted via the existing key-value settings store; read through a new `settingsRepo.getRag()` helper mirroring the M19 runtime / privacy / concurrency shape
- **29 new unit tests** across the chunker (token-count determinism, overlap math, sentence-boundary preference, empty-input guard), embedding pipeline (batch happy path, provider-router integration, privacy-tier honoring, fake adapter determinism), and retriever (threshold gate, K cap, cosine math correctness, zero-hits empty return, sqlite-vec + LIKE-fallback parity) — lifts the unit baseline 612 → 641

#### Changed
- Settings key-value store gains `getRag()` / `setRag()` helpers alongside the existing M19 shape — M29's RagSection UI is a direct port of the existing RuntimeSection pattern
- Phase 5 design doc (`docs/plans/2026-04-13-team-x-phase-5-intelligence-layer.md`) §9 Milestone Breakdown — M28 status flipped `📋 Planned` → `✅ Complete`

---

## [1.0.0] — 2026-04-13

### M27 — Final Hardening + v1.0.0 (2026-04-13)

#### Added
- Playwright E2E `vault-backup.spec.ts` — vault upload, SHA256 integrity verification, backup create, backup list verification
- Ed25519 role-pack signature verification (`pack-signature.ts`) — keypair generation, archive signing, signature verification with 10 unit tests
- Security audit report (`docs/audits/2026-04-13-m27-security-audit.md`) — dependency audit, IPC input validation sweep, context isolation check, secrets handling review (all PASS)
- Phase 4 badge in top bar (replacing Phase 3)
- Version bump from 0.0.1 to 1.0.0 across all 6 packages
- 612 unit tests + 4 E2E specs passing

### M26 — Documentation + Landing Site (2026-04-13)

#### Added
- `README.md` — hero section, feature grid, architecture overview, tech stack table, quickstart, testing guide, privacy section
- `CONTRIBUTING.md` — development setup, coding standards, PR guidelines, role-pack contribution guide, IPC channel conventions
- `CHANGELOG.md` — all 27 milestones documented in Keep a Changelog format
- 7 user guide docs (`docs/user-guide/`) — getting started, hiring employees, managing projects, using the vault, configuring providers, backup and restore, keyboard shortcuts
- Static landing site (`docs/site/index.html`) — Tailwind CDN, dark theme, responsive layout, 9-feature grid, architecture diagram, tech stack badges, 3-step quickstart

### Documentation Suite Release (2026-05-03)

#### Added — Comprehensive Documentation (15,000+ lines, 50+ files)

**Getting Started & Onboarding**
- `docs/user-guide/getting-started/quick-start.md` — 15-minute setup walkthrough for new users, covering installation, workspace creation, first employee hire, first ticket creation, and first agent run
- `docs/user-guide/comprehensive-user-guide.md` — 500+ section master guide integrating all product documentation
- Video tutorial scripts (`docs/user-guide/video-scripts/README.md`) — Quick Start Walkthrough, Command Palette Deep-Dive, Multi-Workspace Operations scripts

**Reference Documentation**
- `docs/user-guide/faq.md` — 100+ frequently asked questions covering billing, security, employees, tickets, providers, workspaces, and troubleshooting
- `docs/user-guide/troubleshooting.md` — Solutions to common issues organized by category with advanced diagnostics section
- `docs/user-guide/glossary.md` — 200+ term glossary with definitions covering all Team-X terminology
- `docs/user-guide/keyboard-shortcuts.md` — Comprehensive power user navigation guide with platform-specific notes
- `docs/user-guide/cli-reference.md` — Command Palette and CLI tool reference with automation examples in Bash, Python, PowerShell

**Templates & Playbooks**
- `docs/user-guide/templates/handoff-document.md` — Operator transition template for shift handoffs
- `docs/user-guide/templates/meeting-agenda.md` — Structured meeting formats (Daily Standup, Sprint Planning, Retrospective, etc.)
- `docs/user-guide/templates/ticket-templates.md` — 10 common ticket types with pre-configured templates
- `docs/user-guide/templates/routine-templates.md` — 10 pre-configured automation routines
- `docs/user-guide/templates/README.md` — Templates overview and usage guide

**Developer Documentation**
- `docs/developer-guide/api-reference.md` — MCP server development, custom employee role definitions, REST API, webhooks, plugin system
- `docs/developer-guide/integration-guide.md` — GitHub/GitLab, Slack/Discord, Jira, Notion, and custom webhook integrations

**Advanced User Documentation**
- `docs/user-guide/migration-guide.md` — Switching from other AI workforce tools, migrating from Jira/Asana/Trello/Upwork
- `docs/user-guide/accessibility-guide.md` — WCAG 2.1 Level AA compliance, screen reader support, keyboard navigation

**AI Discovery & Indexing**
- `docs/llms.txt` — AI-optimized documentation index for LLM consumption with quick links and key concepts
- `docs/long-llms.txt` — Extended AI reference with comprehensive details for LLM systems

**Scenario Documentation**
- `docs/user-guide/scenarios/01-product-development-lifecycle.md` — Complete product development workflow
- `docs/user-guide/scenarios/02-cost-optimization-playbook.md` — Budget management and cost control
- `docs/user-guide/scenarios/03-failure-recovery-workflows.md` — Copilot-guided failure recovery
- `docs/user-guide/scenarios/04-cross-functional-collaboration.md` — Team coordination patterns
- `docs/user-guide/scenarios/05-autonomous-routine-governance.md` — Routine automation and oversight
- `docs/user-guide/scenarios/06-multi-workspace-operations.md` — Multi-client agency workflows
- `docs/user-guide/scenarios/07-shift-handoff-playbook.md` — Operator transition procedures

#### Documentation Statistics
- **Total Files Created:** 50+
- **Total Lines:** 15,000+
- **Categories:** 9 (Getting Started, Reference, Templates, Developer, Advanced, Scenarios, Video Scripts, AI Discovery, Migration)
- **Topics Covered:** 200+ glossary terms, 100+ FAQ items, 57 employee roles, 7 real-world scenarios, 20+ templates

#### Changed
- Documentation now organized under `docs/user-guide/` with clear categorization
- The long-form guides carry a table of contents, cross-references, and code
  examples. (Corrected 2026-08-23: this line originally read "All docs include
  table of contents, cross-references, and code examples". 13 of the 42 files
  under `docs/user-guide/` carry an explicit table-of-contents heading, so
  "all" was never true.)
- AI discovery files (`llms.txt`, `long-llms.txt`) enable LLM systems to understand Team-X architecture and features

---

## Phase 4 — Ship-Readiness

### M25 — Cross-Platform Installers (2026-04-13)

#### Added
- electron-builder configuration for Windows (NSIS), macOS (DMG), and Linux (AppImage + .deb)
- Placeholder app icons with `scripts/generate-icons.mjs` (256px + 512px PNG)
- macOS entitlements plist for keychain access
- `pnpm dist`, `dist:win`, `dist:mac`, `dist:linux`, `dist:publish` scripts
- `UpdaterService` — user-triggered update checks from GitHub Releases (zero phone-home)
- `updater.check` and `updater.install` IPC channels
- `UpdaterSection` in Settings with version info, release notes, download progress, and install button
- GitHub Actions release workflow (`release.yml`) — matrix build on `v*` tags with SHA256 checksums and draft releases
- 12 new tests (7 updater service + 5 handler tests)

### M24 — Audit Log UI (2026-04-13)

#### Added
- `AuditRepo` — read-only queries on the append-only events table with filters and aggregation
- `audit.list`, `audit.stats`, `audit.export` IPC channels
- `AuditView` — summary cards, event type filter chips, actor search, date range picker, expandable rows with payload JSON viewer, pagination
- CSV and JSON export of filtered audit events
- Audit tab enabled in the top bar navigation
- 16 new tests

### M23 — Backup/Restore (2026-04-13)

#### Added
- `BackupService` — WAL checkpoint + SQLite + vault directory archive with manifest.json
- Restore with manifest validation, orchestrator stop/restart, and data verification
- `backup.create`, `backup.restore`, `backup.list` IPC channels
- `BackupSection` in Settings with create, restore, and history UI
- 5 new tests

### M22 — Ticket Attachments (2026-04-13)

#### Added
- `ticket_attachments` linking table (migration `0007_ticket_attachments.sql`)
- `TicketAttachmentsRepo` with attach, detach, and list operations
- `tickets.attachFile`, `tickets.detachFile`, `tickets.listAttachments` IPC channels
- Attachment section in ticket detail panel with vault file picker
- 8 new tests

### M21 — File Vault (2026-04-13)

#### Added
- `file_vault` table with FTS5 full-text search (migration `0006_file_vault.sql`)
- Best-effort FTS5 initialization via `fts5-init.ts` (LIKE fallback for sql-js tests)
- `VaultRepo` and `VaultService` — SHA256 integrity, text extraction for markdown/txt/code
- `vault.upload`, `vault.download`, `vault.list`, `vault.search`, `vault.delete`, `vault.verify`, `vault.stats` IPC channels
- `VaultView` with file browser, search bar, detail panel, and Files tab
- 31 new tests

---

## Phase 3 — The Live Cockpit

### M20 — Demo + Hardening (2026-04-12)

#### Added
- Playwright E2E `meeting-flow.spec.ts` — call meeting, interject, end, verify minutes
- Updated smoke + ticket-flow E2E specs for Phase 3 badge
- 590 unit tests + 3 E2E specs passing

### M19 — Runtime Modes + Privacy (2026-04-12)

#### Added
- `SettingsRepo` — key-value store with `seedDefaults` for runtime configuration
- Hardware profiler — CPU, RAM, GPU detection (session-cached)
- Strategy picker — Auto/Hybrid/Always-On/Lean based on hardware and available providers
- Privacy tier types and constants (`PRIVACY_TIER_RANK`, `DEFAULT_CONCURRENCY_CAPS`, `STRATEGY_SLOTS`)
- `settings.getRuntime`, `settings.setRuntime`, `settings.getPrivacy`, `settings.setPrivacy`, `settings.getConcurrency`, `settings.setConcurrency` IPC channels
- `RuntimeSection`, `PrivacySection`, `ConcurrencySection` in Settings UI
- 530 unit tests passing

### M18 — Additional Providers (2026-04-12)

#### Added
- 7 new provider adapters: OpenAI, Google, Groq, OpenRouter, Together, Fireworks, OpenAI-compatible
- Provider factory extended with per-adapter `buildStream` and default models
- `ProvidersService` with add/update/remove and 6 disabled seed rows
- Environment key bootstrap for 7 new API keys
- `providers.list`, `providers.add`, `providers.update`, `providers.remove`, `providers.testConnection` IPC channels
- `ProvidersSection`, `ProviderCard`, `AddProviderDialog` in Settings UI
- 501 unit tests passing

### M17 — Telemetry Dashboard (2026-04-12)

#### Added
- 4 aggregate query methods on runs repo (companyStats, dailyUsage, employeeStats, costBreakdown)
- `telemetry.companyStats`, `telemetry.dailyUsage`, `telemetry.employeeStats`, `telemetry.costBreakdown` IPC channels
- Recharts integration for data visualization
- `TelemetryView` with Company, Employees, and Cost subviews
- Telemetry tab enabled
- 456 unit tests passing

### M16 — Meeting Primitive (2026-04-12)

#### Added
- `meetings` table and `companies.status` column (migration `0005_meetings.sql`)
- `MeetingsRepo` with CRUD and lifecycle management
- Per-company orchestrator pause/drain (`pauseCompany`/`resumeCompany`/`isCompanyPaused`)
- `MeetingService` — call, next turn, interject, end with minutes generation and action item extraction
- `meetings.call`, `meetings.end`, `meetings.interject`, `meetings.list`, `meetings.get` IPC channels
- `MeetingsView` with list panel, detail panel, call dialog, and composer
- Meetings tab enabled
- 441 unit tests passing

### M15 — Goals + Projects (2026-04-12)

#### Added
- `goals`, `projects`, `project_tickets` tables (migration `0004_goals_projects.sql`)
- `GoalsRepo` and `ProjectsRepo` with CRUD and progress calculation
- 12 new IPC channels (5 goals.*, 7 projects.*)
- Projects kanban board with 4-column drag-drop, project cards, detail panel, and create dialog
- Goals subtab with progress bars, goal rows, detail panel, and create dialog
- Projects tab enabled
- 412 unit tests passing

### M14 — Dashboard Subviews (2026-04-12)

#### Added
- 4 dashboard subviews: Timeline, Stream, Floor, Org embed
- Subtab navigation in Dashboard
- Top bar expanded to all 8 tabs
- `events.list` IPC channel with cursor-based pagination
- 384 unit tests passing

---

## Phase 2 — The Org

### M13 — Demo + Hardening (2026-04-11)

#### Added
- Playwright E2E `ticket-flow.spec.ts` — create, assign, agent reply round-trip
- Production build fix (`inlineDynamicImports` for ESM collision)
- 379 unit tests + 2 E2E specs passing

### M12 — Tickets + Kanban (2026-04-11)

#### Added
- `tickets` table (migration `0003_tickets.sql`) with 8 IPC channels
- 4-column kanban board (Open, In Progress, Blocked, Done) with drag-to-move
- Ticket detail panel with discussion thread
- `CreateTicketDialog` with priority and assignee selection
- Assigning a ticket triggers an orchestrator agent run

### M11 — Employee-to-Employee Messaging (2026-04-11)

#### Added
- Built-in tools: `send_message_to_colleague`, `list_colleagues`
- Orchestrator `enqueueAgentReply` with role-relative history mapping
- `is_agent_initiated` column for distinguishing bot-initiated threads
- `ThreadList` UI with amber bot icons and read-only agent thread viewing

### M10 — MCP Host + Tool Calling (2026-04-11)

#### Added
- `McpHost` singleton with stdio/SSE connection pool
- `tools_allowed`/`tools_denied` enforcement at host level
- `mcp_servers` and `tool_calls` tables
- Streaming tool-call support via `fullStream`
- 5 `mcp.*` IPC channels
- Default MCP seeds (Context7, Supabase)

### M9 — Org Chart + Hire/Fire/Promote (2026-04-11)

#### Added
- `org_edges` table with cycle detection
- `employees.fire`, `employees.promote`, `employees.setManager`, `orgchart.get` IPC channels
- Indented-list org tree UI with color-coded levels
- Drag-to-rearrange and "Reports to" manager selection in hire flow

### M8 — Role Pack System + 55 Roles (2026-04-11)

#### Added
- Role-loader with `listRoles()`, `listByLevel()`, `reload()`
- 55 F10-quality roles across 6 levels: Officer (5), Senior Management (7), Management (8), Supervisor (5), Lead (5), IC (25)
- Searchable hire dialog with level filter chips

### M7 — Multi-Company + Workspace (2026-04-11)

#### Added
- Company CRUD with soft-delete (archived_at)
- `WorkspaceSwitcher` and `CreateCompanyDialog`
- `CompanySettings` panel
- `mcp_configs_json`, `provider_prefs_json`, `max_concurrent_agents` columns on companies table

---

## Phase 1 — Skeleton

### M6 — Demo + Hardening (2026-04-07)

#### Added
- Playwright E2E `smoke.spec.ts` — full chat round-trip with test-mode provider
- CI e2e job (Ubuntu + xvfb)
- DevTools + will-quit shutdown fixes

### M5 — Renderer (2026-04-07)

#### Added
- Tailwind CSS + shadcn/ui dark theme
- Zustand + React Query state management
- IPC client hooks
- App shell: top bar, sidenav, content area
- Dashboard cards view with live token stream preview
- Chat drawer with streaming replies and composer
- Hire dialog, empty/loading/error states
- Inter + JetBrains Mono typography
- WCAG 2.1 AA accessibility pass

### M4 — Agent Runtime (2026-04-07)

#### Added
- Append-only event bus
- Slot-semaphore work queue
- `runAgent` with live streaming and persistence
- Orchestrator facade
- Anthropic + Ollama adapters via Vercel AI SDK
- `provider-factory` with keytar + privacy-tier fallback
- `role-loader` with directory scan and template rendering
- `employees.list`, `chat.send`, `chat.list` IPC channels
- Typed preload bridge (`window.teamx: TeamXApi`)
- Test-mode provider for Playwright E2E
- `smoke-chat.ts` script for manual Ollama verification

### M3 — Main Process + Database (2026-04-07)

#### Added
- Electron boot with context isolation
- SQLite + Drizzle ORM with migration-on-first-run
- Seed: Strategia-X company with CEO + Senior Fullstack Engineer
- `SecretsStore` backed by keytar
- `ProvidersService` seeding `ollama-local` + `anthropic`
- Dev `.env` to keychain bootstrap

### M2 — Shared Packages (2026-04-07)

#### Added
- `shared-types` — IPC contract types
- `role-schema` — role.md parser + template renderer
- `provider-router` — registry + streaming adapters (Anthropic + Ollama)
- `telemetry-core` — cost math

### M1 — Repository Foundations (2026-04-07)

#### Added
- pnpm workspace with monorepo structure
- TypeScript strict mode across all packages
- Biome for linting and formatting
- Vitest for unit testing
- GitHub Actions CI workflow

---

[Unreleased]: https://github.com/Git-Rocky-Stack/Team-X/compare/v1.2.0...HEAD
[1.2.0]: https://github.com/Git-Rocky-Stack/Team-X/compare/v1.1.1...v1.2.0
[1.1.1]: https://github.com/Git-Rocky-Stack/Team-X/compare/v1.1.0...v1.1.1
[1.1.0]: https://github.com/Git-Rocky-Stack/Team-X/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/Git-Rocky-Stack/Team-X/releases/tag/v1.0.0

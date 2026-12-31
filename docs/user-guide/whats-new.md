# What's New

Release notes for Team-X, newest first. The full technical record, including every internal fix, is in the [Changelog](../../CHANGELOG.md).

- [v3.7.1 (2026-12-31)](#v371-2026-12-31)
- [v3.7.0 (2026-12-29)](#v370-2026-12-29)
- [v3.6.0 (2026-12-27)](#v360-2026-12-27)
- [v3.5.0 (2026-10-08)](#v350-2026-10-08)
- [v3.4.0 (2026-07-11)](#v340-2026-07-11)

---

## v3.7.1 (2026-12-31)

> **On v3.7.0, press Check for updates** in **Settings → App → Updates**. **v3.6.0 and older cannot fetch it:** there the button always ends in an error. Download the installer from the [v3.7.1 release](https://github.com/Git-Rocky-Stack/Team-X/releases/tag/v3.7.1), and install it over the old one. Your workspaces and settings stay.

- **A file whose name says that it can hold passwords is held back.** Of a file such as `.env`, `credentials.json`, `secrets.yaml` or `passwords.txt`, an employee or the Copilot gets the name and never the text by itself, neither with a ticket nor from the search index. The name alone decides, so look at what is in a file before you add it. [Which names count](./using-the-vault.md#files-that-can-hold-passwords).
- **If you had such a file in the vault, think about its passwords.** With Retrieval set up, v3.7.0 and older versions sent the text of files such as `credentials.json`, `secrets.yaml`, `passwords.txt` or `production.env` to the embedding provider, and employees and the Copilot could get it. Those versions did not read the text of a file called just `.env`. v3.7.0 also sent the text of an attached file such as `credentials.json` to the provider or runtime of the employee who worked on the ticket. What was sent cannot be called back. Change a password if you do not trust who got it.
- **The old text in the search index is given to no model any more.** You do not have to do anything. To take it out, press **Rebuild** in **Settings → Providers**, under **Search index**, in each workspace. That works while Retrieval is on. **Delete**, next to it, always works, and takes out the whole index of the workspace.
- **Some harmless files are held back too**, such as `design-tokens.json`. If a model should read one, give it a name without that word on your computer, such as `design-colors.json`, and add it to the vault again.
- **The search in the vault finds such a file by its name**, not by its text, when you add it from now on.
- **A file that you delete in Team-X is out of Retrieval at once.** Until now a model could still get passages of it while it was being deleted, and sometimes until the next start.
- **A check for updates carries no number that belongs to your copy.** v3.7.0 made one at the first check and sent it to GitHub each time. Now every copy sends the same zeros.
- **A library that reads the update file is newer** (js-yaml 4.3.3). A crafted file could make the old one end the app.

## v3.7.0 (2026-12-29)

> Download the installers from the [v3.7.0 release](https://github.com/Git-Rocky-Stack/Team-X/releases/tag/v3.7.0). **Older versions cannot fetch it:** their **Check for updates** always ends in an error. Install this one by hand, over the old one. Your workspaces and settings stay.

- **API keys can be saved again.** Saving a key in Settings, or while importing a workspace, failed with "Keytar.setPassword is not a function". Deleting failed too, so a provider that you removed left its key in the keychain of your system. Delete such a key there yourself, under the name `team-x`.
- **"Check for updates" works.** It ended in an error every time. From this version on, **Settings → App → Updates** finds new versions, and shows their notes as text. Team-X looks only when you press the button.
- **macOS no longer calls Team-X damaged.** On Apple Silicon it offered only the Trash. macOS still stops the first start, because the app has no Apple certificate, and now you can allow it. [How to open it](./troubleshooting.md#macos-does-not-open-team-x).
- **Local Only refuses Ollama's cloud models.** Ollama also offers models that run on its own servers, such as `gpt-oss:120b-cloud`. v3.5.0 and v3.6.0 let them through under Local Only, because Ollama is a Local provider. Now such a request is refused before it leaves Team-X, also when your Ollama server has the model under another name, and the message says what to do. See [Ollama's cloud models](./configuring-providers.md#ollamas-cloud-models), and [what Local Only cannot see](./configuring-providers.md#what-local-only-cannot-see).
- **Only Ollama and OpenAI-compatible providers can be Local.** Any other provider that you added as Local now counts as what it is, a cloud provider. So **Local Only** stops its work, and what it costs from now on counts against your budgets. If it was a server of your own, add it again as **OpenAI-compatible**.
- **A new workspace starts on Safe.** Employees may read Documents, but with Team-X's own tools nobody writes files or has the shell or git, not even the CEO, unless you approve that for an extension. Most tools of MCP servers stay closed. An external runtime, such as Claude Code, is not held to this level. Choose **Standard** or **Advanced** in **Settings → Extensions** when the work needs more. Workspaces you already have are not put on Safe: they keep their level, or have none.
- **Some workspaces open up again.** A permission you approved for an extension no longer closes all other tools and folders to everyone. If you relied on that, choose **Safe** or **Standard**, or allow folders by name, in **Settings → Extensions**. It also counts only while the extension is on. See [Authority Grants](./comprehensive-user-guide.md#authority-grants).
- **Work goes only to the provider you chose.** When the provider of an employee or of the workspace is missing, off or without a key, the work stops and the message says what to change. Until now Team-X took another provider without a word. One above your privacy limit is refused, as before. If you chose none, Team-X takes Anthropic when that is on and has a key, and otherwise Ollama. The search index stops at once too when you switch off or remove its provider. Once you use one again, press **Rebuild** under **Search index** to add what was written in between. After you choose another embedding provider or model, restart Team-X. An external runtime that is off stops the work too. A **Built-in** one that is off leaves the employee their own provider.
- **A new MCP server waits until you switch it on**, unless **New extensions** is set to **Autonomous**. Servers you already have stay as they are.
- **A skill that waits for review is off.** Until now its text was in use while it waited. The update switches a skill off when it waited while not every permission it asks for was approved, when Team-X never asked you about one that goes beyond reading files and searching the vault (not while the mode is **Autonomous**: such a skill stays on, also when you choose another mode later, so switch it off yourself), and when it came with a workspace that v3.5.0 or an earlier version imported. Look for **Needs review** in **Settings → Extensions**.
- **A lower privacy limit stops a turn at its next request.** v3.6.0 checks a chat or a ticket only when a turn begins. What is already sent, or already running, cannot be called back.
- **The command palette sends nothing while you type.** v3.5.0 and v3.6.0 sent the text to your model provider whenever you paused. Now `Enter` sends it to be read, and `Enter` again runs it. That is one more key press per command. See [Opening the Palette](./command-palette.md#opening-the-palette).
- **Choosing between several matches in the command palette keeps the whole command**, and matches with the same name can be told apart.
- **A long command no longer ends the turn after 45 seconds.** That limit is for a provider that sends nothing, and it now rests while a tool works. A whole turn still has two minutes, and when that runs out during a command, the reply says so.
- **The Team list shows Error and Blocked.** The guide promised both lamps, but only Working was ever lit. **Error** comes on when a turn fails and goes when that employee's next turn starts. **Blocked** is on while one of their tickets is blocked. The Floor, Mission Control and the conversation show the same.
- **Stopped work says Stopped.** Mission Control, the timeline, the audit log and the command window called it Failed, with a red lamp. The record of a stopped run is still there.
- **On a Mac, an update leads to its download page.** Team-X cannot install an update by itself there. **Settings → App → Updates** opens the page of the new version and says how to put it in place of the old one.
- **The Copilot has its name in past work.** Conversations, the timeline, the audit log and Telemetry called it "Former employee" or showed an internal id.
- **Employees get the files attached to their ticket.** Until now an attached file was only a link for you. Their provider or runtime gets the names and the text of the last four text files, also of files you attached before. Long texts are cut, and of PDF, Word, Excel and images only the name is sent. `.log` files count as text, so remove what must not be sent. Of a `.env` file only the name is sent, unless Retrieval is set up. See [What Employees Get of Them](./using-the-vault.md#what-employees-get-of-them).
- **Reminders appear.** At its time, a reminder of a schedule entry shows in your Queue. The Queue shows reminders of the workspace that is open.
- **The priority of a ticket can be changed** in the open ticket, and the audit log records the old and the new one.
- **The command palette keeps the priority and the description of a new ticket.** "File a P0 bug" makes a critical ticket. Until now both were dropped. A new project and a new goal keep their description too.
- **A suggestion of the Copilot is a button only when it can run.** The insight shows every text the action will use, and a task for the agent always asks you first. Any other suggestion is a line of text.
- **Nothing inside Team-X waits for the network any more.** Records load without one, and a command is not held back to run later.
- **A run of the Copilot can be stopped in Chat**, also after the palette is closed, and also a question from the Copilot drawer.
- **A budget says when it cannot count everything.** Work without a known price still cannot reach a cap, but the budget no longer calls itself within budget. An external runtime can report its cost, which then counts.

If you stay on v3.6.0 with Local Only, choose models that run on your own computer: none with `cloud` in the name.

---

## v3.6.0 (2026-12-27)

> Download the installers from the [v3.6.0 release](https://github.com/Git-Rocky-Stack/Team-X/releases/tag/v3.6.0). The work landed in [pull request #49](https://github.com/Git-Rocky-Stack/Team-X/pull/49).
>
> **On a Mac with Apple Silicon**, macOS says that this version is damaged. [What to do](./troubleshooting.md#macos-does-not-open-team-x).

This release has two halves: a new interface called **Solid State**, and an app that keeps its word about permissions, budgets, backups and stopped runs.

### Highlights

- **Every screen is new.**
- **Every permission you set applies, to every tool.**
- **You decide whether the CEO may run shell commands.**
- **A rejected review reopens its ticket.**
- **Current Claude models work, and a reply that breaks off is reported.**
- **A restore can no longer damage your data.**

### Solid State

- **One instrument.** Brushed metal plates hold the controls, dark glass shows what the app reports, amber glass holds what you set, and black keys are actions. Choose a black or a silver finish; displays stay dark in both.
- **Words, not icons.** Every state is a word beside a lamp. Green is finished, amber waits for a person, red has failed, blue is live, on every screen.
- **One layout.** Every view has one title, one line about it and at most one lit key. Tickets, meetings, chat, projects and employees open in the same drawer, and Ctrl Enter sends in all of them.
- **The dashboard leads with four counts**: live runs, open work, blocked and approvals. Each opens what it counts.
- **Less dragging.** A ticket can be moved and assigned from its drawer, and a schedule entry can be edited until it is done.

### Permissions you can rely on

- **They cover every tool.** Before, only a rule that named one tool exactly had any effect. Permissions, folder limits and role limits now apply to MCP servers and to Team-X's own files, shell, git, document and web tools, and a refusal says why.
- **CEO may run shell commands** is a switch in **Settings → Extensions → Extension permissions**. It is on in every workspace. Turned off, no other permission gives the CEO the shell. See [Authority Grants](./comprehensive-user-guide.md#authority-grants).
- **Open web pages** allows web pages on the Safe and Standard levels, which leave them to the CEO only.
- **Folder limits follow links and other spellings**, so a blocked folder cannot be reached under another name. Once a workspace has folder limits, a network share opens only when a limit allows it by name.
- **An imported workspace does nothing until you say so.** Its runtimes, routines, servers and permissions arrive switched off, and the preview lists what each part would do.
- **Local Only covers web pages and MCP servers on the web**, apart from servers on your own network.
- **Commands run by an employee do not see your API keys.**

### Work and people

- **A rejected review reopens its ticket**, back to Open with the same employee. Before, the verdict was recorded and the ticket stayed in Done.
- **Firing an employee keeps their history.** Their runs, costs and conversations stay under their name. Open work loses its owner, and their reports move up to the next manager.
- **Work survives a restart.** An unanswered message and a ticket nobody had started are picked up at the next launch. A message you send while someone is still writing is stored at once and answered next, and the chat shows what waits and why.
- **What you call off does not start.** A reply you stop, a schedule entry you cancel or move, and a ticket you take someone off no longer start work that was already waiting. Someone you take off a ticket stays off it until you add them or give them the ticket. A message you stopped before it was answered stays in the chat, but no longer goes out with the next one.
- **What you correct is what they read.** When you edit a ticket or a schedule entry while its work waits, the employee gets the text as it reads when the work starts. On a shared ticket, scheduled work is read only by the person it is for.
- **Switching off proactive work ends a scan.** The reply that is running finishes, and no other starts.
- **Your message arrives whole.** One that is longer than **Context for every agent turn** allows is refused with a reason. Its end used to be cut off.
- **Meetings take turns.** Everyone speaks once, the chair first, and once more after each thing you say.
- **The Windows installers are signed**, so Windows shows who published them. It may still ask before the first run, until enough people have installed this release.
- **An archived workspace can be restored**, from **Settings → Data**. Messages that waited for an answer when you archived it are dropped, and schedule entries and routines whose time has passed do not start.

### Models and costs

- **Claude 4.7 and later work.** They could not run at all before.
- **New default models**, for providers and employees without one of their own. Several old defaults were shut down by their providers.
- **"Test connection" for every provider** says what the provider answered.
- **A reply that breaks off is an error**, not a finished answer, and **Stop** also stops the provider. It waits for the programs a run started, and says so if one may still be running.
- **Spend without a known price says so** instead of showing zero, and failed and stopped runs count against the budgets. An approval counts for the month it was asked for, and never for more than the request says. A cap without **Ask me above** is final.
- **Commands and the Copilot stop at your limits.** They ask the budgets again before each model call, and what they have cost so far counts at once.
- **Local models use the graphics card on Vulkan and Metal.** They always ran on the processor before. A model server that cannot be stopped keeps its place, so no second one is loaded on top of it.

### Backups

- **A restore checks every file first**, then swaps everything in at the next start. If anything fails, your current data stays as it was. A backup made on Windows can also be restored on macOS or Linux.
- **A backup that cannot be completed is not kept**, and the reason is shown.
- **Restoring an old backup keeps files it missed.** Older versions could leave a vault file out without a word. The copy you have now stays, and Team-X names any file that is in neither.

### Upgrade notes

- **An employee may be refused a tool they used before**, because the permission you set is now applied. "Ask first" is a refusal until you allow it. Check **Settings → Extensions → Extension permissions**.
- **A custom server needs a default model.** Set one in **Settings → Providers**.
- **Context7 connects to its own address.** If you had it switched on, remove it and add it again. The Supabase server template is gone, because the package it named has nothing to do with Supabase.
- **"Test connection" sends one tiny request**, which the provider may bill.
- **Database migrations.** `0038` to `0046` run automatically on first launch.

---

## v3.5.0 (2026-10-08)

> Download the installers from the [v3.5.0 release](https://github.com/Git-Rocky-Stack/Team-X/releases/tag/v3.5.0). The work landed in [pull request #39](https://github.com/Git-Rocky-Stack/Team-X/pull/39).

This release is about **trust**. Many settings and features in v3.4.0 looked live but did nothing. In this release every switch does what its label says, every refusal tells you why, and every model call counts against your budget.

### Highlights

- **Privacy tiers are now enforced, not just displayed.**
- **Copilot answers from your company's own knowledge.**
- **The Models tab: run GGUF models locally, browse Hugging Face, and connect LAN model servers.**
- **The command palette understands what you type.**
- **Meetings produce real minutes and file the action items as tickets.**
- **The Linux AppImage starts on a stock Ubuntu desktop with no extra packages.**
- **A more secure, faster app: Electron 44, a locked-down window, and a start-up script one-sixth the size.**

### Privacy you can rely on

In v3.4.0, **Settings → Privacy** drew an "allowed" badge next to each provider, but nothing checked the setting when a provider was actually used. "Local Only" did not stop a cloud call. Now:

- **Every model call checks your tier at the moment it is made.** That covers employee chats, ticket work, delegation, meetings, Copilot, Enhanced AI, the command palette and retrieval embeddings. A change applies to the next call; you do not need to restart. In this release the check covers the provider, not the model, so it does not stop [Ollama's cloud models](./configuring-providers.md#ollamas-cloud-models).
- **External runtimes are covered too.** Codex, Claude Code and Cursor runtimes count as Proprietary Cloud. So does a command runtime, because Team-X cannot see where it sends data. An HTTP runtime counts as Local only when its address is on your own network.
- **A refused provider is never silently swapped for another.** The run stops before any API key is read. The reason, naming the provider and what to change, appears under the conversation and on the Timeline.
- **The Privacy panel shows the consequence before anything runs.** It lists every configured provider your tier refuses. If your retrieval embedding provider is one of them, the panel explains what that means: chats keep ticket, goal, project and file-vault context, but semantic search pauses until you choose an allowed embedding provider.
- **Local Only still works out of the box.** An employee with no provider of their own falls back to local Ollama instead of being refused.

### Copilot and Enhanced AI

- **Copilot is grounded in your company's knowledge.** It can search your indexed messages, meeting minutes, tickets, goals, projects and vault files. It also uses the facts that long-term memory has kept and the people and projects your question mentions. Ask "why is the release blocked?" and it answers from what your team actually wrote.
- **Memory survives a restart.** Long-term memory and the knowledge graph are now saved. Each Copilot exchange adds to what Team-X remembers about your company.
- **Every Enhanced AI switch works:**
  - **Query Expansion** now changes what retrieval finds.
  - **Semantic Chunking** now shapes the search index the app actually uses. Use Settings → Providers → Search index → Rebuild to re-chunk existing content.
  - **Long-Term Memory** and **Knowledge Graph** decide whether facts and related entities are included in Copilot answers.
  - **Tracing** now honours its sample rate.
  - Streaming Responses, Multi-Turn Planning, Max Tokens and Temperature are removed, because nothing could apply them.
- **Each company keeps its own model calls.** Enhanced AI calls now use the provider of the company that made them and count against that company's budget. Before, every company's calls ran on the first company's provider.
- **Faster search over large libraries.** Above about 4,000 indexed chunks, retrieval switches to an approximate index. It reproduces the exact ranking when set to search every partition.

### Local models: the Models tab

The local GGUF engine was finished and given a home:

- **Library:** register a `.gguf` file or watch a folder. See each model's architecture, quantization, size and parameter count, and load or unload models.
- **Discover:** search Hugging Face for GGUF models and download them. Downloads can be paused, resumed and cancelled, and quitting pauses rather than discards.
- **Endpoints:** connect an LM Studio, Ollama, llama-server, KoboldCPP or vLLM server on your network. Public addresses are refused, and the refusal explains why.
- **Runtime:** see your GPUs, the active backend and the model pool.
- **Benchmarks:** measured prompt and generation throughput, time to first token, and peak VRAM where your hardware reports it. A figure that cannot be measured says so; it is never shown as zero.
- **The bundled llama.cpp server starts on Linux and macOS.** The packaged server was missing links to its own libraries and could not start any model. A release is now refused if its bundled server does not start.

### Work and collaboration

- **The command palette uses a model.** In v3.4.0 every command fell through to the general agent. Now "hire a data engineer" or "assign T-42 to Iris" resolves to the right action. It gives up after 15 seconds instead of hanging, skips the model when the company is over its budget cap, and records its usage like any other run.
- **Meeting minutes summarise the meeting and file action items as tickets**, assigned to the attendees who took them on. If the model is unavailable, you still get the full transcript. A meeting can no longer be ended twice.
- **The Hire dialog offers every role.** It lists all 55 roles in the catalog, grouped by level and searchable. In v3.4.0 it offered two.
- **Failures are explained.** When a turn fails or is refused, the chat says why and stops showing "thinking". Before, the chat stayed busy and queued follow-up messages never sent; now they go out as normal.
- **Agentic Loop and Memory settings take effect.** Max Steps, Max Tokens, Timeout, the memory token budget and the recent-turn limit were saved but never used. They are now read on every run.

### Proactive Mode and extensions

- **Per-company switch fixed.** Turning Proactive Mode off for one company no longer turns it off for all of them, and the choice survives a restart. The master switch lives in Settings → Extensions.
- **Autonomy mode.** Choose conservative, balanced or autonomous from the dashboard. The control states what each mode currently changes.
- **Installed Extensions panel.** MCP servers can now be disabled and removed, and skills can be removed. Before, an added MCP server could not be stopped from the app. Re-enabling a server makes its tools available again immediately.

### Paperclip Import and portability

- **Paperclip Import** previews what a Paperclip export folder would become before anything is created. It can save the result as a `.teamx-package.json` and hand it to Portability to import. Folders that are not Paperclip exports are refused.

### Security and speed

- **Electron 44.** Team-X moves from Electron 31, which no longer receives security fixes, to the current Electron 44 (Chromium 152). Every known critical and high vulnerability in the app's dependencies is fixed.
- **The app window is locked down.** It runs only Team-X's own code: no inline or remote scripts, no navigation to other sites, and no pop-up windows (links open in your browser). The window gets no device permissions except copying to the clipboard, and the app answers requests only from its own window.
- **Local model servers stay local.** A server you mark as local is checked at the moment Team-X connects, so a network name that changes its address after the check cannot redirect your data to the internet.
- **Safer Hugging Face downloads.** File names that Windows treats as devices, redirects away from Hugging Face, files larger than announced, and too little disk space are all refused before anything is written. If the disk fills mid-download, the partial file is kept so you can resume.
- **Faster start-up.** The app's start-up script is about a sixth of its old size, each screen loads the first time you open it, and the monospace font is 59 KB instead of 984 KB.
- **A fresh install opens the first time.** An installed build looked for its starter roles in the wrong folder, so the very first launch stopped with "Team-X failed to start". It now opens with its Chief Executive Officer and Senior Fullstack Engineer in place.
- **Checked installers.** Before a release publishes, each Windows and macOS installer is installed, launched and uninstalled automatically. Each download comes with a provenance attestation and a software bill of materials (SBOM). v3.5.0 is not code-signed, so your operating system warns before running it; check your download against `SHA256SUMS.txt` or its attestation.

### Preview features are labelled

Linking a workspace to a hosted service, operator invites and cloud identity are previews: today they only reserve identifiers on your computer. They now carry a **Preview, local only** label. A reserved link no longer shows a green "Linked" lamp or a made-up last-sync time, and no text claims that invites are sent.

### Linux AppImage

- **No more FUSE 2 requirement.** The AppImage now embeds AppImage's static runtime, so from v3.5.0 it starts on a stock Ubuntu 22.04 or 24.04 desktop without installing `libfuse2` or `libfuse2t64`. The release pipeline proves this before publishing by booting the AppImage on a machine with FUSE 2 removed. The `--appimage-extract-and-run` flag remains as a fallback ([#16](https://github.com/Git-Rocky-Stack/Team-X/issues/16), following [#4](https://github.com/Git-Rocky-Stack/Team-X/issues/4)).

### Removed

- **The `team-x-ai` command-line tool.** Its commands printed made-up output. There is no command-line interface; everything is in the app.

### Upgrade notes

- **If you set Privacy to Local Only or Open-Source Cloud** while employees used cloud providers, those employees will now stop with a clear refusal instead of quietly using the cloud. Move them to an allowed provider or raise the tier. The Privacy panel lists who is affected.
- **Semantic Chunking now applies to the search index.** New content is chunked by structure. Run Settings → Providers → Search index → Rebuild once to re-chunk what is already indexed.
- **A first company without its starter employees.** If your first launch of an earlier version failed and the second worked, that company was created without its Chief Executive Officer and Senior Fullstack Engineer. Add them from the Hire dialog.
- **Database migration.** Migration `0037` adds storage for long-term memory and the knowledge graph. It runs automatically on first launch.

---

## v3.4.0 (2026-07-11)

**The Command Console.** Every screen was rebuilt on one design system: brushed-aluminum faceplates, phosphor LCD readouts, stencil word-lamps and data-bound VU meters. There are two shifts, Night Ops and Day Shift, and displays stay dark in both.

- An annunciator rail with five signal lamps: queue, local models, budget, approvals and meetings. Each blinks until acknowledged, and a second click takes you to the source.
- A consistent look across the dashboard, boards, meetings, org chart, chat, Copilot, Settings, Telemetry, Audit and Vault.
- The onboarding and user guide were refreshed for the new interface ([#3](https://github.com/Git-Rocky-Stack/Team-X/issues/3)).

See the [v3.4.0 release](https://github.com/Git-Rocky-Stack/Team-X/releases/tag/v3.4.0) for installers and the [Changelog](../../CHANGELOG.md) for details.

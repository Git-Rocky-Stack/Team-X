# Integration guide

**Wiring Team-X into your stack**

---

> **Team-X integrates locally.** There is no cloud bridge, no managed connector service, and no native first-party integration with GitHub, Slack, Discord, Jira, Notion, or any other SaaS. Three surfaces exist for plugging Team-X into the rest of your stack: AI providers (outbound), MCP servers (tool sources), and Skills extensions (capability extensions). Plus workspace export and import, audit-log streaming, and local backup. That is the entire integration surface.

---

## Table of Contents

1. [AI providers](#1-ai-providers)
2. [MCP servers](#2-mcp-servers)
3. [Skills extensions](#3-skills-extensions)
4. [Workspace portability: export and import](#4-workspace-portability-export-and-import)
5. [Audit log streaming](#5-audit-log-streaming)
6. [Local backup](#6-local-backup)
7. [What is intentionally not here](#what-is-intentionally-not-here)

---

## 1. AI providers

Team-X is provider-agnostic. The default provider router ships with adapters for nine families. Each adapter is its own file under `packages/provider-router/src/adapters/`.

| Provider | Kind | Privacy tier | Use case |
|---|---|---|---|
| **Ollama** | `ollama` | `local` | Fully offline with a model on this machine. Its cloud models rank as `open-source-cloud` |
| **Custom (OpenAI-compatible)** | `custom-openai` | `local` (typical) | Self-hosted vLLM, llama.cpp server, LM Studio, etc |
| **Anthropic** (Claude) | `anthropic` | `proprietary-cloud` | Claude models via API key |
| **OpenAI** | `openai` | `proprietary-cloud` | GPT model family |
| **Google Gemini** | `google` | `proprietary-cloud` | Gemini family |
| **OpenRouter** | `openrouter` | `proprietary-cloud` | Aggregator: 100+ models, one API key |
| **Groq** | `groq` | `open-source-cloud` | Open-weights inference at very high throughput |
| **Together AI** | `together` | `open-source-cloud` | Open-weights inference |
| **Fireworks AI** | `fireworks` | `open-source-cloud` | Open-weights inference plus custom fine-tunes |

### Privacy tiers

Every provider is tagged with a tier (`PrivacyTier` in
`packages/shared-types/src/providers.ts`). The active workspace has a
configurable tier ceiling (`max_privacy_tier`), read at call time. A provider
above it is refused with a `PrivacyTierViolationError`
(`apps/desktop/src/main/services/provider-factory.ts`) — by the provider
factory for runs, by the embed adapter per `embed()` call, and by the
runtime-profile resolver for external runtimes — never silently re-routed.
An unrecognised tier on either side is refused. Team-X tracks **three** tiers:

- **`local`**: for servers of your own. Ollama and a custom
  OpenAI-compatible provider pointed at a localhost endpoint both qualify.
- **`open-source-cloud`**: hosted inference over open-weights models
  (Groq, Together AI, Fireworks AI, and Ollama's cloud models).
- **`proprietary-cloud`**: hosted proprietary APIs
  (Anthropic, OpenAI, Google Gemini, OpenRouter).

A model can rank above its provider. `modelPrivacyTier` in the same file gives a
model of a `local` provider the tier `open-source-cloud` when its name contains
`cloud` or is blank, or when the address is `ollama.com` or cannot be read.

`guardedFetch` in `apps/desktop/src/main/services/privacy-guard.ts` sends every
request of an adapter, so each step of a turn, each repeat by the AI SDK, and
each embedding is held against the ceiling of that moment. Under a `local`
ceiling it also asks Ollama's `/api/show` where the model runs, refuses it unless
the server says that it runs there, and follows no redirect. A `custom-openai`
provider is first asked `/api/version`, and then for its list of models, to find
an Ollama behind it. A server that answers a question with 408, 429, or 5xx except
501 cannot do so now: that answer is passed on as the answer to the request, and
nothing is sent. This is new after v3.6.0. A new adapter has to pass its
`fetch` option on, or its requests are not checked.

Set the ceiling via `settings.setPrivacy`:

```typescript
await invoke('settings.setPrivacy', { maxTier: 'local' });
```

With `maxTier: 'local'`, Team-X refuses to use any cloud provider: runs fail with the refusal as their reason (a `work.failed` event), and retrieval continues without vector search if the embedding provider is refused. Providers can still be added — `settings.getPrivacy` returns `blockedProviders`, the configured ones the tier refuses, and `retrievalEmbeddingProviderId` when that includes the embedding provider.

### Registering a provider

```typescript
// Anthropic
await invoke('providers.add', {
  name: 'Anthropic (Claude)',
  kind: 'anthropic',
  privacyTier: 'proprietary-cloud',
  apiKey: 'sk-ant-...',
});

// Ollama (default local endpoint)
await invoke('providers.add', {
  name: 'Ollama (local)',
  kind: 'ollama',
  privacyTier: 'local',
  configJson: JSON.stringify({
    baseUrl: 'http://localhost:11434',
  }),
});

// Custom OpenAI-compatible (vLLM, llama.cpp server, LM Studio). Besides `ollama`, only this kind can be `local`
await invoke('providers.add', {
  name: 'Local vLLM',
  kind: 'custom-openai',
  privacyTier: 'local',
  configJson: JSON.stringify({
    baseUrl: 'http://localhost:8000/v1',
    defaultModel: 'meta-llama/Llama-3-70B-Instruct',
  }),
  apiKey: 'dummy',
});
```

API keys are stored in the OS keychain via `keytar`, never in plain text on disk and never in the SQLite database. A custom server needs a `defaultModel`, because Team-X cannot know which models it has. Test the connection before trusting it. For every kind but Ollama this asks the default model for one word, which is billed like any other request:

```typescript
const result = await invoke('providers.testConnection', {
  providerId: 'prv_anthropic_123',
});
if (!result.ok) {
  console.error(result.error);
}
```

### Writing a new provider adapter

If your model lives behind a non-standard API, add a file to `packages/provider-router/src/adapters/` that exports a `make...Stream` function. It takes the key, the model and an optional address, and returns a `ProviderStreamFn`: a function that yields text, tool calls and usage as they arrive. An API with an AI SDK provider needs only a few lines, because `makeSdkStream` does the rest; `groq.ts` is the shortest example. Then add the kind to `ProviderKind` in `packages/shared-types`, to `KEYED_STREAMS` and `DEFAULT_MODEL_BY_KIND` in `apps/desktop/src/main/services/provider-factory.ts`, and to `PROVIDER_KINDS` in the provider settings.

For operator-facing provider setup walkthrough, see [Configuring providers](../user-guide/configuring-providers.md).

### Answering as an external runtime

An external runtime (**Autonomy → Runtimes**) gets each piece of work as one JSON object: a command on its standard input, an HTTP runtime as a `POST`. It answers with plain text, or with JSON:

```json
{
  "text": "The login page is fixed.",
  "usage": { "promptTokens": 1200, "completionTokens": 340, "costUsd": 0.021 }
}
```

- **The answer:** Send it as `text`.
- **`usage.promptTokens`** and **`usage.completionTokens`** count only together. Without them Team-X estimates both from the length of the text.
- **`usage.costUsd`** is what this one answer cost, in US dollars: a number of zero or more. It counts against budgets. Send `0` when the answer cost nothing. Without it the run has no price, and a budget cannot count it.

**When something fails:** answer an HTTP request with an error status and a short reason as the body. Team-X shows the first 300 characters in the run, the chat and the log.

The code is `parseRuntimeResponse` in `apps/desktop/src/main/services/runtime-protocol.ts`.

---

## 2. MCP servers

Team-X's MCP integration is the standard [Model Context Protocol](https://modelcontextprotocol.io). Any MCP server, public or private, can be registered as a tool source for a workspace. Servers run as separate processes (stdio transport) or as remote HTTP endpoints (SSE transport).

### Pre-built templates

The fastest path is `mcp.listTemplates` followed by `mcp.installTemplate`. Templates ship with sane defaults and a known schema. List the templates available for the active workspace:

```typescript
const templates = await invoke('mcp.listTemplates', {
  companyId: 'cmp_123',
});

await invoke('mcp.installTemplate', {
  companyId: 'cmp_123',
  templateId: 'github',
});
```

### Hand-rolled stdio registration

To register an MCP server you wrote yourself, or one not in the template catalog:

```typescript
await invoke('mcp.addServer', {
  companyId: 'cmp_123',
  name: 'GitHub MCP',
  transport: 'stdio',
  configJson: JSON.stringify({
    command: 'C:\\Program Files\\nodejs\\node.exe',
    args: ['C:\\Servers\\github-mcp-server\\dist\\index.js'],
    env: { GITHUB_TOKEN: 'your token' },
  }),
});
```

A new server is off, and nothing starts or connects, until a person switches it on in **Settings → Extensions** or a call of `mcp.toggle` does. With **New extensions** set to **Autonomous** it starts at once. This is new after v3.6.0, which started every new server at once.

Team-X reads `command`, `args` and `env` from `configJson` and nothing else. It stores the whole object in its local database as you pass it, so a key in `env` is stored there in plain text. Placeholders such as `${env:NAME}` are not expanded.

### Hand-rolled SSE registration

For a remote MCP server speaking SSE:

```typescript
await invoke('mcp.addServer', {
  companyId: 'cmp_123',
  name: 'Remote Memory MCP',
  transport: 'sse',
  configJson: JSON.stringify({
    url: 'https://mcp.example.com/sse',
  }),
});
```

The remote endpoint must speak MCP-over-SSE. There is no Team-X-specific protocol on top.

`url` is the only field the SSE transport reads. `createSseTransport` in `apps/desktop/src/main/services/mcp-host.ts` parses `configJson`, takes `url`, and opens the connection with no other options, so the transport ignores every other key in the object. There is no `headers` option: Team-X sends no custom request headers on an SSE connection, so it cannot authenticate to an endpoint that requires one (a bearer token in `Authorization`, for example). `mcp.testConnection` builds its SSE transport through the same function and has the same limit. Placeholders such as `${env:NAME}` are not expanded in an SSE config.

### Enable, test, remove

```typescript
// Enable / disable
await invoke('mcp.toggle', { serverId: 'mcp_456', enabled: true });

// Health check before committing to a config
const { success, error } = await invoke('mcp.testConnection', {
  transport: 'stdio',
  configJson: JSON.stringify({
    command: 'node',
    args: ['./build/index.js'],
  }),
});

// Remove
await invoke('mcp.removeServer', { serverId: 'mcp_456' });
```

For MCP server authoring patterns (server skeleton, tool registration, best practices), see [API reference: MCP Servers](./api-reference.md#mcp-servers).

---

## 3. Skills extensions

Skills are a higher-level extension surface than MCP tools. A Skill is a folder with a `teamx-skill.json` manifest that names a prompt file and up to 100 instruction files. Those texts are added to the instructions of the employees it is assigned to.

A name in `requestedCapabilities` is `*`, or it starts with a letter or a digit and holds only letters, digits, spaces and `. _ : -`. Team-X refuses a skill with any other name there.

Two installation paths.

### Local folder

Point at a folder on disk:

```typescript
await invoke('extensions.installLocalSkill', {
  companyId: 'cmp_123',
  folderPath: '/Users/rocky/skills/code-review-skill',
});
```

The folder is read once; the contents are copied into the workspace's skills directory. Subsequent edits to the source folder do not affect the installed copy. To pick up changes, reinstall. A file that a link leads to outside the folder is refused.

### GitHub source

Any public GitHub repo that follows the Skills schema:

```typescript
await invoke('extensions.installGithubSkill', {
  companyId: 'cmp_123',
  sourceUrl: 'https://github.com/your-org/your-skill',
});
```

Team-X reads the files at the branch, tag, or commit in the address, or at the default branch when the address names none. It keeps its own copy, and records which commit the branch or tag pointed to. To update, reinstall.

### Assignment

A Skill is registered against a workspace; it is assigned to either a specific employee or to every employee in the workspace:

```typescript
await invoke('extensions.upsertSkillAssignment', {
  companyId: 'cmp_123',
  extensionId: 'ext_789',
  employeeId: 'emp_alex',
  enabled: true,
});
```

Pass `employeeId: null` to switch the Skill on or off for the whole workspace, as the switch in **Settings → Extensions** does. Switching it on is also its review: a Skill that waits is in no prompt, whatever an assignment for one employee says. With an `employeeId`, the call decides for that employee while the Skill is on. The installed files stay. Removing the Skill entirely:

```typescript
await invoke('extensions.removeSkill', {
  companyId: 'cmp_123',
  extensionId: 'ext_789',
});
```

---

## 4. Workspace portability: export and import

A workspace can be saved as one `.teamx-package.json` file and opened on another Team-X install. There are two kinds:

- **`workspace-export`** holds employees, the org chart, goals, projects, tickets, runtimes, routines, budgets, extensions and their permissions, Skill assignments and settings.
- **`template`** is the same without goals, projects and tickets.

Neither holds conversations, meetings, runs, the audit log, vault files, API keys, or the command lines and variables of MCP servers. To move all of that, use a [backup](#6-local-backup).

### Export

```typescript
const { packagePath, manifest } = await invoke('companies.exportPackage', {
  companyId: 'cmp_123',
  mode: 'workspace-export',
});
```

The file is written to the app's `portability` folder. The manifest carries the Team-X version, the time of the export, what the package holds, and the path of every value left out because it could be a secret. The command of a runtime is exported as typed, so keep keys out of it.

### Preview before import

Nothing is written until you import. The preview says what would land:

```typescript
const preview = await invoke('companies.previewImportPackage', {
  packagePath: '/path/to/acme-corp-workspace.teamx-package.json',
});
```

It returns the plan item by item, warnings, the values that have to be entered again, a free name and slug, and `switchedOff`: everything in the package that could act on its own, with what it would do. Pass `packageRef: 'owner/repo'` instead of a path to read a package from GitHub.

### Import

```typescript
const { companyId } = await invoke('companies.importPackage', {
  packagePath: '/path/to/acme-corp-workspace.teamx-package.json',
  name: 'Acme Corp (restored)',
});
```

The import is one transaction: the whole workspace lands or none of it does.

A package comes from someone else, so nothing in it acts until a person turns it on. Runtimes, routines and extensions arrive switched off, proactive mode is off, and the workspace starts on the **Safe** permission level. What the package denies stays denied; what it allows is ignored. A provider id that does not exist on this computer is left out, with the model that went with it.

---

## 5. Audit log streaming

For SIEM, observability, and compliance use cases, every state change in a Team-X workspace is recorded in the audit log. The log is queryable and exportable.

### Query

```typescript
const events = await invoke('audit.list', {
  companyId: 'cmp_123',
  eventTypes: ['employee.created', 'ticket.assigned', 'meeting.ended'],
  fromMs: Date.now() - 24 * 60 * 60 * 1000,
  limit: 500,
});
```

Every event carries `eventId`, `companyId`, `eventType`, `actorId`, `payload` (type-specific JSON), and a millisecond `createdAt`.

### Export

The export takes a filter plus a format and returns a path to the generated file:

```typescript
// CSV for spreadsheet or SIEM ingest
const csv = await invoke('audit.export', {
  filter: {
    companyId: 'cmp_123',
    fromMs: Date.now() - 30 * 24 * 60 * 60 * 1000,
  },
  format: 'csv',
});

// JSON for programmatic ingest
const json = await invoke('audit.export', {
  filter: { companyId: 'cmp_123' },
  format: 'json',
});
```

For continuous streaming (rather than periodic export), poll `audit.list` with `fromMs` set to the `createdAt` of the newest event you have, and skip the events whose `id` you already hold. It returns the newest events first, 100 at a time unless you set `limit`; use `offset` for the rest. Like every channel in this guide, it can only be called from inside the app. The audit log is append-only; events never mutate or disappear.

---

## 6. Local backup

Backup and restore is separate from workspace export. A backup holds the whole database and every workspace's vault files. API keys stay in the system keychain.

```typescript
// Create a backup. Without a destination it goes to the app's backups folder.
const { backupPath } = await invoke('backup.create', {
  destination: '/Volumes/External/team-x-backups/',
});

// List previous backups
const backups = await invoke('backup.list');

// Replace everything with a backup. The app restarts to put it in place.
await invoke('backup.restore', { backupPath });
```

Use `companies.exportPackage` to move or share one workspace, and `backup.create` to keep or move everything.

For operator-facing backup walkthrough, see [Backup and restore](../user-guide/backup-and-restore.md).

---

## What is intentionally not here

- **No native GitHub, GitLab, Slack, Discord, Jira, or Notion integration.** Anyone can build any of these as an MCP server, and several community MCP servers exist for GitHub, Slack, and a handful of others. Team-X itself ships no first-party SaaS connectors.
- **No outbound webhooks to external services.** The `events.dashboard` stream is renderer-only inside the desktop process. To relay events outside the process, use the audit-log export. An MCP server cannot read them: `events.list` is a channel inside the app.
- **No "Connect to X" OAuth flow.** Team-X never asks for third-party credentials and never holds OAuth tokens on your behalf. If an MCP server needs credentials, it manages them inside its own config and environment.
- **No managed cloud bridge.** Even with the optional `cloud.linkWorkspace` linkage, traffic does not relay through a remote server; the linkage is a metadata pointer.
- **No SaaS-style API rate limits, quotas, or usage caps imposed by Team-X.** The only limits in play are the ones your AI provider imposes (Anthropic rate limit, OpenAI tier, etc) and the budget policies you configure locally via `budgets.createPolicy`.

The integration surface stops at the boundary of your machine. If you need a hosted bridge, write one yourself; Team-X will not.

---

## See also

- [API reference](./api-reference.md): extension authoring patterns including MCP server skeleton, role pack schema, and local IPC surface internals.
- [Configuring providers](../user-guide/configuring-providers.md): operator-facing walkthrough for adding Anthropic, OpenAI, Ollama, and OpenAI-compatible endpoints.
- [Backup and restore](../user-guide/backup-and-restore.md): full-machine backup strategy in operator terms.
- [Autonomy control plane](../user-guide/autonomy-control-plane.md): runtime profiles and the autonomy diagnostics that gate provider routing.

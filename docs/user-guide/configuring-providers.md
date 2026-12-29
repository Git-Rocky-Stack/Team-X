# Configuring Providers

Team-X supports 9 LLM providers. This guide covers adding providers, setting privacy tiers, and choosing a runtime strategy.

## Supported Providers

| Provider | Privacy Tier | Notes |
|----------|-------------|-------|
| **Ollama** | Local | Runs on your machine, except for [Ollama's cloud models](#ollamas-cloud-models). |
| **Anthropic** | Proprietary Cloud | Claude models (Opus, Sonnet, Haiku) |
| **OpenAI** | Proprietary Cloud | GPT models |
| **Google** | Proprietary Cloud | Gemini models |
| **Groq** | Open-Source Cloud | Fast inference for open models |
| **OpenRouter** | Proprietary Cloud | Multi-model router |
| **Together** | Open-Source Cloud | Open model hosting |
| **Fireworks** | Open-Source Cloud | Fast open model inference |
| **OpenAI-Compatible** | Varies | Any endpoint with OpenAI-compatible API |

## Adding a Provider

1. Go to **Settings > Providers**
2. Click **Add provider**
3. Choose the **Type** and give it a **Name**
4. Enter your **API key**, if the provider needs one
5. Check the rest:
   - **Privacy tier**: filled in for you; change it if your setup differs. Only Ollama and OpenAI-compatible providers can be Local
   - **Server address** and **Default model** (for OpenAI-compatible endpoints)
6. Click **Add provider**
7. Switch it on with the switch beside its name: a new provider starts switched off

Your API key is stored in the OS keychain (macOS Keychain, Windows Credential Manager, or Linux Secret Service). It never touches a config file.

## Testing a Connection

Click **Configure** on the provider, then **Test connection**. For Ollama, Team-X reads the list of models on the server. For every other provider, it asks the default model for a one-word answer, so a pass means that the key, your credit and the model all work. That answer is billed like any other request and costs a tiny fraction of a cent.

## Give Ollama Enough Context

The context is how much text a model can take in at once: its instructions, the tools it may use, the conversation and its own answer. On most computers Ollama allows 4,096 tokens unless told otherwise. An employee's instructions and tools alone take almost that much, so answers end early and longer work loses its beginning.

Set it to 16,384 or more, then start Ollama again:

- **Ollama app (Windows and macOS)**: open its settings and move **Context length** to 16k.
- **Windows, from a terminal**: `setx OLLAMA_CONTEXT_LENGTH 16384`, then quit Ollama from the system tray and open it.
- **macOS and Linux, from a terminal**: `OLLAMA_CONTEXT_LENGTH=16384 ollama serve`

`ollama ps` shows the context of a loaded model. A longer context needs more memory. If the model no longer fits on your graphics card, Ollama moves part of it to the processor, which is slower.

## Enabling/Disabling Providers

Use the switch beside a provider to enable or disable it. A provider that is off gets no work, and [no other one takes its place](#when-a-provider-you-chose-cannot-be-used).

**This also holds for the provider of the search index.** From then on it gets no texts, and nothing is looked up by meaning. Chats go on: tickets, goals, projects and file names are still matched by their words. The same holds when you remove that provider. Switch it on again and it gets texts again at once, unless Team-X was started while it was off: then restart Team-X. **Then press Rebuild** in **Settings > Providers**, under **Search index**. What was written while the provider was off is not in the index, and nothing looks it up by meaning until you do. Restart Team-X also after you choose another embedding provider or model, or change the key of that provider. The index takes those when Team-X starts, and uses the old ones until then.

## Removing a Provider

Click **Configure**, then **Remove**, then **Remove provider**. This deletes the provider configuration and removes the API key from the keychain.

Whoever was set to it stops until you choose another provider for them. If you add the same provider again, choose it there again too: Team-X does not take it for the old one.

## When a provider you chose cannot be used

> **New after v3.6.0.** Up to v3.6.0, Team-X took another provider that was set up when the chosen one was missing, switched off or without a key. So work could go to a company that nobody had chosen.

A provider that is missing, switched off, without a key, without an address, or above your privacy limit stops the work. Nothing is sent, and the message names the provider, says what is wrong, and says where to change it. This is so wherever you can choose one:

| Chosen in | Counts for |
|-----------|------------|
| **Org**, **Details**, **Provider** | One employee: chats, tickets and meetings |
| **Workspace settings**, **Default provider** | Everybody without a provider of their own, the Copilot, and the command palette |
| **Settings > Providers**, **Enhanced AI**, **Helper provider** | Enhanced AI |
| **Settings > Providers**, **Retrieval**, **Embedding provider** | The search index. Restart Team-X after you choose another one. Switching it off or removing it counts at once, and **Search index** says why nothing is looked up. Once you use one again, press **Rebuild** there to add what was written in between |
| **Autonomy > Runtimes** | Whoever is assigned to that runtime |

In the lists, a provider that is switched off is marked **(off)**, and one that was removed is marked **(removed)**. One that you had added yourself shows as **Removed provider**, because its name went with it.

**If you have chosen none**, Team-X takes Anthropic when it is switched on and has a key, and otherwise Ollama, within your privacy limit. If you removed one of the two and added it again, it works only where you choose it.

A runtime outside Team-X (a command line, HTTP, Codex, Claude Code or Cursor) stops the work in the same way when it is switched off or has no command or address. A **Built-in** runtime that is switched off leaves the employee their own provider.

## Privacy Tiers

Privacy tiers control which providers your agents are allowed to use. There are three tiers:

| Tier | Data Location | Example Providers |
|------|--------------|-------------------|
| **Local** | Where your Local-tier providers run, normally your machine | Ollama |
| **Open-Source Cloud** | Third-party servers, open models | Groq, Together, Fireworks, Ollama's cloud models |
| **Proprietary Cloud** | Third-party servers, proprietary models | Anthropic, OpenAI, Google |

### Setting a Privacy Maximum

In **Settings > Privacy**, set the maximum allowed tier:

- **Local Only**: agents use only providers in the Local tier and none of Ollama's cloud models, cannot open web pages, and reach an MCP server with a web address only on your network.
- **Open-Source Cloud**: agents can use local or open-source cloud providers.
- **All Providers**: agents can use any provider (default).

The tier is enforced at call time for everything that reaches a model (employee runs, Copilot, Enhanced AI, meeting minutes, the command palette and retrieval embeddings) and for external runtime profiles: Codex, Claude Code, Cursor and command runtimes count as Proprietary Cloud, and an HTTP runtime counts as Local only when its address is on your local network. A provider above the tier is **refused, never silently swapped**: the run fails before any key is read, and the reason (which provider, which tiers, what to change) appears in the chat and on the timeline. An employee set to a runtime outside Team-X that the tier refuses stops too. **Provider access**, on the same tab, shows which configured providers your current tier blocks, so you can see the consequence before anything runs. If the refused provider is your retrieval embedding provider, chats keep ticket, goal, project and vault context but semantic search pauses until you choose an allowed embedding provider or raise the tier.

### Ollama's cloud models

Ollama also offers models that [run on its own servers](https://docs.ollama.com/cloud), such as `gpt-oss:120b-cloud`. What you send to one leaves your network. In Team-X they all count as **Open-Source Cloud**, although Ollama itself is a Local provider. Team-X does not check whether such a model has an open license.

> **New after v3.6.0.** v3.5.0 and v3.6.0 check only the provider, so they send work to these models under Local Only. With those versions, choose models without `cloud` in the name, or [switch the cloud off in Ollama](https://docs.ollama.com/faq).

Under **Local Only**, a request to a cloud model is refused before it leaves Team-X, and the message says what to do. Team-X recognises these models in three ways:

- **By name.** Every model with `cloud` in its name counts as one, even if it runs on your computer.
- **By address.** Everything at `ollama.com` counts as one, and so does a model at an address that Team-X cannot read.
- **By asking the server.** A cloud model can have any name, for example after `ollama cp`. So before each request Team-X asks your Ollama server where the model runs. It first asks an **OpenAI-compatible** provider in the Local tier whether it is an Ollama. Without a clear answer the request is not sent.

If your Ollama is behind a proxy, the proxy has to pass on `/api/version` and `/api/show` too, not only `/v1`. The same holds for a server that only looks like an Ollama: if it has `/api/version` and its `/api/show` does not know a model, that model is refused. Every other server has to list its models at `/v1/models`. If a proxy in front of it passes on only `/v1`, it has to answer `/api/version` with 404, 405 or 501: any other error stops the work under Local Only. Under Local Only, Team-X does not follow a redirect of a Local provider either.

In **Settings > Providers**, the model list of Ollama marks them as **blocked**. **Settings > Privacy** lists a default model with a cloud name, and an embedding model that has one.

### Lowering the limit while work is running

Team-X checks every request against the limit of that moment, also the later requests of a turn with tools. So a lower limit stops a turn at its next request. If an employee had already used tools in that turn, the message names them, because what they did stays. This is new after v3.6.0, which checks a chat or a ticket only when a turn begins.

A request that is already sent, and an external runtime that is already running, cannot be called back.

### What Local Only cannot see

- **A wrong label.** Apart from Ollama's cloud, Team-X takes your word for the tier of an **OpenAI-Compatible** provider. One with the address of a company that you add as Local still sends your work to that company. Choose Local only for a server of your own. No other kind but Ollama can be Local: one that you added as Local in v3.6.0 or before counts as what it is, a cloud provider.
- **A server that passes work on.** A server at any address other than `ollama.com` counts as yours. If it is not an Ollama, only the name of the model and the address are checked, so Team-X does not notice a gateway that sends the work to a cloud.
- **A program on your computer.** Employees can still use the shell and Git tools that you allow them, and local MCP servers. Team-X cannot see where such a program sends data.

## Native GGUF models (Models tab)

**Models**, in the left rail, manages native GGUF models run through a bundled `llama.cpp` server. It has four tabs:

- **Library** — **Add file** (a single `.gguf`) or **Add folder** (watched, including subfolders); rescan or stop watching a folder; **Load** / **Unload** a model. Each model's detail view holds its system prompt, chat template, advanced tuning (context length, GPU layers, CPU threads, batch size, sampling), and **Run benchmark**, which records prompt-eval and generation throughput, TTFT, and peak VRAM from llama-server's own timings.
- **Discover** — search Hugging Face for GGUF repositories, browse a repository's files, and queue resumable downloads (pause, resume, cancel). Only `.gguf` files are downloaded, into a folder that already exists, and only one transfer per destination file runs at a time.
- **Endpoints** — register LM Studio, Ollama, llama-server, KoboldCPP or vLLM servers on your LAN and test them. Every address must be loopback, private (RFC1918), link-local or IPv6 unique-local; bare and `.local` hostnames are resolved and every resolved address is checked, and a probe that answers with a redirect counts as a failure.
- **Runtime** — GPU inventory (CUDA / ROCm / Vulkan / Metal / CPU) with **Re-probe**, the active backend, the default download folder, the model-pool capacity (**Max concurrent models**), and the bundled `llama.cpp` build.

**A GGUF model is not yet an agent provider.** Employees cannot be routed to a model loaded in the Models tab — there is no GGUF provider kind. **Ollama remains the local agent-provider path today**: point Team-X at your Ollama daemon and it appears as the Local-tier provider above.

## Runtime Strategy

The runtime strategy sets how many jobs Team-X runs at once.

### Available Strategies

| Strategy | Behavior |
|----------|----------|
| **Automatic** (default) | Picks one of the others from your hardware |
| **Lean** | Two jobs at once, for small or busy machines |
| **Hybrid** | Four jobs at once, on local and cloud providers |
| **Full** | Eight jobs at once, best with cloud providers |

### Configuring

In **Settings > App**:
1. **This machine** shows the processor cores, memory and graphics card Team-X found
2. Under **Performance**, choose **Work at once**, or leave it on Automatic

### Concurrency Caps

Under **Limits** on the same tab, you can set:
- **Jobs at once**: the most jobs running across all employees and providers
- **Requests at once**, per provider type: how many calls go to each type of provider at the same time

Default caps:

| Provider | Default Cap |
|----------|------------|
| Ollama | 1 |
| Anthropic | 4 |
| OpenAI | 6 |
| Google | 4 |
| Groq | 10 |
| OpenRouter | 8 |
| Together | 6 |
| Fireworks | 6 |

These defaults prevent overwhelming local hardware (Ollama) and respect API rate limits (cloud providers). Adjust based on your plan tier and hardware.

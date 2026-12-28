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
   - **Privacy tier**: filled in for you; change it if your setup differs
   - **Server address** and **Default model** (for OpenAI-compatible endpoints)
6. Click **Add provider**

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

Use the switch beside a provider to enable or disable it. Disabled providers are never used by the agent runtime, even if they're the only option for a role's preferred provider list.

## Removing a Provider

Click **Configure**, then **Remove**, then **Remove provider**. This deletes the provider configuration and removes the API key from the keychain.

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

The tier is enforced at call time for everything that reaches a model (employee runs, Copilot, Enhanced AI, meeting minutes, the command palette and retrieval embeddings) and for external runtime profiles: Codex, Claude Code, Cursor and command runtimes count as Proprietary Cloud, and an HTTP runtime counts as Local only when its address is on your local network. A provider above the tier is **refused, never silently swapped**: the run fails before any key is read, and the reason (which provider, which tiers, what to change) appears in the chat and on the timeline. **Provider access**, on the same tab, shows which configured providers your current tier blocks, so you can see the consequence before anything runs. If the refused provider is your retrieval embedding provider, chats keep ticket, goal, project and vault context but semantic search pauses until you choose an allowed embedding provider or raise the tier.

### Ollama's cloud models

Ollama also offers models that [run on its own servers](https://docs.ollama.com/cloud), such as `gpt-oss:120b-cloud`. What you send to one leaves your network. In Team-X they count as **Open-Source Cloud**, although Ollama itself is a Local provider.

> **New after v3.6.0.** v3.5.0 and v3.6.0 check only the provider, so they send work to these models under Local Only. With those versions, choose models without `cloud` in the name, or [switch the cloud off in Ollama](https://docs.ollama.com/faq).

Under **Local Only**, a call to a cloud model is refused before anything is sent, and the message names the model and says what to do. Team-X recognises them in three ways:

- **By name.** Every model with `cloud` in its name counts as one, even if it runs on your computer.
- **By address.** Everything at `ollama.com` counts as one.
- **By asking Ollama.** A cloud model can have any name, for example after `ollama cp`. So before each call Team-X asks your Ollama server where the model runs. If the server does not say, nothing is sent.

In **Settings > Providers**, the model list of Ollama marks them as **blocked**. **Settings > Privacy** lists a default model with a cloud name, and an embedding model that has one.

Two things Team-X cannot see. For an **OpenAI-Compatible** provider that you put in the Local tier, only the name counts, so a cloud model under another name gets through. And an Ollama server at an address that is not `ollama.com` counts as yours, wherever it is.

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

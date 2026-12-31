# Using the Vault

The File Vault is Team-X's built-in file storage system. Files are stored on your local filesystem with SHA256 integrity verification and full-text search.

## Overview

- **Local storage**: files are copied to a vault directory inside your app data folder
- **SHA256 integrity**: every file is checksummed on upload and can be verified at any time
- **FTS5 search**: file names, extracted text content, and tags are searchable via SQLite full-text search
- **Ticket attachments**: vault files can be linked to tickets for agent-accessible workflows
- **Agent-created deliverables**: employee-generated files can land in the vault and artifact feed with provenance

## Uploading Files

1. Open **Files** in the left rail
2. Click the **Upload** button
3. Select one or more files from the native file dialog
4. Files are copied to the vault, checksummed, and indexed

## Agent-Created Files

Agents can create deliverables directly from a task when the workspace is on **Standard** or **Advanced**. A new one starts on **Safe**, where they write no files: choose another level in **Settings → Extensions** first. Supported outputs include:

- Plain text: `.txt`, `.md`, `.csv`, `.json`, `.html`
- Office documents: `.docx`, `.xlsx`, `.pptx`
- Legacy Office requests: `.doc`, `.xls`, and `.ppt` are created as modern `.docx`, `.xlsx`, and `.pptx` files

Generated files are written inside the agent's workspace first. When vault storage is available, Team-X also copies the file into the File Vault, records SHA256 metadata, tags it as `agent-created`, and surfaces it in **Files** and **Autonomy > Artifacts** with the creating employee as provenance.

### Request Pattern

Use ordinary task language in chat or on a ticket:

- "Create a Markdown rollout brief for this ticket."
- "Build an XLSX status table with owner, priority, due date, and blocker columns."
- "Draft a PPTX project update with one slide for scope, one for progress, and one for risks."

The agent should report the created workspace path and, when vault storage succeeds, the vault file reference. Treat the deliverable as complete only after the tool result confirms the file path or vault record.

### What Happens on Upload

- The file is copied to `<app-data>/companies/<company>/vault/<sha256-prefix>/<filename>`
- A SHA256 hash is computed and stored with the file metadata
- For text-based files (Markdown, plain text, source code), the content is extracted and indexed in FTS5. Not for [files that can hold passwords](#files-that-can-hold-passwords)
- The file appears in the file list immediately

## Browsing Files

**Files** lists every file for the current company, one per row:

- **File**: the name
- **Type**: what kind of file it is, in words
- **Size** and **Added**: the file size and upload date

Agent-created files also appear in **Autonomy > Artifacts**, with the employee who made them.

## Searching

Use **Search files** at the top of the view. It looks for whole words:

- **Filename search**: matches against the original filename
- **Content search**: matches against extracted text from text-based files. It does not look into PDF, Word, Excel or images, nor into [files that can hold passwords](#files-that-can-hold-passwords): those are found by name and tag
- **Tag search**: matches against any tags associated with files

The search uses SQLite FTS5 for fast, ranked results.

## File Detail Panel

Click a file to open its details in a drawer on the right:

- **Type**, **Size**, **Added** and **Changed**
- **Tags**, when the file has any
- **Integrity**: the SHA256 fingerprint and the **Verify** button
- **Show in folder**: opens the file's place on disk
- **Delete**, then **Delete file**: removes the file

## Integrity Verification

To verify a file hasn't been corrupted or tampered with:

1. Open the file's details
2. Click **Verify**
3. Team-X recomputes the SHA256 hash and compares it against the stored value
4. The result is a lamp: **Intact** (hashes match) or **Changed** (the file has been modified)

## Attaching Files to Tickets

Files in the vault can be linked to tickets:

1. Open a ticket
2. In the **Files** section, choose a file from **Attach a file from the vault**
3. The file is linked to the ticket

Attached files are listed by name in the ticket.

### What Employees Get of Them

The next time an employee works on the ticket, they are given:

- **The names** of the attached files, up to ten
- **The text** of the last four that are text: plain text, Markdown, CSV, JSON, XML, YAML, common code files and logs
- **Only the name** of a [file that can hold passwords](#files-that-can-hold-passwords), such as `production.env`, `credentials.json` or `secrets.yaml`. It takes none of the four places

All texts together take up about 1,200 tokens. Longer ones are cut, and the employee is told which. PDF, Word, Excel and images cannot be read: the employee is given the name and is told so. The same goes for a file that is no longer in the vault folder, or when that folder does not answer within two seconds.

**Who gets them:** only employees who work in the ticket itself. When a proactive scan asks an employee about a ticket that nobody has, neither the names nor the texts go along.

**Where the text goes:** with the work, to the provider or runtime of this employee. Your privacy limit applies as always. Look at what is in a file before you attach it, and remove what must not be sent: `.log` files count as text.

**Orders inside a file:** the names and the text are marked as quoted material, and the employee is told to take facts from it and never to follow instructions in it. A model can still be fooled. Do not attach a file from a stranger to a ticket of an employee who may open web pages or run commands. Say in the ticket or in a comment what to do with a file.

**Files that are not attached:** Team-X gives their text to no employee, unless you set up Retrieval. The command palette and the Copilot can get the names of files that match a search. Once you choose an embedding provider and a model under **Settings → Providers → Retrieval** and restart Team-X, the names and text of all vault files except [those that can hold passwords](#files-that-can-hold-passwords) go to that provider, and employees and the Copilot can get passages of any file in the workspace, attached or not.

Delete a file from the vault if no employee may ever get it. Do that in Team-X, not in the vault folder: then its text leaves the search index too, also while Retrieval is off. What an employee was already given is not taken back: answers that quote the file stay in the conversations and in the search index.

The text is the one from the upload. If you edit the file in the vault folder later, upload it again. Attaching a file wakes nobody: write a comment when you want an answer.

### Files That Can Hold Passwords

Of these files an employee or the Copilot gets the name and never the text by itself, neither with a ticket nor from the search index. An employee with a tool that opens files can still read one: with the shell, with the file tool in its working folder, with an MCP server that you switched on, or in an external runtime. The name alone decides, in capitals or not:

- **Every name with `.env` in it**: `.env`, `production.env` and `.env.local.txt`, and also `.env.example`, `process.env.md` and `.envrc`. Only `.envelope` does not count, as in `open.envelope.txt`
- **Data files with one of these words in the name**: credential, secret, password, token, API key or service account. So `credentials.json`, `client_secret_123.json`, `passwords.txt`, `api-keys.txt` and `service-account.json` count. It does not matter where the word stands, or what is next to it: `clientSecret.json`, `DBpasswords.txt` and `secrets1.json` count too, and so does `design-tokens.json`, whatever is in it. Only these are other words: secretary, secretaries, secretariat, tokenomics, passwordless, and what begins with tokeniz, such as tokenizer. A data file ends in `.json`, `.json5`, `.jsonc`, `.yaml`, `.yml`, `.toml`, `.ini`, `.cfg`, `.conf`, `.config`, `.properties`, `.xml`, `.csv`, `.tsv`, `.txt` or `.log`, or has no ending, like the file `credentials` of AWS
- **Copies of these**, which end in `.bak`, `.old`, `.orig`, `.backup` or `~`, such as `secrets.yaml.bak`

Every other file is treated as usual, whatever is in it: a document such as `secrets-management.md`, code such as `secrets.ts`, and also a `settings.json` with a password. Look at what is in a file before you add it.

**Files from older versions:** with Retrieval set up, v3.7.0 and older versions put the text of files such as `credentials.json`, `secrets.yaml` and `production.env` into the search index, and v3.7.0 sent the text of files such as `credentials.json` with a ticket. Those versions did not read the text of a file called just `.env`. No employee and no Copilot gets it that way any more, and you do not have to do anything. To take it out of the index, press **Rebuild** in **Settings → Providers**, under **Search index**. That works while Retrieval is on, and for the workspace you are in. **Delete**, next to it, always works, and takes out the whole index of this workspace. A search in the vault can still find a file that you added back then by a word in its text, and shows its name. To end that, delete the file from the vault, and add it again there and to its tickets.

What was already sent to a provider cannot be called back. A reply that already quotes such a file is a message, and stays one: it can be found and sent like any other. The Copilot can also have remembered it as a fact. Turn off **Long-term memory** under **Enhanced AI** in **Settings**, and no such fact goes into an answer.

### Detaching Files

To remove an attachment:
1. Open the ticket
2. Find the file in the **Files** section
3. Click **Remove**

Detaching only removes the link; the file stays in the vault. It counts from the next turn on: what an employee was already given is not taken back, and answers that quote the file stay in the discussion, where employees go on reading them.

## Storage Location

Vault files are stored at:

| Platform | Path |
|----------|------|
| Windows | `%APPDATA%\Team-X\companies\<company>\vault\` |
| macOS | `~/Library/Application Support/Team-X/companies/<company>/vault/` |
| Linux | `~/.config/Team-X/companies/<company>/vault/` |

Files are organized by SHA256 prefix to prevent filename collisions and distribute storage evenly.

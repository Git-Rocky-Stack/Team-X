# Backup and Restore

Team-X keeps everything on this machine: one database, and one folder of vault files per workspace. A backup copies all of it into a dated folder that you can keep, move or restore.

## Make a backup

1. Open **Settings**, then **Data**.
2. Under **Backup and restore**, press **Create backup**.

You can keep working while it runs. **Backup made** lights when it is done. If a backup cannot be finished, Team-X says why and removes what it had copied, so every backup in the list is complete.

Team-X does not make backups on its own.

## What a backup holds

| Data | In the backup |
|------|----------|
| Workspaces, employees and the org chart | Yes |
| Conversations, meetings and minutes | Yes |
| Tickets, projects and goals | Yes |
| Vault files | Yes |
| Telemetry and the audit log | Yes |
| Provider settings | Yes, without the keys |
| API keys and other secrets | **No.** They stay in the system keychain. |
| Model files for local models | **No.** Download them again, or copy them yourself. |

## Restore a backup

> **Warning:** Restoring replaces every workspace and every vault file with what the backup holds. Anything newer is gone. If you may want it, make a backup first.

1. Open **Settings**, then **Data**.
2. Find the backup in the list and press **Restore**.
3. Press **Replace and restart**.

Team-X closes, puts the backup in place, and opens again. It checks the backup first: every file has to be there, and unchanged. If something is missing, damaged or made by a newer version of Team-X, nothing is changed and Team-X tells you so. A backup from an older version is upgraded before it replaces anything.

Older versions could leave a vault file out of a backup without saying so. If yours did, Team-X keeps the copy of that file you have now, and tells you after the restore about any file that is in neither place.

If another program holds on to a file, Team-X may say that restoring could not be finished, and not open. Nothing is lost. Close the other program and start Team-X again.

## Where backups are kept

Each backup is a folder named after the time it was made, for example `backup-2026-12-23T14-05-09`.

| Platform | Folder |
|----------|-------------------|
| Windows | `%APPDATA%\Team-X\backups` |
| macOS | `~/Library/Application Support/Team-X/backups` |
| Linux | `~/.config/Team-X/backups` |

Inside are `team-x.sqlite` (the database), `companies` (the vault files) and `manifest.json` (when it was made, by which version, and a list of everything in it).

## Move to another machine

The other machine can run another system: a backup made on Windows can be restored on macOS or Linux, and the other way around.

1. Copy the whole backup folder to an external drive or a synced folder. Wait for a synced folder to finish: Team-X does not restore a backup with missing files.
2. Install Team-X on the other machine and open it once.
3. Copy the backup folder into that machine's `backups` folder, listed above.
4. Restore it from **Settings**, **Data**.
5. Enter your API keys again under **Settings**, **Providers**.

## Good habits

- Back up before an update, an import, or deleting a workspace.
- Keep a copy somewhere other than this machine. A backup on the same disk does not survive losing the disk.
- A backup is not encrypted. Store copies where you would store the work itself.

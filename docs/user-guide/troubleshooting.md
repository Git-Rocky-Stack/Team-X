# Troubleshooting Guide

**Solutions to common issues in Team-X**

---

## Table of Contents

1. [Installation Issues](#installation-issues)
2. [Runtime & Agent Issues](#runtime--agent-issues)
3. [Provider Connection Issues](#provider-connection-issues)
4. [Employee & Ticket Issues](#employee--ticket-issues)
5. [Budget & Billing Issues](#budget--billing-issues)
6. [Performance Issues](#performance-issues)
7. [File & Workspace Issues](#file--workspace-issues)
8. [Advanced Diagnostics](#advanced-diagnostics)

---

## Installation Issues

### Team-X installer won't open

**Symptoms:**
- Double-clicking installer does nothing
- Installer window opens but freezes
- "Corrupted installer" error message

**Solutions:**

1. **Verify download:**
   ```
   Check file size matches download page
   Re-download from github.com/Git-Rocky-Stack/Team-X/releases
   ```

2. **Run as administrator:**
   - **Windows:** Right-click → "Run as administrator"
   - **macOS:** See [macOS does not open Team-X](#macos-does-not-open-team-x)

3. **Disable antivirus temporarily:**
   - Antivirus may block installer
   - Add Team-X to antivirus exceptions
   - Retry installation

4. **Check system requirements:**
   - **Windows:** Windows 10/11 (64-bit)
   - **macOS:** macOS 13+ (Ventura or later)
   - **Linux:** Ubuntu 20.04+, Debian 11+

**Still not working?** Try the portable version (no installation required).

---

### macOS does not open Team-X

Team-X has no Apple certificate yet, so macOS stops the first start of every download. Do not press **Move to Trash**. What to do instead depends on what the window says. The words here are those of macOS 15 and 26.

**First, check the download.** Run this in Terminal and compare the result with `SHA256SUMS.txt` on the release page:

```
shasum -a 256 ~/Downloads/Team-X-*.dmg
```

If the two differ, delete the file and download it again.

**"Team-X" Not Opened. Apple could not verify "Team-X" is free of malware that may harm your Mac or compromise your privacy.**

1. Press **Done**.
2. Open **System Settings → Privacy & Security** and scroll down to **Security**.
3. Next to '"Team-X" was blocked to protect your Mac', press **Open Anyway**.
4. Press **Open Anyway** again and enter the name and password of an administrator.

**"Team-X" is damaged and can't be opened. You should move it to the Trash.**

This is v3.6.0 on a Mac with Apple Silicon. If the checksum is right, the download is fine: the app was built with an incomplete signature, and macOS offers no **Open Anyway** for that.

If a later version says this, do not run the command below. Delete the app and download it again.

1. Press **Cancel**.
2. Run this in Terminal. It takes the download mark off Team-X, and off nothing else:
   ```
   xattr -dr com.apple.quarantine /Applications/Team-X.app
   ```
3. Open Team-X.

---

### Installation completes but app won't launch

**Symptoms:**
- Installation succeeds
- Opening Team-X does nothing
- App crashes immediately on launch

**Solutions:**

1. **Clear corrupted cache:**
   ```
   Delete cache directory:
   - Windows: %APPDATA%/Team-X/Cache
   - macOS: ~/Library/Application Support/Team-X/Cache
   - Linux: ~/.config/Team-X/Cache
   ```

2. **Update graphics drivers:**
   - Team-X uses GPU acceleration
   - Update drivers from GPU manufacturer
   - NVIDIA: nvidia.com/drivers
   - AMD: amd.com/support
   - Intel: intel.com/support

3. **Disable GPU acceleration:**
   - Launch with flag: `Team-X.exe --disable-gpu`

---

## Runtime & Agent Issues

### Agent stuck in "Running" state

**Symptoms:**
- Agent shows "Running" for > 30 minutes
- No new messages in agent stream
- Provider not responding

**Solutions:**

1. **Check the run:**
   - Open the ticket or the chat and look for an error message
   - Check provider status (may be down)

2. **Wait longer for complex tasks:**
   - Large code generation: 10-30 minutes
   - Data analysis: 5-20 minutes
   - Architecture planning: 15-40 minutes

3. **Cancel the run:**
   - A command palette run or a question to the Copilot: click **Stop** in the palette, or in the Copilot's conversation in Chat
   - An employee's reply: click **Stop** in the chat with that employee

4. **Review run logs:**
   - Agent run log shows where agent got stuck
   - Look for: timeouts, API errors, provider failures

5. **Prevent future stuck runs:**
   - Set **Seconds per run** in Settings → Agents → Run limits
   - Keep a second provider set up, so you can switch an employee over

---

### Agent run failed with error

**Symptoms:**
- Agent stopped with error message
- Ticket shows "Failed" status
- No work completed

**Common errors and solutions:**

**"The budget is used up"**
- **Cause:** A budget in Autonomy → Budgets has reached its cap
- **Solution:**
  1. Look for a waiting request: Autonomy → Approvals
  2. Raise the cap: Autonomy → Budgets
  3. If a command palette run stopped early, raise **Steps per run** or **Tokens per run** in Settings → Agents → Run limits

**Error: "provider_timeout"**
- **Cause:** Provider API not responding
- **Solution:**
  1. Check provider status page
  2. Retry with backup provider

**Error: "runtime_disconnected"**
- **Cause:** External runtime (bash, node) disconnected
- **Solution:**
  1. Check the session: Autonomy → Runtimes → Running now
  2. Check runtime process (may have crashed)
  3. Verify runtime configuration

**Error: "mcp_server_timeout"**
- **Cause:** MCP server not responding
- **Solution:**
  1. Switch the server off and on: Settings → Extensions → MCP servers
  2. Check MCP server logs for errors
  3. Verify MCP server configuration

**Error: "tool_execution_failed"**
- **Cause:** Agent tool call failed (file write, bash command, etc.)
- **Solution:**
  1. Review agent run log for specific error
  2. Check file permissions (write access)
  3. Verify command syntax
  4. Provide feedback to agent in ticket thread

---

### Agent produced incorrect output

**Symptoms:**
- Agent completed task but output is wrong
- Code has bugs
- Analysis missed requirements

**Solutions:**

1. **Review the agent run log:**
   - Check if agent misunderstood requirements
   - Look for missing context or unclear instructions

2. **Provide corrective feedback:**
   ```
   In the ticket thread, write:
   "The component is missing the hover state mentioned in requirements.
   Please add hover:bg-blue-600 to the button class."
   ```

3. **Resume agent with feedback:**
   - Agent reads feedback and corrects work
   - No need to create new ticket

4. **Improve ticket descriptions:**
   - Be more specific with requirements
   - Provide examples of expected output
   - Include constraints and edge cases

5. **Add participants for review:**
   - Add senior engineer as participant
   - Participant reviews before agent marks done

---

## Provider Connection Issues

### "401 Unauthorized" error

**Symptoms:**
- Provider returns 401 error
- Agent cannot connect to Anthropic/OpenAI

**Solutions:**

1. **Verify API key:**
   - Settings → Providers → **Configure** → API key, then **Save key**
   - Regenerate key from provider dashboard
   - Copy and paste key (no extra spaces)

2. **Check key expiration:**
   - Some keys have expiration dates
   - Regenerate if expired

3. **Verify key permissions:**
   - Key must have API access
   - Check provider dashboard for key permissions

---

### "429 Rate Limited" error

**Symptoms:**
- Provider returns 429 error
- "Too many requests" message
- Agent unable to continue

**Solutions:**

1. **Wait and retry:**
   - Rate limits reset after 1 minute (typically)
   - Wait 60 seconds then retry

2. **Reduce concurrency:**
   - Fewer simultaneous agent runs
   - Stagger ticket start times

3. **Upgrade provider tier:**
   - Higher tiers have increased rate limits
   - Check provider pricing for details

4. **Use multiple provider accounts:**
   - Add backup API keys
   - Distribute load across keys

---

### "503 Service Unavailable" error

**Symptoms:**
- Provider returns 503 error
- Provider status page shows outage

**Solutions:**

1. **Check provider status:**
   - Anthropic: [status.anthropic.com](https://status.anthropic.com)
   - OpenAI: [status.openai.com](https://status.openai.com)

2. **Switch to backup provider:**
   - Set up and switch on a second provider in Settings → Providers
   - Team-X does not switch providers during a run; retry the work after the change

3. **Wait for provider recovery:**
   - Most outages resolved within 1 hour
   - Monitor provider status page

4. **Use Ollama local:**
   - No external dependency
   - Works during provider outages

---

### Answers from Ollama stop early or forget the task

**Symptoms:**
- A reply ends in the middle of a sentence
- An employee forgets what the ticket asked for

**Solution:** Ollama is running with too little context. Set it to 16,384 tokens or more, as described in [Give Ollama enough context](configuring-providers.md#give-ollama-enough-context).

---

## Employee & Ticket Issues

### Ticket stuck in "Blocked" status

**Symptoms:**
- Ticket shows "Blocked" indefinitely

**Solutions:**

1. **Find out why:**
   - Open the ticket and read the **Discussion**
   - Answer the question or fix the cause in a comment

2. **Unblock it:**
   - Change **Status** to **Open** or **In progress**, or drag the card to another column

3. **Hand it over:**
   - Change **Assignee** if someone else should take the work

---

### Cannot add participant to ticket

**Symptoms:**
- Participant not receiving notifications
- Participant not showing in ticket

**Solutions:**

1. **Verify participant is employee:**
   - Only employees can be participants
   - Hire employee first if needed

2. **Check the workspace:**
   - An employee can only join tickets in their own workspace

3. **Re-add participant:**
   - Remove and re-add participant
   - Forces participant wake

---

## Budget & Billing Issues

### Budget exhausted unexpectedly

**Symptoms:**
- Work on a ticket is refused because a budget is used up
- Monthly budget exceeded early in month

**Solutions:**

1. **Review spend breakdown:**
   - Autonomy → Budgets → Charges
   - Telemetry → Employees shows who spent the most

2. **Check for runaway agents:**
   - Dashboard → Mission Control → Agent runs: look for long runs
   - Stop them if stuck

3. **Review routine costs:**
   - Autonomy → Routines: see what runs, and how often
   - Switch off **Run on schedule**, or edit the routine to run less often

4. **Approve budget override:**
   - Autonomy → Approvals → Review override request
   - Approve if legitimate spend

5. **Adjust budgets:**
   - Raise the monthly cap if needed
   - Give an employee, runtime or routine its own lower cap

---

### Charges seem too high

**Symptoms:**
- Spend higher than expected
- Cannot explain costs

**Solutions:**

1. **Review Copilot cost insights:**
   - Open the Copilot drawer and set **Category** to Cost

2. **Check provider costs:**
   - Telemetry → Cost
   - Compare token usage vs. expected

3. **Review agent run logs:**
   - Look for repeated failed attempts (retries cost money)
   - Check for unnecessary tool calls

4. **Optimize provider selection:**
   - Use cheaper models for routine tasks
   - Reserve expensive models for complex work

5. **Set aggressive budgets:**
   - A lower **Warn at, percent** tells you about overspend early
   - Monthly cap prevents runaway spend

---

## Performance Issues

### Team-X running slowly

**Symptoms:**
- Lagging UI
- Slow panel switching
- Delayed updates

**Solutions:**

1. **Check CPU/memory usage:**
   - Open Task Manager / Activity Monitor
   - Team-X should use < 500MB RAM normally
   - Restart if using > 2GB RAM (memory leak)

2. **Turn off animation:**
   - Switch on "reduce motion" in your operating system; Team-X follows it

3. **Reduce concurrent agent runs:**
   - Each active run consumes resources
   - Settings → App → Performance: set **Work at once** to **Lean**

---

### High memory usage

**Symptoms:**
- Team-X using > 2GB RAM
- System slows down when Team-X open

**Solutions:**

1. **Restart Team-X:**
   - Memory leaks accumulate over time
   - Daily restart recommended

2. **Reduce concurrent agent runs:**
   - Each run holds conversation context in memory
   - Limit concurrent runs

3. **Disable unnecessary features:**
   - Switch off Copilot if not needed (Settings → Agents → Copilot)
   - Switch off routines you do not need (Autonomy → Routines)

---

## File & Workspace Issues

### Files not saving

**Symptoms:**
- Agent reports file saved but file not found
- Write operations fail silently

**Solutions:**

1. **Check approval workflow:**
   - Write operations may require approval
   - Autonomy → Approvals → Review pending approvals
   - Approve write operations

2. **Check disk space:**
   - Verify sufficient space on target drive
   - Free up space if needed

3. **Check file permissions:**
   - Verify Team-X has write access to directory
   - Check file is not read-only
   - Check directory is not locked by another process

4. **Review Audit Trail:**
   - Open **Audit** and filter by event type
   - Check if file operation failed
   - Look for error messages

5. **Manually save file:**
   - Copy content from agent artifact
   - Manually save to target location
   - Report bug if this works (approval workflow issue)

---

### Workspace data corrupted

**Symptoms:**
- Crashes when opening workspace
- Missing tickets or employees
- Data inconsistencies

**Solutions:**

1. **Restore from backup:**
   - Open **Settings**, **Data**
   - Press **Restore** next to a backup made before the problem, then **Replace and restart**
   - Team-X does not make backups on its own, so this needs one that you made

2. **Export and reimport:**
   - Settings → Data → **Export workspace**
   - Import the file under **Import** on the same tab

3. **Open a GitHub issue:**
   - Describe the symptoms; see [Open a GitHub issue](#open-a-github-issue)
   - Back up your data before attempting repairs

---

## Advanced Diagnostics

### Run Doctor for health check

**Doctor** provides comprehensive system health check:

**Navigate to:** Autonomy → Doctor. The checks run when the tab opens.

**Doctor report includes:**
- Database integrity
- Recovery readiness
- Runtime posture
- Secrets status
- Provider health
- MCP health
- Budget blockers

Problems are listed under **Findings** and the rest under **Passed**. Click **Check Again** after a fix.

---

### Reset Team-X to factory settings

**Last resort: Reset Team-X (loses all local data):**

**Warning:** This deletes all workspace data, employees, tickets, and settings. Only do this if:

- No other solutions work
- You have a backup to restore
- Starting fresh is acceptable

**Steps:**

1. **Close Team-X completely**

2. **Delete application data:**
   - **Windows:** Delete `%APPDATA%/Team-X/`
   - **macOS:** Delete `~/Library/Application Support/Team-X/`
   - **Linux:** Delete `~/.config/Team-X/`

3. **Reinstall Team-X:**
   - Download fresh installer
   - Install and create new workspace

4. **Restore from backup (if available):**
   - Copy the backup folder into the new installation, then restore it from **Settings**, **Data**. See [Backup and Restore](./backup-and-restore.md#move-to-another-machine)

---

## Still Need Help?

### Open a GitHub issue

Team-X is open-source and community-supported; there is no support email or hosted help desk. Bugs and reproducible issues go in the issue tracker:

**Issues:** [github.com/Git-Rocky-Stack/Team-X/issues](https://github.com/Git-Rocky-Stack/Team-X/issues)

**Include with your report:**
- Operating system and version
- Team-X version (shown at the bottom of the window)
- Detailed description of issue
- Steps to reproduce (if applicable)
- The error text you saw
- Screenshots (if visual issue)

### Community Support

- **Discussions:** [github.com/Git-Rocky-Stack/Team-X/discussions](https://github.com/Git-Rocky-Stack/Team-X/discussions): Q&A, ideas, show-and-tell

### Documentation

- **Comprehensive User Guide:** [Full documentation](./comprehensive-user-guide.md)
- **Quick Start Guide:** [Get started in 15 minutes](./getting-started/quick-start.md)
- **FAQ:** [Frequently asked questions](./faq.md)
- **Scenarios:** [Real-world examples](./scenarios/)

---

*Last updated: 2026-12-29*

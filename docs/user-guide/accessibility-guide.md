# Accessibility Guide

**Making Team-X usable for everyone**

---

## Overview

Team-X is committed to accessibility. This guide covers the accessibility features, how to use them, and best practices for creating inclusive content.

---

## Table of Contents

1. [Accessibility Features](#accessibility-features)
2. [Keyboard Navigation](#keyboard-navigation)
3. [Screen Reader Support](#screen-reader-support)
4. [Visual Accessibility](#visual-accessibility)
5. [Cognitive Accessibility](#cognitive-accessibility)
6. [Motor Accessibility](#motor-accessibility)
7. [Creating Accessible Content](#creating-accessible-content)
8. [Testing Accessibility](#testing-accessibility)
9. [Accessibility Standards](#accessibility-standards)

---

## Accessibility Features

### Built-In Features

| Feature | Description | How to Enable |
|---------|-------------|---------------|
| **Keyboard Navigation** | Full keyboard control | Default (always on) |
| **Screen Reader Support** | Named controls, landmarks, and announced errors | Default (always on) |
| **Two finishes** | Dark (default) and light; displays stay dark in both | **Light** key in the top bar |
| **UI Zoom** | Scale the whole interface | View menu: `Ctrl/Cmd + =`, `Ctrl/Cmd + -`, `Ctrl/Cmd + 0` reset |
| **Focus Indicators** | Visible focus on controls | Default (always on) |
| **Skip link** | **Skip to content** jumps past the top bar | First `Tab` in the window |
| **Status in words** | Every status lamp has a word next to it, never color alone | Default (always on) |
| **ARIA Labels** | Contextual labels | Default (always on) |
| **Error Announcements** | Screen reader error alerts | Default (always on) |
| **Reduced Motion** | Animation is switched off | Honors the OS `prefers-reduced-motion` setting |

### Platform-Specific

| Platform | Screen Reader | Notes |
|----------|---------------|-------|
| **Windows** | NVDA (free), JAWS (paid) | NVDA recommended |
| **macOS** | VoiceOver (built-in) | `Cmd+F5` to enable |
| **Linux** | Orca (built-in) | Check distro documentation |

---

## Keyboard Navigation

### Global Shortcuts

Team-X keeps its global keyboard surface deliberately small. Two shortcuts work from anywhere; everything else is reached through the Command Palette or by standard focus navigation:

| Action | Shortcut |
|--------|----------|
| Open the Command Palette | `Ctrl+K` / `Cmd+K` |
| Open the Copilot drawer | `Ctrl+Shift+K` / `Cmd+Shift+K` |
| Move focus forward / back | `Tab` / `Shift+Tab` |
| Navigate a list or menu | `↑` / `↓` |
| Activate the focused control | `Enter` / `Space` |
| Dismiss a palette, menu, or dialog | `Esc` |

Inside the Command Palette, `↑` / `↓` browse your command history and `Esc` closes it. Where a view uses drag and drop, a menu does the same job: change a ticket's **Status** in the open ticket, and a person's **Reports to** in the org chart. For the complete, authoritative list, see [keyboard-shortcuts.md](./keyboard-shortcuts.md).

### Tab Order

The tab order follows the visual layout (left-to-right, top-to-bottom):

```
Typical tab sequence:
1. Skip to content
2. Top bar
3. Left rail (views)
4. The open view
5. Team rail
6. System lamps
```

**Focus Indicators:**

The control with keyboard focus shows a 2-pixel outline. Text fields show a cyan ring.

### Keyboard Shortcuts Reference

See [keyboard-shortcuts.md](./keyboard-shortcuts.md) for the complete, authoritative list. The global surface is intentionally minimal; the Command Palette (`Ctrl+K` / `Cmd+K`) is the primary keyboard entry point, so most actions are reached by typing a command or by tabbing to a control and pressing `Enter`.

---

## Screen Reader Support

### Supported Screen Readers

Team-X uses standard web roles and labels, so it works with the screen reader on your system: NVDA, JAWS or Narrator on Windows, VoiceOver on macOS, Orca on Linux. We do not publish test results for each one. If something reads badly, please [report it](#report-accessibility-issues).

### Screen Reader Announcements

- **Regions:** the left rail is named "Views", the right rail "Team", and the bottom strip "System status"
- **Status:** every lamp is read as its word, such as "Blocked" or "Done"
- **Warnings:** the number of system warnings nobody has acknowledged yet
- **Counts:** changes to the queue count and to how many employees are working
- **Errors:** failed saves and failed runs are announced as alerts

There are no settings for how much is announced. Use your screen reader's own verbosity settings.

---

## Visual Accessibility

### Contrast and themes

There is no separate high-contrast mode. The **Light** key in the top bar switches between two finishes:

- **Dark** (default): light text on dark metal.
- **Light**: dark text on light metal. Displays stay dark, so numbers and lamps look the same in both.

### Color Blindness

Color is never the only signal:

- Every status lamp has a word next to it, such as Working, Blocked or Done
- Buttons are words, not icons
- An unacknowledged warning blinks as well as changing color

### Text Scaling

The whole interface scales through the standard **View** menu zoom:

| Shortcut | Action |
|----------|--------|
| `Ctrl/Cmd + =` | Zoom in |
| `Ctrl/Cmd + -` | Zoom out |
| `Ctrl/Cmd + 0` | Reset to 100% |

Zoom applies to the whole interface: text, lamps, and readouts.

### Reduced Motion

Team-X honors the operating-system **reduce motion** preference
(`prefers-reduced-motion`). When it is on, nothing animates. A warning that would
blink shows the word **New** instead.
There is no separate in-app setting to manage; set it once at the OS level:

- **Windows:** Settings → Accessibility → Visual effects → Animation effects (off)
- **macOS:** System Settings → Accessibility → Display → Reduce motion
- **Linux:** depends on desktop environment (e.g. GNOME → Accessibility → Reduce animation)

---

## Cognitive Accessibility

### Clear Language

**Writing accessible content:**

```
✅ Good:
"Create a ticket to assign work to employees"

❌ Avoid:
"Leverage the ticket creation paradigm to facilitate
delegation of operational responsibilities to AI agents"
```

**Guidelines:**

- Use simple, direct language
- Avoid jargon when possible
- Define technical terms on first use
- Use active voice
- One idea per sentence
- Break long content into sections

### Consistent Navigation

**Navigation structure:**

```
Left rail (always present):
├── Dashboard
├── Autonomy
├── Org
├── Projects
├── Tickets
├── Meetings
├── Chat
├── Files
├── Telemetry
├── Audit
├── Models
├── Settings
└── User Guide

Each view has the same layout:
- Header with title and actions
- Main content area
- Details open in a drawer on the right
```

### Predictable Interactions

**Consistent patterns:**

| Action | Result | Consistent Across |
|--------|--------|-------------------|
| Click button | Action executes | All panels |
| `Esc` | Close/back | All modals |
| `Ctrl/Cmd+Enter` | Send | Chat, tickets, meetings, Ask the Copilot |
| `Tab` | Next field | All forms |
| Delete, archive, fire | Asks for a second step first | Everywhere |

---

## Motor Accessibility

### Input Methods

**Mouse alternatives:**

- **Keyboard only:** Tab to a control and press `Enter` or `Space`
- **Voice control:** Dictate commands (Windows Speech Recognition, Dragon)
- **Eye tracking:** Calibrate for dwell clicking

**Voice control (OS-level tools such as Windows Speech Recognition or Dragon):**

Because the whole app is drivable from two shortcuts and the command palette,
voice workflows reduce to pressing `Ctrl+K` (say "press control K") and then
dictating the command itself: "create a ticket for the login bug",
"show settings", "hire an engineer". Dialogs close with "press escape".

### Click Targets

Most buttons are 32 to 40 pixels high. To make every target larger, zoom the interface from the **View** menu (`Ctrl/Cmd + =`).

### Physical Accessibility

Team-X has no accessibility settings page of its own. It works with the sticky keys, pointer and scroll settings of your operating system.

---

## Creating Accessible Content

### Ticket Descriptions

**Accessible ticket format:**

```
Title: Fix login bug for SAML users

Description:
**Problem**
Users cannot login when using SAML authentication.
Error message: "Authentication failed"

**Steps to Reproduce**
1. Go to login page
2. Click "Login with SAML"
3. Enter credentials
4. Click submit

**Expected Behavior**
User should be logged in and redirected to dashboard

**Actual Behavior**
Error message appears, user not logged in

**Impact**
Critical: blocks all SAML users

**Acceptance Criteria**
- [ ] SAML login works
- [ ] Error handling improved
- [ ] User redirected correctly
```

### Agent Artifacts

**Accessible artifact format:**

```
Include in deliverables:
- Plain text description (what this file does)
- Code comments (explaining complex logic)
- Readme files (how to use)
- Examples (concrete usage)

Bad: Just code with no context

Good: Code + comments + documentation + examples
```

### Meeting Notes

**Accessible meeting format:**

```
Meeting: Daily Standup
Date: 2026-05-03
Attendees: Alex, Jamie, Sam

**What I did yesterday**
- Fixed login bug (ticket #42)
- Reviewed PR #123
- Wrote documentation

**What I'll do today**
- Start ticket #44 (API integration)
- Attend design review at 2pm

**Blockers**
- None

**Announcements**
- Team lunch tomorrow at noon
```

---

## Testing Accessibility

### Manual Testing Checklist

```
Keyboard Navigation:
□ Can navigate entire app without mouse
□ Tab order is logical
□ Focus indicators visible
□ Skip links work
□ All functions accessible via keyboard

Screen Reader:
□ All elements announced clearly
□ Dynamic updates announced
□ Error messages announced
□ Form labels announced
□ Lists announce item count

Visual:
□ Text contrast ≥ 4.5:1
□ Interactive elements ≥ 3:1
□ Color not only indicator
□ Text scalable to 200%
□ Both finishes readable

Cognitive:
□ Language clear and simple
□ Instructions provided
□ Errors explained clearly
□ Help available
□ Consistent navigation
```

### Automated Testing

Team-X is a desktop app, so browser extensions such as axe DevTools and WAVE cannot scan it. Use a screen reader, or the developer tools in the **View** menu.

### User Testing

**Include users with disabilities:**

```
Recruitment:
- Contact disability organizations
- Post on accessibility forums
- Reach out to local groups

Compensation:
- Pay participants fairly
- Offer free software access
- Provide flexible scheduling

Testing:
- Observe users using product
- Note frustrations and workarounds
- Collect feedback on specific features
```

---

## Accessibility Standards

We have no published audit of Team-X against WCAG or Section 508, so we do not claim conformance with either. This guide describes what the app does.

---

## Getting Help with Accessibility

### Report Accessibility Issues

**If you encounter accessibility barriers:**

```
Open an issue at: github.com/Git-Rocky-Stack/Team-X/issues
Apply the `accessibility` label.

Include:
- Your assistive technology (screen reader, etc.)
- The feature or page you're trying to use
- What happened vs. what you expected
- Steps to reproduce the issue
```

### Request Accommodations

**If you need specific accommodations:**

```
Open a discussion at: github.com/Git-Rocky-Stack/Team-X/discussions
Tag with `accessibility`.

Common accommodations:
- Alternative formats for documentation
- Extended support for onboarding
- Custom keyboard shortcut configurations
- Screen reader-specific training
```

### Community Resources

**Accessibility communities:**

- [WebAIM](https://webaim.org): Web accessibility resources
- [A11Y Project](https://www.a11yproject.com): Accessibility checklist
- [NVDA Community](https://www.nvaccess.org): NVDA screen reader

---

**Commitment:** Team-X is committed to continuous accessibility improvement. We welcome feedback and work to make our product usable for everyone.

---

*Last updated: 2026-05-03*

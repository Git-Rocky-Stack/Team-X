# Design System: Team-X

**Direction:** Solid State
**Status:** Canonical. Governs every surface of the desktop app.
**Adopted:** 2026-12-23, replacing Command Console / Carbon Pro (2026-06-10 to 2026-12-23)

Team-X is a rack of well-made instruments that runs a company. You read displays, you press keys, lamps tell you when something needs you. Nothing on the panel is there to decorate it.

The recipes live in `apps/desktop/src/renderer/src/styles/globals.css` and the scales in `apps/desktop/src/renderer/tailwind.config.ts`. This document says what they are for. When the two disagree, fix one of them in the same change.

---

## The five rules

1. **Four materials.** Everything on screen is a plate, a tray, a glass or a pad. The material decides the type, the colour and what the thing is for.
2. **Words, not glyphs.** No icons, emoji, arrows, chevrons, check marks, bullets or em dashes anywhere a person can read. A control says what it does. A state says what it is. A missing value is a word ("None", "Not set"), never a dash.
3. **Colour is light.** Metal and rubber are neutral. Colour only comes from something lit: a display, a lamp, a meter, the one lit key.
4. **One lit key.** Each view or dialog has at most one blue key, and it is what the screen is asking for.
5. **Say it once.** A title, at most one sentence, then the thing itself. If a label, a count or a panel does not change what someone does next, it is not there.

---

## Materials

| Material | Class | What it is | What goes on it | Type |
|---|---|---|---|---|
| **Plate** | `.plate` | Brushed metal, screwed to a dark chassis | Titles, prose, forms, layout | Segoe UI |
| **Tray** | `.tray` | A shallow recess milled into a plate | Long reading text, code, grouped controls | Segoe UI |
| **Glass** | `.glass` | A lit display behind a lens | Data the app reports: lists, tables, streams | Cascadia Mono |
| **Pad** | `.pad` | A black rubber key in a well | Commands | Bold capitals |

**Plate.** Chassis shows between plates as a 4px seam. Nothing sits on bare chassis. Plates carry four screws, or one at each end when they are too shallow (`Plate`, `Screws`). A plate never contains another plate.

**Glass.** Black in both finishes. **Cyan is what the app reports. Amber is what you set**, so every field, select and date input is amber glass (`.field`, `.glass-amber`). A glass never contains another glass. Only headings and the leading value bloom (`.glow`); body text on glass stays crisp.

**Tray.** Anything read as paragraphs belongs on the plate or in a tray, through `RichText`. The one exception is your own message in a conversation, which is amber glass because you set it.

**Pad.** Black in both finishes. Inside a glass, keys are drawn by the display (soft keys), not made of rubber.

Hardware stays on metal and phosphor stays on glass. The same component changes with its surface: a lamp on a plate is a lens in a bezel, and on a glass it is an 8px dot of phosphor. The CSS does this; feature code does not choose.

---

## Finishes

| | Dark (`.dark`, default) | Light (`:root`) |
|---|---|---|
| Metal | Graphite `#3a3d41` to `#1d1f22` | Natural aluminum `#e0e2e5` to `#a6aaaf` |
| Chassis | `#08090a` | `#26282b` |
| Text on metal | `223 227 232`, muted `164 171 179` | `18 20 23`, muted `51 56 62` |

**Displays, keys, meters and lamps are the same in both finishes.** Silver equipment still has black displays. The light finish is a different metal, not an inversion.

---

## Colour

Text and signal colours are `R G B` channels that each surface redefines, so `text-foreground` is ink on metal and phosphor on glass with no extra class. Use the tokens; never write a hex value in a component.

| Token | Means |
|---|---|
| `foreground`, `muted-foreground` | Primary and secondary text on whatever surface it is on |
| `lit` | Selected, live, or the way forward |
| `go` | Finished, running, healthy |
| `hold` | Waiting for a person (blocked work included), or close to a limit |
| `fault` | Failed, or destructive |
| `ring` | Keyboard focus |
| `hairline`, `hairline-strong` | Rules between rows |

**Red means fault or destruction, and nothing else.** The former brand red `#AA2024` is retired from the interface.

### Lamps

| Lamp | Means |
|---|---|
| Green | Finished, running, healthy |
| Amber | Waiting for a person: an approval, blocked work, unread messages |
| Red | Failed |
| Blue | Live right now |
| Unlit | Idle, not started, or nothing to report |
| Blinking | Needs a person and has not been acknowledged |

A lamp always has its word beside it (`Lamp`, `LampRow`). Colour is never the only signal. A lamp that never changes is decoration: remove it. The same state lights the same lamp on every screen, so states take theirs from `lib/work-labels.ts` and `lib/employee-labels.ts`. Loading is a steady blue lamp, because nobody has to act on it.

---

## Type

Two families, both already on Windows and bundled as metric-compatible designs for macOS and Linux (`styles/fonts`, SIL OFL).

- **Label:** `"Segoe UI", "Team-X Label"` (Selawik). Everything on metal and rubber.
- **Display:** `"Cascadia Mono", "Team-X Mono"`. Everything on glass, plus code.

| Role | Class | Size | Use |
|---|---|---|---|
| Title | `text-title` | 24 / 600 | The name of a view. One per view. |
| Heading | `text-heading` | 18 / 600 | The name of an open object: a ticket, a person, a dialog's subject |
| Body strong | `text-body-strong` | 14 / 600 | The name in a row |
| Body | `text-body` | 14 / 400 | Reading text |
| Body small | `text-body-sm` | 13 / 400 | Table cells, dense rows |
| Caption | `text-caption` | 12 / 400 | The line under a name, hints |
| Engraved | `text-engrave` | 12 / 700 capitals | Plate and dialog titles, cut into the metal |
| Silk | `text-silk` | 11 / 600 capitals | Field, column and lamp labels |
| Button | `text-button` | 11 / 700 capitals | Legends on pads |
| Code | `text-code`, `text-code-sm` | 13, 12 | Code and shortcuts |

- **Nothing is smaller than 12px except capital legends,** which are 11px, bold and spaced. At that size capitals are as tall as 14px lower case.
- Capitals come from the class, never from the text. Write labels in sentence case ("Reports to") and let the role style them.
- Numbers in columns are right-aligned and tabular (`.num`).
- Headline numbers are seven-segment amber digits (`Readout`). This is the one amber that reports: it is the one numeral the app uses for a total, and a digit window never sits inside a field or takes focus. A readout that opens something has its label underlined.

---

## Space

An 8px grid with a 4px half step. The Tailwind scale is replaced, not extended: `0, px, 0.5, 1, 2, 3, 4, 6, 8, 12, 16` (0 to 64px). `p-5` and `text-sm` compile to nothing, and `design-contract.test.ts` fails first.

| Distance | Where |
|---|---|
| 4px | Seams between plates; a label and its field |
| 8px | Parts of one thing: a lamp and its word, keys in a row |
| 12px | Fields in a grid, a title and its glass |
| 16px | Rows of a form, plate top and bottom, display edges |
| 24px | Sections within a plate |
| 32px | Plate left and right, clear of the screws |

Radii go by material: 2px for things on glass, 3px for plates, 4px for glass, 8px for keys and trays. Only lamps are round.

---

## How a view is built

```
rack
  SubTabs            when the area has more than one view
  ViewHeader         title, one sentence at most, view actions
  Plate              readouts, only when the numbers say something
  Plate title="..."  sections: a list, a table, a board, a form
```

- `ViewHeader` holds the only `text-title`. Its actions are `size="xs"`; one may be lit.
- A list is a `.glass` with `.display-row` rows and hairlines between them. A table is a `.data-table` in a glass.
- Plates side by side use `.rack-row`, with the same 4px seam.
- The last plate runs to the bottom of the bay.
- One of many choices is a `Segmented`. One of a few in a form is `RadioPads`. On or off is a push switch.
- Columns of work are the shared `Board`.
- The minimum window is 1024 by 720, and the two rails take 400 of it. There is one breakpoint, `xl` (1280): below it a row of four becomes two by two and a long row takes a second line. Only a table or the week may scroll sideways, inside its own glass.
- A row gives up its least useful part before it truncates its name.

### Every view has four states

Loading, empty, error and ready, using `ViewState` (a whole view) or `SubviewState` (inside a plate).

- **Empty** says what will appear here and, when there is one, offers the step that makes it appear.
- **Error** says what failed in plain words and has a Retry key. Show `errorMessage(error)`, never a raw exception.
- **Disabled** controls say why nearby if it is not obvious.

### Opening one thing

Selecting a row opens it in a drawer (`DetailSheet`) so the list stays in place. A meeting carries on while its drawer is closed.

Every panel is the same: `DetailHeader` (name, one line of facts, actions, Close), `DetailBody` (scrolls), optional `DetailFooter`, with `DetailSection` and `DetailFacts` inside.

### Forms

`FormDialog` with `Field`. Every field has a visible label. Optional is said in the label only when most fields are required. A hint is one short line. The lit key repeats the title's verb ("Schedule Work"), and reads "Scheduling…" while it works. An error stays in the form with what was typed. A time field appears once its date is set.

Deleting, archiving, ending and firing use `ConfirmButton` or a confirming dialog with an armed red key.

### Conversations

Chat, tickets and meetings share `Message` and `MessageComposer`. Ctrl Enter sends in all three. What was typed stays until it has been sent.

---

## Controls

| Control | Component | Notes |
|---|---|---|
| Lit key | `Button` (default) | One per view or dialog |
| Key | `Button variant="outline"` | Every other command |
| Legend only | `Button variant="ghost"` | Rare: a command beside a stronger one |
| Armed key | `Button variant="destructive"` | Destructive, after a confirmation |
| Latching key | `.pad-latch`, `.pad-on` | A slit in the key is lit while it is on |
| Push switch | `Switch` | Chrome collar, green slit |
| Fader | `<input type="range" className="brand-range">` | That class and nothing else |
| Field | `Input`, `Textarea`, `NativeSelect` | Amber glass. Selects and dates end in a `Set` key. |
| Meter | `Meter` | `level` is green, amber, red. `progress` is one cyan. |

Keyboard focus is always visible: a 2px outline in the surface's `ring`, or a cyan ring around a field.

---

## Motion

Motion shows that something happened. It never plays on its own.

| Event | What happens |
|---|---|
| A lamp comes on | Strikes and settles, 1.1s, once |
| Unacknowledged | Blinks once a second until acknowledged |
| Key pressed | Travels 1px, at once |
| Hover | Brightens, 120ms. The blue and the red key glow wider instead, so their white text keeps a contrast of 4.5 or more. With forced colours they get a 2px line |
| Dialog or menu | Rises 8px and fades in, 160ms. The command palette opens at once, because a shortcut opens it all day |
| Drawer | Slides 32px and fades in, 200ms |

Everything eases out. With reduced motion on, nothing animates, and every state still reads because every lamp has its word.

---

## Words

- Plain and short. "Mateo Reyes is not senior enough to manage Amara Osei."
- Sentence case for labels and sentences. Commands on keys are verb and object in title case ("Create Goal"); the key shows them in capitals.
- Names, not ids. A person's name and title, a ticket's title, "You" for the operator.
- Numbers get a unit and a plural that agrees ("1 ticket", "3 days").
- Join clauses with a comma or a full stop, never an em dash.
- `…` is allowed in one place: a command or state still under way.

---

## Never

- Icons, emoji, arrows, decorative symbols, avatar initials
- Em dashes in anything the app shows
- Gradient text, blurred glass, drop-shadow cards, purple
- A card inside a card, or a grid of identical cards standing in for a layout
- A lamp, meter or number that is not bound to real data
- A second lit key
- Red for anything that is not a fault or destructive
- A one-off visual recipe in a feature file. New ones go in `globals.css`, with a line here.
- The families deleted with the previous system: `faceplate`, `well`, `cap`, `hex`, `stripe`, stencil lamp tiles, the mission primitives and the chooser-selection tiers

`design-contract.test.ts`, `css-color-token-invariant.test.ts` and the cluster sweep tests enforce what a test can.

---

## Decisions

| Date | Decision | Why |
|---|---|---|
| 2026-06-10 | Command Console / Carbon Pro adopted | First design system for the app. Superseded below; its history is in git. |
| 2026-12-23 | **Solid State replaces Command Console** | Rocky disliked the previous look and asked for solid-state precision, with no glyphs, icons, em dashes or emoji, and gave the design direction to the implementer. |
| 2026-12-23 | Two typefaces instead of four | Archivo, Public Sans, Departure Mono and Iosevka gave every panel four voices. The material now decides between two. |
| 2026-12-23 | Red means fault only | Red used to mean live, brand, armed and fault, and needed a blink to tell them apart. Live is now blue and the lit key is blue. |
| 2026-12-23 | Amber for what you set, cyan for what the app reports | You can see what is editable without a border, an icon or a hover. |
| 2026-12-23 | Capital legends stay at 11px | Raising them to 12px made keys and columns wider without making them easier to read. All sentence text is 12px or more. |
| 2026-12-23 | Drawers for objects | Tickets, projects, goals, files and approvals opened in four different ways. Now the list stays put and one panel grammar covers them all. |
| 2026-12-23 | The website mirror is lifted | The earlier system required the Team-X website to copy the app exactly. The website still uses the previous look; moving it is a separate decision. |
| 2026-12-28 | Lit and armed keys glow wider on hover | Brightening took the white text on them down to a contrast of 3.8. Rocky chose the wider glow from a sample page, for both keys. |

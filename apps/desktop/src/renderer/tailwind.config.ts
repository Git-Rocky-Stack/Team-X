import type { Config } from 'tailwindcss';

/**
 * Tailwind config for the Team-X renderer (DESIGN.md).
 *
 * The scales below replace Tailwind's defaults instead of extending them, so
 * a stray `p-5`, `text-sm` or `bg-zinc-800` compiles to nothing.
 * `styles/design-contract.test.ts` fails before that can reach a screen.
 */

/** 8px grid with a 4px half step, a hairline and a 2px optical nudge. */
const SPACING = {
  0: '0px',
  px: '1px',
  0.5: '2px',
  1: '4px',
  2: '8px',
  3: '12px',
  4: '16px',
  6: '24px',
  8: '32px',
  12: '48px',
  16: '64px',
} as const;

/** Text and signal colors are `R G B` channels that each surface redefines (globals.css). */
const channel = (name: string) => `rgb(var(--${name}) / <alpha-value>)`;

export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    /** The window is 1024 at least, so there are two layouts: narrow, and `xl`. */
    screens: { xl: '1280px' },
    padding: SPACING,
    margin: { auto: 'auto', ...SPACING },
    gap: SPACING,
    space: SPACING,
    colors: {
      transparent: 'transparent',
      current: 'currentColor',
      inherit: 'inherit',
      black: '#000',
      background: channel('background'),
      foreground: channel('foreground'),
      'muted-foreground': channel('muted-foreground'),
      ring: channel('ring'),
      /** Selected, live, or the way forward. */
      lit: channel('lit'),
      go: channel('go'),
      hold: channel('hold'),
      fault: channel('fault'),
      hairline: { DEFAULT: 'var(--hairline)', strong: 'var(--hairline-strong)' },
    },
    borderRadius: {
      none: '0',
      inset: '2px',
      card: '3px',
      control: '4px',
      tray: '8px',
      pill: '9999px',
    },
    fontFamily: {
      sans: 'var(--font-label)',
      mono: 'var(--font-display)',
    },
    /*
     * Six sizes. Each token carries its line height and weight, so one class
     * sets a role. Roles that also need a face or capitals (engrave, silk,
     * button, code, numeric) are component classes in globals.css.
     */
    fontSize: {
      caption: ['12px', { lineHeight: '1.5', fontWeight: '400' }],
      'body-sm': ['13px', { lineHeight: '1.5', fontWeight: '400' }],
      body: ['14px', { lineHeight: '1.5', fontWeight: '400' }],
      'body-strong': ['14px', { lineHeight: '1.5', fontWeight: '600' }],
      heading: ['18px', { lineHeight: '1.3', fontWeight: '600' }],
      title: ['24px', { lineHeight: '1.2', fontWeight: '600' }],
    },
    extend: {
      keyframes: {
        'fade-in': { from: { opacity: '0' } },
        // `translate`, because dialogs are centred with `transform` and animating that would undo it.
        'panel-in': { from: { opacity: '0', translate: '0 8px' } },
        'drawer-in': { from: { opacity: '0', translate: '32px 0' } },
      },
      animation: {
        'fade-in': 'fade-in 160ms ease-out',
        'panel-in': 'panel-in 160ms cubic-bezier(0.2, 0.7, 0.3, 1)',
        'drawer-in': 'drawer-in 200ms cubic-bezier(0.2, 0.7, 0.3, 1)',
      },
    },
  },
} satisfies Config;

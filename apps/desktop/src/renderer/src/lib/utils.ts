import { type ClassValue, clsx } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

/*
 * Stock tailwind-merge cannot tell a custom text size from a text color, so
 * `cn('text-caption', 'text-go')` would silently drop the size. Every semantic
 * text role and radius is registered here so sizes only replace sizes.
 */
const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      'font-size': [
        // tailwind.config.ts
        'text-caption',
        'text-body-sm',
        'text-body',
        'text-body-strong',
        'text-heading',
        'text-title',
        // globals.css
        'text-engrave',
        'text-silk',
        'text-button',
        'text-code',
        'text-code-sm',
        'text-shortcut',
      ],
      rounded: [{ rounded: ['card', 'control', 'tray', 'inset', 'pill'] }],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

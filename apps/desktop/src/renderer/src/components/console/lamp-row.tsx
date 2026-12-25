import { Lamp, type LampTone } from './lamp';

import { plural } from '@/lib/format.js';
import { cn } from '@/lib/utils';

export interface LampSpec {
  /** Passed back to onNavigate and onAcknowledge. */
  id: string;
  label: string;
  tone: LampTone;
  /** Needs a person. Blinks until acknowledged, then stays lit until resolved. */
  alert?: boolean;
  acknowledged?: boolean;
}

interface LampRowProps {
  /** Accessible name for the row. */
  label: string;
  lamps: readonly LampSpec[];
  /** Fired when a lit lamp that is not blinking is pressed: go to its source. */
  onNavigate: (id: string) => void;
  /** Fired on the first press of a blinking lamp. */
  onAcknowledge: (id: string) => void;
  className?: string;
}

const isBlinking = (lamp: LampSpec) => Boolean(lamp.alert && !lamp.acknowledged);

/**
 * System lamps. The first press on a blinking lamp acknowledges it, the next
 * one opens the view it reports on. Each lamp is one button for its whole
 * life, so keyboard focus survives the change of meaning.
 *
 * The row is a plain group. Only the count of unacknowledged warnings is
 * announced, otherwise every change of tone would reach a screen reader.
 */
export function LampRow({ label, lamps, onNavigate, onAcknowledge, className }: LampRowProps) {
  const waiting = lamps.filter(isBlinking).length;
  return (
    // biome-ignore lint/a11y/useSemanticElements: the native group element is a fieldset, and this is not a form.
    <div role="group" aria-label={label} className={cn('flex items-center gap-4', className)}>
      <output className="sr-only">
        {waiting > 0 ? plural(waiting, 'unacknowledged warning') : ''}
      </output>
      {lamps.map((lamp) => {
        const blinking = isBlinking(lamp);
        if (lamp.tone === 'off') {
          return <Lamp key={lamp.id} label={lamp.label} className="text-muted-foreground" />;
        }
        return (
          <button
            key={lamp.id}
            type="button"
            aria-label={
              blinking
                ? `${lamp.label}, unacknowledged warning. Acknowledge`
                : `${lamp.label}. Open`
            }
            onClick={() => (blinking ? onAcknowledge(lamp.id) : onNavigate(lamp.id))}
            className="flex h-8 items-center rounded-inset hover:text-lit"
          >
            <Lamp label={lamp.label} tone={lamp.tone} blinking={blinking} />
            {blinking ? (
              <span className="ml-1 hidden text-silk text-fault motion-reduce:inline">New</span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

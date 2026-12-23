import { cn } from '@/lib/utils';

/** Green runs, amber waits, red failed, blue is live. Unlit is idle. */
export type LampTone = 'off' | 'go' | 'hold' | 'fault' | 'live';

const LED_CLASS: Record<LampTone, string> = {
  off: '',
  go: 'led-go',
  hold: 'led-hold',
  fault: 'led-fault',
  live: 'led-live',
};

interface LampProps {
  /** The state in one plain word. Color never carries it alone. */
  label: string;
  tone?: LampTone;
  /** Blinks: something needs a person and nobody has looked yet. */
  blinking?: boolean;
  className?: string;
}

/** An LED and its word. A readout, never a control: LampRow owns the interactive ones. */
export function Lamp({ label, tone = 'off', blinking = false, className }: LampProps) {
  return (
    <span
      className={cn('inline-flex items-center gap-2 whitespace-nowrap text-silk', className)}
      data-lamp={tone}
    >
      <span aria-hidden="true" className={cn('led', LED_CLASS[tone], blinking && 'led-blink')} />
      {label}
    </span>
  );
}

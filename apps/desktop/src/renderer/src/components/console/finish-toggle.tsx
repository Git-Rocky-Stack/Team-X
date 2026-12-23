import { LatchPad } from './latch-pad';

/** The metal the panel is cut from: graphite or natural aluminum. */
export type Finish = 'dark' | 'light';

interface FinishToggleProps {
  finish: Finish;
  onChange: (next: Finish) => void;
}

/** Latches in while the light finish is on. Displays stay dark in both. */
export function FinishToggle({ finish, onChange }: FinishToggleProps) {
  const light = finish === 'light';
  return (
    <LatchPad
      on={light}
      aria-pressed={light}
      title={light ? 'Switch to the dark finish' : 'Switch to the light finish'}
      onClick={() => onChange(light ? 'dark' : 'light')}
    >
      Light
    </LatchPad>
  );
}

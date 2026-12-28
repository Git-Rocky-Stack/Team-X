import { useSystemLampData } from './system-lamp-data.js';
import { LAMP_DESTINATION, deriveSystemLamps } from './system-lamp-signals.js';

import { LampRow } from '@/components/console';

/** The company's five warning lamps, wired to the store. */
export function SystemLamps() {
  const { inputs, setActiveView, acknowledgeLamp } = useSystemLampData();
  const lamps = deriveSystemLamps(inputs);
  return (
    <LampRow
      label="System lamps"
      lamps={lamps}
      onNavigate={(id) => {
        const view = LAMP_DESTINATION[id];
        if (view) setActiveView(view);
      }}
      onAcknowledge={(id) => {
        const fingerprint = lamps.find((lamp) => lamp.id === id)?.fingerprint;
        if (fingerprint) acknowledgeLamp(id, fingerprint);
      }}
    />
  );
}

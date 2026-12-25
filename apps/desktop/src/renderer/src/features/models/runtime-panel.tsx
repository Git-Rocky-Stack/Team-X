import type { GpuInventory } from '@team-x/shared-types';

import { installedCards } from './gpu-devices.js';
import { LoadedModels } from './loaded-models.js';
import { RuntimeSettings } from './runtime-settings.js';

import {
  Glass,
  Lamp,
  Plate,
  Readout,
  SubviewState,
  ViewHeader,
} from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { FormError } from '@/components/ui/form-error.js';
import {
  useBinariesVersion,
  useGpuInventory,
  useLocalRuntimeSettings,
  useReprobeGpu,
} from '@/hooks/use-local-gguf.js';
import { errorMessage } from '@/lib/errors.js';

function gigabytes(mb: number): string {
  const gb = mb / 1024;
  return `${gb.toFixed(gb >= 10 ? 0 : 1)} GB`;
}

/** A query's value on a readout, or the plain word for why there is none yet. */
function reading<T>(query: { data: T | undefined; isPending: boolean }, show: (data: T) => string) {
  if (query.data !== undefined) return show(query.data);
  return query.isPending ? 'Loading' : 'Unavailable';
}

function GpuTable({ inventory }: { inventory: GpuInventory }) {
  const cards = installedCards(inventory);
  if (cards.length === 0) {
    return (
      <SubviewState
        state="empty"
        title="No GPU detected"
        description="Models run on the CPU, which works but is slower."
      />
    );
  }
  return (
    <Glass className="overflow-x-auto">
      <table className="data-table">
        <thead>
          <tr>
            <th scope="col">GPU</th>
            <th scope="col">Works with</th>
            <th scope="col" className="num">
              Video memory
            </th>
          </tr>
        </thead>
        <tbody>
          {cards.map((card) => (
            <tr key={card.key}>
              <td>{card.name}</td>
              <td className="whitespace-nowrap">{card.backends.join(', ')}</td>
              <td className="num">
                {card.vramMb === null ? 'Unknown' : `${card.vramMb.toLocaleString()} MB`}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Glass>
  );
}

function Hardware() {
  const inventory = useGpuInventory();
  const settings = useLocalRuntimeSettings();
  const binaries = useBinariesVersion();
  const fallbackReason = settings.data?.autoFallbackReason;

  return (
    <Plate title="Hardware" bodyClassName="space-y-4">
      {inventory.isPending ? (
        <SubviewState state="loading" title="Probing the hardware" />
      ) : inventory.isError ? (
        <SubviewState
          state="error"
          title="The hardware could not be probed"
          description={errorMessage(inventory.error)}
          action={
            <Button variant="outline" size="xs" onClick={() => void inventory.refetch()}>
              Retry
            </Button>
          }
        />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-6 xl:grid-cols-4">
            <Readout
              data-testid="models-active-backend"
              label="Backend"
              value={reading(settings, ({ activeBackend }) => activeBackend.toUpperCase())}
              hint={
                settings.data
                  ? settings.data.activeBackendIsAutoDetected
                    ? 'Picked automatically'
                    : 'Set by you'
                  : undefined
              }
            />
            <Readout label="CPU cores" value={String(inventory.data.cpu.cores)} />
            <Readout label="System memory" value={gigabytes(inventory.data.cpu.ramMb)} />
            <Readout label="llama.cpp build" value={reading(binaries, String)} />
          </div>
          {fallbackReason ? (
            <div className="tray flex items-start gap-4 px-4 py-3">
              <Lamp label="Switched backend" tone="hold" />
              <p className="text-body-sm">{fallbackReason}</p>
            </div>
          ) : null}
          <GpuTable inventory={inventory.data} />
        </>
      )}
    </Plate>
  );
}

export function RuntimePanel() {
  const reprobe = useReprobeGpu();

  return (
    <div className="rack" data-models-panel="runtime">
      <ViewHeader
        title="Local runtime"
        description="What runs your local models, and how many stay loaded at once."
        actions={
          <>
            <FormError error={reprobe.error} />
            <Button
              variant="outline"
              size="xs"
              disabled={reprobe.isPending}
              onClick={() => reprobe.mutate()}
            >
              {reprobe.isPending ? 'Probing…' : 'Re-probe'}
            </Button>
          </>
        }
      />
      <Hardware />
      <RuntimeSettings />
      <LoadedModels />
    </div>
  );
}

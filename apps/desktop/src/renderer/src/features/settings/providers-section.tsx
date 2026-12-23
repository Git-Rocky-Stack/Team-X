import { useState } from 'react';

import { AddProviderDialog } from './add-provider-dialog.js';
import { ProviderRow } from './provider-row.js';
import { Loaded } from './settings-plate.js';

import { Plate, SubviewState } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { useProviders } from '@/hooks/use-providers.js';

export function ProvidersSection() {
  const providersQuery = useProviders();
  const [addOpen, setAddOpen] = useState(false);

  return (
    <Plate
      title="Model services"
      action={
        <Button size="xs" onClick={() => setAddOpen(true)}>
          Add provider
        </Button>
      }
    >
      <Loaded query={providersQuery} what="providers">
        {(providers) =>
          providers.length === 0 ? (
            <SubviewState
              state="empty"
              title="No providers yet"
              description="Employees cannot run until at least one provider is added and switched on."
            />
          ) : (
            <ul className="divide-y divide-hairline">
              {providers.map((provider) => (
                <ProviderRow key={provider.id} provider={provider} />
              ))}
            </ul>
          )
        }
      </Loaded>
      <AddProviderDialog open={addOpen} onOpenChange={setAddOpen} />
    </Plate>
  );
}

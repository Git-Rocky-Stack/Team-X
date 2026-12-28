import type { EndpointStatus, LocalGgufError, RemoteEndpoint } from '@team-x/shared-types';
import { useState } from 'react';

import { EndpointDialog } from './endpoint-dialog.js';

import {
  Glass,
  Lamp,
  type LampTone,
  Plate,
  SubviewState,
  ViewHeader,
} from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { ConfirmButton } from '@/components/ui/confirm-button.js';
import { FormError } from '@/components/ui/form-error.js';
import {
  useAddEndpoint,
  useEndpoints,
  useRemoveEndpoint,
  useTestEndpoint,
  useUpdateEndpoint,
} from '@/hooks/use-local-gguf.js';
import { errorMessage } from '@/lib/errors.js';
import { formatDuration, formatRelative, humanize } from '@/lib/format.js';

const ENDPOINT_STATUS: Record<EndpointStatus, { label: string; tone: LampTone }> = {
  unknown: { label: 'Not checked', tone: 'off' },
  reachable: { label: 'Ready', tone: 'go' },
  unreachable: { label: 'Unreachable', tone: 'fault' },
  'auth-failed': { label: 'Not authorized', tone: 'fault' },
};

function describeProbeError(error: LocalGgufError | undefined): string {
  if (error?.kind === 'endpoint-auth-failed') return 'The server asked for a key.';
  if (!error || error.kind === 'endpoint-unreachable') {
    return error?.httpStatus
      ? `The server answered with HTTP ${error.httpStatus}.`
      : 'Nothing answered at that address.';
  }
  return `The test failed: ${humanize(error.kind).toLowerCase()}.`;
}

function EndpointRow({ endpoint }: { endpoint: RemoteEndpoint }) {
  const probe = useTestEndpoint();
  const update = useUpdateEndpoint();
  const remove = useRemoveEndpoint();
  const [isEditing, setIsEditing] = useState(false);

  // The verdict just measured outranks the stored one until the list refetches.
  const verdict = probe.data;
  const status = !verdict
    ? endpoint.status
    : verdict.reachable
      ? 'reachable'
      : verdict.error?.kind === 'endpoint-auth-failed'
        ? 'auth-failed'
        : 'unreachable';
  // The stored reason is the service's own and says more than the error kind.
  const fault = verdict?.reachable
    ? null
    : (endpoint.lastError ?? (verdict ? describeProbeError(verdict.error) : null));

  const checked =
    verdict?.reachable && verdict.latencyMs !== undefined
      ? `Answered in ${formatDuration(verdict.latencyMs)}`
      : endpoint.lastCheckedAt !== null && `Tested ${formatRelative(endpoint.lastCheckedAt)}`;

  return (
    <tr data-endpoint-row={endpoint.id}>
      <td className="w-full max-w-0">
        <span className="block truncate">{endpoint.name}</span>
        <span className="block break-words text-caption text-muted-foreground">
          {endpoint.baseUrl}
        </span>
        {fault ? <span className="block text-caption text-fault">{fault}</span> : null}
        <FormError error={probe.error ?? remove.error} />
      </td>
      <td>
        <Lamp {...ENDPOINT_STATUS[status]} />
        {checked ? (
          <span className="block whitespace-nowrap text-caption text-muted-foreground">
            {checked}
          </span>
        ) : null}
      </td>
      <td>
        <div className="flex justify-end gap-1">
          <Button
            variant="outline"
            size="xs"
            disabled={probe.isPending}
            onClick={() => probe.mutate(endpoint.id)}
          >
            {probe.isPending ? 'Testing…' : 'Test'}
          </Button>
          <Button variant="outline" size="xs" onClick={() => setIsEditing(true)}>
            Edit
          </Button>
          <ConfirmButton
            label="Remove"
            confirmLabel="Remove endpoint"
            pendingLabel="Removing…"
            pending={remove.isPending}
            onConfirm={() => remove.mutate(endpoint.id)}
          />
        </div>
        {isEditing ? (
          <EndpointDialog
            mode="edit"
            initial={{ name: endpoint.name, baseUrl: endpoint.baseUrl }}
            pending={update.isPending}
            error={update.error}
            onClose={() => {
              update.reset();
              setIsEditing(false);
            }}
            onSubmit={(partial) =>
              update.mutate(
                { id: endpoint.id, partial },
                {
                  onSuccess: () => {
                    // The last verdict was about the old address.
                    probe.reset();
                    setIsEditing(false);
                  },
                },
              )
            }
          />
        ) : null}
      </td>
    </tr>
  );
}

export function EndpointsPanel() {
  const endpoints = useEndpoints();
  const add = useAddEndpoint();
  const [isAdding, setIsAdding] = useState(false);

  return (
    <div className="rack" data-models-panel="endpoints">
      <ViewHeader
        title="Network endpoints"
        description="LM Studio, Ollama, llama-server, KoboldCPP or vLLM, already running on your network."
        actions={
          <Button size="xs" onClick={() => setIsAdding(true)}>
            Add Endpoint
          </Button>
        }
      />

      <Plate bodyClassName="space-y-3">
        {endpoints.isPending ? (
          <SubviewState state="loading" title="Reading the endpoints" />
        ) : endpoints.isError ? (
          <SubviewState
            state="error"
            title="The endpoints could not be read"
            description={errorMessage(endpoints.error)}
            action={
              <Button variant="outline" size="xs" onClick={() => void endpoints.refetch()}>
                Retry
              </Button>
            }
          />
        ) : endpoints.data.length === 0 ? (
          <SubviewState
            state="empty"
            title="No endpoints yet"
            description="Add a server, then test that this computer can reach it."
          />
        ) : (
          <>
            <Glass className="overflow-x-auto">
              <table className="data-table">
                <thead>
                  <tr>
                    <th scope="col">Server</th>
                    <th scope="col">State</th>
                    <th scope="col">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {endpoints.data.map((endpoint) => (
                    <EndpointRow key={endpoint.id} endpoint={endpoint} />
                  ))}
                </tbody>
              </table>
            </Glass>
            <p className="text-caption text-muted-foreground">
              Requests to these servers stay on your network. Removing an endpoint also removes
              every model served by it from the library.
            </p>
          </>
        )}
      </Plate>

      {isAdding ? (
        <EndpointDialog
          mode="add"
          pending={add.isPending}
          error={add.error}
          onClose={() => {
            add.reset();
            setIsAdding(false);
          }}
          onSubmit={(values) =>
            add.mutate(
              { ...values, authHeaderKeyRef: null },
              { onSuccess: () => setIsAdding(false) },
            )
          }
        />
      ) : null}
    </div>
  );
}

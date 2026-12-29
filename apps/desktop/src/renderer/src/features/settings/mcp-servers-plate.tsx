import type { McpServerSummary } from '@team-x/shared-types';
import { useId, useState } from 'react';

import { ImportMcpDialog } from './import-mcp-dialog.js';
import { SettingRow, SettingRows } from './setting-row.js';
import { Loaded } from './settings-plate.js';

import { Lamp, type LampTone, Plate, SubviewState } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { ConfirmButton } from '@/components/ui/confirm-button.js';
import { FormError } from '@/components/ui/form-error.js';
import { Switch } from '@/components/ui/switch.js';
import { useMcpServers, useRemoveMcpServer, useToggleMcpServer } from '@/hooks/use-extensions.js';
import { errorMessage } from '@/lib/errors.js';
import { plural } from '@/lib/format.js';

/** The host stores `error: …` after a failed connection, and a time after a good one. */
const FAILED = /^error:\s*/;

/** Nobody has switched it on yet. */
const waits = ({ enabled, trustState }: McpServerSummary) =>
  !enabled && trustState === 'pending-review';

function serverLamp(server: McpServerSummary): { label: string; tone: LampTone } {
  const { enabled, lastHealth } = server;
  if (waits(server)) return { label: 'Needs review', tone: 'hold' };
  if (!enabled) return { label: 'Off', tone: 'off' };
  if (!lastHealth) return { label: 'Not connected', tone: 'hold' };
  return FAILED.test(lastHealth)
    ? { label: 'Failed', tone: 'fault' }
    : { label: 'Running', tone: 'go' };
}

export function McpServersPlate({ companyId }: { companyId: string }) {
  const serversQuery = useMcpServers(companyId);
  const toggleServer = useToggleMcpServer(companyId);
  const removeServer = useRemoveMcpServer(companyId);
  const [addOpen, setAddOpen] = useState(false);

  return (
    <Plate
      title="MCP servers"
      action={
        <Button
          size="xs"
          variant="outline"
          onClick={() => setAddOpen(true)}
          data-extension-add-mcp=""
        >
          Add server
        </Button>
      }
      bodyClassName="space-y-3"
    >
      <Loaded query={serversQuery} what="MCP servers">
        {(all) => {
          // Rows without a workspace are templates, offered in the dialog.
          const servers = all.filter((server) => server.companyId !== null);
          if (servers.length === 0) {
            return (
              <SubviewState
                state="empty"
                title="No MCP servers added"
                description="A server gives employees tools, such as access to files or a database."
              />
            );
          }
          return (
            <SettingRows>
              {servers.map((server) => (
                <McpServerRow
                  key={server.id}
                  server={server}
                  toggle={toggleServer}
                  remove={removeServer}
                />
              ))}
            </SettingRows>
          );
        }}
      </Loaded>
      {toggleServer.isError ? (
        <FormError error={`Failed to update the MCP server. ${errorMessage(toggleServer.error)}`} />
      ) : null}
      {removeServer.isError ? (
        <FormError error={`Failed to remove the MCP server. ${errorMessage(removeServer.error)}`} />
      ) : null}
      <ImportMcpDialog open={addOpen} onOpenChange={setAddOpen} companyId={companyId} />
    </Plate>
  );
}

/** What a person decides about with the switch. */
function whatItWouldDo({ transport, target }: McpServerSummary): string {
  if (transport === 'stdio') {
    return target ? `Starts ${target} when you switch it on.` : 'Has no program to start.';
  }
  return target
    ? `Connects to ${target} when you switch it on.`
    : 'Connects to an address that Team-X cannot read.';
}

interface McpServerRowProps {
  server: McpServerSummary;
  toggle: ReturnType<typeof useToggleMcpServer>;
  remove: ReturnType<typeof useRemoveMcpServer>;
}

function McpServerRow({ server, toggle, remove }: McpServerRowProps) {
  const hintId = useId();
  const toggling = toggle.isPending && toggle.variables.serverId === server.id;
  const enabled = toggling ? toggle.variables.enabled : server.enabled;
  const failure =
    server.enabled && server.lastHealth && FAILED.test(server.lastHealth)
      ? server.lastHealth.replace(FAILED, '')
      : null;

  return (
    <SettingRow
      label={<span data-mcp-server-name="">{server.name}</span>}
      hint={
        failure ??
        (waits(server) ? whatItWouldDo(server) : null) ??
        `${server.transport === 'stdio' ? 'Runs on this machine' : 'Remote'}, ${plural(server.toolCount, 'tool')}`
      }
      hintId={hintId}
      data-mcp-server-row={server.id}
    >
      <Lamp {...serverLamp({ ...server, enabled })} />
      <Switch
        checked={enabled}
        aria-label={`Enable ${server.name}`}
        aria-describedby={hintId}
        disabled={toggling || remove.isPending}
        onCheckedChange={(next) => toggle.mutate({ serverId: server.id, enabled: next })}
      />
      <ConfirmButton
        label="Remove"
        confirmLabel="Stop and remove"
        pendingLabel="Removing…"
        pending={remove.isPending && remove.variables === server.id}
        onConfirm={() => remove.mutate(server.id)}
      />
    </SettingRow>
  );
}

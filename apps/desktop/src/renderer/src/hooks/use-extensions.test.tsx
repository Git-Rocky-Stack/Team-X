/** @vitest-environment jsdom */
import '@/components/console/test-setup';

import { act, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

import { useApprovals } from './use-approvals.js';
import {
  useAddMcpServer,
  useInstallGithubSkill,
  useInstallLocalSkill,
  useInstallMcpTemplate,
} from './use-extensions.js';

import { installBridge, renderQueryHook } from '@/test/harness';

it.each([
  ['a skill from a folder', useInstallLocalSkill],
  ['a skill from GitHub', useInstallGithubSkill],
  ['an MCP server', useAddMcpServer],
  ['an MCP template', useInstallMcpTemplate],
])('looks for permissions to approve after installing %s', async (_name, useInstall) => {
  const list = vi.fn(async () => []);
  const install = vi.fn(async () => ({}));
  installBridge({
    approvals: { list },
    extensions: { installLocalSkill: install, installGithubSkill: install },
    mcp: { addServer: install, installTemplate: install },
  });
  const { result } = renderQueryHook(() => {
    useApprovals('co-1');
    return useInstall('co-1');
  });
  await waitFor(() => expect(list).toHaveBeenCalledTimes(1));
  act(() => result.current.mutate({} as never));
  await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
});

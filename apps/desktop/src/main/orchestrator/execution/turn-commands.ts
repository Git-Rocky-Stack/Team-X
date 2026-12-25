/** The commands of one turn, which is not over while they run. */

import { type Command, type CommandResult, runCommand } from './command-runner.js';

export interface TurnCommands {
  run(command: Command): Promise<CommandResult>;
  /** Ends what still runs. Resolves to a warning when some of it may have survived. */
  end(): Promise<string | null>;
}

export function createTurnCommands(): TurnCommands {
  const running = new Set<Promise<CommandResult>>();
  const turnEnd = new AbortController();

  return {
    async run(command) {
      const { signal } = command;
      const result = runCommand({
        ...command,
        signal: signal ? AbortSignal.any([signal, turnEnd.signal]) : turnEnd.signal,
      });
      running.add(result);
      try {
        return await result;
      } finally {
        running.delete(result);
      }
    },
    async end() {
      turnEnd.abort();
      const results = await Promise.all(running);
      return results.find((result) => result.warning)?.warning ?? null;
    },
  };
}

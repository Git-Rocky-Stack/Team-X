/**
 * Model calls made outside an agent's turn: helper calls, meeting minutes, the
 * planner and the copilot. The bill covers every call that was asked, one that
 * failed, was stopped or still runs included: the provider charges for it too.
 */

import { type StreamAgentArgs, streamAgent } from '@team-x/provider-router';

import { type PricedModel, type TurnBill, addBills, createCallMeter } from './turn-bill.js';

export interface ModelReply {
  text: string;
  toolCalls: Array<{ toolCallId: string; toolName: string; args: Record<string, unknown> }>;
  bill: TurnBill;
}

export interface ModelCalls {
  /** Streams one call to its end. Throws when it fails, or when its signal ends it. */
  ask(args: StreamAgentArgs): Promise<ModelReply>;
  /** What all calls have cost until now. */
  bill(): TurnBill;
}

export function createModelCalls(model: PricedModel): ModelCalls {
  const bills: Array<() => TurnBill> = [];

  return {
    async ask(args) {
      const { signal } = args;
      const meter = createCallMeter(model, args);
      // Nothing goes out once the signal has ended it, nor when the provider turned it away.
      let isSent = !signal?.aborted;
      const bill = () => meter.bill({ wasStopped: isSent && signal?.aborted === true });
      bills.push(bill);

      let text = '';
      const toolCalls: ModelReply['toolCalls'] = [];
      try {
        for await (const chunk of streamAgent(args)) {
          meter.add(chunk);
          if (chunk.kind === 'done') continue;
          if (chunk.kind === 'delta') {
            text += chunk.delta;
          } else if (chunk.kind === 'tool-call') {
            const { toolCallId, toolName, args: toolArgs } = chunk;
            toolCalls.push({ toolCallId, toolName, args: toolArgs });
          }
          // A provider may go on after its signal has ended the call.
          signal?.throwIfAborted();
        }
      } catch (err) {
        if (!signal?.aborted) isSent = false;
        throw err;
      }
      return { text, toolCalls, bill: bill() };
    },

    bill: () => addBills(bills.map((bill) => bill())),
  };
}

/**
 * Model calls made outside an agent's turn: helper calls, meeting minutes, the
 * planner and the copilot. The bill covers every call that was asked, one that
 * failed, was stopped or still runs included: the provider charges for it too.
 */

import { type StreamAgentArgs, streamAgent } from '@team-x/provider-router';

import {
  type ModelCall,
  type PricedModel,
  type TurnBill,
  addBills,
  billCall,
  countSentChars,
} from './turn-bill.js';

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
  const calls: ModelCall[] = [];

  return {
    async ask(args) {
      const call: ModelCall = {
        usage: null,
        hasAnswered: false,
        sentChars: countSentChars(args),
        receivedChars: 0,
      };
      calls.push(call);
      let text = '';
      const toolCalls: ModelReply['toolCalls'] = [];
      for await (const chunk of streamAgent(args)) {
        if (chunk.kind === 'done') {
          call.usage = chunk.usage;
          continue;
        }
        call.hasAnswered = true;
        if (chunk.kind === 'delta') {
          text += chunk.delta;
          call.receivedChars += chunk.delta.length;
        } else if (chunk.kind === 'tool-call') {
          const { toolCallId, toolName, args: toolArgs } = chunk;
          toolCalls.push({ toolCallId, toolName, args: toolArgs });
          call.receivedChars += JSON.stringify(toolArgs).length;
        }
        // A provider may go on after its signal has ended the call.
        args.signal?.throwIfAborted();
      }
      return { text, toolCalls, bill: billCall(model, call) };
    },

    bill: () => addBills(calls.map((call) => billCall(model, call))),
  };
}

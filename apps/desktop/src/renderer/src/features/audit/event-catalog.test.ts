import { EVENT_TYPES } from '@team-x/shared-types';
import { describe, expect, it } from 'vitest';

import { describeEvent, eventLabel, parsePayload } from './event-catalog.js';

const EMPLOYEES = [
  { id: 'emp-ada', name: 'Ada Park' },
  { id: 'emp-lee', name: 'Lee Ortiz' },
];

function describePayload(eventType: string, payload: Record<string, unknown>) {
  return describeEvent(eventType, payload, EMPLOYEES);
}

describe('describeEvent', () => {
  it('names every event type in words', () => {
    for (const type of EVENT_TYPES) {
      expect(eventLabel(type), type).toMatch(/^[A-Z][A-Za-z ]+$/);
    }
  });

  it('describes every event type when its payload is empty', () => {
    for (const type of EVENT_TYPES) {
      expect(describePayload(type, {}).detail, type).not.toMatch(/undefined|null|NaN/);
    }
  });

  it('calls a company a workspace, as the rest of the app does', () => {
    const types = EVENT_TYPES.filter((type) => type.startsWith('company.'));
    for (const type of types) expect(eventLabel(type), type).not.toMatch(/company/i);
  });

  it('says what paused a workspace, and what ended', () => {
    const paused = describePayload('company.paused', { reason: 'budget', reasons: ['budget'] });
    expect(paused).toMatchObject({ label: 'Workspace paused', detail: 'by its budget' });
    const resumed = describePayload('company.resumed', { reason: 'meeting', reasons: [] });
    expect(resumed).toMatchObject({ label: 'Workspace resumed', detail: 'for a meeting' });
  });

  it('lights a lamp only for an outcome', () => {
    expect(describePayload('ticket.closed', {}).tone).toBe('go');
    expect(describePayload('review.requested', {}).tone).toBe('hold');
    expect(describePayload('work.failed', {}).tone).toBe('fault');
    // Deliberate, so not a fault.
    expect(describePayload('employee.fired', {}).tone).toBe('off');
    expect(describePayload('project.deleted', {}).tone).toBe('off');
  });

  it('tells work that was stopped from work that failed', () => {
    const stopped = 'Stopped before it finished';
    expect(describePayload('work.failed', { error: 'Run canceled by user' })).toEqual({
      label: 'Work stopped',
      tone: 'off',
      detail: stopped,
    });
    expect(
      describePayload('agentic.failed', { reason: 'canceled', message: 'Run canceled by user' }),
    ).toEqual({ label: 'Agent run stopped', tone: 'off', detail: stopped });
    expect(
      describePayload('agentic.failed', { reason: 'budget_timeout', message: 'Time is up' }),
    ).toMatchObject({ label: 'Agent run failed', tone: 'fault' });
    expect(
      describePayload('runtime.execution.failed', { status: 'ended', message: stopped }),
    ).toMatchObject({ label: 'Runtime stopped', tone: 'off' });
    expect(describePayload('runtime.execution.failed', { status: 'failed' })).toMatchObject({
      label: 'Runtime failed',
      tone: 'fault',
    });
  });

  it('falls back to the title or name of the subject', () => {
    expect(describePayload('ticket.created', { title: 'Fix the login page' }).detail).toBe(
      'Fix the login page',
    );
    expect(describePayload('vault.file_created', { originalName: 'plan.pdf' }).detail).toBe(
      'plan.pdf',
    );
  });

  it('names people instead of printing their ids', () => {
    expect(describePayload('ticket.assigned', { assigneeId: 'emp-ada' }).detail).toBe(
      'to Ada Park',
    );
    expect(
      describePayload('employee.managerSet', { employeeId: 'emp-lee', managerId: 'emp-ada' })
        .detail,
    ).toBe('Lee Ortiz, to Ada Park');
    expect(
      describePayload('employee.managerSet', { employeeId: 'emp-lee', managerId: null }).detail,
    ).toBe('Lee Ortiz, reports to nobody');
    expect(describePayload('ticket.assigned', { assigneeId: 'emp-gone' }).detail).toBe('');
  });

  it('says which fields an update changed', () => {
    expect(
      describePayload('ticket.updated', { patchedKeys: ['status', 'assigneeId'] }).detail,
    ).toBe('changed status, assignee');
    expect(
      describePayload('ticket.updated', {
        patchedKeys: ['priority', 'title'],
        priorityChange: { from: 'medium', to: 'critical' },
      }).detail,
    ).toBe('changed priority from medium to critical, title');
  });

  it('describes a command with what was typed and how it went', () => {
    expect(
      describePayload('command.executed', {
        intent: 'hire_employee',
        rawText: 'hire a designer',
        outcome: 'error',
        durationMs: 1240,
      }).detail,
    ).toBe('Hire employee, “hire a designer”, 1.2 s, failed');
  });

  it('leaves zero counts out', () => {
    expect(
      describePayload('copilot.analyzed', {
        reason: 'manual',
        insightsGenerated: 0,
        insightsMerged: 0,
        durationMs: 42,
      }).detail,
    ).toBe('manual, 42 ms');
    expect(
      describePayload('copilot.analyzed', {
        reason: 'scheduled',
        insightsGenerated: 0,
        durationMs: 42,
        errorMessage: 'Ollama (Local) is switched off, so this request was not sent.',
      }).detail,
    ).toBe('scheduled, 42 ms, Ollama (Local) is switched off, so this request was not sent.');
  });

  it('shows spending against its cap', () => {
    expect(
      describePayload('budget.exceeded', {
        scopeKind: 'company',
        currentSpendUsd: 12.5,
        hardCapUsd: 10,
      }).detail,
    ).toBe('company, $12.50 of $10.00');
  });

  it('puts an unknown type into words', () => {
    expect(eventLabel('system.boot')).toBe('System boot');
    expect(eventLabel('toString')).toBe('To string');
  });

  it('survives a payload that is not an object', () => {
    for (const payloadJson of ['not json', '[]', 'null', '4']) {
      expect(parsePayload(payloadJson)).toBeNull();
      expect(describeEvent('ticket.created', parsePayload(payloadJson), []).detail).toBe('');
    }
  });
});

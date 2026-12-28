/** @vitest-environment jsdom */
import '@/components/console/test-setup';

import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';

import { EmployeeOptions } from './employee-options.js';

import { employee } from '@/test/harness';

const ada = employee();
const iris = employee({ id: 'emp-iris', name: 'Iris Kova', status: 'fired' });

function setup(chosenId: string | null, everyone?: (typeof ada)[]) {
  render(
    <select aria-label="Assignee" value={chosenId ?? ''} onChange={() => undefined}>
      <option value="">Nobody</option>
      <EmployeeOptions employees={[ada]} chosenId={chosenId} everyone={everyone} />
    </select>,
  );
  return screen.getByLabelText<HTMLSelectElement>('Assignee');
}

it('offers the people who work here', () => {
  const select = setup('emp-ada');
  expect(select).toHaveDisplayValue('Ada Reyes, Chief Technology Officer');
  expect(select.options).toHaveLength(2);
});

it('keeps showing someone who left, but does not offer them', () => {
  const select = setup('emp-iris', [ada, iris]);
  expect(select).toHaveDisplayValue('Iris Kova, former employee');
  expect(select.selectedOptions[0]).toBeDisabled();
});

it('says that someone left even when nobody knows the name', () => {
  expect(setup('emp-iris')).toHaveDisplayValue('Former employee');
});

it('adds nothing when nobody is chosen', () => {
  expect(setup(null)).toHaveDisplayValue('Nobody');
});

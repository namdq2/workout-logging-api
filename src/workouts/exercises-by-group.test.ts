import { expect, it } from 'vitest';
import { exercisesByGroup } from './exercises-by-group.js';

it('lists the normalised exercises of each group, and the groups in alphabetical order', () => {
  const groups = exercisesByGroup({
    ' Dead  LIFT': ['legs', 'back'],
    Squat: ['legs'],
    Row: ['constructor'],
  });
  expect([...groups]).toEqual([
    ['back', ['dead lift']],
    ['constructor', ['row']],
    ['legs', ['dead lift', 'squat']],
  ]);
});

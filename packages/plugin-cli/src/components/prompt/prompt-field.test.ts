import { describe, expect, it } from 'vitest';
import { createPromptField } from './prompt-field.js';

describe('createPromptField', () => {
  it('tells who draws it about every change', () => {
    const field = createPromptField();
    let changes = 0;
    const stop = field.subscribe(() => {
      changes += 1;
    });
    field.dispatch({ type: 'insert', text: 'a' });
    stop();
    field.dispatch({ type: 'insert', text: 'b' });
    expect(field.get()).toMatchObject({ buffer: 'ab', cursor: 2 });
    expect(changes).toBe(1);
  });

  it('takes a dictated text in once, also when the field is drawn anew', () => {
    const field = createPromptField();
    field.insertOnce(undefined);
    field.insertOnce({ id: 1, text: 'hello' });
    field.insertOnce({ id: 1, text: 'hello' });
    expect(field.get().buffer).toBe('hello');
    field.insertOnce({ id: 2, text: ' there' });
    expect(field.get().buffer).toBe('hello there');
  });
});

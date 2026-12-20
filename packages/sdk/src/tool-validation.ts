import type { z } from 'zod/v3';

/** First schema issue on the local tool result. Never include a field value. */
export interface ToolValidation {
  readonly stage: 'input' | 'output';
  readonly rule: 'type' | 'required' | 'range' | 'schema';
  readonly field?: string;
  readonly expected?: string;
  readonly received?: string;
}

export class ToolValidationError extends Error {
  readonly validation: ToolValidation;

  constructor(message: string, stage: ToolValidation['stage'], issue: z.ZodIssue | undefined) {
    super(message);
    const field = issue?.path[0];
    const location = typeof field === 'string' ? { field } : {};
    if (issue?.code === 'invalid_type') {
      this.validation = {
        stage, ...location, rule: issue.received === 'undefined' ? 'required' : 'type',
        expected: issue.expected, received: issue.received,
      };
    } else {
      this.validation = {
        stage, ...location, rule: issue?.code === 'too_small' || issue?.code === 'too_big' ? 'range' : 'schema',
      };
    }
  }
}

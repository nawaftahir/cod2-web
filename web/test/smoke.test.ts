import { describe, expect, it } from 'vitest';

describe('workspace smoke test', () => {
  it('runs Vitest 5 cleanly under ESM', () => {
    expect(1 + 1).toBe(2);
  });
});

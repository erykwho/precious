import { describe, expect, it } from 'vitest';
import { CORE_VERSION, createBootstrapInfo } from '../src/index.js';

describe('@precious/core bootstrap', () => {
  it('exposes core metadata', () => {
    expect(createBootstrapInfo()).toEqual({
      name: 'Precious',
      version: CORE_VERSION,
    });
  });
});

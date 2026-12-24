import { describe, expect, it } from 'vitest';
import { MonotonicSaveQueue, decidePersistAction } from '../src/storage/saveGuard';

describe('Epoch 8 PR 8A: MonotonicSaveQueue & persistEngine guards', () => {
  it('serializes async writes in order and drops stale generations after advanceGeneration()', async () => {
    const queue = new MonotonicSaveQueue();
    const log: string[] = [];

    const gen1 = queue.getGeneration();
    const gate: { release: () => void } = { release: () => undefined };
    const firstOp = queue.enqueue(
      gen1,
      () =>
        new Promise<void>((resolve) => {
          log.push('start:gen1:a');
          gate.release = () => {
            log.push('end:gen1:a');
            resolve();
          };
        }),
    );

    // Let firstOp begin running in the serialized promise chain
    await Promise.resolve();
    await Promise.resolve();

    // Advance generation (simulating permadeath clear or startNewLife) while gen1 write is in flight
    const gen2 = queue.advanceGeneration();
    const staleWrite = queue.enqueue(gen1, async () => {
      log.push('STALE:should-never-run');
    });
    const freshWrite = queue.enqueue(gen2, async () => {
      log.push('run:gen2:clear');
    });

    // Release gen1 write
    gate.release();
    await Promise.all([firstOp, staleWrite, freshWrite]);

    expect(log).toEqual(['start:gen1:a', 'end:gen1:a', 'run:gen2:clear']);
  });

  it('keeps phantom-save guard blocking MainMenu blank saves and clearing dead lives', () => {
    expect(
      decidePersistAction({
        hasEngine: true,
        isAlive: true,
        menuOpen: true,
        hasPersistedSave: false,
      }),
    ).toBe('skip');
    expect(
      decidePersistAction({
        hasEngine: true,
        isAlive: false,
        menuOpen: false,
        hasPersistedSave: true,
      }),
    ).toBe('clear');
    expect(
      decidePersistAction({
        hasEngine: true,
        isAlive: true,
        menuOpen: false,
        hasPersistedSave: true,
      }),
    ).toBe('save');
  });
});

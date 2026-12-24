export type PersistDecision = 'save' | 'clear' | 'skip';

export interface PersistDecisionInput {
  hasEngine: boolean;
  isAlive: boolean;
  menuOpen: boolean;
  hasPersistedSave: boolean;
}

/**
 * Pure guard preventing phantom saves on unstarted MainMenu / React StrictMode unmount
 * and ensuring dead lives clear CURRENT_LIFE_KEY instead of overwriting with a dead save.
 */
export function decidePersistAction(input: PersistDecisionInput): PersistDecision {
  if (!input.hasEngine) {
    return 'skip';
  }
  if (!input.isAlive) {
    return input.hasPersistedSave ? 'clear' : 'skip';
  }
  if (input.menuOpen && !input.hasPersistedSave) {
    return 'skip';
  }
  return 'save';
}

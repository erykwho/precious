import { useMemo } from 'react';
import {
  ActiveDialogue,
  deriveNpcCharacterAppearance,
} from '@precious/core';
import { CharacterPortrait } from './CharacterPortrait';
import type { PortraitMood } from './portraitRenderer';
import { IconX } from './icons';

interface DialogueModalProps {
  dialogue: ActiveDialogue;
  onSelectOption: (optionId: string) => void;
  onClose: () => void;
}

const FALLBACK_NPC_BASE = {
  skinHex: 0xe8b896,
  hairHex: 0x3b2416,
  shirtHex: 0x334155,
  pantsHex: 0x1e293b,
  accentHex: 0x94a3b8,
};

function deriveDialogueMood(dialogue: ActiveDialogue): PortraitMood {
  if (dialogue.npcProfileLabel === 'Hospital Saúde Vital') {
    return 'warm';
  }
  const imp = dialogue.relationship?.impression?.toLowerCase() ?? '';
  if (imp.includes('hostil') || imp.includes('medo') || imp.includes('evita') || imp.includes('fria')) {
    return 'tense';
  }
  if (imp.includes('caloros') || imp.includes('amigo') || imp.includes('confia') || imp.includes('próxim')) {
    return 'warm';
  }
  return 'neutral';
}

export function DialogueModal({ dialogue, onSelectOption, onClose }: DialogueModalProps) {
  const rel = dialogue.relationship;
  const npcAppearance = useMemo(
    () =>
      deriveNpcCharacterAppearance(
        dialogue.personaId,
        dialogue.npcAppearance ?? FALLBACK_NPC_BASE,
        dialogue.npcAge,
      ),
    [dialogue.personaId, dialogue.npcAppearance, dialogue.npcAge],
  );
  const mood = deriveDialogueMood(dialogue);

  return (
    <div
      className="interaction-dock-layer"
      role="dialog"
      aria-modal="false"
      aria-label={`Conversa com ${dialogue.npcName}`}
    >
      <div className="interaction-sheet dialogue-sheet" onPointerDown={(e) => e.stopPropagation()}>
        <div className="dialogue-header">
          <div className="dialogue-portrait-wrap">
            <CharacterPortrait
              appearance={npcAppearance}
              ageYears={dialogue.npcAge}
              mood={mood}
              size="lg"
              seedKey={dialogue.personaId}
              alt={`Retrato de ${dialogue.npcName}`}
            />
          </div>
          <div className="dialogue-identity">
            <div className="dialogue-name-row">
              <strong className="dialogue-name">{dialogue.npcName}</strong>
            </div>
            <p className="dialogue-meta">
              {dialogue.npcAge}a · {dialogue.npcOccupation}
              {rel && rel.meetingsCount > 1 ? ` · ${rel.meetingsCount} encontros` : ''}
            </p>
            {rel?.impression && (
              <p
                className="dialogue-meta"
                style={{ fontStyle: 'italic', opacity: 0.82, marginTop: '2px' }}
              >
                {rel.impression}
              </p>
            )}
          </div>
          <button
            type="button"
            className="interaction-close-btn"
            onClick={onClose}
            aria-label="Encerrar conversa"
          >
            <IconX size={18} />
          </button>
        </div>

        <div className="dialogue-bubble">
          <p className="dialogue-text">“{dialogue.npcText}”</p>
        </div>

        <div className="dialogue-options">
          {dialogue.options.map((opt) => (
            <button
              key={opt.id}
              type="button"
              className="choice-btn dialogue-choice"
              onClick={() => onSelectOption(opt.id)}
            >
              <span className="choice-label">{opt.label}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

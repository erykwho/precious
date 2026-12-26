import { useMemo, useSyncExternalStore } from 'react';
import type { PlayerAppearance } from '@precious/core';
import {
  type PortraitMood,
  getPortraitRenderVersion,
  renderCharacterPortraitDataUrl,
  subscribePortraitUpdates,
} from './portraitRenderer';

export type PortraitSize = 'sm' | 'md' | 'lg' | 'xl';

interface CharacterPortraitProps {
  appearance: PlayerAppearance;
  ageYears: number;
  mood?: PortraitMood;
  size?: PortraitSize;
  seedKey?: string;
  alt?: string;
  className?: string;
}

const SIZE_PX: Record<PortraitSize, { w: number; h: number }> = {
  sm: { w: 40, h: 40 },
  md: { w: 54, h: 64 },
  lg: { w: 72, h: 86 },
  xl: { w: 96, h: 115 },
};

function hexToCss(hex: number): string {
  return `#${hex.toString(16).padStart(6, '0')}`;
}

export function CharacterPortrait({
  appearance,
  ageYears,
  mood = 'neutral',
  size = 'md',
  seedKey,
  alt = 'Retrato do personagem',
  className = '',
}: CharacterPortraitProps) {
  const renderVersion = useSyncExternalStore(
    subscribePortraitUpdates,
    getPortraitRenderVersion,
    () => 0,
  );
  const src = useMemo(
    () => renderCharacterPortraitDataUrl({ appearance, ageYears, mood, seedKey }),
    [appearance, ageYears, mood, seedKey, renderVersion],
  );
  const dim = SIZE_PX[size];

  return (
    <div
      className={`character-portrait-frame portrait-size-${size} portrait-mood-${mood} ${className}`.trim()}
      style={{ width: dim.w, height: dim.h }}
    >
      {src ? (
        <img
          src={src}
          alt={alt}
          width={dim.w}
          height={dim.h}
          className="character-portrait-img"
          draggable={false}
        />
      ) : (
        <svg
          width={dim.w}
          height={dim.h}
          viewBox="0 0 80 96"
          aria-hidden="true"
          className="character-portrait-fallback"
        >
          <rect width="80" height="96" fill="#1e293b" />
          <ellipse cx="40" cy="88" rx="30" ry="22" fill={hexToCss(appearance.jacketHex)} />
          <rect x="33" y="54" width="14" height="16" fill={hexToCss(appearance.skinHex)} />
          <ellipse cx="40" cy="40" rx="16" ry="20" fill={hexToCss(appearance.skinHex)} />
          {appearance.hairStyle !== 'bald' && (
            <path d="M24 38 C22 14, 58 14, 56 38 C50 26, 30 26, 24 38 Z" fill={hexToCss(appearance.hairHex)} />
          )}
        </svg>
      )}
    </div>
  );
}

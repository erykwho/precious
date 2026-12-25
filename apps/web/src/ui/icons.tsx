import type { ReactNode } from 'react';
import type { ActiveFoodMenu, WorldInteractionKind } from '@precious/core';

export interface IconProps {
  size?: number;
  className?: string;
  strokeWidth?: number;
}

function SvgIcon({
  size = 18,
  className,
  strokeWidth = 1.75,
  children,
}: IconProps & { children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className ? `ui-icon ${className}` : 'ui-icon'}
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

/* --- HUD, Vitals & Time --- */
export function IconHeart(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <path d="M19.5 12.57 12 20l-7.5-7.43a5 5 0 0 1 7.07-7.07L12 6l.43-.5a5 5 0 0 1 7.07 7.07Z" />
    </SvgIcon>
  );
}

export function IconBolt(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <path d="M13 2 4.5 13h6.5L10 22l9.5-11H13l0-9Z" />
    </SvgIcon>
  );
}

export function IconUtensils(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <path d="M4 3v7a3 3 0 0 0 3 3v8" />
      <path d="M7 3v7" />
      <path d="M10 3v7a3 3 0 0 1-3 3" />
      <path d="M17 3c1.66 0 3 2.24 3 5s-1.34 5-3 5v8" />
      <path d="M17 3v10" />
    </SvgIcon>
  );
}

export function IconPause(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <rect x="6" y="5" width="4" height="14" rx="1" />
      <rect x="14" y="5" width="4" height="14" rx="1" />
    </SvgIcon>
  );
}

export function IconPlay(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <path d="m7 4 12 8-12 8V4Z" />
    </SvgIcon>
  );
}

export function IconFastForward(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <path d="m4 6 7 6-7 6V6Z" />
      <path d="m13 6 7 6-7 6V6Z" />
    </SvgIcon>
  );
}

export function IconClock(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </SvgIcon>
  );
}

export function IconCoin(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v10" />
      <path d="M14.8 9.5a2.4 2.4 0 0 0-2.8-1.5c-1.4 0-2.5.8-2.5 2s1.1 1.7 2.5 2 2.5.8 2.5 2-1.1 2-2.5 2a2.5 2.5 0 0 1-2.8-1.5" />
    </SvgIcon>
  );
}

/* --- Weather --- */
export function IconSun(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2" />
      <path d="M12 20v2" />
      <path d="m4.93 4.93 1.41 1.41" />
      <path d="m17.66 17.66 1.41 1.41" />
      <path d="M2 12h2" />
      <path d="M20 12h2" />
      <path d="m6.34 17.66-1.41 1.41" />
      <path d="m19.07 4.93-1.41 1.41" />
    </SvgIcon>
  );
}

export function IconCloud(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <path d="M17.5 19H7a4.5 4.5 0 0 1-.82-8.92A6 6 0 0 1 17.7 9.4 4.8 4.8 0 0 1 17.5 19Z" />
    </SvgIcon>
  );
}

export function IconRain(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <path d="M17.5 15H7a4.2 4.2 0 0 1-.76-8.33 5.5 5.5 0 0 1 10.62-.63A4.5 4.5 0 0 1 17.5 15Z" />
      <path d="M9 18l-1 3" />
      <path d="M13 18l-1 3" />
      <path d="M17 18l-1 3" />
    </SvgIcon>
  );
}

export function IconStorm(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <path d="M17.5 14H7a4.2 4.2 0 0 1-.76-8.33 5.5 5.5 0 0 1 10.62-.63A4.5 4.5 0 0 1 17.5 14Z" />
      <path d="m13 14-3 5h4l-2 4" />
    </SvgIcon>
  );
}

export function IconCloudSun(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <path d="M12 3v1.5" />
      <path d="m5.5 6.5 1 1" />
      <path d="M16.5 9a4 4 0 0 0-7.2-1.8" />
      <path d="M17.5 19H7a4 4 0 0 1-.7-7.93 5 5 0 0 1 9.6-.58A4.2 4.2 0 0 1 17.5 19Z" />
    </SvgIcon>
  );
}

export function IconMoon(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11Z" />
    </SvgIcon>
  );
}

export function IconDroplet(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <path d="M12 3s6 6.8 6 11a6 6 0 1 1-12 0c0-4.2 6-11 6-11Z" />
    </SvgIcon>
  );
}

/* --- Status & Alerts --- */
export function IconAlertTriangle(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <path d="M10.3 3.9 2.4 17.5A2 2 0 0 0 4.1 20.5h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" />
      <path d="M12 9v4" />
      <path d="M12 16.5h.01" />
    </SvgIcon>
  );
}

export function IconBandage(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <rect x="3" y="9" width="18" height="6" rx="3" transform="rotate(-45 12 12)" />
      <path d="M11 11h.01" />
      <path d="M13 13h.01" />
      <path d="M13 11h.01" />
      <path d="M11 13h.01" />
    </SvgIcon>
  );
}

export function IconThermometer(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <path d="M14 14.76V5a2 2 0 0 0-4 0v9.76a4 4 0 1 0 4 0Z" />
      <path d="M12 11v6" />
    </SvgIcon>
  );
}

export function IconSiren(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <path d="M7 18v-5a5 5 0 0 1 10 0v5" />
      <path d="M4 18h16" />
      <path d="M12 3v2" />
      <path d="m4.5 6.5 1.4 1.4" />
      <path d="m19.5 6.5-1.4 1.4" />
    </SvgIcon>
  );
}

export function IconShield(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <path d="M12 3 4.5 6v6c0 4.5 3.1 7.9 7.5 9 4.4-1.1 7.5-4.5 7.5-9V6L12 3Z" />
    </SvgIcon>
  );
}

/* --- Camera & Navigation --- */
export function IconCameraIso(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <path d="m12 3 8 4.6v8.8L12 21l-8-4.6V7.6L12 3Z" />
      <path d="m4 7.6 8 4.6 8-4.6" />
      <path d="M12 12.2V21" />
    </SvgIcon>
  );
}

export function IconCamera3P(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <rect x="3" y="7" width="13" height="10" rx="2" />
      <path d="m16 10 5-3v10l-5-3" />
    </SvgIcon>
  );
}

export function IconCamera1P(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <path d="M2 12s3.8-6.5 10-6.5S22 12 22 12s-3.8 6.5-10 6.5S2 12 2 12Z" />
      <circle cx="12" cy="12" r="2.8" />
    </SvgIcon>
  );
}

export function IconCompass(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <circle cx="12" cy="12" r="9" />
      <polygon points="15.8 8.2 13.5 13.5 8.2 15.8 10.5 10.5 15.8 8.2" />
    </SvgIcon>
  );
}

export function IconCrosshair(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <circle cx="12" cy="12" r="6" />
      <path d="M12 2v4" />
      <path d="M12 18v4" />
      <path d="M2 12h4" />
      <path d="M18 12h4" />
    </SvgIcon>
  );
}

export function IconRotateCcw(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <path d="M4 12a8 8 0 1 0 2.3-5.6L4 8.7" />
      <path d="M4 4v4.7h4.7" />
    </SvgIcon>
  );
}

export function IconRotateCw(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <path d="M20 12a8 8 0 1 1-2.3-5.6L20 8.7" />
      <path d="M20 4v4.7h-4.7" />
    </SvgIcon>
  );
}

export function IconArrowUp(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <path d="m6 15 6-6 6 6" />
    </SvgIcon>
  );
}

export function IconArrowDown(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <path d="m6 9 6 6 6-6" />
    </SvgIcon>
  );
}

export function IconArrowLeft(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <path d="m15 6-6 6 6 6" />
    </SvgIcon>
  );
}

export function IconArrowRight(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <path d="m9 6 6 6-6 6" />
    </SvgIcon>
  );
}

export function IconChevronRight(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <path d="m9 6 6 6-6 6" />
    </SvgIcon>
  );
}

export function IconMoveRight(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <path d="M4 12h15" />
      <path d="m14 6 6 6-6 6" />
    </SvgIcon>
  );
}

export function IconMap(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <path d="m3 6 6-2 6 2 6-2v14l-6 2-6-2-6 2V6Z" />
      <path d="M9 4v14" />
      <path d="M15 6v14" />
    </SvgIcon>
  );
}

export function IconGlobe(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18" />
      <path d="M12 3a14 14 0 0 1 0 18" />
      <path d="M12 3a14 14 0 0 0 0 18" />
    </SvgIcon>
  );
}

export function IconPin(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <path d="M12 21s7-5.6 7-11a7 7 0 1 0-14 0c0 5.4 7 11 7 11Z" />
      <circle cx="12" cy="10" r="2.5" />
    </SvgIcon>
  );
}

export function IconFootprints(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <path d="M7.5 11.5c1.5 0 2.5-1.7 2.5-4S9 3 7.5 3 5 5.2 5 7.5s1 4 2.5 4Z" />
      <path d="M7 14c1 0 1.8.8 1.8 1.8S8 17.5 7 17.5s-1.8-.7-1.8-1.7S6 14 7 14Z" />
      <path d="M16.5 16.5c1.5 0 2.5-1.7 2.5-4S18 8 16.5 8 14 10.2 14 12.5s1 4 2.5 4Z" />
      <path d="M17 19c1 0 1.8.6 1.8 1.3S18 21.5 17 21.5s-1.8-.5-1.8-1.2S16 19 17 19Z" />
    </SvgIcon>
  );
}

/* --- Vehicle & Mechanics --- */
export function IconCar(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <path d="M5 11 6.8 6.4A2 2 0 0 1 8.6 5h6.8a2 2 0 0 1 1.8 1.4L19 11" />
      <rect x="3" y="11" width="18" height="6" rx="2" />
      <path d="M7 17v2" />
      <path d="M17 17v2" />
      <circle cx="7.2" cy="14" r=".7" fill="currentColor" stroke="none" />
      <circle cx="16.8" cy="14" r=".7" fill="currentColor" stroke="none" />
    </SvgIcon>
  );
}

export function IconFuel(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <path d="M5 20V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v15" />
      <path d="M3 20h14" />
      <path d="M7.5 7.5h5v3.5h-5Z" />
      <path d="M15 9h2a2 2 0 0 1 2 2v5a1.5 1.5 0 0 0 3 0v-6l-2-2" />
    </SvgIcon>
  );
}

export function IconWrench(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <path d="M14.7 6.3a4 4 0 0 0-5.2 5.2L4 17l3 3 5.5-5.5a4 4 0 0 0 5.2-5.2l-2.5 2.5-2.5-2.5 2-3Z" />
    </SvgIcon>
  );
}

export function IconHeadlight(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <path d="M11 6a6 6 0 0 0 0 12h1V6h-1Z" />
      <path d="M15 8h5" />
      <path d="M15 12h6" />
      <path d="M15 16h5" />
    </SvgIcon>
  );
}

export function IconHorn(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <path d="m3 11 10-4v10L3 13v-2Z" />
      <path d="M17 9a4 4 0 0 1 0 6" />
      <path d="M20 7a7 7 0 0 1 0 10" />
    </SvgIcon>
  );
}

export function IconSeatbelt(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <circle cx="12" cy="12" r="9" />
      <path d="m6.5 6.5 11 11" />
      <rect x="9.5" y="9.5" width="5" height="5" rx="1" transform="rotate(45 12 12)" />
    </SvgIcon>
  );
}

export function IconLamp(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <path d="M9 18h6" />
      <path d="M10 21h4" />
      <path d="M12 3a6 6 0 0 0-4 10.5c.8.7 1.3 1.5 1.5 2.5h5c.2-1 .7-1.8 1.5-2.5A6 6 0 0 0 12 3Z" />
    </SvgIcon>
  );
}

/* --- Actions, Chrome & Modals --- */
export function IconSettings(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
    </SvgIcon>
  );
}

export function IconX(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <path d="M18 6 6 18" />
      <path d="m6 6 12 12" />
    </SvgIcon>
  );
}

export function IconCheck(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <path d="m5 12 5 5 9-10" />
    </SvgIcon>
  );
}

export function IconPlus(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <path d="M12 5v14" />
      <path d="M5 12h14" />
    </SvgIcon>
  );
}

export function IconMinus(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <path d="M5 12h14" />
    </SvgIcon>
  );
}

export function IconSparkles(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <path d="M12 3l1.7 4.8L18.5 9.5l-4.8 1.7L12 16l-1.7-4.8L5.5 9.5l4.8-1.7L12 3Z" />
      <path d="M18.5 16l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7.7-2Z" />
    </SvgIcon>
  );
}

export function IconMonument(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <path d="M7 20V10a5 5 0 0 1 10 0v10" />
      <path d="M4 20h16" />
      <path d="M10 11h4" />
      <path d="M12 9v5" />
    </SvgIcon>
  );
}

export function IconScroll(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <path d="M7 4h11a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a3 3 0 0 1 3-3Z" />
      <path d="M9 9h7" />
      <path d="M9 13h7" />
      <path d="M9 17h4" />
    </SvgIcon>
  );
}

export function IconDice(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <rect x="4" y="4" width="16" height="16" rx="3" />
      <circle cx="9" cy="9" r="1" fill="currentColor" stroke="none" />
      <circle cx="15" cy="9" r="1" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1" fill="currentColor" stroke="none" />
      <circle cx="9" cy="15" r="1" fill="currentColor" stroke="none" />
      <circle cx="15" cy="15" r="1" fill="currentColor" stroke="none" />
    </SvgIcon>
  );
}

export function IconBriefcase(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <rect x="3" y="7" width="18" height="13" rx="2" />
      <path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2" />
      <path d="M3 13h18" />
    </SvgIcon>
  );
}

export function IconBackpack(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <path d="M5 10a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v9a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-9Z" />
      <path d="M9 5V4a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v1" />
      <path d="M8 14h8v4H8Z" />
    </SvgIcon>
  );
}

export function IconPackage(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Z" />
      <path d="M12 12 20 7.5" />
      <path d="M12 12v9" />
      <path d="M12 12 4 7.5" />
    </SvgIcon>
  );
}

export function IconTarget(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="5" />
      <circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" />
    </SvgIcon>
  );
}

export function IconHome(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <path d="m3 10.5 9-7.5 9 7.5" />
      <path d="M5 9.5V20h14V9.5" />
      <path d="M10 20v-5h4v5" />
    </SvgIcon>
  );
}

export function IconUsers(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M3 19a6 6 0 0 1 12 0" />
      <circle cx="17" cy="9" r="2.6" />
      <path d="M16 14.2a5 5 0 0 1 5 4.8" />
    </SvgIcon>
  );
}

export function IconTrophy(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <path d="M7 4h10v5a5 5 0 0 1-10 0V4Z" />
      <path d="M7 6H4v2a3 3 0 0 0 3 3" />
      <path d="M17 6h3v2a3 3 0 0 1-3 3" />
      <path d="M12 14v5" />
      <path d="M8 20h8" />
    </SvgIcon>
  );
}

export function IconMessage(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <path d="M4 5h16v11H9l-5 4V5Z" />
    </SvgIcon>
  );
}

export function IconVolume(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <path d="m4 9 5 0 4-4v14l-4-4H4V9Z" />
      <path d="M16.5 8.5a5 5 0 0 1 0 7" />
      <path d="M19.5 6a8.5 8.5 0 0 1 0 12" />
    </SvgIcon>
  );
}

export function IconGamepad(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <rect x="2.5" y="7" width="19" height="10" rx="5" />
      <path d="M7 12h4" />
      <path d="M9 10v4" />
      <circle cx="15.5" cy="11" r=".8" fill="currentColor" stroke="none" />
      <circle cx="17.5" cy="13" r=".8" fill="currentColor" stroke="none" />
    </SvgIcon>
  );
}

export function IconDownload(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <path d="M12 4v11" />
      <path d="m7.5 11.5 4.5 4.5 4.5-4.5" />
      <path d="M4 19h16" />
    </SvgIcon>
  );
}

export function IconPinBoard(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <path d="M9 4h6l-1 6 3 3H7l3-3-1-6Z" />
      <path d="M12 13v7" />
    </SvgIcon>
  );
}

export function IconSwords(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <path d="M14.5 4.5 19.5 4l-.5 5L8 20l-4-4L14.5 4.5Z" />
      <path d="m5 5 5 5" />
      <path d="m14 14 5 5" />
      <path d="M15 20l5-5" />
    </SvgIcon>
  );
}

/* --- Shop & World Objects --- */
export function IconStore(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <path d="M4 10h16l-1-5H5l-1 5Z" />
      <path d="M5 10v10h14V10" />
      <path d="M10 20v-5h4v5" />
    </SvgIcon>
  );
}

export function IconCoffee(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <path d="M4 9h12v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5V9Z" />
      <path d="M16 10h2a2.5 2.5 0 0 1 0 5h-2" />
      <path d="M7 4v2" />
      <path d="M11 4v2" />
    </SvgIcon>
  );
}

export function IconBakery(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <path d="M4 14c0-4.4 3.6-7 8-7s8 2.6 8 7c0 2.2-1.8 4-4 4H8c-2.2 0-4-1.8-4-4Z" />
      <path d="M9 10v5" />
      <path d="M15 10v5" />
    </SvgIcon>
  );
}

export function IconClinic(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <rect x="4" y="4" width="16" height="16" rx="3" />
      <path d="M12 8v8" />
      <path d="M8 12h8" />
    </SvgIcon>
  );
}

export function IconBook(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H12v17H6.5A2.5 2.5 0 0 0 4 22V5.5Z" />
      <path d="M20 5.5A2.5 2.5 0 0 0 17.5 3H12v17h5.5A2.5 2.5 0 0 1 20 22V5.5Z" />
    </SvgIcon>
  );
}

export function IconFridge(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <rect x="6" y="3" width="12" height="18" rx="2" />
      <path d="M6 10h12" />
      <path d="M9 6.5v1.5" />
      <path d="M9 13v3" />
    </SvgIcon>
  );
}

export function IconLuggage(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <rect x="4" y="7" width="16" height="12" rx="2" />
      <path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2" />
      <path d="M8 7v12" />
      <path d="M16 7v12" />
    </SvgIcon>
  );
}

export function IconDoor(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <rect x="5" y="3" width="14" height="18" rx="1.5" />
      <circle cx="15" cy="12" r=".9" fill="currentColor" stroke="none" />
    </SvgIcon>
  );
}

export function IconLock(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <rect x="5" y="11" width="14" height="9" rx="2" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </SvgIcon>
  );
}

export function IconWindow(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <rect x="4" y="4" width="16" height="16" rx="1.5" />
      <path d="M12 4v16" />
      <path d="M4 12h16" />
    </SvgIcon>
  );
}

export function IconBed(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <path d="M3 18V8" />
      <path d="M3 14h18v4" />
      <path d="M21 14v-2a3 3 0 0 0-3-3h-7v5" />
      <circle cx="7" cy="11.5" r="1.5" />
    </SvgIcon>
  );
}

export function IconBus(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <rect x="4" y="4" width="16" height="13" rx="2.5" />
      <path d="M4 11h16" />
      <path d="M7 17v3" />
      <path d="M17 17v3" />
      <circle cx="8" cy="14" r=".7" fill="currentColor" stroke="none" />
      <circle cx="16" cy="14" r=".7" fill="currentColor" stroke="none" />
    </SvgIcon>
  );
}

export function IconTrash(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <path d="M4 7h16" />
      <path d="M9 7V4h6v3" />
      <path d="M6 7l1 13h10l1-13" />
    </SvgIcon>
  );
}

export function IconSearch(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <circle cx="11" cy="11" r="6.5" />
      <path d="m16 16 4.5 4.5" />
    </SvgIcon>
  );
}

export function IconKey(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <circle cx="8" cy="14" r="4" />
      <path d="m11 11 8-8" />
      <path d="m16 6 2 2" />
      <path d="m18.5 3.5 2 2" />
    </SvgIcon>
  );
}

export function IconSliders(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <path d="M4 6h16" />
      <path d="M4 12h16" />
      <path d="M4 18h16" />
      <circle cx="9" cy="6" r="2" fill="var(--bg-obsidian, #0d0f12)" />
      <circle cx="15" cy="12" r="2" fill="var(--bg-obsidian, #0d0f12)" />
      <circle cx="10" cy="18" r="2" fill="var(--bg-obsidian, #0d0f12)" />
    </SvgIcon>
  );
}

export function IconTV(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <rect x="3" y="6" width="18" height="12" rx="2" />
      <path d="M8 21h8" />
      <path d="M12 18v3" />
    </SvgIcon>
  );
}

export function IconRadio(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <rect x="3" y="8" width="18" height="12" rx="2" />
      <path d="M6 8 16 4" />
      <circle cx="8.5" cy="14" r="2.5" />
      <path d="M14 12h4" />
      <path d="M14 16h4" />
    </SvgIcon>
  );
}

export function IconFlask(p: IconProps) {
  return (
    <SvgIcon {...p}>
      <path d="M9 3h6" />
      <path d="M10 3v6l-5 9a2 2 0 0 0 1.7 3h10.6a2 2 0 0 0 1.7-3l-5-9V3" />
      <path d="M8 15h8" />
    </SvgIcon>
  );
}

export function IconShopMenu({ kind, size = 18 }: { kind: ActiveFoodMenu['kind']; size?: number }) {
  switch (kind) {
    case 'market':
      return <IconStore size={size} />;
    case 'cafe':
      return <IconCoffee size={size} />;
    case 'bakery':
      return <IconBakery size={size} />;
    case 'clinic':
      return <IconClinic size={size} />;
    case 'bookstore':
      return <IconBook size={size} />;
    case 'fridge':
      return <IconFridge size={size} />;
    case 'car_trunk':
      return <IconLuggage size={size} />;
    default:
      return <IconStore size={size} />;
  }
}

export function InteractionIcon({
  kind,
  label,
  size = 16,
}: {
  kind: WorldInteractionKind;
  label?: string;
  size?: number;
}) {
  switch (kind) {
    case 'door_toggle':
      return <IconDoor size={size} />;
    case 'door_lock':
    case 'door_knock':
      return <IconLock size={size} />;
    case 'window_toggle':
    case 'curtain_toggle':
      return <IconWindow size={size} />;
    case 'light_toggle':
      return <IconLamp size={size} />;
    case 'appliance_use': {
      const lower = (label ?? '').toLowerCase();
      if (lower.includes('tv')) return <IconTV size={size} />;
      if (lower.includes('rádio') || lower.includes('radio')) return <IconRadio size={size} />;
      if (lower.includes('pia') || lower.includes('chuveiro') || lower.includes('banho')) {
        return <IconDroplet size={size} />;
      }
      if (lower.includes('abajur') || lower.includes('luz')) return <IconLamp size={size} />;
      if (lower.includes('vaso')) return <IconHome size={size} />;
      return <IconCoffee size={size} />;
    }
    case 'container_search':
      return <IconSearch size={size} />;
    case 'shop_open':
    case 'vending_buy':
      return <IconStore size={size} />;
    case 'fridge_open':
      return <IconFridge size={size} />;
    case 'car_enter':
      return <IconCar size={size} />;
    case 'car_trunk':
      return <IconLuggage size={size} />;
    case 'car_refuel':
    case 'car_emergency_fuel':
      return <IconFuel size={size} />;
    case 'car_repair':
    case 'car_emergency_repair':
      return <IconWrench size={size} />;
    case 'car_headlights':
      return <IconHeadlight size={size} />;
    case 'car_horn':
      return <IconHorn size={size} />;
    case 'bench_rest':
    case 'bed_rest':
      return <IconBed size={size} />;
    case 'work_shift':
      return <IconBriefcase size={size} />;
    case 'water_drink':
      return <IconDroplet size={size} />;
    case 'notice_read':
      return <IconPinBoard size={size} />;
    case 'atm_use':
    case 'pay_fines':
      return <IconCoin size={size} />;
    case 'bus_travel':
      return <IconBus size={size} />;
    case 'melee_attack':
      return <IconSwords size={size} />;
    default:
      return <IconSparkles size={size} />;
  }
}

export function MilestoneIcon({ id, size = 18 }: { id: string; size?: number }) {
  const lower = id.toLowerCase();
  if (lower === 'steady_hands') {
    return <IconPackage size={size} />;
  }
  if (lower === 'good_neighbor') {
    return <IconUsers size={size} />;
  }
  if (lower === 'three_horizons') {
    return <IconCompass size={size} />;
  }
  if (lower.includes('car') || lower.includes('drive') || lower.includes('road')) {
    return <IconCar size={size} />;
  }
  if (lower.includes('work') || lower.includes('career') || lower.includes('job')) {
    return <IconBriefcase size={size} />;
  }
  if (lower.includes('friend') || lower.includes('social') || lower.includes('npc')) {
    return <IconUsers size={size} />;
  }
  if (lower.includes('money') || lower.includes('rich') || lower.includes('wealth')) {
    return <IconCoin size={size} />;
  }
  if (lower.includes('city') || lower.includes('travel') || lower.includes('explore')) {
    return <IconMap size={size} />;
  }
  if (lower.includes('home') || lower.includes('house') || lower.includes('upgrade')) {
    return <IconHome size={size} />;
  }
  if (lower.includes('survive') || lower.includes('day') || lower.includes('age')) {
    return <IconClock size={size} />;
  }
  return <IconTrophy size={size} />;
}

export function FoodItemCategoryIcon({
  category,
  size = 18,
}: {
  category?: string;
  size?: number;
}) {
  switch (category) {
    case 'drink':
      return <IconCoffee size={size} />;
    case 'bakery':
      return <IconBakery size={size} />;
    case 'medical':
      return <IconClinic size={size} />;
    case 'book':
      return <IconBook size={size} />;
    case 'weapon':
      return <IconSwords size={size} />;
    case 'food':
    default:
      return <IconUtensils size={size} />;
  }
}

export function ObjectiveIcon({
  id,
  completed,
  size = 16,
}: {
  id: string;
  completed?: boolean;
  size?: number;
}) {
  if (completed) return <IconCheck size={size} />;
  const lower = id.toLowerCase();
  if (lower.includes('work') || lower.includes('shift')) return <IconBriefcase size={size} />;
  if (lower.includes('deliver') || lower.includes('drive')) return <IconPackage size={size} />;
  if (lower.includes('talk') || lower.includes('social')) return <IconMessage size={size} />;
  if (lower.includes('food') || lower.includes('eat')) return <IconUtensils size={size} />;
  return <IconTarget size={size} />;
}

export function SkillIcon({ id, size = 16 }: { id: string; size?: number }) {
  switch (id) {
    case 'work':
      return <IconBriefcase size={size} />;
    case 'driving':
      return <IconCar size={size} />;
    case 'social':
      return <IconUsers size={size} />;
    case 'fitness':
      return <IconBolt size={size} />;
    case 'survival':
    default:
      return <IconCompass size={size} />;
  }
}

export function HomeUpgradeIcon({ id, size = 16 }: { id: string; size?: number }) {
  const lower = id.toLowerCase();
  if (lower.includes('bed') || lower.includes('comfort')) return <IconBed size={size} />;
  if (lower.includes('kitchen') || lower.includes('fridge')) return <IconFridge size={size} />;
  if (lower.includes('security') || lower.includes('lock')) return <IconLock size={size} />;
  return <IconHome size={size} />;
}

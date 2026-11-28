export const themePalettes = {
  light: {
    bg: '#F6F8F7',
    card: '#FFFFFF',
    cardElevated: '#EFF3F1',
    border: '#DCE3DF',
    text: '#0F172A',
    textMuted: '#64748B',
    primary: '#0F766E',
    primaryText: '#FFFFFF',
    primarySoft: '#E6F4F1',
    accent: '#0369A1',
    accentSoft: '#E0F2FE',
    warning: '#B45309',
    warningSoft: '#FEF3C7',
    danger: '#B91C1C',
    dangerSoft: '#FEE2E2'
  },
  dark: {
    bg: '#0B1115',
    card: '#131C22',
    cardElevated: '#1A262E',
    border: '#25333C',
    text: '#F1F5F9',
    textMuted: '#94A3B8',
    primary: '#14B8A6',
    primaryText: '#042F2E',
    primarySoft: 'rgba(20, 184, 166, 0.14)',
    accent: '#38BDF8',
    accentSoft: 'rgba(56, 189, 248, 0.14)',
    warning: '#F59E0B',
    warningSoft: 'rgba(245, 158, 11, 0.15)',
    danger: '#F87171',
    dangerSoft: 'rgba(248, 113, 113, 0.15)'
  }
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24
} as const;

export const radii = {
  sm: 8,
  md: 10,
  lg: 14,
  pill: 999
} as const;

export type ThemePalette = (typeof themePalettes)['light'] | (typeof themePalettes)['dark'];

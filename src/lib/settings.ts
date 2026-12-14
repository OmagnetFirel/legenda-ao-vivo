import type { Lang } from './engines';

export interface Settings {
  engine: 'whisper' | 'webspeech';
  model: string;
  language: Lang;
  uiLang: Lang;
  preferGpu: boolean;
  source: 'mic' | 'tab';
  deviceId: string;
  fontSize: number;
  maxLines: number;
  position: 'bottom' | 'top';
  look: 'box' | 'outline';
  background: 'transparent' | 'green' | 'dark';
}

export const MODELS = [
  { id: 'onnx-community/whisper-tiny', label: 'tiny', size: '~40 MB' },
  { id: 'onnx-community/whisper-base', label: 'base', size: '~80 MB' },
  { id: 'onnx-community/whisper-small', label: 'small', size: '~250 MB' },
] as const;

const KEY = 'legenda-ao-vivo:settings';

export function defaultSettings(): Settings {
  const pt = (navigator.language || 'pt').toLowerCase().startsWith('pt');
  return {
    engine: 'whisper',
    model: MODELS[1].id,
    language: pt ? 'pt' : 'en',
    uiLang: pt ? 'pt' : 'en',
    preferGpu: true,
    source: 'mic',
    deviceId: '',
    fontSize: 40,
    maxLines: 2,
    position: 'bottom',
    look: 'box',
    background: 'dark',
  };
}

export function loadSettings(): Settings {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return { ...defaultSettings(), ...saved };
  } catch {
    return defaultSettings();
  }
}

export function saveSettings(s: Settings) {
  localStorage.setItem(KEY, JSON.stringify(s));
}

/* Sync between the control page and the caption window (same browser). */

export interface OverlayState {
  lines: string[];
  partial: string;
  settings: Settings;
}

export const CHANNEL = 'legenda-ao-vivo';

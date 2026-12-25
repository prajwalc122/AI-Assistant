export type ThemeMode = 'dark' | 'light';

export type AssistantModel = 'gemini-3.5-flash-lite' | 'gemini-helium';

export type VoiceState = 'idle' | 'listening' | 'thinking' | 'speaking';

export interface VoiceTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface AccentPreset {
  id: string;
  label: string;
  hex: string;
  lightHex: string;
}

export const ACCENT_PRESETS: AccentPreset[] = [
  { id: 'cyan', label: 'Arc Cyan', hex: '#00d4ff', lightHex: '#007ea7' },
  { id: 'emerald', label: 'Emerald', hex: '#00ffa3', lightHex: '#059669' },
  { id: 'gold', label: 'Gold', hex: '#ffc233', lightHex: '#d97706' },
  { id: 'violet', label: 'Violet', hex: '#a879ff', lightHex: '#7c3aed' },
  { id: 'crimson', label: 'Crimson', hex: '#ff3b5c', lightHex: '#dc2626' },
];

export type GeminiVoice = 'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr';

export const GEMINI_VOICES: Array<{ id: GeminiVoice; label: string }> = [
  { id: 'Charon', label: 'Charon (Male · Deep)' },
  { id: 'Fenrir', label: 'Fenrir (Male · Bold)' },
  { id: 'Puck', label: 'Puck (Male · Bright)' },
  { id: 'Kore', label: 'Kore (Female · Calm)' },
  { id: 'Zephyr', label: 'Zephyr (Female · Soft)' },
];

export interface VoicePreferences {
  assistantName: string;
  theme: ThemeMode;
  accentId: string;
  model: AssistantModel;
  voice: GeminiVoice;
  autoSpeak: boolean;
}

export interface ActionRequest {
  id: string;
  type: 'open_url' | 'open_app' | 'set_alarm' | 'app_control';
  params: Record<string, string | number | boolean>;
  status: 'ready' | 'pending_device';
}


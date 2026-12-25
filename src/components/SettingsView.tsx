import { Download, Moon, Sun, Trash2, X } from 'lucide-react';
import {
  ACCENT_PRESETS,
  GEMINI_VOICES,
  type AssistantModel,
  type GeminiVoice,
  type VoicePreferences,
} from '../types';

interface SettingsViewProps {
  open: boolean;
  prefs: VoicePreferences;
  onClose: () => void;
  onUpdate: (patch: Partial<VoicePreferences>) => void;
  onClearHistory: () => void;
}

export function SettingsView({
  open,
  prefs,
  onClose,
  onUpdate,
  onClearHistory,
}: SettingsViewProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Voice assistant settings"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          backgroundColor: 'var(--surface-panel)',
          borderColor: 'var(--surface-border)',
          color: 'var(--text-primary)',
        }}
        className="max-h-[90vh] w-full max-w-sm overflow-y-auto rounded-2xl border p-5 shadow-2xl"
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="font-display text-base font-semibold tracking-tight">Settings</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border transition-opacity hover:opacity-75"
            style={{ borderColor: 'var(--surface-border)', color: 'var(--text-muted)' }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4">
          <label className="block text-xs">
            <span style={{ color: 'var(--text-muted)' }}>Assistant name</span>
            <input
              type="text"
              value={prefs.assistantName}
              onChange={(e) => onUpdate({ assistantName: e.target.value })}
              className="mt-1.5 h-9 w-full rounded-lg border bg-transparent px-3 text-sm outline-none"
              style={{ borderColor: 'var(--surface-border)' }}
            />
          </label>

          <label className="block text-xs">
            <span style={{ color: 'var(--text-muted)' }}>Model</span>
            <select
              value={prefs.model}
              onChange={(e) => onUpdate({ model: e.target.value as AssistantModel })}
              className="mt-1.5 h-9 w-full rounded-lg border bg-transparent px-3 text-sm outline-none"
              style={{ borderColor: 'var(--surface-border)' }}
            >
              <option value="gemini-3.5-flash-lite" className="bg-slate-900 text-slate-100">
                gemini-3.5-flash-lite (Fast)
              </option>
              <option value="gemini-helium" className="bg-slate-900 text-slate-100">
                gemini-helium (Smart)
              </option>
            </select>
          </label>

          <label className="block text-xs">
            <span style={{ color: 'var(--text-muted)' }}>Voice</span>
            <select
              value={prefs.voice}
              onChange={(e) => onUpdate({ voice: e.target.value as GeminiVoice })}
              className="mt-1.5 h-9 w-full rounded-lg border bg-transparent px-3 text-sm outline-none"
              style={{ borderColor: 'var(--surface-border)' }}
            >
              {GEMINI_VOICES.map((v) => (
                <option key={v.id} value={v.id} className="bg-slate-900 text-slate-100">
                  {v.label}
                </option>
              ))}
            </select>
          </label>

          <div className="flex items-center justify-between text-xs">
            <span>Speak replies aloud</span>
            <input
              type="checkbox"
              checked={prefs.autoSpeak}
              onChange={(e) => onUpdate({ autoSpeak: e.target.checked })}
              className="h-4 w-4 accent-cyan-400"
            />
          </div>

          <div className="flex items-center justify-between text-xs">
            <span>Theme</span>
            <button
              type="button"
              onClick={() => onUpdate({ theme: prefs.theme === 'dark' ? 'light' : 'dark' })}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs"
              style={{ borderColor: 'var(--surface-border)' }}
            >
              {prefs.theme === 'dark' ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5" />}
              {prefs.theme === 'dark' ? 'Dark' : 'Light'}
            </button>
          </div>

          <div>
            <div className="mb-2 text-xs" style={{ color: 'var(--text-muted)' }}>
              Core color
            </div>
            <div className="flex gap-2">
              {ACCENT_PRESETS.map((preset) => {
                const active = prefs.accentId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    aria-label={preset.label}
                    onClick={() => onUpdate({ accentId: preset.id })}
                    className="h-7 w-7 rounded-full border-2 transition-transform hover:scale-110"
                    style={{
                      backgroundColor: prefs.theme === 'dark' ? preset.hex : preset.lightHex,
                      borderColor: active ? 'var(--text-primary)' : 'transparent',
                    }}
                  />
                );
              })}
            </div>
          </div>

          <div className="space-y-2 border-t pt-3" style={{ borderColor: 'var(--surface-border)' }}>
            <a
              href="/downloads/NINJA-ANDROID.zip"
              download="NINJA-ANDROID.zip"
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium transition-opacity hover:opacity-80"
              style={{ borderColor: 'var(--surface-border)', color: 'var(--accent)' }}
            >
              <Download className="h-3.5 w-3.5" />
              Download Android ZIP
            </a>
            <button
              type="button"
              onClick={() => {
                onClearHistory();
                onClose();
              }}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-rose-500/40 px-3 py-2 text-xs font-medium text-rose-500 transition-colors hover:bg-rose-500/10"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Clear conversation
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

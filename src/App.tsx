import { FormEvent, useEffect, useRef, useState } from 'react';
import { Keyboard, Moon, Send, Settings, Sun, Volume2, VolumeX, X } from 'lucide-react';
import {
  ACCENT_PRESETS,
  GEMINI_VOICES,
  type ActionRequest,
  type GeminiVoice,
  type VoicePreferences,
  type VoiceState,
  type VoiceTurn,
} from './types';
import { ArcCoreButton } from './components/ArcCoreButton';
import { SettingsView } from './components/SettingsView';
import { WebsiteActionCard } from './components/WebsiteActionCard';

const PREFS_KEY = 'ninja_voice_prefs_v2';
const MEMORY_KEY = 'mark_lviii_memory_v1';

const DEFAULT_PREFS: VoicePreferences = {
  assistantName: 'Ninja',
  theme: 'dark',
  accentId: 'cyan',
  model: 'gemini-3.5-flash-lite',
  voice: 'Charon',
  autoSpeak: true,
};

function loadPrefs(): VoicePreferences {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    return raw
      ? { ...DEFAULT_PREFS, ...(JSON.parse(raw) as Partial<VoicePreferences>) }
      : DEFAULT_PREFS;
  } catch {
    return DEFAULT_PREFS;
  }
}

function pickSupportedMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return 'audio/webm';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
    'audio/ogg',
  ];
  for (const c of candidates) {
    if (MediaRecorder.isTypeSupported(c)) return c;
  }
  return '';
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = String(reader.result || '');
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read recorded audio.'));
    reader.readAsDataURL(blob);
  });
}

export default function App() {
  const [prefs, setPrefs] = useState<VoicePreferences>(loadPrefs);
  const [voiceState, setVoiceState] = useState<VoiceState>('idle');
  const [statusHint, setStatusHint] = useState('');
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [lastUserLine, setLastUserLine] = useState('');
  const [assistantLine, setAssistantLine] = useState('');
  const [actions, setActions] = useState<ActionRequest[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<VoiceTurn[]>([]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [typeOpen, setTypeOpen] = useState(false);
  const [draft, setDraft] = useState('');

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioCacheRef = useRef<{ text: string; voice: string; url: string } | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', prefs.theme === 'dark');
    const preset = ACCENT_PRESETS.find((p) => p.id === prefs.accentId) || ACCENT_PRESETS[0];
    const hex = prefs.theme === 'dark' ? preset.hex : preset.lightHex;
    root.style.setProperty('--accent', hex);
    root.style.setProperty('--accent-soft', `${hex}22`);
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  }, [prefs]);

  useEffect(() => {
    if (typeOpen) inputRef.current?.focus();
  }, [typeOpen]);

  const releaseMic = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setRecordingSeconds(0);
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    recorderRef.current = null;
  };

  const stopSpeaking = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      audioRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setVoiceState((s) => (s === 'speaking' ? 'idle' : s));
  };

  useEffect(() => {
    return () => {
      releaseMic();
      stopSpeaking();
    };
  }, []);

  const speakBrowserFallback = (text: string) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      setVoiceState('idle');
      return;
    }
    window.speechSynthesis.cancel();
    const clean = text.replace(/[*_`#>]/g, '').trim();
    if (!clean) {
      setVoiceState('idle');
      return;
    }
    const utt = new SpeechSynthesisUtterance(clean);
    utt.onstart = () => setVoiceState('speaking');
    utt.onend = () => setVoiceState('idle');
    utt.onerror = () => setVoiceState('idle');
    window.speechSynthesis.speak(utt);
  };

  const playAudioUrl = async (url: string, fallbackText: string) => {
    stopSpeaking();
    const audio = new Audio(url);
    audioRef.current = audio;
    audio.onplay = () => setVoiceState('speaking');
    audio.onended = () => {
      audioRef.current = null;
      setVoiceState('idle');
    };
    audio.onerror = () => {
      audioRef.current = null;
      speakBrowserFallback(fallbackText);
    };
    try {
      await audio.play();
    } catch {
      audioRef.current = null;
      speakBrowserFallback(fallbackText);
    }
  };

  const speakWithGemini = async (text: string, force = false) => {
    if (!force && !prefs.autoSpeak) {
      setVoiceState('idle');
      return;
    }
    const clean = text.replace(/[*_`#>]/g, '').trim();
    if (!clean) {
      setVoiceState('idle');
      return;
    }

    if (
      audioCacheRef.current &&
      audioCacheRef.current.text === clean &&
      audioCacheRef.current.voice === prefs.voice
    ) {
      await playAudioUrl(audioCacheRef.current.url, clean);
      return;
    }

    setStatusHint('Generating voice...');
    setVoiceState('thinking');

    try {
      const resp = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: clean, voice: prefs.voice }),
      });
      const data = await resp.json();
      setStatusHint('');
      if (!resp.ok || !data.audioBase64) {
        speakBrowserFallback(clean);
        return;
      }
      const url = `data:${data.mimeType || 'audio/wav'};base64,${data.audioBase64}`;
      audioCacheRef.current = { text: clean, voice: prefs.voice, url };
      await playAudioUrl(url, clean);
    } catch {
      setStatusHint('');
      speakBrowserFallback(clean);
    }
  };

  const sendToAssistant = async (rawText: string) => {
    const text = rawText.trim();
    if (!text) {
      setVoiceState('idle');
      return;
    }

    setError(null);
    setStatusHint('Thinking...');
    setLastUserLine(text);
    setAssistantLine('');
    setActions([]);
    setVoiceState('thinking');

    let savedMemory: unknown[] = [];
    try {
      const m = localStorage.getItem(MEMORY_KEY);
      if (m) savedMemory = JSON.parse(m);
    } catch {
      savedMemory = [];
    }

    try {
      const resp = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: text,
          model: prefs.model,
          assistantName: prefs.assistantName,
          history: history.slice(-16),
          memory: savedMemory,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data.error || `Request failed (${resp.status})`);
      }

      if (Array.isArray(data.memoryUpdates) && data.memoryUpdates.length > 0) {
        const existing = Array.isArray(savedMemory)
          ? (savedMemory as Array<{ category: string; key: string; value: string; updated: string }>)
          : [];
        const map = new Map(existing.map((e) => [`${e.category}/${e.key}`, e]));
        for (const item of data.memoryUpdates) {
          map.set(`${item.category}/${item.key}`, item);
        }
        localStorage.setItem(MEMORY_KEY, JSON.stringify(Array.from(map.values())));
      }

      const incomingActions: ActionRequest[] = Array.isArray(data.actionRequests)
        ? data.actionRequests
        : [];
      const cardActions: ActionRequest[] = [];
      let clearedChat = false;

      for (const act of incomingActions) {
        if (act.type === 'app_control') {
          const cmd = String(act.params.command || '');
          if (cmd === 'theme_dark') setPrefs((p) => ({ ...p, theme: 'dark' }));
          else if (cmd === 'theme_light') setPrefs((p) => ({ ...p, theme: 'light' }));
          else if (cmd === 'open_settings') setSettingsOpen(true);
          else if (cmd === 'autospeak_on') setPrefs((p) => ({ ...p, autoSpeak: true }));
          else if (cmd === 'autospeak_off') {
            stopSpeaking();
            setPrefs((p) => ({ ...p, autoSpeak: false }));
          } else if (cmd === 'set_voice') {
            const v = String(act.params.voice || '');
            if (GEMINI_VOICES.some((gv) => gv.id === v)) {
              setPrefs((p) => ({ ...p, voice: v as GeminiVoice }));
            }
          } else if (cmd === 'clear_chat') {
            clearedChat = true;
            audioCacheRef.current = null;
            setHistory([]);
            setLastUserLine('');
            setActions([]);
          }
        } else {
          cardActions.push(act);
        }
      }

      const reply = String(data.reply || '').trim();
      setAssistantLine(reply);
      if (!clearedChat) {
        setActions(cardActions);
        setHistory((prev) => [
          ...prev.slice(-18),
          { role: 'user', content: text },
          { role: 'assistant', content: reply },
        ]);
      }
      await speakWithGemini(reply);
    } catch (err) {
      setStatusHint('');
      setVoiceState('idle');
      setError(err instanceof Error ? err.message : 'Unable to reach assistant.');
    }
  };

  const transcribeAndRespond = async (blob: Blob) => {
    if (blob.size < 600) {
      setVoiceState('idle');
      setError('Recording was too short. Tap the core, speak, then tap again to stop.');
      return;
    }

    setVoiceState('thinking');
    setStatusHint('Transcribing...');
    setError(null);

    try {
      const audioBase64 = await blobToBase64(blob);
      const mimeType = (blob.type || 'audio/webm').split(';')[0];
      const resp = await fetch('/api/transcribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ audioBase64, mimeType }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data.error || `Transcription failed (${resp.status})`);
      }
      const transcript = String(data.transcript || '').trim();
      if (!transcript) {
        setStatusHint('');
        setVoiceState('idle');
        setError('Could not hear clear speech. Please try again closer to the microphone.');
        return;
      }
      await sendToAssistant(transcript);
    } catch (err) {
      setStatusHint('');
      setVoiceState('idle');
      setError(err instanceof Error ? err.message : 'Voice transcription failed.');
    }
  };

  const startRecording = async () => {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setError('Microphone recording is not supported here. Tap "Type instead" below.');
      return;
    }

    stopSpeaking();
    setError(null);
    setStatusHint('');
    chunksRef.current = [];

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const preferredMime = pickSupportedMimeType();
      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const mime = recorder.mimeType || preferredMime || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: mime });
        chunksRef.current = [];
        releaseMic();
        void transcribeAndRespond(blob);
      };

      recorder.onerror = () => {
        releaseMic();
        setVoiceState('idle');
        setError('Microphone recording encountered an error.');
      };

      recorderRef.current = recorder;
      recorder.start();
      setVoiceState('listening');
      setRecordingSeconds(0);
      timerRef.current = window.setInterval(() => {
        setRecordingSeconds((sec) => {
          if (sec >= 29) {
            recorderRef.current?.stop();
            return 30;
          }
          return sec + 1;
        });
      }, 1000);
    } catch (err) {
      releaseMic();
      setVoiceState('idle');
      const msg = err instanceof Error ? err.message : 'Microphone access denied.';
      setError(
        msg.toLowerCase().includes('denied') || msg.toLowerCase().includes('permission')
          ? 'Microphone permission denied. Allow mic access in your browser and try again.'
          : `Microphone error: ${msg}`
      );
    }
  };

  const handleOrbClick = () => {
    if (voiceState === 'listening') {
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.stop();
      }
      return;
    }
    if (voiceState === 'speaking') {
      stopSpeaking();
      return;
    }
    if (voiceState === 'thinking') {
      return;
    }
    void startRecording();
  };

  const handleTextSubmit = (e: FormEvent) => {
    e.preventDefault();
    const clean = draft.trim();
    if (!clean || voiceState === 'thinking') return;
    setDraft('');
    setTypeOpen(false);
    void sendToAssistant(clean);
  };

  const handleClear = () => {
    stopSpeaking();
    audioCacheRef.current = null;
    setHistory([]);
    setLastUserLine('');
    setAssistantLine('');
    setActions([]);
    setStatusHint('');
    setError(null);
  };

  const statusText =
    voiceState === 'listening'
      ? `Listening · ${recordingSeconds}s · tap core to send`
      : voiceState === 'thinking'
        ? statusHint || 'Thinking...'
        : voiceState === 'speaking'
          ? 'Speaking... tap core to interrupt'
          : 'Tap the core to speak';

  return (
    <div
      className="relative flex h-full w-full flex-col overflow-hidden"
      style={{ backgroundColor: 'var(--surface-bg)', color: 'var(--text-primary)' }}
    >
      <header className="flex h-16 shrink-0 items-center justify-between px-5 sm:px-7">
        <div className="flex items-center">
          <span
            role="img"
            aria-label={prefs.assistantName}
            className="block h-7 w-[116px] transition-colors duration-200"
            style={{
              backgroundColor: 'var(--text-primary)',
              WebkitMaskImage: 'url(/assets/ninja-logo.png)',
              maskImage: 'url(/assets/ninja-logo.png)',
              WebkitMaskSize: 'contain',
              maskSize: 'contain',
              WebkitMaskRepeat: 'no-repeat',
              maskRepeat: 'no-repeat',
              WebkitMaskPosition: 'left center',
              maskPosition: 'left center',
            }}
          />
        </div>

        <div className="flex items-center gap-2">
          {voiceState === 'speaking' && (
            <button
              type="button"
              onClick={stopSpeaking}
              aria-label="Stop speaking"
              className="inline-flex h-9 w-9 items-center justify-center rounded-full border transition-opacity hover:opacity-80"
              style={{ borderColor: 'var(--surface-border)', color: 'var(--accent)' }}
            >
              <VolumeX className="h-4 w-4" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setPrefs((p) => ({ ...p, theme: p.theme === 'dark' ? 'light' : 'dark' }))}
            aria-label="Toggle theme"
            className="inline-flex h-9 w-9 items-center justify-center rounded-full border transition-opacity hover:opacity-80"
            style={{ borderColor: 'var(--surface-border)', color: 'var(--text-muted)' }}
          >
            {prefs.theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            aria-label="Open settings"
            className="inline-flex h-9 w-9 items-center justify-center rounded-full border transition-opacity hover:opacity-80"
            style={{ borderColor: 'var(--surface-border)', color: 'var(--text-muted)' }}
          >
            <Settings className="h-4 w-4" />
          </button>
        </div>
      </header>

      <main className="flex min-h-0 flex-1 flex-col items-center justify-center overflow-y-auto px-6 py-4 text-center">
        <ArcCoreButton state={voiceState} onClick={handleOrbClick} />

        <p
          className="font-mono mt-7 text-xs tracking-wide uppercase tabular-nums"
          style={{ color: voiceState === 'listening' ? '#ffb547' : 'var(--text-muted)' }}
        >
          {statusText}
        </p>

        <div className="mt-6 flex min-h-[136px] w-full max-w-xl flex-col items-center justify-start gap-3">
          {lastUserLine && (
            <p className="text-sm leading-relaxed" style={{ color: 'var(--text-muted)' }}>
              “{lastUserLine}”
            </p>
          )}

          {assistantLine && (
            <>
              <p className="text-base leading-relaxed font-normal sm:text-lg">
                {assistantLine}
              </p>
              <button
                type="button"
                onClick={() =>
                  voiceState === 'speaking'
                    ? stopSpeaking()
                    : void speakWithGemini(assistantLine, true)
                }
                disabled={voiceState === 'thinking'}
                className="inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs transition-opacity hover:opacity-80 disabled:opacity-40"
                style={{ borderColor: 'var(--surface-border)', color: 'var(--accent)' }}
              >
                {voiceState === 'speaking' ? (
                  <>
                    <VolumeX className="h-3.5 w-3.5" />
                    Stop voice
                  </>
                ) : (
                  <>
                    <Volume2 className="h-3.5 w-3.5" />
                    Play voice reply
                  </>
                )}
              </button>
            </>
          )}

          {actions.length > 0 && (
            <div className="mt-1 flex w-full flex-col items-center gap-2">
              {actions.map((act) => (
                <WebsiteActionCard key={act.id} action={act} />
              ))}
            </div>
          )}

          {error && (
            <p className="mt-1 max-w-md rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-500 dark:text-rose-300">
              {error}
            </p>
          )}
        </div>
      </main>

      <footer className="flex h-20 shrink-0 items-center justify-center px-5">
        {typeOpen ? (
          <form onSubmit={handleTextSubmit} className="flex w-full max-w-md items-center gap-2">
            <input
              ref={inputRef}
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={`Type to ${prefs.assistantName}...`}
              className="h-10 flex-1 rounded-full border bg-transparent px-4 text-sm outline-none"
              style={{ borderColor: 'var(--surface-border)', color: 'var(--text-primary)' }}
            />
            <button
              type="submit"
              disabled={!draft.trim() || voiceState === 'thinking'}
              aria-label="Send"
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-slate-950 disabled:opacity-40"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              <Send className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setTypeOpen(false)}
              aria-label="Close keyboard input"
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border"
              style={{ borderColor: 'var(--surface-border)', color: 'var(--text-muted)' }}
            >
              <X className="h-4 w-4" />
            </button>
          </form>
        ) : (
          <button
            type="button"
            onClick={() => setTypeOpen(true)}
            aria-label="Type message instead"
            className="inline-flex items-center gap-2 rounded-full border px-4 py-2 text-xs transition-opacity hover:opacity-80"
            style={{ borderColor: 'var(--surface-border)', color: 'var(--text-muted)' }}
          >
            <Keyboard className="h-3.5 w-3.5" />
            Type instead
          </button>
        )}
      </footer>

      <SettingsView
        open={settingsOpen}
        prefs={prefs}
        onClose={() => setSettingsOpen(false)}
        onUpdate={(patch) => setPrefs((p) => ({ ...p, ...patch }))}
        onClearHistory={handleClear}
      />
    </div>
  );
}

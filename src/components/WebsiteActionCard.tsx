import { useState } from 'react';
import { AlarmClock, ExternalLink, Eye, Globe, Smartphone, X } from 'lucide-react';
import type { ActionRequest } from '../types';

interface WebsiteActionCardProps {
  action: ActionRequest;
}

export function WebsiteActionCard({ action }: WebsiteActionCardProps) {
  const [previewOpen, setPreviewOpen] = useState(false);

  if (action.type === 'open_url') {
    const url = String(action.params.url || '');
    const label = String(action.params.label || 'Website');
    const host = String(action.params.host || '');
    const embedUrl = action.params.embedUrl ? String(action.params.embedUrl) : '';

    if (!/^https?:\/\//i.test(url)) return null;

    return (
      <>
        <div
          className="flex w-full max-w-md items-center gap-3 rounded-2xl border px-3.5 py-2.5 text-left"
          style={{
            backgroundColor: 'var(--surface-panel)',
            borderColor: 'var(--surface-border)',
          }}
        >
          <div
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
            style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
          >
            <Globe className="h-4 w-4" />
          </div>

          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{label}</p>
            {host && (
              <p className="truncate text-xs" style={{ color: 'var(--text-muted)' }}>
                {host}
              </p>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {embedUrl && (
              <button
                type="button"
                onClick={() => setPreviewOpen(true)}
                aria-label={`Preview ${label} inside app`}
                className="inline-flex h-8 items-center gap-1 rounded-full border px-2.5 text-xs transition-opacity hover:opacity-80"
                style={{ borderColor: 'var(--surface-border)', color: 'var(--text-muted)' }}
              >
                <Eye className="h-3.5 w-3.5" />
                Here
              </button>
            )}
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium text-slate-950 transition-opacity hover:opacity-90"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              Open
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        </div>

        {previewOpen && embedUrl && (
          <div className="fixed inset-0 z-50 flex flex-col bg-black/80 p-3 backdrop-blur-sm sm:p-6">
            <div
              className="mx-auto flex h-full w-full max-w-4xl flex-col overflow-hidden rounded-2xl border"
              style={{
                backgroundColor: 'var(--surface-panel)',
                borderColor: 'var(--surface-border)',
              }}
            >
              <div
                className="flex h-12 shrink-0 items-center justify-between border-b px-4"
                style={{ borderColor: 'var(--surface-border)' }}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <Globe className="h-4 w-4 shrink-0" style={{ color: 'var(--accent)' }} />
                  <span className="truncate text-sm font-medium">{label}</span>
                </div>
                <div className="flex items-center gap-2">
                  <a
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs transition-opacity hover:opacity-80"
                    style={{ borderColor: 'var(--surface-border)', color: 'var(--accent)' }}
                  >
                    New tab
                    <ExternalLink className="h-3 w-3" />
                  </a>
                  <button
                    type="button"
                    onClick={() => setPreviewOpen(false)}
                    aria-label="Close preview"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-full border transition-opacity hover:opacity-80"
                    style={{ borderColor: 'var(--surface-border)', color: 'var(--text-muted)' }}
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>
              <iframe
                src={embedUrl}
                title={label}
                className="min-h-0 flex-1 w-full bg-white"
                sandbox="allow-scripts allow-same-origin allow-popups allow-forms allow-presentation"
                allow="autoplay; encrypted-media; picture-in-picture"
                referrerPolicy="no-referrer"
              />
            </div>
          </div>
        )}
      </>
    );
  }

  if (action.type === 'set_alarm') {
    const title = String(action.params.title || 'Reminder');
    const hour = String(action.params.hour ?? 0).padStart(2, '0');
    const minute = String(action.params.minute ?? 0).padStart(2, '0');
    return (
      <div
        className="flex w-full max-w-md items-center gap-3 rounded-2xl border px-3.5 py-2.5 text-left"
        style={{
          backgroundColor: 'var(--surface-panel)',
          borderColor: 'var(--surface-border)',
        }}
      >
        <div
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
          style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
        >
          <AlarmClock className="h-4 w-4" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{title}</p>
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
            {hour}:{minute} · Native alarm works in Android app only
          </p>
        </div>
      </div>
    );
  }

  if (action.type === 'open_app') {
    const appName = String(action.params.app_name || 'App');
    return (
      <div
        className="flex w-full max-w-md items-center gap-3 rounded-2xl border px-3.5 py-2.5 text-left"
        style={{
          backgroundColor: 'var(--surface-panel)',
          borderColor: 'var(--surface-border)',
        }}
      >
        <div
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
          style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
        >
          <Smartphone className="h-4 w-4" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{appName}</p>
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
            Native phone app cannot launch from a browser tab
          </p>
        </div>
      </div>
    );
  }

  return null;
}

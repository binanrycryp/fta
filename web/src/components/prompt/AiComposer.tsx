import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { ArrowUp, Check, ChevronDown, FolderOpen, Globe, Menu, Mic, Plus, X } from 'lucide-react';

export interface ComposerModel {
  id: string;
  name: string;
  provider?: string;
  context?: number;
}

export interface ComposerFlags {
  search: boolean;
  think: boolean;
  canvas: boolean;
}

export interface ComposerFile {
  id: string;
  name: string;
  size: number;
  type: string;
  text?: string;
  dataUrl?: string;
}

export interface ComposerSend {
  message: string;
  files: ComposerFile[];
  flags: ComposerFlags;
}

interface Suggestion {
  title: string;
  prompt: string;
}

export interface AiComposerProps {
  value: string;
  onChange: (value: string) => void;
  onSend: (payload: ComposerSend) => void;
  isLoading: boolean;
  placeholder?: string;
  models: ComposerModel[];
  model: string;
  onModelChange: (id: string) => void;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  boxRef: RefObject<HTMLDivElement | null>;
  scrollRef?: RefObject<HTMLDivElement | null>;
  onTyping?: () => void;
  empty?: boolean;
  suggestions?: Suggestion[];
  onSuggestion?: (prompt: string) => void;
  children?: ReactNode;
  topLeft?: ReactNode;
  topRight?: ReactNode;
  footer?: ReactNode;
  tools?: number;
  canvas: boolean;
  onMenu: () => void;
  onOpenFolder?: () => void;
}

const ACCEPTED = '.txt,.md,.json,.csv,.log,.ts,.tsx,.js,.jsx,.py,.rs,.go,.yaml,.yml,.toml';

export function AiComposer({
  value,
  onChange,
  onSend,
  isLoading,
  placeholder = 'Ask anything',
  models,
  model,
  onModelChange,
  textareaRef,
  boxRef,
  scrollRef,
  onTyping,
  empty = false,
  suggestions = [],
  onSuggestion,
  children,
  topLeft,
  topRight,
  footer,
  tools = 0,
  canvas,
  onMenu,
  onOpenFolder,
}: AiComposerProps) {
  const [files, setFiles] = useState<ComposerFile[]>([]);
  const [search, setSearch] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [listening, setListening] = useState(false);
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const recognitionRef = useRef<any>(null);

  const selected = useMemo(() => models.find((m) => m.id === model) ?? models[0], [models, model]);
  const canSend = value.trim().length > 0 && !isLoading;

  useEffect(() => {
    const onDown = (event: MouseEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setMenuOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, []);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(180, Math.max(24, el.scrollHeight))}px`;
  }, [value, textareaRef]);

  const addFiles = async (incoming: FileList | File[] | null) => {
    if (!incoming) return;
    const next: ComposerFile[] = [];
    for (const file of Array.from(incoming)) {
      if (files.length + next.length >= 6) break;
      const id = `${Date.now()}-${file.name}-${Math.random().toString(36).slice(2, 6)}`;
      if (file.type.startsWith('image/')) {
        if (file.size > 10 * 1024 * 1024) continue;
        const dataUrl = await new Promise<string>((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.readAsDataURL(file);
        });
        next.push({ id, name: file.name, size: file.size, type: file.type, dataUrl });
      } else {
        if (file.size > 240 * 1024) continue;
        try {
          next.push({ id, name: file.name, size: file.size, type: file.type || 'text/plain', text: await file.text() });
        } catch {
          /* unreadable file, skip */
        }
      }
    }
    if (next.length) setFiles((prev) => [...prev, ...next]);
  };

  const submit = () => {
    if (!canSend) return;
    onSend({ message: value.trim(), files, flags: { search, think: false, canvas } });
    setFiles([]);
  };


  const dictate = () => {
    if (listening) {
      recognitionRef.current?.stop?.();
      setListening(false);
      return;
    }
    const Recognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (Recognition) {
      try {
        const rec = new Recognition();
        rec.lang = 'en-US';
        rec.interimResults = false;
        rec.continuous = false;
        rec.onresult = (event: any) => {
          const text = Array.from(event.results)
            .map((r: any) => r[0]?.transcript ?? '')
            .join(' ')
            .trim();
          if (text) onChange(value ? `${value} ${text}` : text);
        };
        rec.onend = () => setListening(false);
        rec.onerror = () => setListening(false);
        recognitionRef.current = rec;
        rec.start();
        setListening(true);
        return;
      } catch {
        /* fall through to the visual meter */
      }
    }
    setListening(true);
    window.setTimeout(() => setListening(false), 2400);
  };

  return (
    <div
      className={`aic ${dragging ? 'dragging' : ''}`}
      onDragOver={(event) => {
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(event) => {
        event.preventDefault();
        setDragging(false);
        void addFiles(event.dataTransfer.files);
      }}
    >
      {(topLeft || topRight) && (
        <div className="aic-topbar">
          {topLeft && <div className="aic-topleft">{topLeft}</div>}
          {topRight && <div className="aic-topright">{topRight}</div>}
        </div>
      )}

      <div className="aic-scroll" ref={scrollRef}>
        {empty ? (
          <div className="aic-hero">
            <span className="aic-orb" aria-hidden="true">
              <i />
              <i />
            </span>
            <p className="aic-title">What are we working on?</p>
            <div className="aic-chips">
              {suggestions.map((s) => (
                <button
                  type="button"
                  key={s.title}
                  className="aic-chip"
                  onClick={() => onSuggestion?.(s.prompt)}
                >
                  {s.title}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="aic-conversation msg-thread">{children}</div>
        )}
      </div>

      <div className="aic-form" ref={boxRef}>
        <div className="aic-box">
          {files.length > 0 && (
            <div className="aic-files">
              {files.map((file) => (
                <span className="aic-file" key={file.id}>
                  <span>{file.name}</span>
                  <button type="button" aria-label={`Remove ${file.name}`} onClick={() => setFiles((prev) => prev.filter((f) => f.id !== file.id))}>
                    <X size={10} />
                  </button>
                </span>
              ))}
            </div>
          )}

          <textarea
            ref={textareaRef}
            className="aic-input"
            rows={1}
            value={value}
            placeholder={placeholder}
            aria-label="Message"
            onChange={(event) => {
              onChange(event.target.value);
              onTyping?.();
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault();
                submit();
              }
            }}
          />

          <div className="aic-tools">
            <button type="button" className="aic-iconbtn" aria-label="Attach files" onClick={() => fileInput.current?.click()}>
              <Plus size={17} />
            </button>
            <input
              ref={fileInput}
              type="file"
              multiple
              accept={ACCEPTED}
              hidden
              onChange={(event) => {
                void addFiles(event.target.files);
                event.target.value = '';
              }}
            />

            <div className="aic-menu-wrap" ref={menuRef}>
              <button
                type="button"
                className="aic-pill"
                aria-haspopup="listbox"
                aria-expanded={menuOpen}
                onClick={() => setMenuOpen((v) => !v)}
              >
                <span className="aic-pill-label">{selected?.name ?? 'Model'}</span>
                <ChevronDown size={11} className={`aic-chev ${menuOpen ? 'open' : ''}`} />
              </button>

              {menuOpen && (
                <div className="aic-dropdown" role="listbox">
                  <div className="aic-dropdown-head">
                    {tools > 0 ? `${tools} local tools available` : 'Choose a model'}
                  </div>
                  {models.map((m) => (
                    <button
                      type="button"
                      role="option"
                      aria-selected={m.id === model}
                      key={m.id}
                      className={`aic-option ${m.id === model ? 'active' : ''}`}
                      onClick={() => {
                        onModelChange(m.id);
                        setMenuOpen(false);
                      }}
                    >
                      <span>
                        <b>{m.name}</b>
                        <em>{m.provider ?? m.id}{m.context ? ` · ${m.context.toLocaleString()} ctx` : ''}</em>
                      </span>
                      {m.id === model && <Check size={12} />}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <button
              type="button"
              className={`aic-pill ${search ? 'on' : ''}`}
              aria-pressed={search}
              onClick={() => setSearch((v) => !v)}
            >
              <Globe size={13} />
              <span className="aic-pill-label aic-hide-sm">Search</span>
            </button>
            {onOpenFolder && (
              <button type="button" className="aic-pill" onClick={onOpenFolder} title="Pick the folder the agent works in">
                <FolderOpen size={13} />
                <span className="aic-pill-label">Open Folder</span>
              </button>
            )}
            <button
              type="button"
              className="aic-pill aic-menu-pill"
              aria-label="Session menu"
              onClick={onMenu}
            >
              <Menu size={14} />
              <span className="aic-pill-label">Menu</span>
            </button>

            <div className="aic-spacer" />

            {listening && (
              <span className="aic-wave" aria-label="Listening">
                {Array.from({ length: 5 }, (_, i) => <i key={i} style={{ animationDelay: `${i * 90}ms` }} />)}
              </span>
            )}
            <button
              type="button"
              className={`aic-iconbtn ${listening ? 'live' : ''}`}
              aria-label="Dictate"
              aria-pressed={listening}
              onClick={dictate}
            >
              <Mic size={16} />
            </button>
            <button
              type="button"
              className="aic-send"
              aria-label={isLoading ? 'Stop' : 'Send'}
              disabled={!canSend}
              onClick={submit}
            >
              <ArrowUp size={16} />
            </button>
          </div>
        </div>

        {footer && <div className="aic-foot">{footer}</div>}
      </div>
    </div>
  );
}

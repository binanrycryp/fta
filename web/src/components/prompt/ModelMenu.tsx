import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Search } from 'lucide-react';

export interface ModelOption {
  id: string;
  name: string;
  provider?: string;
  context?: number;
}

interface Props {
  models: ModelOption[];
  value: string;
  onChange: (id: string) => void;
}

/** Liquid-glass model picker with filter + full keyboard navigation. */
export function ModelMenu({ models, value, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [pos, setPos] = useState({ left: 0, top: 0, width: 268, maxHeight: 280 });
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const selected = models.find((m) => m.id === value);
  const options = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return models;
    return models.filter((m) => `${m.name} ${m.id} ${m.provider ?? ''}`.toLowerCase().includes(q));
  }, [models, query]);

  useLayoutEffect(() => {
    if (!open || !btnRef.current) return;
    const rect = btnRef.current.getBoundingClientRect();
    const width = Math.max(268, Math.min(320, rect.width + 120));
    const maxHeight = Math.min(288, window.innerHeight - 96);
    const openUp = window.innerHeight - rect.bottom < 300 && rect.top > 320;
    const top = openUp ? Math.max(12, rect.top - maxHeight - 8) : Math.min(window.innerHeight - maxHeight - 12, rect.bottom + 8);
    const left = Math.min(Math.max(12, rect.right - width), window.innerWidth - width - 12);
    setPos({ left, top, width, maxHeight });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActive(Math.max(0, models.findIndex((m) => m.id === value)));
    const t = window.setTimeout(() => inputRef.current?.focus(), 30);
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (menuRef.current?.contains(target) || btnRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(t);
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, models, value]);

  const choose = (id: string) => {
    onChange(id);
    setOpen(false);
    btnRef.current?.focus();
  };

  return (
    <div className="pc-model">
      <button
        ref={btnRef}
        type="button"
        className={`pc-model-btn ${open ? 'open' : ''}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Model: ${selected?.name ?? value}`}
        onClick={() => setOpen((v) => !v)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            setOpen(true);
          }
        }}
      >
        <span className="pc-model-dot" aria-hidden="true" />
        <span className="pc-model-name">{selected?.name ?? value}</span>
        <ChevronDown size={12} className={open ? 'flip' : ''} />
      </button>

      {open &&
        createPortal(
          <div
            ref={menuRef}
            className="pc-menu"
            style={{ left: pos.left, top: pos.top, width: pos.width, maxHeight: pos.maxHeight }}
            role="listbox"
            aria-label="Choose model"
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActive((i) => Math.min(options.length - 1, i + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActive((i) => Math.max(0, i - 1));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                const pick = options[active];
                if (pick) choose(pick.id);
              } else if (e.key === 'Tab') {
                setOpen(false);
              }
            }}
          >
            <div className="pc-menu-search">
              <Search size={12} />
              <input
                ref={inputRef}
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setActive(0);
                }}
                placeholder="Filter models…"
                aria-label="Filter models"
              />
            </div>
            <div className="pc-menu-list">
              {options.length === 0 && <div className="pc-menu-empty">No model matches “{query}”.</div>}
              {options.map((m, i) => (
                <button
                  key={m.id}
                  type="button"
                  role="option"
                  aria-selected={m.id === value}
                  className={`pc-menu-item ${i === active ? 'active' : ''}`}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => choose(m.id)}
                >
                  <span className="pc-menu-copy">
                    <b>{m.name}</b>
                    <em>{m.provider ? `${m.provider} · ` : ''}{m.id}</em>
                  </span>
                  {m.id === value && <Check size={13} />}
                </button>
              ))}
            </div>
            <div className="pc-menu-foot">
              <span><kbd>↑</kbd><kbd>↓</kbd> move</span>
              <span><kbd>↵</kbd> pick</span>
              <span><kbd>Esc</kbd> close</span>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}

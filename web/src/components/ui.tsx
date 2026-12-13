import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { Check, Copy, X, Inbox, type LucideIcon } from 'lucide-react';
import { statusLabel, pctOf } from '../lib/format';
import { useToast } from '../lib/toast';

export function Card({
  title,
  subtitle,
  actions,
  children,
  className = '',
  bodyClass = '',
  noBody = false,
  icon: Icon,
  style,
}: {
  title?: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
  className?: string;
  bodyClass?: string;
  noBody?: boolean;
  icon?: LucideIcon;
  style?: CSSProperties;
}) {
  return (
    <section className={`card ${className}`} style={style}>
      {title !== undefined && (
        <header className="card-head">
          {Icon && <Icon size={13} color="var(--muted)" />}
          <div style={{ minWidth: 0 }}>
            <div className="card-title">{title}</div>
            {subtitle && <div className="card-sub">{subtitle}</div>}
          </div>
          {actions && <div className="card-actions">{actions}</div>}
        </header>
      )}
      {noBody ? children : <div className={`card-body ${bodyClass}`}>{children}</div>}
    </section>
  );
}

export function StatusPill({ status, label }: { status: string; label?: string }) {
  return (
    <span className={`pill ${status}`}>
      <span className="dot" />
      {label ?? statusLabel(status)}
    </span>
  );
}

export function QuotaBar({ used, limit, showText = true }: { used: number; limit: number; showText?: boolean }) {
  const pct = pctOf(used, limit);
  const tone = pct >= 90 ? 'danger' : pct >= 70 ? 'warn' : '';
  return (
    <div className="quota" title={`${used} of ${limit} daily requests`}>
      <div className="quota-track">
        <div className={`quota-fill ${tone}`} style={{ width: `${pct}%` }} />
      </div>
      {showText && <span className="quota-text">{pct}%</span>}
    </div>
  );
}

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label?: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label ?? 'toggle'}
      className={`switch ${checked ? 'on' : ''}`}
      onClick={() => onChange(!checked)}
    />
  );
}

export function Seg<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="seg" role="tablist">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          aria-selected={value === o.value}
          className={value === o.value ? 'active' : ''}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Modal({
  open,
  title,
  description,
  onClose,
  children,
  footer,
}: {
  open: boolean;
  title: string;
  description?: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <div>
            <h3>{title}</h3>
            {description && <p>{description}</p>}
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close dialog">
            <X size={14} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function CopyButton({ text, label = 'Copy', className = 'btn btn-sm' }: { text: string; label?: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  const { push } = useToast();
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const el = document.createElement('textarea');
      el.value = text;
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      el.remove();
    }
    setCopied(true);
    push('Copied to clipboard');
    timer.current = window.setTimeout(() => setCopied(false), 1600);
  };

  return (
    <button type="button" className={className} onClick={copy} aria-label={label || 'Copy to clipboard'} title={label || 'Copy to clipboard'}>
      {copied ? <Check size={12} /> : <Copy size={12} />}
      {label}
    </button>
  );
}

export function PageHead({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="page-head">
      <div className="titles">
        <h1>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </div>
  );
}

export function EmptyState({ icon: Icon = Inbox, title, detail }: { icon?: LucideIcon; title: string; detail?: string }) {
  return (
    <div className="empty">
      <Icon size={20} />
      <div style={{ color: 'var(--subtle)', fontWeight: 500 }}>{title}</div>
      {detail && <div style={{ fontSize: 10.5 }}>{detail}</div>}
    </div>
  );
}

export function MiniBars({ values, maxHeight = 18 }: { values: number[]; maxHeight?: number }) {
  const max = Math.max(1, ...values);
  return (
    <div className="mini-bars" style={{ height: maxHeight }}>
      {values.map((v, i) => (
        <span key={i} style={{ height: Math.max(2, Math.round((v / max) * maxHeight)), opacity: v === 0 ? 0.35 : 1 }} />
      ))}
    </div>
  );
}

export function FormError({ message }: { message: string | null }) {
  if (!message) return null;
  return <div className="modal-error">{message}</div>;
}

export function Spinner({
  size = 'default',
  className = '',
}: {
  size?: 'sm' | 'default' | 'lg';
  className?: string;
}) {
  const dimension = size === 'sm' ? 12 : size === 'lg' ? 24 : 16;
  return (
    <svg
      className={`spinner ${className}`}
      width={dimension}
      height={dimension}
      viewBox="0 0 24 24"
      fill="none"
      role="status"
      aria-label="Loading"
    >
      <circle cx="12" cy="12" r="9.5" stroke="currentColor" strokeOpacity="0.22" strokeWidth="2.5" />
      <path d="M21.5 12a9.5 9.5 0 0 0-9.5-9.5" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
}

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { ChevronLeft, Loader2, X } from 'lucide-react';

/* ---------- brand ---------- */

export const APP_NAME = 'SaltyApp';

export function Logo({ size = 28, withText = true }) {
  return (
    <span className="logo">
      <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
        <rect width="64" height="64" rx="16" fill="var(--primary)" />
        <path d="M32 12 46 26 32 52 18 26Z" fill="#fff" />
        <path d="M18 26h28L32 12Z" fill="#CFE0FF" />
      </svg>
      {withText && <span className="logo-text">{APP_NAME}</span>}
    </span>
  );
}

/* ---------- toast + confirm (tiny global stores) ---------- */

let toastListener = null;
export function toast(message, kind = 'info') {
  toastListener?.({ id: Math.random(), message, kind });
}
let confirmListener = null;
/** Promise-based confirm dialog: `if (await confirmDialog('삭제할까요?')) ...` */
export function confirmDialog(message, { okText = '확인', danger = false, detail } = {}) {
  return new Promise((resolve) => confirmListener?.({ message, okText, danger, detail, resolve }));
}

export function GlobalLayer() {
  const [toasts, setToasts] = useState([]);
  const [confirm, setConfirm] = useState(null);
  useEffect(() => {
    toastListener = (t) => {
      setToasts((ts) => [...ts, t]);
      setTimeout(() => setToasts((ts) => ts.filter((x) => x.id !== t.id)), 2600);
    };
    confirmListener = setConfirm;
    return () => {
      toastListener = null;
      confirmListener = null;
    };
  }, []);
  const close = (v) => {
    confirm?.resolve(v);
    setConfirm(null);
  };
  return (
    <>
      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast toast-${t.kind}`}>
            {t.message}
          </div>
        ))}
      </div>
      {confirm && (
        <Modal onClose={() => close(false)} small>
          <div className="confirm">
            <p className="confirm-msg">{confirm.message}</p>
            {confirm.detail && <p className="muted">{confirm.detail}</p>}
            <div className="row gap-8 mt-16">
              <Button variant="secondary" block onClick={() => close(false)}>
                취소
              </Button>
              <Button variant={confirm.danger ? 'danger' : 'primary'} block onClick={() => close(true)} autoFocus>
                {confirm.okText}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}

/* ---------- primitives ---------- */

export function Button({ variant = 'primary', size, block, loading, icon: Icon, children, className = '', ...rest }) {
  return (
    <button
      className={`btn btn-${variant} ${size ? `btn-${size}` : ''} ${block ? 'btn-block' : ''} ${className}`}
      disabled={loading || rest.disabled}
      {...rest}
    >
      {loading ? <Loader2 className="spin" size={16} /> : Icon ? <Icon size={size === 'sm' ? 15 : 17} /> : null}
      {children}
    </button>
  );
}

export function IconButton({ icon: Icon, label, className = '', size = 20, ...rest }) {
  return (
    <button className={`icon-btn ${className}`} aria-label={label} title={label} {...rest}>
      <Icon size={size} />
    </button>
  );
}

/**
 * A click on a field's empty space or its title would otherwise "click" the first control
 * inside: fine for a text box (it gets the focus), wrong for a row of buttons or checkboxes,
 * where it picked the first one.
 */
function onFieldClick(e) {
  if (e.target.closest('button, input, select, textarea, a, label') !== e.currentTarget) return;
  const control = e.currentTarget.control;
  const typing =
    control &&
    (control.tagName === 'TEXTAREA' ||
      control.tagName === 'SELECT' ||
      (control.tagName === 'INPUT' && !['checkbox', 'radio', 'button', 'submit'].includes(control.type)));
  if (!typing) e.preventDefault();
}

/** A labelled form field; inline puts the label and what it holds on one line (for short things shown as they are). */
export function Field({ label, hint, error, children, required, inline }) {
  return (
    <label className={inline ? 'field field-inline' : 'field'} onClick={onFieldClick}>
      {label && (
        <span className="field-label">
          {label}
          {required && <span className="req"> *</span>}
        </span>
      )}
      {children}
      {error ? <span className="field-error">{error}</span> : hint ? <span className="field-hint">{hint}</span> : null}
    </label>
  );
}

export function Modal({ title, onClose, children, footer, small, wide }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose?.();
    window.addEventListener('keydown', onKey);
    document.body.classList.add('no-scroll');
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.classList.remove('no-scroll');
    };
  }, [onClose]);
  return createPortal(
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className={`modal ${small ? 'modal-sm' : ''} ${wide ? 'modal-wide' : ''}`} role="dialog" aria-modal="true">
        {title && (
          <div className="modal-head">
            <h3>{title}</h3>
            <IconButton icon={X} label="닫기" onClick={onClose} />
          </div>
        )}
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

export function Loading({ label = '불러오는 중' }) {
  return (
    <div className="loading">
      <Loader2 className="spin" size={22} />
      <span>{label}</span>
    </div>
  );
}

export function ErrorBox({ error, onRetry }) {
  if (!error) return null;
  return (
    <div className="error-box">
      <span>{error.message || String(error)}</span>
      {onRetry && (
        <Button size="sm" variant="secondary" onClick={onRetry}>
          다시 시도
        </Button>
      )}
    </div>
  );
}

export function Empty({ icon: Icon, title, children, action }) {
  return (
    <div className="empty">
      {Icon && (
        <div className="empty-icon">
          <Icon size={26} />
        </div>
      )}
      <p className="empty-title">{title}</p>
      {children && <p className="muted">{children}</p>}
      {action && <div className="mt-12">{action}</div>}
    </div>
  );
}

const AVATAR_COLORS = ['#4C6EF5', '#12B886', '#F76707', '#7950F2', '#E64980', '#1098AD', '#F59F00', '#37B24D'];
export function Avatar({ name = '?', size = 36 }) {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const label = name === '익명' ? '?' : name.length > 2 ? name.slice(-2) : name;
  return (
    <span
      className="avatar"
      style={{ width: size, height: size, fontSize: size * 0.36, background: AVATAR_COLORS[h % AVATAR_COLORS.length] }}
      aria-hidden="true"
    >
      {label}
    </span>
  );
}

export function Badge({ children, tone = 'gray', style }) {
  return (
    <span className={`badge badge-${tone}`} style={style}>
      {children}
    </span>
  );
}

export function Segmented({ value, onChange, options }) {
  return (
    <div className="segmented" role="tablist">
      {options.map((o) => (
        <button key={o.value} role="tab" aria-selected={value === o.value} className={value === o.value ? 'active' : ''} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/**
 * A filter of many choices (셀 …): chips that wrap on a wide screen, one dropdown on a phone so
 * the row never runs off the side. options: [{ value, label, group? }]; group heads an optgroup.
 */
export function FilterChips({ value, onChange, options, label, className = '' }) {
  const at = options.findIndex((o) => o.value === value);
  const groups = [];
  for (const [i, o] of options.entries()) {
    const last = groups[groups.length - 1];
    if (last && last.name === (o.group || null)) last.items.push([i, o]);
    else groups.push({ name: o.group || null, items: [[i, o]] });
  }
  const item = ([i, o]) => (
    <option key={i} value={i}>
      {o.label}
    </option>
  );
  return (
    <>
      <div className={`chips wrap filter-chips ${className}`}>
        {options.map((o) => (
          <button key={String(o.value)} type="button" className={`chip ${value === o.value ? 'active' : ''}`} onClick={() => onChange(o.value)}>
            {o.group ? `${o.group} ${o.label}` : o.label}
          </button>
        ))}
      </div>
      <select className={`select filter-select ${className}`} value={at < 0 ? '' : at} onChange={(e) => onChange(options[Number(e.target.value)].value)} aria-label={label}>
        {groups.map((g, k) =>
          g.name ? (
            <optgroup key={k} label={g.name}>
              {g.items.map(item)}
            </optgroup>
          ) : (
            g.items.map(item)
          ),
        )}
      </select>
    </>
  );
}

export function PageHeader({ title, sub, back, actions }) {
  return (
    <div className="page-header">
      <div className="page-header-main">
        {back && (
          <Link to={back} className="icon-btn back-btn" aria-label="뒤로">
            <ChevronLeft size={22} />
          </Link>
        )}
        <div>
          <h1>{title}</h1>
          {sub && <p className="page-sub">{sub}</p>}
        </div>
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </div>
  );
}

export function Progress({ value, tone }) {
  const v = Math.max(0, Math.min(1, value || 0));
  return (
    <div className="progress">
      <div className={`progress-bar ${tone ? `tone-${tone}` : ''}`} style={{ width: `${v * 100}%` }} />
    </div>
  );
}

import { Children, cloneElement, forwardRef, isValidElement, useId, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import type { LucideIcon } from 'lucide-react';
import { useSettings } from '../app/settings';
import { formatMinor, type Minor } from '../lib/money';
import { formatDate, type ISODate } from '../lib/dates';
import type { PayStatus } from '../domain/ledger';

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(' ');
}

/* ── Buttons ───────────────────────────────────────────── */

type Variant = 'primary' | 'gold' | 'secondary' | 'ghost' | 'danger' | 'subtle';
const VARIANTS: Record<Variant, string> = {
  primary: 'bg-brand text-on-brand hover:bg-brand-2 dark:bg-gold dark:text-[#101D2C] dark:hover:brightness-105',
  gold: 'bg-gold text-[#101D2C] hover:brightness-[1.04]',
  secondary: 'bg-surface text-ink border border-line-strong/80 hover:bg-surface-2',
  subtle: 'bg-surface-2 text-ink hover:bg-surface-3',
  ghost: 'text-ink-2 hover:bg-surface-2 hover:text-ink',
  danger: 'bg-bad-soft text-bad hover:brightness-95',
};

interface BtnProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: 'sm' | 'md' | 'lg';
  icon?: LucideIcon;
  loading?: boolean;
  block?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, BtnProps>(function Button(
  { variant = 'primary', size = 'md', icon: Icon, loading, block, className, children, disabled, ...rest },
  ref,
) {
  const sz = size === 'sm' ? 'h-9 px-3 text-[13px] gap-1.5 rounded-lg' : size === 'lg' ? 'h-14 px-5 text-[16px] gap-2.5 rounded-2xl' : 'h-12 px-4 text-[15px] gap-2 rounded-xl';
  return (
    <button
      ref={ref}
      type="button"
      disabled={disabled || loading}
      className={cx(
        'inline-flex min-w-0 select-none items-center justify-center text-center leading-tight font-semibold transition-[background-color,filter,transform,opacity] duration-150 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-45',
        sz,
        VARIANTS[variant],
        block && 'w-full',
        className,
      )}
      {...rest}
    >
      {loading ? <Spinner size={18} /> : Icon ? <Icon size={size === 'sm' ? 16 : 19} strokeWidth={2} aria-hidden /> : null}
      {children}
    </button>
  );
});

interface IconBtnProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon: LucideIcon;
  label: string;
  badge?: number;
  /** 36px target instead of 44px, for tight toolbars. */
  dense?: boolean;
  tone?: 'default' | 'onBrand' | 'danger';
  size?: number;
}

export function IconButton({ icon: Icon, label, badge, dense, tone = 'default', size = 22, className, ...rest }: IconBtnProps) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cx(
        dense ? 'h-9 w-9' : 'h-11 w-11',
        // Callers may position the button themselves; `relative` would win over their `absolute`.
        !/\b(absolute|fixed|sticky)\b/.test(className ?? '') && 'relative',
        'inline-flex shrink-0 items-center justify-center rounded-full transition-colors duration-150 disabled:opacity-40',
        tone === 'onBrand' ? 'text-on-brand hover:bg-white/10' : tone === 'danger' ? 'text-bad hover:bg-bad-soft' : 'text-ink-2 hover:bg-surface-2 hover:text-ink',
        className,
      )}
      {...rest}
    >
      <Icon size={size} strokeWidth={1.9} aria-hidden />
      {badge ? (
        <span className="num absolute top-1.5 end-1.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-bad px-1 text-[10.5px] font-bold text-white">
          {badge > 99 ? '99+' : badge}
        </span>
      ) : null}
    </button>
  );
}

export function Spinner({ size = 20, className }: { size?: number; className?: string }) {
  return (
    <span
      role="status"
      aria-label="loading"
      className={cx('inline-block rounded-full border-2 border-current border-e-transparent', className)}
      style={{ width: size, height: size, animation: 'spin .7s linear infinite' }}
    />
  );
}

/* ── Form fields ───────────────────────────────────────── */

export function Field({ label, hint, error, children, optional, htmlFor, className }: { label?: ReactNode; hint?: ReactNode; error?: ReactNode; children: ReactNode; optional?: boolean; htmlFor?: string; className?: string }) {
  const { t } = useSettings();
  const autoId = useId();
  // Tie the label to a lone form control so screen readers announce it.
  let content = children;
  let target = htmlFor;
  if (!target && label && Children.count(children) === 1 && isValidElement<{ id?: string }>(children)) {
    const el = children;
    const tag = typeof el.type === 'string' ? el.type : null;
    if (!tag || tag === 'input' || tag === 'select' || tag === 'textarea') {
      target = el.props.id ?? autoId;
      if (!el.props.id) content = cloneElement(el, { id: target });
    }
  }
  return (
    <div className={className}>
      {label && (
        <label htmlFor={target} className="label">
          {label}
          {optional && <span className="ms-1 font-normal text-ink-3">({t('optional')})</span>}
        </label>
      )}
      {content}
      {error ? <p className="mt-1.5 text-[13px] font-medium text-bad" role="alert">{error}</p> : hint ? <p className="mt-1.5 text-[12.5px] text-ink-3">{hint}</p> : null}
    </div>
  );
}

export const TextInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function TextInput({ className, ...rest }, ref) {
  // Date/time pickers read left-to-right; in RTL their segments come out reversed.
  const ltr = rest.type === 'date' || rest.type === 'month' || rest.type === 'time';
  return <input ref={ref} dir={ltr ? 'ltr' : undefined} className={cx('field', ltr && 'num text-start rtl:text-end', ltr && !rest.value && 'date-empty', className)} {...rest} />;
});

export function TextArea({ className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cx('field min-h-[88px] resize-y py-3 leading-relaxed', className)} {...rest} />;
}

export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={cx('field appearance-none bg-[length:16px] bg-no-repeat pe-10', className)} style={{ backgroundImage: 'url("data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 viewBox=%270 0 24 24%27 fill=%27none%27 stroke=%27%23737e8c%27 stroke-width=%272%27%3E%3Cpath d=%27m6 9 6 6 6-6%27/%3E%3C/svg%3E")' }} {...rest}>
      {children}
    </select>
  );
}

/** Amount field: numeric keyboard, Latin digits, currency suffix. */
export const MoneyInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { big?: boolean; invalid?: boolean }>(function MoneyInput({ big, invalid, className, ...rest }, ref) {
  return (
    <div className="relative">
      <input
        ref={ref}
        inputMode="decimal"
        autoComplete="off"
        dir="ltr"
        aria-invalid={invalid || undefined}
        className={cx('field num pe-16 text-start', big && 'h-16 text-[26px] font-semibold', className)}
        style={{ textAlign: 'left' }}
        {...rest}
      />
      <span className="pointer-events-none absolute inset-y-0 end-3.5 flex items-center text-[13px] font-semibold text-ink-3" style={{ right: 14, left: 'auto' }}>
        MRU
      </span>
    </div>
  );
});

export function Segmented<T extends string>({ value, onChange, options, className, size = 'md' }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode }[]; className?: string; size?: 'sm' | 'md' }) {
  return (
    <div role="tablist" className={cx('flex gap-1 rounded-xl bg-surface-2 p-1', className)}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          aria-selected={value === o.value}
          onClick={() => onChange(o.value)}
          className={cx(
            'min-w-0 flex-auto truncate rounded-lg font-semibold whitespace-nowrap transition-colors duration-150',
            size === 'sm' ? 'h-8 px-1.5 text-[12.5px]' : 'h-10 px-2 text-[13.5px]',
            value === o.value ? 'bg-surface text-ink shadow-card' : 'text-ink-3 hover:text-ink',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Chip({ active, onClick, children, count, tone }: { active?: boolean; onClick?: () => void; children: ReactNode; count?: number; tone?: 'bad' | 'warn' | 'ok' }) {
  const dot = tone === 'bad' ? 'bg-bad' : tone === 'warn' ? 'bg-warn' : tone === 'ok' ? 'bg-ok' : '';
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cx(
        'inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-[13px] font-semibold transition-colors duration-150',
        active ? 'border-transparent bg-brand text-on-brand dark:bg-gold dark:text-[#101D2C]' : 'border-line-strong/70 bg-surface text-ink-2 hover:text-ink',
      )}
    >
      {dot && <span className={cx('h-1.5 w-1.5 rounded-full', dot)} />}
      {children}
      {count !== undefined && <span className={cx('num text-[11.5px]', active ? 'opacity-80' : 'text-ink-3')}>{count}</span>}
    </button>
  );
}

/* ── Data display ─────────────────────────────────────── */

export function useFormat() {
  const { settings } = useSettings();
  return {
    money: (v: Minor) => formatMinor(v, { grouping: settings.grouping, arabicDigits: settings.arabicDigits }),
    date: (d: ISODate | null | undefined) => {
      const s = formatDate(d, settings.dateFormat);
      return settings.arabicDigits ? s.replace(/\d/g, (x) => '٠١٢٣٤٥٦٧٨٩'[Number(x)]) : s;
    },
    num: (n: number) => (settings.arabicDigits ? String(n).replace(/\d/g, (x) => '٠١٢٣٤٥٦٧٨٩'[Number(x)]) : String(n)),
  };
}

export function Money({ v, className, unit = true, unitClass }: { v: Minor; className?: string; unit?: boolean; unitClass?: string }) {
  const f = useFormat();
  return (
    <span className={cx('num whitespace-nowrap', className)} dir="ltr">
      {f.money(v)}
      {unit && <span className={cx('ms-1 text-[0.62em] font-semibold tracking-wide opacity-60', unitClass)}>MRU</span>}
    </span>
  );
}

export function StatusBadge({ status, overdue, size = 'md' }: { status: PayStatus; overdue?: boolean; size?: 'sm' | 'md' }) {
  const { t } = useSettings();
  const map = {
    paid: ['bg-ok-soft text-ok', t('stPaid')],
    partial: ['bg-warn-soft text-warn', t('stPartial')],
    unpaid: ['bg-surface-2 text-ink-2', t('stUnpaid')],
  } as const;
  const [cls, label] = map[status];
  const pad = size === 'sm' ? 'h-[22px] px-2 text-[11.5px]' : 'h-6 px-2.5 text-[12px]';
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <span className={cx('inline-flex items-center rounded-full font-semibold whitespace-nowrap', pad, cls)}>{label}</span>
      {overdue && <span className={cx('inline-flex items-center rounded-full bg-bad-soft font-semibold whitespace-nowrap text-bad', pad)}>{t('stOverdue')}</span>}
    </span>
  );
}

export function EmptyState({ icon: Icon, title, text, action, compact }: { icon: LucideIcon; title: string; text?: string; action?: ReactNode; compact?: boolean }) {
  return (
    <div className={cx('flex flex-col items-center text-center', compact ? 'px-4 py-8' : 'px-6 py-14')}>
      <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-gold-soft text-gold-ink">
        <Icon size={28} strokeWidth={1.6} aria-hidden />
      </div>
      <h3 className="text-[17px] font-semibold text-ink">{title}</h3>
      {text && <p className="mt-1.5 max-w-xs text-[14px] leading-relaxed text-ink-3">{text}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function Stat({ label, value, tone, sub, icon: Icon }: { label: string; value: ReactNode; tone?: 'bad' | 'ok' | 'warn'; sub?: ReactNode; icon?: LucideIcon }) {
  return (
    <div className="min-w-0 rounded-2xl border border-line bg-surface p-3.5">
      <div className="flex items-center gap-1.5 text-[12.5px] font-medium text-ink-3">
        {Icon && <Icon size={14} aria-hidden />}
        <span className="truncate">{label}</span>
      </div>
      <div className={cx('mt-1.5 truncate text-[19px] font-semibold', tone === 'bad' ? 'text-bad' : tone === 'ok' ? 'text-ok' : tone === 'warn' ? 'text-warn' : 'text-ink')}>{value}</div>
      {sub && <div className="mt-0.5 text-[12px] text-ink-3">{sub}</div>}
    </div>
  );
}

export function SectionHeader({ title, action, hint }: { title: string; action?: ReactNode; hint?: string }) {
  return (
    <div className="mb-2.5 mt-7 flex items-end justify-between gap-3 px-1">
      <div className="min-w-0">
        <h2 className="text-[16px] font-semibold text-ink">{title}</h2>
        {hint && <p className="mt-0.5 text-[12.5px] leading-snug text-ink-3">{hint}</p>}
      </div>
      {action}
    </div>
  );
}

export function Toggle({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cx('relative h-7 w-12 shrink-0 rounded-full transition-colors duration-200 disabled:opacity-40', checked ? 'bg-brand dark:bg-gold' : 'bg-surface-3')}
    >
      <span className={cx('absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-[inset-inline-start] duration-200', checked ? 'start-6' : 'start-1')} />
    </button>
  );
}

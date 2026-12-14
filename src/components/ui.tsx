import { useEffect, useRef, type ButtonHTMLAttributes, type ReactNode, type InputHTMLAttributes, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react'
import clsx from 'clsx'
import { X } from 'lucide-react'
import type { TripStage } from '@shared/types'
import { STAGE } from '@shared/stages'
import { statusText } from '@shared/status'
import type { Trip } from '@shared/types'

type BtnVariant = 'primary' | 'accent' | 'outline' | 'ghost' | 'danger'

export function Button({ variant = 'outline', size = 'md', className, icon, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: BtnVariant; size?: 'sm' | 'md'; icon?: ReactNode }) {
  return (
    <button
      {...rest}
      className={clsx(
        'inline-flex items-center justify-center gap-1.5 rounded-md font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap',
        size === 'sm' ? 'h-8 px-2.5 text-[13px]' : 'h-9 px-3.5 text-sm',
        variant === 'primary' && 'bg-ink text-white hover:bg-ink-3',
        variant === 'accent' && 'bg-amber text-ink hover:brightness-95',
        variant === 'outline' && 'border border-line bg-white text-ink hover:border-ink/40',
        variant === 'ghost' && 'text-muted hover:text-ink hover:bg-line-soft',
        variant === 'danger' && 'border border-red/30 bg-white text-red hover:bg-red-soft',
        className,
      )}
    >
      {icon}
      {children}
    </button>
  )
}

export function Panel({ title, sub, actions, children, className, bodyClass, flush }: { title?: ReactNode; sub?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; bodyClass?: string; flush?: boolean }) {
  return (
    <section className={clsx('bg-white border border-line rounded-[10px] min-w-0', className)}>
      {(title || actions) && (
        <header className="flex items-center justify-between gap-3 px-4 pt-3.5 pb-3 border-b border-line-soft">
          <div className="min-w-0">
            {title && <h2 className="font-cond font-semibold text-[16px] leading-tight">{title}</h2>}
            {sub && <p className="text-[12.5px] text-muted mt-0.5">{sub}</p>}
          </div>
          {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
        </header>
      )}
      <div className={clsx(!flush && 'p-4', bodyClass)}>{children}</div>
    </section>
  )
}

export type Tone = 'neutral' | 'amber' | 'teal' | 'red' | 'violet' | 'ink' | 'green'

const toneClass: Record<Tone, string> = {
  neutral: 'bg-line-soft text-muted',
  amber: 'bg-amber-soft text-amber-deep',
  teal: 'bg-teal-soft text-teal',
  red: 'bg-red-soft text-red',
  violet: 'bg-violet-soft text-violet',
  ink: 'bg-ink text-white',
  green: 'bg-[#e3f3e6] text-[#2b7a3d]',
}

export function Badge({ tone = 'neutral', children, className, dot }: { tone?: Tone; children: ReactNode; className?: string; dot?: boolean }) {
  return (
    <span className={clsx('inline-flex items-center gap-1.5 h-[22px] px-2 rounded-full text-[12px] font-semibold whitespace-nowrap', toneClass[tone], className)}>
      {dot && <span className="w-1.5 h-1.5 rounded-full bg-current" />}
      {children}
    </span>
  )
}

export const stageTone = (s: TripStage): Tone =>
  ({ idle: 'neutral', work: 'violet', move: 'teal', hold: 'amber', done: 'green', stop: 'red' } as const)[STAGE[s].tone]

/** Trip status badge. Pass the trip to show its place-specific status (e.g. "Tunduma → Kasumbalesa"). */
export function StageBadge({ stage, place, trip }: { stage?: TripStage; place?: string; trip?: Trip }) {
  const s = trip?.stage ?? stage!
  const text = trip ? statusText(trip) : s === 'border' && place ? `At ${place}` : STAGE[s].label
  return <Badge tone={stageTone(s)} dot>{text}</Badge>
}

export function Plate({ children, trailer, className }: { children: ReactNode; trailer?: boolean; className?: string }) {
  return <span className={clsx('plate', trailer && 'trailer', className)}>{children}</span>
}

export function Field({ label, hint, children, className, required }: { label: string; hint?: string; children: ReactNode; className?: string; required?: boolean }) {
  return (
    <label className={clsx('block', className)}>
      <span className="block text-[12.5px] font-semibold text-muted mb-1">{label}{required && <span className="text-red"> *</span>}</span>
      {children}
      {hint && <span className="block text-[12px] text-faint mt-1">{hint}</span>}
    </label>
  )
}

export const Input = (p: InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={clsx('field-input', p.className)} />
export const Select = (p: SelectHTMLAttributes<HTMLSelectElement>) => <select {...p} className={clsx('field-input', p.className)} />
export const Textarea = (p: TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea {...p} className={clsx('field-input', p.className)} />

function useEscape(onClose: () => void) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [onClose])
}

export function Modal({ title, onClose, children, footer, width = 640 }: { title: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; width?: number }) {
  useEscape(onClose)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => { ref.current?.querySelector<HTMLElement>('input,select,textarea')?.focus() }, [])
  return (
    <div className="fixed inset-0 z-[1000] bg-ink/40 flex items-start justify-center p-4 overflow-y-auto fade-in" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} role="dialog" aria-modal="true" className="bg-white rounded-xl shadow-[0_20px_60px_rgb(20_32_46/0.25)] w-full my-[6vh]" style={{ maxWidth: width }}>
        <header className="flex items-center justify-between px-5 py-4 border-b border-line-soft">
          <h2 className="font-cond font-bold text-[19px]">{title}</h2>
          <button aria-label="Close" onClick={onClose} className="p-1.5 rounded-md text-muted hover:bg-line-soft"><X size={18} /></button>
        </header>
        <div className="px-5 py-4">{children}</div>
        {footer && <footer className="flex justify-end gap-2 px-5 py-3.5 border-t border-line-soft bg-[#fafbfc] rounded-b-xl">{footer}</footer>}
      </div>
    </div>
  )
}

export function Drawer({ title, sub, onClose, children, actions, width = 560 }: { title: ReactNode; sub?: ReactNode; onClose: () => void; children: ReactNode; actions?: ReactNode; width?: number }) {
  useEscape(onClose)
  return (
    <div className="fixed inset-0 z-[900] bg-ink/25 fade-in" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside role="dialog" aria-modal="true" className="drawer-in absolute right-0 top-0 h-full bg-white shadow-[-12px_0_40px_rgb(20_32_46/0.18)] flex flex-col w-full" style={{ maxWidth: width }}>
        <header className="flex items-start justify-between gap-3 px-5 py-4 border-b border-line">
          <div className="min-w-0">
            <div className="font-cond font-bold text-[20px] leading-tight">{title}</div>
            {sub && <div className="text-[13px] text-muted mt-1">{sub}</div>}
          </div>
          <div className="flex items-center gap-2">
            {actions}
            <button aria-label="Close" onClick={onClose} className="p-1.5 rounded-md text-muted hover:bg-line-soft"><X size={18} /></button>
          </div>
        </header>
        <div className="flex-1 overflow-y-auto">{children}</div>
      </aside>
    </div>
  )
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="text-center py-12 px-6">
      <div className="font-cond font-semibold text-[16px]">{title}</div>
      {children && <p className="text-muted text-[13px] mt-1 max-w-md mx-auto">{children}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}

export function PageHeader({ title, sub, actions }: { title: string; sub?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3 mb-5">
      <div>
        <h1 className="font-cond font-bold text-[26px] leading-none tracking-[-0.01em]">{title}</h1>
        {sub && <p className="text-muted mt-1.5 text-[13.5px]">{sub}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}

export function Segmented<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode; count?: number }[] }) {
  return (
    <div className="inline-flex flex-wrap bg-white border border-line rounded-md p-0.5 gap-0.5" role="tablist">
      {options.map((o) => (
        <button
          key={o.value}
          role="tab"
          aria-selected={value === o.value}
          onClick={() => onChange(o.value)}
          className={clsx('h-7 px-2.5 rounded-[5px] text-[13px] font-semibold inline-flex items-center gap-1.5', value === o.value ? 'bg-ink text-white' : 'text-muted hover:text-ink')}
        >
          {o.label}
          {o.count !== undefined && <span className={clsx('num text-[12px]', value === o.value ? 'text-amber' : 'text-faint')}>{o.count}</span>}
        </button>
      ))}
    </div>
  )
}

export function Stat({ label, value, note, tone }: { label: string; value: ReactNode; note?: ReactNode; tone?: 'red' | 'amber' | 'teal' }) {
  return (
    <div className="min-w-0">
      <div className={clsx('num font-bold text-[28px] leading-none', tone === 'red' && 'text-red', tone === 'amber' && 'text-amber-deep', tone === 'teal' && 'text-teal')}>{value}</div>
      <div className="text-[13px] font-semibold mt-1.5">{label}</div>
      {note && <div className="text-[12px] text-muted mt-0.5">{note}</div>}
    </div>
  )
}

/** Shows days until a document expires, coloured by urgency. */
export function ExpiryCell({ date }: { date?: string }) {
  if (!date) return <span className="text-faint">—</span>
  const d = Math.floor((new Date(date).getTime() - Date.now()) / 86_400_000)
  const label = new Date(date).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: '2-digit' })
  if (d < 0) return <span className="text-red font-semibold">{label} <span className="text-[12px]">expired</span></span>
  if (d <= 30) return <span className="text-amber-deep font-semibold">{label} <span className="text-[12px]">{d} d</span></span>
  return <span>{label}</span>
}

export function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <input
      type="search"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      className="field-input !h-9 !w-64 max-w-full"
    />
  )
}

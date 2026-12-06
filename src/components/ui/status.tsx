import { SOURCE_LABEL, statusMeta, PAYMENT_LABEL } from '@/lib/status'
import { Icon, type IconName } from './icon'

const STATUS_ICON: Record<string, IconName> = { received: 'clock', assigned: 'user', out_for_delivery: 'truck', delivered: 'check', failed: 'alert', cancelled: 'ban' }

export function StatusPill({ status }: { status: string }) {
  const m = statusMeta(status)
  return <span className="pill" style={{ background: m.bg, color: m.fg }}>{STATUS_ICON[status] ? <Icon name={STATUS_ICON[status]} size={13} strokeWidth={2.2} className="flex-none -ml-0.5" /> : <span className="dot" style={{ background: m.dot }} />}{m.label}</span>
}

export function SourceBadge({ source }: { source: string }) {
  const web = source === 'woocommerce'
  return <span className="src" style={{ background: web ? '#F4EBFF' : '#F4F4F5', color: web ? '#6941C6' : '#525252' }}>{SOURCE_LABEL[source] ?? source}</span>
}

export function PaymentPill({ plan, status, short }: { plan: string; status: string; short?: boolean }) {
  const paid = status === 'paid'
  const label = short
    ? (paid ? 'Paid' : plan === 'on_account' ? 'Account' : plan === 'prepaid' ? 'Unpaid' : 'Collect')
    : paid ? (plan === 'prepaid' ? 'Paid online' : 'Paid') : plan === 'on_account' ? 'On account' : plan === 'prepaid' ? 'Awaiting payment' : 'Pay on delivery'
  const [bg, fg] = paid ? ['#ECFDF3', '#067647'] : plan === 'on_account' ? ['#EFF4FF', '#1849A9'] : ['#FEF3F2', '#B42318']
  const icon: IconName = paid ? (plan === 'prepaid' ? 'card' : 'check') : plan === 'on_account' ? 'file' : plan === 'prepaid' ? 'clock' : 'coins'
  return <span className="pill" style={{ background: bg, color: fg }} title={PAYMENT_LABEL[plan]}><Icon name={icon} size={13} strokeWidth={2.2} className="flex-none -ml-0.5" />{label}</span>
}

const AV = [['#FFEDD5', '#9A3412'], ['#E0F2FE', '#075985'], ['#DCFCE7', '#166534'], ['#F3E8FF', '#6B21A8'], ['#FEF9C3', '#854D0E'], ['#FCE7F3', '#9D174D']]
export function Avatar({ name, size = 32 }: { name: string; size?: number }) {
  const initials = name.split(/\s+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join('').toUpperCase() || '?'
  const [bg, fg] = AV[[...name].reduce((a, c) => a + c.charCodeAt(0), 0) % AV.length]
  return <span className="av" style={{ width: size, height: size, background: bg, color: fg, fontSize: size > 40 ? 16 : 12 }}>{initials}</span>
}

export const customerName = (c: { first_name?: string | null; last_name?: string | null; company_name?: string | null } | null | undefined) =>
  !c ? 'Unknown' : c.company_name?.trim() || `${c.first_name ?? ''} ${c.last_name ?? ''}`.trim() || 'Unnamed customer'

/** Where the order came from, as a small icon (phone cards, tight spaces). */
export function SourceIcon({ source, size = 14 }: { source: string; size?: number }) {
  const web = source === 'woocommerce'
  return (
    <span className="inline-flex items-center justify-center rounded-md flex-none" title={SOURCE_LABEL[source] ?? source} aria-label={SOURCE_LABEL[source] ?? source}
      style={{ width: size + 8, height: size + 8, background: web ? '#F4EBFF' : '#F4F4F5', color: web ? '#6941C6' : '#525252' }}>
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        {web ? <><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" /></>
          : source === 'phone' ? <path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2" />
          : <><circle cx="12" cy="8" r="4" /><path d="M4 21c1-4 4.5-6 8-6s7 2 8 6" /></>}
      </svg>
    </span>
  )
}

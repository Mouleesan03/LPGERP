export type OrderStatus = 'received' | 'assigned' | 'out_for_delivery' | 'delivered' | 'failed' | 'cancelled'

export const ORDER_STATUSES: { value: OrderStatus; label: string; bg: string; fg: string; dot: string }[] = [
  { value: 'received', label: 'Received', bg: '#F4F4F5', fg: '#404040', dot: '#A3A3A3' },
  { value: 'assigned', label: 'Assigned', bg: '#EFF4FF', fg: '#1849A9', dot: '#2E90FA' },
  { value: 'out_for_delivery', label: 'Out for delivery', bg: '#FFF4ED', fg: '#B93815', dot: '#F97316' },
  { value: 'delivered', label: 'Delivered', bg: '#ECFDF3', fg: '#067647', dot: '#12B76A' },
  { value: 'failed', label: 'Failed', bg: '#FEF3F2', fg: '#B42318', dot: '#F04438' },
  { value: 'cancelled', label: 'Cancelled', bg: '#F4F4F5', fg: '#737373', dot: '#D4D4D4' },
]
export const statusMeta = (s: string) => ORDER_STATUSES.find((x) => x.value === s) ?? ORDER_STATUSES[0]

export const SOURCE_LABEL: Record<string, string> = { manual: 'MANUAL', phone: 'PHONE', woocommerce: 'WEB', whatsapp: 'WHATSAPP' }

export const PAYMENT_LABEL: Record<string, string> = { driver_collects: 'Driver collects', prepaid: 'Paid online', on_account: 'On account' }

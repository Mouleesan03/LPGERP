/** How an order was paid. Website methods keep the title the customer saw at checkout. */
export const PAYMENT_METHODS: Record<string, string> = {
  cash: 'Cash', card: 'Card', bank_transfer: 'Bank transfer', cheque: 'Cheque', on_account: 'On account',
  stripe: 'Card (Stripe)', paypal: 'PayPal', ppcp: 'PayPal', ppcp_gateway: 'PayPal', woocommerce_payments: 'Card (WooPayments)',
  square_credit_card: 'Card (Square)', cod: 'Cash on delivery', bacs: 'Bank transfer (BACS)',
}

/** Methods staff can pick when they record a payment by hand. */
export const MANUAL_METHODS = ['cash', 'card', 'bank_transfer', 'cheque'] as const

export function paymentMethodLabel(method: string | null | undefined, title?: string | null) {
  if (title?.trim()) return title.trim()
  if (!method) return ''
  return PAYMENT_METHODS[method] ?? method.replace(/[_-]+/g, ' ').replace(/^\w/, (c) => c.toUpperCase())
}

/** Standard delivery windows offered on the phone; website orders may bring their own text. */
export const DELIVERY_SLOTS = ['Any time', 'Morning (8am–12pm)', 'Afternoon (12pm–5pm)', 'Before 10am', 'Evening (after 5pm)']

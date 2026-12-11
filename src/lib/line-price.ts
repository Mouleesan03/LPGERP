/**
 * One order line's money. `price` is a price each typed for this order only (an agreed phone price);
 * null uses the product's normal price (+ the new-cylinder charge when a new cylinder is chosen).
 */
export function linePrice(p: { price_pence: number; cylinder_charge_pence: number }, opt: 'exchange' | 'new' | null, qty: number, price?: number | null) {
  const normalCharge = opt === 'new' ? p.cylinder_charge_pence : 0
  if (price == null) return { unit_price_pence: p.price_pence, cylinder_charge_pence: normalCharge, line_total_pence: (p.price_pence + normalCharge) * qty, custom: false }
  const charge = Math.min(normalCharge, price)
  return { unit_price_pence: price - charge, cylinder_charge_pence: charge, line_total_pence: price * qty, custom: price !== p.price_pence + normalCharge }
}

import 'server-only'
import type { Business } from './pdf'

/** Company details printed on invoices: org settings first, then env, then safe defaults. */
export function businessDetails(org: { name: string; settings: { business?: Partial<Business>; depot_postcode?: string } }): Business {
  const b = org.settings.business ?? {}
  const e = process.env
  return {
    name: b.name || e.BUSINESS_NAME || org.name || 'HertsGas',
    address: b.address || e.BUSINESS_ADDRESS || `Hemel Hempstead, Hertfordshire ${org.settings.depot_postcode ?? ''}`.trim(),
    phone: b.phone || e.BUSINESS_PHONE || '',
    email: b.email || e.BUSINESS_EMAIL || '',
    website: b.website || e.BUSINESS_WEBSITE || 'hertsgas.co.uk',
    vat_no: b.vat_no || e.BUSINESS_VAT_NO || '',
    company_no: b.company_no || e.BUSINESS_COMPANY_NO || '',
    bank: b.bank || e.BUSINESS_BANK || '',
  }
}

const gbp = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' })

/** All money is stored as integer pence to avoid floating point errors. */
export const formatPence = (pence: number) => gbp.format((pence ?? 0) / 100)

export const toPence = (pounds: string | number) => Math.round(Number(String(pounds).replace(/[£,\s]/g, '')) * 100)

/** VAT contained in a VAT-inclusive amount. */
export const vatFromGross = (grossPence: number, rate: number) => Math.round((grossPence * rate) / (100 + rate))

'use client'
import Link from 'next/link'
import { useActionState, useState } from 'react'
import { keepTyped } from '@/lib/keep-typed'
import { Icon } from '@/components/ui/icon'
import { AddressFields, CustomerFields } from '@/components/customers/customer-fields'
import { createCustomer, type CustomerFormState } from '../actions'

export function NewCustomerForm() {
  const [state, action, pending] = useActionState<CustomerFormState, FormData>(createCustomer, undefined)
  const [allow, setAllow] = useState(false)
  const f = state?.fields ?? {}
  return (
    <form onSubmit={keepTyped(action)} className="max-w-3xl">
      {allow ? <input type="hidden" name="allowDuplicate" value="1" /> : null}
      <div className="flex items-center gap-3 mb-5 desk:pr-14">
        <Link href="/customers" className="btn2 ib" aria-label="Back to customers"><Icon name="back" /></Link>
        <h1 className="h1 flex-1">Add customer</h1>
      </div>
      {state?.error ? (
        <div role="alert" className="card px-4 py-3 mb-4 flex flex-wrap items-center gap-3 !border-[#FECDCA] !bg-[#FEF3F2] text-[#B42318] text-sm">
          <Icon name="alert" size={18} /><span className="flex-1">{state.error}</span>
          {state.duplicate ? <><Link href={`/customers/${state.duplicate.id}`} className="btn2 !h-9">Open {state.duplicate.name}</Link><button type="button" className="btn2 !h-9" onClick={() => setAllow(true)}>Create anyway</button></> : null}
        </div>
      ) : null}
      <section className="card p-4 md:p-5 mb-4"><h2 className="h2 mb-3">Details</h2><CustomerFields f={f} /></section>
      <section className="card p-4 md:p-5 mb-4"><h2 className="h2 mb-3">Delivery address</h2><AddressFields f={f} /></section>
      <div className="flex gap-2 justify-end">
        <button className="btn2" name="then" value="view" disabled={pending}>Save</button>
        <button className="btn" name="then" value="order" disabled={pending}>{pending ? 'Saving…' : 'Save and take order'}</button>
      </div>
    </form>
  )
}

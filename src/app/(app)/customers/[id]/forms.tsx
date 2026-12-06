'use client'
import { useActionState, useState } from 'react'
import { keepTyped } from '@/lib/keep-typed'
import { AddressFields, CustomerFields } from '@/components/customers/customer-fields'
import { addAddress, updateCustomer, type CustomerFormState } from '../actions'

type C = Parameters<typeof CustomerFields>[0]['c'] & { id: string }

export function EditCustomer({ c }: { c: C }) {
  const [editing, setEditing] = useState(false)
  const [state, action, pending] = useActionState<CustomerFormState, FormData>(async (p, f) => { const r = await updateCustomer(p, f); if (!r?.error) setEditing(false); return r }, undefined)
  if (!editing) {
    const row = (label: string, value?: string | null) => (value ? <div className="flex gap-3 py-2 border-t border-[#F1F1F2] first:border-0 text-sm"><span className="w-28 flex-none text-[#737373]">{label}</span><span className="min-w-0 break-words">{value}</span></div> : null)
    return (
      <div>
        <div className="flex flex-col">
          {row('Type', c.type === 'trade' ? `Business${c.is_trade_account ? ' · trade account' : ''}` : 'Home')}
          {row('Phone', c.phone)}
          {row('Email', c.email)}
          {row('For drivers', c.delivery_instructions)}
          {row('Office notes', c.internal_notes)}
        </div>
        {state && !state.error ? <p className="text-sm text-[#067647] mt-2">Saved</p> : null}
        <button type="button" className="btn2 w-full mt-3" onClick={() => setEditing(true)}>Edit details</button>
      </div>
    )
  }
  return (
    <form onSubmit={keepTyped(action)}>
      <input type="hidden" name="id" value={c.id} />
      <CustomerFields c={c} f={state?.fields} />
      <div className="flex items-center gap-3 mt-4">
        {state && !state.error ? <span className="text-sm text-[#067647]">Saved</span> : null}
        {state?.error ? <span className="text-sm text-[#B42318]">{state.error}</span> : null}
        <button type="button" className="btn2 ml-auto" onClick={() => setEditing(false)}>Cancel</button>
        <button className="btn" disabled={pending}>{pending ? 'Saving…' : 'Save changes'}</button>
      </div>
    </form>
  )
}

export function AddAddress({ customerId }: { customerId: string }) {
  const [open, setOpen] = useState(false)
  const [state, action, pending] = useActionState<CustomerFormState, FormData>(async (p, f) => { const r = await addAddress(p, f); if (!r?.error) setOpen(false); return r }, undefined)
  if (!open) return <button type="button" className="btn2 w-full" onClick={() => setOpen(true)}>Add address</button>
  return (
    <form onSubmit={keepTyped(action)} className="border-t border-[#F1F1F2] pt-4">
      <input type="hidden" name="customer_id" value={customerId} />
      <AddressFields f={state?.fields} />
      <label className="flex items-center gap-2 text-sm mt-3"><input type="checkbox" name="is_default" className="w-4 h-4 accent-[#C2410C]" />Make this the main address</label>
      {state?.error ? <p className="text-sm text-[#B42318] mt-2">{state.error}</p> : null}
      <div className="flex gap-2 justify-end mt-3"><button type="button" className="btn2" onClick={() => setOpen(false)}>Cancel</button><button className="btn" disabled={pending}>Save address</button></div>
    </form>
  )
}

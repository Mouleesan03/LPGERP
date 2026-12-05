'use client'
import { useActionState } from 'react'
import { Icon } from '@/components/ui/icon'
import { ConfirmButton } from '@/components/ui/confirm-button'
import { deleteCustomer, type DeleteCustomerState } from '../actions'

export function DeleteCustomer({ id, name }: { id: string; name: string }) {
  const [state, action] = useActionState<DeleteCustomerState, FormData>(deleteCustomer, undefined)
  return (
    <form action={action} className="relative">
      <input type="hidden" name="id" value={id} />
      <ConfirmButton className="btn2 ib" title="Delete customer?" confirmLabel="Delete" message={`${name} and their saved addresses will be removed. This cannot be undone.`}>
        <Icon name="trash" size={18} /><span className="sr-only">Delete customer</span>
      </ConfirmButton>
      {state?.error ? <p role="alert" className="absolute right-0 top-full mt-2 w-64 z-10 card px-3 py-2 text-[13px] text-[#B42318] shadow-lg">{state.error}</p> : null}
    </form>
  )
}

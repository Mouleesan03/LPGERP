'use client'
import { useActionState } from 'react'
import { Icon } from '@/components/ui/icon'
import { ConfirmButton } from '@/components/ui/confirm-button'
import { mergeCustomers, type MergeState } from '../actions'

/** "Same person?" — moves the other record's orders and addresses onto this customer. */
export function MergeCustomer({ keep, drop, keepName, dropName, orders }: { keep: string; drop: string; keepName: string; dropName: string; orders: number }) {
  const [state, action] = useActionState<MergeState, FormData>(mergeCustomers, undefined)
  return (
    <form action={action}>
      <input type="hidden" name="keep" value={keep} />
      <input type="hidden" name="drop" value={drop} />
      <ConfirmButton className="btn2 !h-9 !px-3 text-sm" title="Merge customers?" confirmLabel="Merge"
        message={`${dropName}${orders ? ` and ${orders} order${orders === 1 ? '' : 's'}` : ''} will move into ${keepName}. The duplicate record is then removed. This cannot be undone.`}>
        <Icon name="merge" size={16} />Merge here
      </ConfirmButton>
      {state?.error ? <p role="alert" className="mt-2 text-[13px] text-[#B42318]">{state.error}</p> : null}
    </form>
  )
}

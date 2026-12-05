import { requireStaff } from '@/lib/auth'
import { NewCustomerForm } from './form'

export const metadata = { title: 'Add customer' }

export default async function NewCustomerPage() {
  await requireStaff()
  return <NewCustomerForm />
}

import Link from 'next/link'
import { Problem } from '@/components/ui/problem'

export const metadata = { title: 'Not found' }

export default function NotFound() {
  return (
    <Problem icon="search" title="We could not find that" body="It may have been deleted or merged, or the link is old.">
      <Link href="/" className="btn">Go to the start</Link>
    </Problem>
  )
}

/** From / to dates (a plain GET form, so the page URL can be shared or bookmarked). */
export function RangeForm({ action, from, to, extra }: { action: string; from: string; to: string; extra?: React.ReactNode }) {
  return (
    <form action={action} className="grid grid-cols-[1fr_1fr_auto] sm:flex items-end gap-2 mb-4">
      <label className="min-w-0"><span className="lbl">From</span><input type="date" name="from" defaultValue={from} className="inp !h-11 sm:!w-auto max-sm:!px-2.5 min-w-0" /></label>
      <label className="min-w-0"><span className="lbl">To</span><input type="date" name="to" defaultValue={to} className="inp !h-11 sm:!w-auto max-sm:!px-2.5 min-w-0" /></label>
      {extra}
      <button className="btn2 !h-11">Show</button>
    </form>
  )
}

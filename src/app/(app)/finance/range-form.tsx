/** From / to dates (a plain GET form, so the page URL can be shared or bookmarked). */
export function RangeForm({ action, from, to, extra }: { action: string; from: string; to: string; extra?: React.ReactNode }) {
  return (
    <form action={action} className="flex flex-wrap items-end gap-2 mb-4">
      <label><span className="lbl">From</span><input type="date" name="from" defaultValue={from} className="inp !h-10 !w-auto" /></label>
      <label><span className="lbl">To</span><input type="date" name="to" defaultValue={to} className="inp !h-10 !w-auto" /></label>
      {extra}
      <button className="btn2 !h-10">Show</button>
    </form>
  )
}

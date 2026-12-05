/** Shown at once while a page loads, so every tap feels instant. */
export default function Loading() {
  return (
    <div aria-busy="true" aria-label="Loading" className="animate-pulse">
      <div className="h-8 w-44 rounded-lg bg-[#EDEDED] mb-2" />
      <div className="h-4 w-28 rounded bg-[#F0F0F0] mb-6" />
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
        {[0, 1, 2, 3].map((i) => <div key={i} className="card h-[84px] !bg-[#F7F7F7]" />)}
      </div>
      <div className="card overflow-hidden">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <div key={i} className="flex items-center gap-3 px-4 py-4 border-b border-[#F2F2F2] last:border-0">
            <div className="w-9 h-9 rounded-full bg-[#EDEDED]" />
            <div className="flex-1"><div className="h-3.5 w-1/3 rounded bg-[#EDEDED] mb-2" /><div className="h-3 w-1/2 rounded bg-[#F2F2F2]" /></div>
            <div className="h-4 w-16 rounded bg-[#EDEDED]" />
          </div>
        ))}
      </div>
    </div>
  )
}

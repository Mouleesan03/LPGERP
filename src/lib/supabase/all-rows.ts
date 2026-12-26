import 'server-only'

const PAGE = 1000 // Supabase returns at most 1000 rows per request, whatever limit is asked for

type Page = { data: unknown[] | null; error: unknown }
type Paged = { order: (col: string) => { range: (from: number, to: number) => PromiseLike<Page> } }

/**
 * Every row of a query, 1000 at a time. Money totals use this so a busy quarter is never cut short,
 * and a failed read throws instead of showing £0. Pass a function that builds the query afresh.
 */
export async function allRows<T>(build: () => unknown): Promise<T[]> {
  const out: T[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await (build() as Paged).order('id').range(from, from + PAGE - 1)
    if (error) throw new Error('Could not load the figures')
    out.push(...((data ?? []) as T[]))
    if (!data || data.length < PAGE) return out
  }
}

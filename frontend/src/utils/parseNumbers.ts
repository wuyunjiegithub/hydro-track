/** Parse ball numbers separated by spaces, Chinese/English commas, Chinese dunhao, semicolons, etc. */
export function parseBallNumbers(input: string, maxVal?: number): number[] {
  const matches = input.match(/\d+/g)
  if (!matches) return []
  const seen = new Set<number>()
  const out: number[] = []
  for (const m of matches) {
    const n = parseInt(m, 10)
    if (n >= 1 && (maxVal === undefined || n <= maxVal) && !seen.has(n)) {
      seen.add(n)
      out.push(n)
    }
  }
  return out
}

import { describe, expect, it } from 'vitest'
import { estimatePercent } from './estimates'

describe('estimated monthly work', () => {
  it('uses hours and the same period capacity, rounded to one decimal', () => {
    expect(estimatePercent(3, 160)).toBe(1.9)
    expect(estimatePercent(0, 160)).toBe(0)
  })
  it('rejects missing capacity and impossible individual estimates', () => {
    expect(estimatePercent(1, 0)).toBeNull()
    expect(estimatePercent(161, 160)).toBeNull()
    expect(estimatePercent(Number.NaN, 160)).toBeNull()
  })
})

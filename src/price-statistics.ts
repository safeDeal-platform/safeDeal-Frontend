import type { PriceStatistics } from './api'

export type PricedStatistics = PriceStatistics & { medianPrice: number; minPrice: number; maxPrice: number }

export function hasEnoughSamples(stats: PriceStatistics): stats is PricedStatistics {
  return stats.medianPrice != null && stats.minPrice != null && stats.maxPrice != null
}

const centered = 50

export function medianPositionPercent({ medianPrice, minPrice, maxPrice }: PricedStatistics): number {
  if (maxPrice <= minPrice) return centered
  const ratio = ((medianPrice - minPrice) / (maxPrice - minPrice)) * 100
  return Math.min(100, Math.max(0, ratio))
}

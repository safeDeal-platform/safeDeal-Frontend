import assert from 'node:assert/strict'
import { test } from 'vitest'
import { hasEnoughSamples, medianPositionPercent } from '../src/price-statistics'

const base = { categoryCode: 'DIGITAL_AUDIO', period: '7d', sampleCount: 12 }

test('서버가 중앙값·최저·최고를 모두 주면 표본이 넉넉하다고 본다', () => {
  assert.equal(hasEnoughSamples({ ...base, medianPrice: 300000, minPrice: 100000, maxPrice: 400000 }), true)
})

test('서버가 가격 중 하나라도 빼면 표본이 부족하다고 본다', () => {
  assert.equal(hasEnoughSamples({ ...base, medianPrice: 300000, minPrice: 100000 }), false)
  assert.equal(hasEnoughSamples({ ...base, minPrice: 100000, maxPrice: 400000 }), false)
  assert.equal(hasEnoughSamples({ ...base, medianPrice: 0, minPrice: 0, maxPrice: 0 }), true)
})

test('중앙값은 최저~최고 사이의 비율 자리에 놓인다', () => {
  assert.equal(medianPositionPercent({ ...base, medianPrice: 300000, minPrice: 100000, maxPrice: 500000 }), 50)
  assert.equal(medianPositionPercent({ ...base, medianPrice: 100000, minPrice: 100000, maxPrice: 500000 }), 0)
  assert.equal(medianPositionPercent({ ...base, medianPrice: 500000, minPrice: 100000, maxPrice: 500000 }), 100)
})

test('최저와 최고가 같으면 0으로 나누지 않고 가운데에 둔다', () => {
  assert.equal(medianPositionPercent({ ...base, medianPrice: 200000, minPrice: 200000, maxPrice: 200000 }), 50)
})

test('서버 값이 범위를 벗어나도 막대 밖으로 나가지 않는다', () => {
  assert.equal(medianPositionPercent({ ...base, medianPrice: 600000, minPrice: 100000, maxPrice: 500000 }), 100)
  assert.equal(medianPositionPercent({ ...base, medianPrice: 50000, minPrice: 100000, maxPrice: 500000 }), 0)
})

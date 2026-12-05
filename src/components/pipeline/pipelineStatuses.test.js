import { describe, expect, it } from 'vitest'
import { PIPELINE_STATUSES, groupByStatus } from './pipelineStatuses'

describe('pipeline statuses', () => {
  it('lists the six statuses the API accepts, in board order', () => {
    expect(PIPELINE_STATUSES.map((s) => s.id)).toEqual(['saved', 'applied', 'interviewing', 'offer', 'rejected', 'withdrawn'])
  })

  it('groups by status, with an empty list for every status that has none', () => {
    const groups = groupByStatus([
      { id: 1, status: 'applied' },
      { id: 2, status: 'applied' },
      { id: 3, status: 'offer' },
    ])
    expect(Object.keys(groups)).toEqual(PIPELINE_STATUSES.map((s) => s.id))
    expect(groups.applied.map((a) => a.id)).toEqual([1, 2])
    expect(groups.offer.map((a) => a.id)).toEqual([3])
    expect(groups.saved).toEqual([])
  })

  it('keeps the order it was given (the API sends newest first)', () => {
    const groups = groupByStatus([{ id: 9, status: 'saved' }, { id: 4, status: 'saved' }])
    expect(groups.saved.map((a) => a.id)).toEqual([9, 4])
  })

  // A status added on the server before the frontend knows it must not crash the board.
  it('skips a status it does not know instead of crashing', () => {
    expect(() => groupByStatus([{ id: 1, status: 'ghosted' }])).not.toThrow()
  })
})

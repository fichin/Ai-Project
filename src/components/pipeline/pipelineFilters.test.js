import { describe, expect, it } from 'vitest'
import { filterApplications } from './pipelineFilters'

function application(id, company, title, seniority = null) {
  return { id, status: 'saved', jobPosting: { company, title, seniority } }
}

const all = [
  application(1, 'Northwind Labs', 'Junior Frontend Developer', 'junior'),
  application(2, 'Bluebird Health', 'Frontend Engineer', 'mid'),
  application(3, 'Quill & Co', 'Frontend Intern', 'intern'),
  application(4, 'Acme', 'Web Developer'),
]
const ids = (list) => list.map((a) => a.id)

describe('filterApplications', () => {
  it('shows everything with no search and "All levels"', () => {
    expect(ids(filterApplications(all))).toEqual([1, 2, 3, 4])
    expect(ids(filterApplications(all, { search: '', seniority: 'all' }))).toEqual([1, 2, 3, 4])
  })

  it('finds a company by part of its name', () => {
    expect(ids(filterApplications(all, { search: 'north' }))).toEqual([1])
  })

  it('finds a job by part of its title', () => {
    expect(ids(filterApplications(all, { search: 'intern' }))).toEqual([3])
    expect(ids(filterApplications(all, { search: 'frontend' }))).toEqual([1, 2, 3])
  })

  // People type company names with a capital letter.
  it('ignores upper and lower case in the search', () => {
    expect(ids(filterApplications(all, { search: 'North' }))).toEqual([1])
    expect(ids(filterApplications(all, { search: 'FRONTEND' }))).toEqual([1, 2, 3])
    expect(ids(filterApplications(all, { search: 'quill & CO' }))).toEqual([3])
  })

  it('ignores spaces around the search', () => {
    expect(ids(filterApplications(all, { search: '  acme  ' }))).toEqual([4])
  })

  it('filters by level; a posting without one only shows under "All levels"', () => {
    expect(ids(filterApplications(all, { seniority: 'junior' }))).toEqual([1])
    expect(ids(filterApplications(all, { seniority: 'senior' }))).toEqual([])
  })

  it('search and level together must both match', () => {
    expect(ids(filterApplications(all, { search: 'frontend', seniority: 'mid' }))).toEqual([2])
  })

  it('keeps the order it was given', () => {
    expect(ids(filterApplications([...all].reverse(), { search: 'frontend' }))).toEqual([3, 2, 1])
  })
})

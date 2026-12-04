import { Router } from 'express'
import {
  APPLICATION_STATUSES,
  countApplicationsByUser,
  createApplication,
  getApplicationByIdForUser,
  listApplicationsByUser,
  updateApplication,
} from '../db/applicationsRepository.js'
import { SENIORITIES, deleteJobPosting, updateJobPosting } from '../db/jobPostingsRepository.js'
import {
  DEMO_MAX_APPLICATIONS,
  MAX_COMPANY_LENGTH,
  MAX_JOB_AD_LENGTH,
  MAX_LOCATION_LENGTH,
  MAX_NOTES_LENGTH,
  MAX_TITLE_LENGTH,
  MAX_URL_LENGTH,
} from '../config/limits.js'
import { asyncHandler } from '../utils/asyncHandler.js'

const router = Router()

const POSTING_FIELDS = ['company', 'title', 'url', 'rawText', 'location', 'seniority']
const APPLICATION_FIELDS = ['status', 'appliedAt', 'nextActionAt', 'notes']

// trim: false for the pasted ad and notes, where line breaks and indentation matter.
const TEXT_RULES = {
  company: { max: MAX_COMPANY_LENGTH, required: true, trim: true },
  title: { max: MAX_TITLE_LENGTH, required: true, trim: true },
  location: { max: MAX_LOCATION_LENGTH, trim: true },
  rawText: { max: MAX_JOB_AD_LENGTH, trim: false },
  notes: { max: MAX_NOTES_LENGTH, trim: false },
}

function validateField(name, value) {
  if (name in TEXT_RULES) {
    const rule = TEXT_RULES[name]
    if (value === null && !rule.required) return { value: null }
    if (typeof value !== 'string') return { error: `"${name}" must be a string.` }
    const text = rule.trim ? value.trim() : value
    if (text.trim() === '') {
      return rule.required ? { error: `"${name}" can't be empty.` } : { value: null }
    }
    if (text.length > rule.max) return { error: `"${name}" must be at most ${rule.max} characters.` }
    return { value: text }
  }

  if (name === 'url') {
    if (value === null) return { value: null }
    if (typeof value !== 'string') return { error: '"url" must be a string.' }
    const url = value.trim()
    if (url === '') return { value: null }
    if (url.length > MAX_URL_LENGTH) return { error: `"url" must be at most ${MAX_URL_LENGTH} characters.` }
    // Web links only. new URL() also accepts javascript:, data: and vbscript:,
    // which run code when the link is clicked (the board puts it in <a href>).
    // protocol is always lower case, so JavaScript: is caught too.
    let protocol
    try {
      protocol = new URL(url).protocol
    } catch {
      protocol = null
    }
    if (protocol !== 'http:' && protocol !== 'https:') {
      return { error: '"url" must be a full link, like https://example.com/jobs/1.' }
    }
    return { value: url }
  }

  if (name === 'seniority') {
    if (value === null || SENIORITIES.includes(value)) return { value }
    return { error: `"seniority" must be one of: ${SENIORITIES.join(', ')}.` }
  }

  if (name === 'status') {
    if (APPLICATION_STATUSES.includes(value)) return { value }
    return { error: `"status" must be one of: ${APPLICATION_STATUSES.join(', ')}.` }
  }

  // appliedAt, nextActionAt: an ISO date string, or null to clear it.
  if (value === null) return { value: null }
  const date = typeof value === 'string' ? new Date(value) : null
  if (!date || Number.isNaN(date.getTime())) return { error: `"${name}" must be a date, like 2026-12-04T09:00:00Z.` }
  return { value: date }
}

// Only the fields that were sent; undefined means "not sent, keep it".
function readFields(body, names) {
  const fields = {}
  for (const name of names) {
    if (body?.[name] === undefined) continue
    const { value, error } = validateField(name, body[name])
    if (error) return { error }
    fields[name] = value
  }
  return { fields }
}

function parseId(param) {
  const id = Number(param)
  return Number.isInteger(id) && id > 0 ? id : null
}

function toPostingDto(row) {
  const dto = {
    id: row.id,
    company: row.company,
    title: row.title,
    url: row.url,
    location: row.location,
    seniority: row.seniority,
  }
  if (row.raw_text !== undefined) dto.rawText = row.raw_text
  return dto
}

function toApplicationDto(row) {
  const dto = {
    id: row.id,
    status: row.status,
    appliedAt: row.applied_at,
    nextActionAt: row.next_action_at,
    notes: row.notes,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    jobPosting: toPostingDto(row.job_posting),
  }
  if (row.events) {
    dto.events = row.events.map((e) => ({
      id: e.id,
      fromStatus: e.from_status,
      toStatus: e.to_status,
      createdAt: e.created_at,
    }))
  }
  return dto
}

const NOT_FOUND = { error: 'Application not found.' }

router.get(
  '/applications',
  asyncHandler(async (req, res) => {
    const { status } = req.query
    if (status !== undefined && !APPLICATION_STATUSES.includes(status)) {
      return res.status(400).json({ error: `"status" must be one of: ${APPLICATION_STATUSES.join(', ')}.` })
    }
    const rows = await listApplicationsByUser(req.user.id, { status })
    res.json(rows.map(toApplicationDto))
  }),
)

router.get(
  '/applications/:id',
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id)
    if (!id) return res.status(400).json({ error: 'Invalid application id.' })

    const application = await getApplicationByIdForUser(id, req.user.id)
    if (!application) return res.status(404).json(NOT_FOUND)
    res.json(toApplicationDto(application))
  }),
)

// One request creates the job posting and the application together.
router.post(
  '/applications',
  asyncHandler(async (req, res) => {
    const posting = readFields(req.body, POSTING_FIELDS)
    if (posting.error) return res.status(400).json({ error: posting.error })
    const application = readFields(req.body, APPLICATION_FIELDS)
    if (application.error) return res.status(400).json({ error: application.error })
    for (const required of ['company', 'title']) {
      if (posting.fields[required] === undefined) {
        return res.status(400).json({ error: `A non-empty "${required}" field is required.` })
      }
    }

    if (req.user.is_demo && (await countApplicationsByUser(req.user.id)) >= DEMO_MAX_APPLICATIONS) {
      return res.status(429).json({
        error: `Demo accounts can track up to ${DEMO_MAX_APPLICATIONS} applications. Create a free account to add more.`,
      })
    }

    const created = await createApplication(req.user.id, { posting: posting.fields, ...application.fields })
    res.status(201).json(toApplicationDto(created))
  }),
)

router.patch(
  '/applications/:id',
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id)
    if (!id) return res.status(400).json({ error: 'Invalid application id.' })

    const { fields, error } = readFields(req.body, APPLICATION_FIELDS)
    if (error) return res.status(400).json({ error })
    if (Object.keys(fields).length === 0) {
      return res.status(400).json({ error: `Send at least one of: ${APPLICATION_FIELDS.join(', ')}.` })
    }

    const updated = await updateApplication(id, req.user.id, fields)
    if (!updated) return res.status(404).json(NOT_FOUND)
    res.json(toApplicationDto(updated))
  }),
)

// The card on the board is the job: deleting it removes the posting, and with
// it the application and its history. Nothing is left that the UI can't show.
router.delete(
  '/applications/:id',
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id)
    if (!id) return res.status(400).json({ error: 'Invalid application id.' })

    const application = await getApplicationByIdForUser(id, req.user.id)
    if (!application) return res.status(404).json(NOT_FOUND)
    await deleteJobPosting(application.job_posting.id, req.user.id)
    res.status(204).end()
  }),
)

router.patch(
  '/job-postings/:id',
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id)
    if (!id) return res.status(400).json({ error: 'Invalid job posting id.' })

    const { fields, error } = readFields(req.body, POSTING_FIELDS)
    if (error) return res.status(400).json({ error })
    if (Object.keys(fields).length === 0) {
      return res.status(400).json({ error: `Send at least one of: ${POSTING_FIELDS.join(', ')}.` })
    }

    const updated = await updateJobPosting(id, req.user.id, fields)
    if (!updated) return res.status(404).json({ error: 'Job posting not found.' })
    res.json(toPostingDto(updated))
  }),
)

export default router

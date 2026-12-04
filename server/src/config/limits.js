// Shared input-length ceilings, used anywhere a route validates a "name",
// "description", or chat message field — kept in one place so the limits
// stay the same everywhere rather than drifting per route.
export const MAX_NAME_LENGTH = 100
export const MAX_DESCRIPTION_LENGTH = 1000
export const MAX_CHAT_MESSAGE_LENGTH = 2000

// Applications (PR 9). A pasted job ad is long; everything else is short.
export const MAX_COMPANY_LENGTH = 200
export const MAX_TITLE_LENGTH = 200
export const MAX_LOCATION_LENGTH = 200
export const MAX_URL_LENGTH = 2000
export const MAX_JOB_AD_LENGTH = 20_000
export const MAX_NOTES_LENGTH = 5000
// Anyone can get a demo account in one click, so it can't fill the database.
// The seed's own applications count too.
export const DEMO_MAX_APPLICATIONS = 30

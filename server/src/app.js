import express from 'express'
import cors from 'cors'
import helmet from 'helmet'
import { env } from './config/env.js'
import healthRoutes from './routes/health.routes.js'
import authRoutes from './routes/auth.routes.js'
import demoRoutes from './routes/demo.routes.js'
import internalRoutes from './routes/internal.routes.js'
import chatRoutes from './routes/chat.routes.js'
import projectsRoutes from './routes/projects.routes.js'
import applicationsRoutes from './routes/applications.routes.js'
import documentsRoutes from './routes/documents.routes.js'
import analysesRoutes from './routes/analyses.routes.js'
import helperRunsRoutes from './routes/helperRuns.routes.js'
import agentsRoutes from './routes/agents.routes.js'
import conversationsRoutes from './routes/conversations.routes.js'
import dashboardRoutes from './routes/dashboard.routes.js'
import activityRoutes from './routes/activity.routes.js'
import notificationsRoutes from './routes/notifications.routes.js'
import preferencesRoutes from './routes/preferences.routes.js'
import devRoutes from './routes/dev.routes.js'
import { notFound } from './middleware/notFound.js'
import { errorHandler } from './middleware/errorHandler.js'
import { requireAuth } from './middleware/requireAuth.js'
import { requestLogger } from './lib/requestLogger.js'

export function createApp({ log } = {}) {
  const app = express()

  // First, so every request gets an id and a log line, including ones that
  // helmet, CORS or the JSON parser reject further down.
  app.use(requestLogger({ log }))

  // See config/env.js: Render puts exactly one proxy in front of this app,
  // which appends the real client IP as the LAST X-Forwarded-For entry.
  // This hop count makes req.ip resolve to that entry regardless of what
  // an attacker prepends to the front of the header.
  app.set('trust proxy', env.trustProxyHops)

  // Helmet's defaults (HSTS, X-Content-Type-Options, X-Frame-Options,
  // a restrictive CSP, etc.) are written for apps that serve their own
  // HTML; this is a pure JSON API with no templates or inline scripts of
  // its own to carve exceptions for, so the defaults apply cleanly as-is.
  app.use(helmet())

  app.use(cors({ origin: env.corsOrigin, credentials: true }))
  // 20kb comfortably covers every real request body this API accepts (the
  // largest being a chat message, capped at 2000 characters — see
  // config/limits.js) while still rejecting an oversized payload before it
  // reaches any route handler.
  // Except a pasted job ad: up to 20,000 characters, and a letter outside
  // ASCII (Cyrillic, for example) takes 2-3 bytes in JSON. This parser runs
  // first for these paths; the global one then sees the body already parsed.
  app.use(['/api/applications', '/api/job-postings'], express.json({ limit: '100kb' }))
  // A CV's text: up to 50,000 characters, so up to about 150 KB of JSON.
  // (Uploads themselves are multipart; multer reads those, with its own limit.)
  app.use('/api/documents', express.json({ limit: '200kb' }))
  app.use(express.json({ limit: '20kb' }))

  app.use('/api', healthRoutes)
  app.use('/api', authRoutes)
  // Public, like the auth routes: it is how a visitor without an account gets one.
  app.use('/api', demoRoutes)
  // Protected by a shared secret instead of a user session (see the route).
  app.use('/api', internalRoutes)

  // Must be mounted before any requireAuth-wrapped router below: app.use
  // applies its middleware to every /api/* request regardless of whether the
  // router passed alongside it actually handles that path, so requireAuth
  // would otherwise reject public/dev requests before they're ever reached.
  if (env.nodeEnv !== 'production') {
    app.use('/api', devRoutes)
  }

  app.use('/api', requireAuth, chatRoutes)
  app.use('/api', requireAuth, projectsRoutes)
  app.use('/api', requireAuth, applicationsRoutes)
  app.use('/api', requireAuth, documentsRoutes)
  app.use('/api', requireAuth, analysesRoutes)
  app.use('/api', requireAuth, helperRunsRoutes)
  app.use('/api', requireAuth, agentsRoutes)
  app.use('/api', requireAuth, conversationsRoutes)
  app.use('/api', requireAuth, dashboardRoutes)
  app.use('/api', requireAuth, activityRoutes)
  app.use('/api', requireAuth, notificationsRoutes)
  app.use('/api', requireAuth, preferencesRoutes)

  app.use(notFound)
  app.use(errorHandler)

  return app
}

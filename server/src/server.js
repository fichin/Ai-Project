import './instrument.js'
import { createApp } from './app.js'
import { env } from './config/env.js'
import { assertSafeDevDatabase, UnsafeDatabaseError } from './config/databaseGuard.js'
import { logger } from './lib/logger.js'

function databaseIsSafe() {
  try {
    assertSafeDevDatabase({
      databaseUrl: env.databaseUrl,
      nodeEnv: env.nodeEnv,
      onRender: env.onRender,
      devSupabaseRef: env.devDatabaseSupabaseRef,
    })
    return true
  } catch (error) {
    if (!(error instanceof UnsafeDatabaseError)) throw error
    logger.fatal(error.message)
    return false
  }
}

// No process.exit(): in development the logger writes from a worker thread,
// and exiting at once could drop the very message that explains why. Not
// starting the server lets Node exit by itself once the log is written.
if (databaseIsSafe()) {
  createApp().listen(env.port, () => {
    logger.info({ port: Number(env.port) }, `API server listening on http://localhost:${env.port}`)
  })
} else {
  process.exitCode = 1
}

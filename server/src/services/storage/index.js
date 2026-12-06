import { randomUUID } from 'node:crypto'
import { env } from '../../config/env.js'
import { createLocalStorage } from './localStorage.js'
import { createSupabaseStorage } from './supabaseStorage.js'

// One switch point, like the mail provider. Returns null when uploads can't
// be stored safely: production without Supabase settings must refuse uploads,
// never fall back to Render's disk (wiped on every deploy).
export function getStorage(config = env) {
  const supabaseReady = Boolean(config.supabaseUrl && config.supabaseServiceRoleKey && config.supabaseStorageBucket)
  if (config.storageDriver === 'supabase') {
    return supabaseReady
      ? createSupabaseStorage({
          url: config.supabaseUrl,
          serviceRoleKey: config.supabaseServiceRoleKey,
          bucket: config.supabaseStorageBucket,
        })
      : null
  }
  if (config.nodeEnv === 'production') return null
  return createLocalStorage({ rootDir: config.localStorageDir })
}

// Never built from the uploaded file's name: inside the owner's folder,
// unique and unguessable.
export function newStorageKey(userId) {
  return `users/${userId}/${randomUUID()}.pdf`
}

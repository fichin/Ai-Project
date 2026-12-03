import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../../context/useAuth'
import { formatTimeLeft } from '../../lib/formatDuration'
import './DemoBanner.css'

// The countdown only shows minutes, so a new value every 30 seconds is
// enough, and far cheaper than re-rendering every second.
const TICK_MS = 30 * 1000

function DemoBanner() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const [now, setNow] = useState(() => Date.now())

  const isDemo = Boolean(user?.isDemo)

  useEffect(() => {
    if (!isDemo) return undefined
    const id = setInterval(() => setNow(Date.now()), TICK_MS)
    return () => clearInterval(id)
  }, [isDemo])

  if (!isDemo) return null

  const timeLeft = formatTimeLeft(new Date(user.expiresAt).getTime() - now)

  // Register sends anyone who is signed in straight back into the app, so
  // the demo session has to end first. Nothing is carried over, which is
  // what the banner promises.
  async function handleCreateAccount() {
    try {
      await logout()
    } finally {
      navigate('/register')
    }
  }

  return (
    // A labelled region, not aria-live: screen readers shouldn't announce
    // the countdown every 30 seconds.
    <section className="demo-banner" aria-label="Demo account">
      <p className="demo-banner-text">
        {timeLeft ? (
          <>
            <strong>Demo account:</strong> deleted in {timeLeft}. Nothing you type here is kept.
          </>
        ) : (
          <>
            <strong>Your demo account has expired.</strong> Nothing you typed was kept.
          </>
        )}
      </p>
      <button type="button" className="demo-banner-action" onClick={handleCreateAccount}>
        Create a free account
      </button>
    </section>
  )
}

export default DemoBanner

import { useRef, useState } from 'react'
import { useOptionalProfile } from '../profile/useProfile'
import { useAuth } from './AuthContext'
import { AuthShell } from './AuthShell'
import { SubmissionGate } from './SubmissionGate'
import type { AppPath } from './routeAccess'

export function AuthenticatedHome({
  onNavigate,
}: {
  onNavigate: (path: AppPath) => void
}) {
  const { user, profileUnavailable, logoutCurrentSession, logoutAllSessions } = useAuth()
  const profile = useOptionalProfile()
  const submissionGate = useRef(new SubmissionGate())
  const [isLoading, setIsLoading] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')

  const handleLogout = async (logoutAll: boolean) => {
    setErrorMessage('')
    await submissionGate.current.run(async () => {
      try {
        if (logoutAll) await logoutAllSessions()
        else await logoutCurrentSession()
        onNavigate('/login')
      } catch {
        setErrorMessage(
          'We could not confirm sign-out. Your session may still be active. Please try again.',
        )
      }
    }, setIsLoading)
  }

  return (
    <AuthShell footer={<span>Your next chapter starts at home.</span>}>
      <div className="py-2">
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-teal-700">Your account</p>
        <h1 className="mt-3 text-3xl font-bold tracking-tight text-[#172554] sm:text-4xl">
          {user ? `Welcome back, ${user.email}` : 'Welcome to ASHRAYA.'}
        </h1>
        <p className="mt-4 leading-6 text-slate-600">
          {profileUnavailable
            ? 'You are signed in. Account details are temporarily unavailable.'
            : 'You are signed in and your session is active.'}
        </p>

        {errorMessage && (
          <div className="mt-6 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm leading-5 text-rose-800" role="alert">
            {errorMessage}
          </div>
        )}

        {profile && (
          <div className="mt-6 rounded-2xl border border-[#14B8A6]/30 bg-[#F5F1E8] p-4">
            {profile.status === 'loaded' && profile.profile ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#0f766e]">
                    Profile • {profile.completion.percent}% complete
                  </p>
                  <p className="mt-1 break-words text-sm font-semibold text-[#172554]">
                    {profile.profile.display_name} ({profile.profile.preferred_city})
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('/profile')}
                  className="shrink-0 rounded-xl bg-[#14B8A6] px-4 py-2 text-sm font-semibold text-white transition hover:bg-teal-600"
                >
                  Manage profile
                </button>
              </div>
            ) : profile.status === 'missing' ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#0f766e]">
                    Next step
                  </p>
                  <p className="mt-1 text-sm font-semibold text-[#172554]">
                    Set up your ASHRAYA roommate profile
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('/onboarding')}
                  className="rounded-xl bg-[#14B8A6] px-4 py-2 text-sm font-semibold text-white transition hover:bg-teal-600"
                >
                  Start onboarding
                </button>
              </div>
            ) : null}
          </div>
        )}

        <div className="mt-8 grid gap-3 sm:grid-cols-2">
          <button
            type="button"
            disabled={isLoading}
            aria-busy={isLoading}
            onClick={() => void handleLogout(false)}
            className="rounded-xl bg-[#172554] px-5 py-3.5 font-semibold text-white transition hover:bg-[#20366f] focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-[#14B8A6] disabled:cursor-not-allowed disabled:opacity-65"
          >
            {isLoading ? 'Signing out…' : 'Sign out'}
          </button>
          <button
            type="button"
            disabled={isLoading}
            aria-busy={isLoading}
            onClick={() => void handleLogout(true)}
            className="rounded-xl border border-slate-200 px-5 py-3.5 font-semibold text-[#172554] transition hover:border-teal-500 hover:bg-teal-50 focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-[#14B8A6] disabled:cursor-not-allowed disabled:opacity-65"
          >
            Sign out everywhere
          </button>
        </div>
        {isLoading && <p className="sr-only" role="status">Signing out. Please wait.</p>}
      </div>
    </AuthShell>
  )
}

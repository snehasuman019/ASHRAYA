import { useRef, useState } from 'react'
import { useAuth } from './AuthContext'
import { AuthShell } from './AuthShell'
import { SubmissionGate } from './SubmissionGate'
import type { AppPath } from './routeAccess'

export function LogoutRecovery({ onNavigate }: { onNavigate: (path: AppPath) => void }) {
  const { uncertainLogout, notice, revalidateAfterUncertainLogout, continueToSignIn } = useAuth()
  const gate = useRef(new SubmissionGate())
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState('')

  const revalidate = async () => {
    setError('')
    await gate.current.run(async () => {
      try {
        await revalidateAfterUncertainLogout()
      } catch {
        setError('We could not recheck your session. You can try again or continue to sign-in.')
      }
    }, setIsLoading)
  }

  const returnToSignIn = () => {
    continueToSignIn()
    onNavigate('/login')
  }

  return (
    <AuthShell footer={<span>Your next chapter starts at home.</span>}>
      <section aria-labelledby="logout-recovery-title">
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-amber-800">Sign-out status</p>
        <h1 id="logout-recovery-title" className="mt-3 text-3xl font-bold tracking-tight text-[#172554]">
          Check your session
        </h1>
        <p className="mt-4 leading-6 text-slate-600" role="status">
          {notice ?? `We could not confirm whether ${uncertainLogout === 'all' ? 'your sessions' : 'this session'} signed out. Account details are hidden until you check again.`}
        </p>
        {error && <p className="mt-5 text-sm text-rose-800" role="alert">{error}</p>}
        <div className="mt-8 grid gap-3">
          <button
            type="button"
            disabled={isLoading}
            aria-busy={isLoading}
            onClick={() => void revalidate()}
            className="rounded-xl bg-[#172554] px-5 py-3.5 font-semibold text-white disabled:cursor-not-allowed disabled:opacity-65"
          >
            {isLoading ? 'Checking session…' : 'Check session'}
          </button>
          <button
            type="button"
            disabled={isLoading}
            onClick={returnToSignIn}
            className="rounded-xl border border-slate-200 px-5 py-3.5 font-semibold text-[#172554] disabled:cursor-not-allowed disabled:opacity-65"
          >
            Continue to sign-in
          </button>
        </div>
      </section>
    </AuthShell>
  )
}

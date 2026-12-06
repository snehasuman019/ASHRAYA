import { useRef, useState, type FormEvent } from 'react'
import { useAuth } from './AuthContext'
import { AuthNavigationLink, AuthShell } from './AuthShell'
import { getAuthErrorMessage, validateLoginFields, type AuthFieldErrors } from './authForms'
import { PasswordField } from './PasswordField'
import { SubmissionGate } from './SubmissionGate'
import type { AppPath } from './routeAccess'

export function LoginPage({
  onNavigate,
}: {
  onNavigate: (path: AppPath) => void
}) {
  const { login, notice, retryRestore } = useAuth()
  const submissionGate = useRef(new SubmissionGate())
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [fieldErrors, setFieldErrors] = useState<AuthFieldErrors>({})
  const [errorMessage, setErrorMessage] = useState('')
  const [isLoading, setIsLoading] = useState(false)

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const errors = validateLoginFields(email, password)
    setFieldErrors(errors)
    setErrorMessage('')
    if (Object.keys(errors).length > 0) return

    await submissionGate.current.run(async () => {
      try {
        await login({ email, password })
        onNavigate('/account')
      } catch (error) {
        setErrorMessage(getAuthErrorMessage(error, 'login'))
      }
    }, setIsLoading)
  }

  return (
    <AuthShell
      footer={
        <>
          New to ASHRAYA?{' '}
          <AuthNavigationLink href="/register" onNavigate={onNavigate}>
            Create an account
          </AuthNavigationLink>
        </>
      }
    >
      <div className="mb-8">
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-teal-700">Welcome back</p>
        <h2 className="mt-3 text-3xl font-bold tracking-tight text-[#172554] sm:text-4xl">Sign in to your account</h2>
        <p className="mt-3 leading-6 text-slate-600">Pick up where your next chapter begins.</p>
      </div>

      {notice && (
        <div className="mb-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-5 text-amber-900" role="status">
          <p>{notice}</p>
          <button
            type="button"
            onClick={() => void retryRestore()}
            className="mt-2 font-semibold text-[#172554] underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#14B8A6]"
          >
            Recheck session
          </button>
        </div>
      )}

      {errorMessage && (
        <div className="mb-5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm leading-5 text-rose-800" role="alert">
          {errorMessage}
        </div>
      )}

      <form onSubmit={handleSubmit} aria-busy={isLoading}>
        <div className="space-y-5">
          <div>
            <label htmlFor="login-email" className="mb-2 block text-sm font-semibold text-[#172554]">Email address</label>
            <input
              id="login-email"
              name="email"
              type="email"
              value={email}
              onChange={(event) => {
                setEmail(event.target.value)
                setFieldErrors((previous) => ({ ...previous, email: undefined }))
                setErrorMessage('')
              }}
              autoComplete="email"
              autoCapitalize="none"
              spellCheck={false}
              required
              aria-invalid={Boolean(fieldErrors.email)}
              aria-describedby={fieldErrors.email ? 'login-email-error' : undefined}
              className="w-full rounded-xl border border-slate-200 bg-[#FBFCFE] px-4 py-3.5 text-[#172554] outline-none transition placeholder:text-slate-400 hover:border-slate-300 focus:border-[#14B8A6] focus:ring-4 focus:ring-teal-500/10 aria-[invalid=true]:border-rose-400"
              placeholder="you@example.com"
            />
            {fieldErrors.email && <p id="login-email-error" className="mt-2 text-sm text-rose-700">{fieldErrors.email}</p>}
          </div>

          <PasswordField
            id="login-password"
            label="Password"
            value={password}
            onChange={(value) => {
              setPassword(value)
              setFieldErrors((previous) => ({ ...previous, password: undefined }))
              setErrorMessage('')
            }}
            autoComplete="current-password"
            error={fieldErrors.password}
            describedBy={fieldErrors.password ? 'login-password-error' : undefined}
          />

          <button
            type="submit"
            disabled={isLoading}
            className="group flex w-full items-center justify-center gap-2 rounded-xl bg-[#172554] px-5 py-3.5 font-semibold text-white shadow-lg shadow-blue-950/10 transition hover:-translate-y-0.5 hover:bg-[#20366f] hover:shadow-xl focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-[#14B8A6] disabled:translate-y-0 disabled:cursor-not-allowed disabled:opacity-65"
          >
            {isLoading && <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" aria-hidden="true" />}
            {isLoading ? 'Signing in…' : 'Sign in'}
          </button>
          {isLoading && <p className="sr-only" role="status">Signing in. Please wait.</p>}
        </div>
      </form>
    </AuthShell>
  )
}

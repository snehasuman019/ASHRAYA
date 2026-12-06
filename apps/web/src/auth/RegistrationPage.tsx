import { useRef, useState, type FormEvent } from 'react'
import { AuthNavigationLink, AuthShell } from './AuthShell'
import { getAuthErrorMessage, registerAccount, validateRegistrationFields, type AuthFieldErrors } from './authForms'
import { PasswordField } from './PasswordField'
import { SubmissionGate } from './SubmissionGate'
import type { AppPath } from './routeAccess'

export function RegistrationPage({
  onNavigate,
}: {
  onNavigate: (path: AppPath) => void
}) {
  const submissionGate = useRef(new SubmissionGate())
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [fieldErrors, setFieldErrors] = useState<AuthFieldErrors>({})
  const [errorMessage, setErrorMessage] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [registeredEmail, setRegisteredEmail] = useState('')

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const errors = validateRegistrationFields(email, password, confirmation)
    setFieldErrors(errors)
    setErrorMessage('')
    if (Object.keys(errors).length > 0) return

    await submissionGate.current.run(async () => {
      try {
        const user = await registerAccount({ email, password })
        setRegisteredEmail(user.email)
      } catch (error) {
        setErrorMessage(getAuthErrorMessage(error, 'register'))
      }
    }, setIsLoading)
  }

  const clearFieldError = (field: keyof AuthFieldErrors) => {
    setFieldErrors((previous) => ({ ...previous, [field]: undefined }))
    setErrorMessage('')
  }

  return (
    <AuthShell
      footer={
        <>
          Already have an account?{' '}
          <AuthNavigationLink href="/login" onNavigate={onNavigate}>
            Sign in
          </AuthNavigationLink>
        </>
      }
    >
      {registeredEmail ? (
        <div className="py-5 text-center" aria-live="polite">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-teal-50 text-2xl text-teal-700" aria-hidden="true">✓</div>
          <p className="mt-6 text-xs font-bold uppercase tracking-[0.18em] text-teal-700">Account created</p>
          <h2 className="mt-2 text-3xl font-bold tracking-tight text-[#172554]">You’re on your way.</h2>
          <p className="mx-auto mt-3 max-w-sm leading-6 text-slate-600">
            Your account for <span className="font-semibold text-[#172554]">{registeredEmail}</span> is ready. Sign in to continue.
          </p>
          <button
            type="button"
            onClick={() => onNavigate('/login')}
            className="mt-8 w-full rounded-xl bg-[#172554] px-5 py-3.5 font-semibold text-white transition hover:bg-[#20366f] focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-[#14B8A6]"
          >
            Continue to sign in
          </button>
        </div>
      ) : (
        <>
          <div className="mb-7">
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-teal-700">Start your next chapter</p>
            <h2 className="mt-3 text-3xl font-bold tracking-tight text-[#172554] sm:text-4xl">Create your account</h2>
            <p className="mt-3 leading-6 text-slate-600">A few details are all it takes to get started.</p>
          </div>

          {errorMessage && (
            <div className="mb-5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm leading-5 text-rose-800" role="alert">
              {errorMessage}
            </div>
          )}

          <form onSubmit={handleSubmit} aria-busy={isLoading}>
            <div className="space-y-4">
              <div>
                <label htmlFor="register-email" className="mb-2 block text-sm font-semibold text-[#172554]">Email address</label>
                <input
                  id="register-email"
                  name="email"
                  type="email"
                  value={email}
                  onChange={(event) => {
                    setEmail(event.target.value)
                    clearFieldError('email')
                  }}
                  autoComplete="email"
                  autoCapitalize="none"
                  spellCheck={false}
                  required
                  aria-invalid={Boolean(fieldErrors.email)}
                  aria-describedby={fieldErrors.email ? 'register-email-error' : undefined}
                  className="w-full rounded-xl border border-slate-200 bg-[#FBFCFE] px-4 py-3.5 text-[#172554] outline-none transition placeholder:text-slate-400 hover:border-slate-300 focus:border-[#14B8A6] focus:ring-4 focus:ring-teal-500/10 aria-[invalid=true]:border-rose-400"
                  placeholder="you@example.com"
                />
                {fieldErrors.email && <p id="register-email-error" className="mt-2 text-sm text-rose-700">{fieldErrors.email}</p>}
              </div>

              <PasswordField
                id="register-password"
                label="Password"
                value={password}
                onChange={(value) => {
                  setPassword(value)
                  clearFieldError('password')
                  if (confirmation && value === confirmation) clearFieldError('confirmPassword')
                }}
                autoComplete="new-password"
                error={fieldErrors.password}
                describedBy={fieldErrors.password ? 'register-password-error' : undefined}
              />

              <PasswordField
                id="register-confirm-password"
                label="Confirm password"
                value={confirmation}
                onChange={(value) => {
                  setConfirmation(value)
                  clearFieldError('confirmPassword')
                }}
                autoComplete="new-password"
                error={fieldErrors.confirmPassword}
                describedBy={fieldErrors.confirmPassword ? 'register-confirm-password-error' : undefined}
              />

              <p className="-mt-1 text-xs leading-5 text-slate-500">Use 10 to 128 characters. Your confirmation stays on this page and is never sent.</p>

              <button
                type="submit"
                disabled={isLoading}
                className="group flex w-full items-center justify-center gap-2 rounded-xl bg-[#172554] px-5 py-3.5 font-semibold text-white shadow-lg shadow-blue-950/10 transition hover:-translate-y-0.5 hover:bg-[#20366f] hover:shadow-xl focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-[#14B8A6] disabled:translate-y-0 disabled:cursor-not-allowed disabled:opacity-65"
              >
                {isLoading && <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" aria-hidden="true" />}
                {isLoading ? 'Creating account…' : 'Create account'}
              </button>
              {isLoading && <p className="sr-only" role="status">Creating your account. Please wait.</p>}
            </div>
          </form>
        </>
      )}
    </AuthShell>
  )
}

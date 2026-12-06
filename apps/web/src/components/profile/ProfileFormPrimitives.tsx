import type { ReactNode } from 'react'
import { ONBOARDING_STEPS } from '../../profile/onboardingNavigation.ts'
import type { ProfileOptionItem, ProfileStepKey } from '../../profile/types.ts'

export function ProfileSectionCard({
  eyebrow,
  title,
  description,
  children,
}: {
  eyebrow?: string
  title: string
  description?: string
  children: ReactNode
}) {
  return (
    <section className="rounded-3xl border border-[#172554]/10 bg-white p-6 shadow-[0_18px_50px_rgba(23,37,84,0.06)] sm:p-8">
      <div className="mb-6">
        {eyebrow && (
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#0f766e]">
            {eyebrow}
          </p>
        )}
        <h2 className="mt-2 text-2xl font-bold tracking-tight text-[#172554]">
          {title}
        </h2>
        {description && (
          <p className="mt-2 text-sm leading-6 text-slate-600">{description}</p>
        )}
      </div>
      {children}
    </section>
  )
}

export function ProfileTextField({
  id,
  label,
  value,
  onChange,
  placeholder,
  hint,
  error,
  required = false,
  type = 'text',
  multiline = false,
  rows = 3,
}: {
  id: string
  label: string
  value: string
  onChange: (value: string) => void
  placeholder?: string
  hint?: string
  error?: string
  required?: boolean
  type?: 'text' | 'url' | 'number' | 'date'
  multiline?: boolean
  rows?: number
}) {
  const errorId = error ? `${id}-error` : undefined
  const hintId = hint ? `${id}-hint` : undefined
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined

  const baseClassName =
    'w-full rounded-xl border border-slate-200 bg-[#FBFCFE] px-4 py-3 text-sm text-[#172554] outline-none transition placeholder:text-slate-400 hover:border-slate-300 focus:border-[#14B8A6] focus:ring-4 focus:ring-[#14B8A6]/15 aria-[invalid=true]:border-rose-400'

  return (
    <div>
      <label
        htmlFor={id}
        className="mb-2 block text-sm font-semibold text-[#172554]"
      >
        {label}
        {required && (
          <span className="ml-1 text-[#0f766e]" aria-hidden="true">
            *
          </span>
        )}
      </label>

      {multiline ? (
        <textarea
          id={id}
          name={id}
          rows={rows}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          required={required}
          aria-invalid={Boolean(error)}
          aria-describedby={describedBy}
          className={baseClassName}
        />
      ) : (
        <input
          id={id}
          name={id}
          type={type}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          required={required}
          aria-invalid={Boolean(error)}
          aria-describedby={describedBy}
          className={baseClassName}
        />
      )}

      {hint && (
        <p id={hintId} className="mt-1.5 text-xs leading-5 text-slate-500">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} className="mt-1.5 text-sm text-rose-700" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}

export function ProfileOptionGroup<T extends string>({
  id,
  label,
  options,
  value,
  onChange,
  allowClear = true,
  error,
}: {
  id: string
  label: string
  options: readonly ProfileOptionItem<T>[]
  value: T | null
  onChange: (nextValue: T | null) => void
  allowClear?: boolean
  error?: string
}) {
  const labelId = `${id}-label`
  const errorId = error ? `${id}-error` : undefined

  return (
    <div>
      <p id={labelId} className="mb-2.5 text-sm font-semibold text-[#172554]">
        {label}
      </p>
      <div
        role="group"
        aria-labelledby={labelId}
        aria-describedby={errorId}
        className="grid gap-2.5 sm:grid-cols-2"
      >
        {options.map((option) => {
          const selected = value === option.value
          return (
            <button
              key={option.value}
              type="button"
              aria-pressed={selected}
              onClick={() =>
                onChange(selected && allowClear ? null : option.value)
              }
              className={`rounded-2xl border px-4 py-3 text-left transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#14B8A6] ${
                selected
                  ? 'border-[#14B8A6] bg-[#14B8A6]/10 text-[#172554] shadow-sm'
                  : 'border-slate-200 bg-[#FBFCFE] text-slate-700 hover:border-slate-300 hover:bg-white'
              }`}
            >
              <span className="block text-sm font-semibold">{option.label}</span>
              {option.hint && (
                <span className="mt-0.5 block text-xs text-slate-500">
                  {option.hint}
                </span>
              )}
            </button>
          )
        })}
      </div>
      {error && (
        <p id={errorId} className="mt-1.5 text-sm text-rose-700" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}

export function ProfileStatusBanner({
  tone,
  message,
  actionLabel,
  onAction,
}: {
  tone: 'error' | 'warning' | 'success' | 'info'
  message: string
  actionLabel?: string
  onAction?: () => void
}) {
  const toneClasses = {
    error: 'border-rose-200 bg-rose-50 text-rose-900',
    warning: 'border-[#F59E0B]/40 bg-amber-50 text-amber-950',
    success: 'border-[#14B8A6]/40 bg-teal-50 text-[#172554]',
    info: 'border-slate-200 bg-[#F5F1E8] text-[#172554]',
  }[tone]

  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-sm leading-5 ${toneClasses}`}
    >
      <span>{message}</span>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="font-semibold text-[#172554] underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#14B8A6]"
        >
          {actionLabel}
        </button>
      )}
    </div>
  )
}

export function ProfileStepIndicator({
  activeStep,
  completedSteps,
  onSelectStep,
}: {
  activeStep: ProfileStepKey
  completedSteps: readonly ProfileStepKey[]
  onSelectStep?: (step: ProfileStepKey) => void
}) {
  return (
    <nav aria-label="Profile onboarding steps">
      <ol className="grid gap-3 sm:grid-cols-4">
        {ONBOARDING_STEPS.map((step, index) => {
          const isActive = step.key === activeStep
          const isCompleted = completedSteps.includes(step.key)
          return (
            <li key={step.key}>
              <button
                type="button"
                disabled={!onSelectStep}
                aria-current={isActive ? 'step' : undefined}
                onClick={() => onSelectStep?.(step.key)}
                className={`w-full rounded-2xl border px-4 py-3 text-left transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#14B8A6] disabled:cursor-default ${
                  isActive
                    ? 'border-[#172554] bg-[#172554] text-white shadow-sm'
                    : isCompleted
                      ? 'border-[#14B8A6]/50 bg-teal-50/70 text-[#172554]'
                      : 'border-slate-200 bg-white text-slate-600'
                }`}
              >
                <span className="block text-[11px] font-bold uppercase tracking-[0.14em] opacity-80">
                  Step {index + 1}
                </span>
                <span className="mt-1 block text-sm font-semibold">
                  {step.title}
                </span>
              </button>
            </li>
          )
        })}
      </ol>
    </nav>
  )
}

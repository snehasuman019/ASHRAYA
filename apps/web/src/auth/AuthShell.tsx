import type { MouseEvent, ReactNode } from 'react'

interface AuthShellProps {
  children: ReactNode
  footer: ReactNode
}

export function AuthShell({ children, footer }: AuthShellProps) {
  const handleBrandClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
      return
    }
    event.preventDefault()
    window.history.pushState({}, '', '/')
    window.dispatchEvent(new PopStateEvent('popstate'))
  }

  return (
    <main className="min-h-screen bg-[#F5F1E8] text-[#172554]">
      <header className="mx-auto flex w-full max-w-7xl items-center justify-between px-5 py-5 sm:px-8 lg:px-12">
        <a
          href="/"
          onClick={handleBrandClick}
          className="text-xl font-extrabold tracking-[0.12em] sm:text-2xl"
          aria-label="ASHRAYA home"
        >
          ASHRAYA<span className="text-[#14B8A6]">.</span>
        </a>
        <p className="hidden text-sm font-medium text-slate-500 sm:block">
          A better way to live together
        </p>
      </header>

      <div className="mx-auto grid w-full max-w-7xl gap-8 px-5 pb-10 sm:px-8 lg:grid-cols-[1fr_0.9fr] lg:gap-14 lg:px-12 lg:pb-16">
        <section className="relative hidden min-h-[620px] overflow-hidden rounded-[2rem] bg-[#172554] p-10 text-white shadow-xl lg:flex lg:flex-col lg:justify-between xl:p-14">
          <div className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full border-[44px] border-[#14B8A6]/20" />
          <div className="pointer-events-none absolute -bottom-24 -left-20 h-72 w-72 rounded-full bg-[#F59E0B]/10 blur-3xl" />
          <div className="relative">
            <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-4 py-2 text-xs font-semibold uppercase tracking-[0.16em] text-teal-200">
              <span className="h-2 w-2 rounded-full bg-[#14B8A6]" />
              Find your place
            </span>
            <h1 className="mt-8 max-w-lg text-5xl font-bold leading-[1.08] tracking-tight xl:text-6xl">
              Find your people.
              <span className="mt-2 block text-[#14B8A6]">Feel at home.</span>
            </h1>
            <p className="mt-6 max-w-md text-base leading-7 text-blue-100/80">
              Thoughtful shared living begins with the right connection and a place that feels like yours.
            </p>
          </div>
          <div className="relative flex items-end justify-between border-t border-white/15 pt-6 text-sm text-blue-100/70">
            <span>Made for your next chapter.</span>
            <span className="font-semibold tracking-[0.12em] text-teal-300">ASHRAYA ✦</span>
          </div>
        </section>

        <section className="flex items-center justify-center lg:py-6">
          <div className="w-full max-w-lg rounded-[1.75rem] border border-[#172554]/[0.06] bg-white p-6 shadow-[0_24px_80px_rgba(23,37,84,0.10)] sm:p-9 lg:p-11">
            {children}
            <div className="mt-8 border-t border-slate-100 pt-6 text-center text-sm text-slate-500">
              {footer}
            </div>
          </div>
        </section>
      </div>
    </main>
  )
}

export function AuthNavigationLink({
  href,
  onNavigate,
  children,
}: {
  href: '/login' | '/register'
  onNavigate: (path: '/login' | '/register') => void
  children: ReactNode
}) {
  return (
    <a
      href={href}
      className="font-semibold text-[#0f766e] underline decoration-teal-300 underline-offset-4 transition hover:text-[#172554] focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#14B8A6]"
      onClick={(event) => {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
          return
        }
        event.preventDefault()
        onNavigate(href)
      }}
    >
      {children}
    </a>
  )
}

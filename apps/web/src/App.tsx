
import { useEffect, useState, type MouseEvent, type ReactNode } from 'react'
import { AuthenticatedHome } from './auth/AuthenticatedHome'
import { useAuth } from './auth/AuthContext'
import { LoginPage } from './auth/LoginPage'
import { RegistrationPage } from './auth/RegistrationPage'
import { LogoutRecovery } from './auth/LogoutRecovery'
import {
  parseAppPath,
  resolveAppRoute,
  type AppPath,
} from './auth/routeAccess'
import { OnboardingPage } from './components/profile/OnboardingPage'
import { ProfilePage } from './components/profile/ProfilePage'

function RouteLink({
  href,
  onNavigate,
  className,
  children,
}: {
  href: AppPath
  onNavigate: (path: AppPath) => void
  className: string
  children: ReactNode
}) {
  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
      return
    }
    event.preventDefault()
    onNavigate(href)
  }

  return <a href={href} onClick={handleClick} className={className}>{children}</a>
}

function LandingPage({
  onNavigate,
  notice,
  onRetryRestore,
}: {
  onNavigate: (path: AppPath) => void
  notice: string | null
  onRetryRestore: () => void
}) {
  return (
    <main className="min-h-screen bg-[#F5F1E8] text-[#172554]">

      {/* Navigation */}
      <nav className="flex items-center justify-between px-6 md:px-16 py-6 bg-[#F5F1E8]">
        <a href="#" className="text-2xl font-bold tracking-wider">
          ASHRAYA<span className="text-[#14B8A6]">.</span>
        </a>

        <div className="hidden md:flex items-center gap-9 text-sm font-medium">
          <a href="#how-it-works" className="hover:text-teal-600">How it works</a>
          <a href="#features" className="hover:text-teal-600">Features</a>
          <a href="#about" className="hover:text-teal-600">About us</a>
        </div>

        <div className="flex items-center gap-3">
          <RouteLink href="/login" onNavigate={onNavigate} className="hidden sm:block px-5 py-2.5 font-semibold hover:text-teal-700">
            Log in
          </RouteLink>
          <RouteLink href="/register" onNavigate={onNavigate} className="rounded-full bg-[#172554] px-6 py-3 text-white text-sm font-semibold hover:bg-teal-700 transition">
            Get started
          </RouteLink>
        </div>
      </nav>

      {notice && (
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-6 pb-2 text-sm text-amber-900 md:px-16" role="status">
          <span>{notice}</span>
          <button
            type="button"
            onClick={onRetryRestore}
            className="font-semibold text-[#172554] underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#14B8A6]"
          >
            Try again
          </button>
        </div>
      )}

      {/* Hero */}
      <section className="px-6 md:px-16 py-16 md:py-24">
        <div className="grid md:grid-cols-2 gap-14 items-center max-w-7xl mx-auto">

          <div>
            <span className="inline-block rounded-full bg-teal-100 px-4 py-2 text-sm font-semibold text-teal-800 mb-7">
              A better way to live together
            </span>

            <h1 className="text-5xl md:text-7xl font-bold leading-tight tracking-tight">
              Find your place.
              <span className="block text-teal-600">
                Find your people.
              </span>
            </h1>

            <p className="mt-7 text-lg leading-relaxed text-slate-600 max-w-lg">
              Discover compatible roommates, explore homes
              and build a living experience that feels like
              it truly belongs to you.
            </p>

            <div className="flex flex-wrap gap-4 mt-9">
              <a
                href="#discover"
                className="rounded-full bg-[#172554] px-8 py-4 text-white font-semibold hover:bg-teal-700 transition"
              >
                Find a roommate →
              </a>

              <a
                href="#discover"
                className="rounded-full border border-slate-300 px-8 py-4 font-semibold hover:border-teal-600 transition"
              >
                Explore homes
              </a>
            </div>

            <div className="flex items-center gap-4 mt-12">
              <div className="flex -space-x-3">
                <div className="h-10 w-10 rounded-full bg-amber-200 border-2 border-[#F5F1E8] flex items-center justify-center">👩</div>
                <div className="h-10 w-10 rounded-full bg-teal-200 border-2 border-[#F5F1E8] flex items-center justify-center">👨</div>
                <div className="h-10 w-10 rounded-full bg-orange-200 border-2 border-[#F5F1E8] flex items-center justify-center">👩</div>
              </div>
              <p className="text-sm text-slate-600">
                More than a room. A place to belong.
              </p>
            </div>
          </div>

          {/* Hero visual */}
          <div className="relative">
            <div className="rounded-[2rem] bg-[#172554] p-5 md:p-8 shadow-2xl">
              <div className="rounded-2xl bg-[#243765] p-5">
                <div className="flex justify-between items-center text-white">
                  <div>
                    <p className="text-sm text-teal-300">Your next chapter</p>
                    <h2 className="text-2xl font-bold mt-1">Find your space</h2>
                  </div>
                  <span className="text-3xl">⌂</span>
                </div>

                <div className="mt-7 rounded-2xl bg-[#F5F1E8] p-5 text-[#172554]">
                  <p className="text-sm text-slate-500">Discover a place that fits you</p>

                  <div className="mt-5 space-y-4">
                    <div className="rounded-xl bg-white p-4">
                      <p className="text-xs text-slate-400">LOCATION</p>
                      <p className="font-semibold mt-1">Where do you want to live?</p>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div className="rounded-xl bg-white p-4">
                        <p className="text-xs text-slate-400">BUDGET</p>
                        <p className="font-semibold mt-1">₹5k – ₹15k</p>
                      </div>
                      <div className="rounded-xl bg-white p-4">
                        <p className="text-xs text-slate-400">LOOKING FOR</p>
                        <p className="font-semibold mt-1">Roommate</p>
                      </div>
                    </div>

                    <button className="w-full rounded-xl bg-[#14B8A6] py-4 font-bold text-white hover:bg-teal-700 transition">
                      Start discovering →
                    </button>
                  </div>
                </div>
              </div>

              <div className="flex justify-between text-white mt-5 px-2">
                <span className="text-sm text-slate-300">A place that feels right.</span>
                <span className="text-teal-300">ASHRAYA ✦</span>
              </div>
            </div>

            <div className="absolute -bottom-5 -left-5 rounded-2xl bg-white p-4 shadow-xl hidden md:block">
              <p className="text-xs text-slate-500">The right connection</p>
              <p className="font-bold text-lg">Starts at home. ♡</p>
            </div>
          </div>

        </div>
      </section>

      {/* How it works */}
      <section id="how-it-works" className="bg-white px-6 md:px-16 py-20">
        <div className="max-w-7xl mx-auto">
          <div className="text-center max-w-2xl mx-auto">
            <p className="text-teal-600 font-semibold text-sm tracking-widest uppercase">
              Simple. Thoughtful. Better.
            </p>
            <h2 className="text-4xl font-bold mt-4">
              Your next home starts here.
            </h2>
            <p className="mt-4 text-slate-500">
              Finding a home and the right people to share it with
              shouldn't be complicated.
            </p>
          </div>

          <div className="grid md:grid-cols-3 gap-7 mt-14">
            {[
              {
                icon: "✦",
                title: "Create your profile",
                description: "Tell us about your lifestyle, preferences and the kind of home you're looking for."
              },
              {
                icon: "♡",
                title: "Find your match",
                description: "Discover people with compatible lifestyles, budgets and living preferences."
              },
              {
                icon: "⌂",
                title: "Find your place",
                description: "Explore accommodation and take the next step towards your new home."
              }
            ].map((item) => (
              <div key={item.title} className="rounded-3xl bg-[#F5F1E8] p-8 hover:-translate-y-1 transition duration-300">
                <div className="h-14 w-14 rounded-2xl bg-teal-100 flex items-center justify-center text-3xl text-teal-700">
                  {item.icon}
                </div>
                <h3 className="text-xl font-bold mt-7">{item.title}</h3>
                <p className="text-slate-600 leading-relaxed mt-3">
                  {item.description}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Features */}
      <section id="features" className="px-6 md:px-16 py-20">
        <div className="max-w-7xl mx-auto grid md:grid-cols-2 gap-12 items-center">
          <div>
            <p className="text-teal-700 font-semibold tracking-widest text-sm uppercase">
              More than accommodation
            </p>
            <h2 className="text-4xl md:text-5xl font-bold mt-4 leading-tight">
              Shared living,
              <span className="text-teal-600"> made better.</span>
            </h2>
            <p className="text-slate-600 mt-6 leading-relaxed">
              From finding compatible roommates to managing
              everyday shared responsibilities, ASHRAYA
              brings your living experience together.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="bg-[#172554] text-white p-7 rounded-3xl">
              <span className="text-3xl">♧</span>
              <h3 className="font-bold mt-5">Smart matching</h3>
              <p className="text-sm text-slate-300 mt-2">Lifestyle-based compatibility.</p>
            </div>
            <div className="bg-teal-600 text-white p-7 rounded-3xl mt-8">
              <span className="text-3xl">⌂</span>
              <h3 className="font-bold mt-5">Home discovery</h3>
              <p className="text-sm text-teal-100 mt-2">Explore places to live.</p>
            </div>
            <div className="bg-white p-7 rounded-3xl shadow-sm">
              <span className="text-3xl">♡</span>
              <h3 className="font-bold mt-5">Meaningful connections</h3>
              <p className="text-sm text-slate-500 mt-2">Meet potential roommates.</p>
            </div>
            <div className="bg-amber-100 p-7 rounded-3xl mt-8">
              <span className="text-3xl">✧</span>
              <h3 className="font-bold mt-5">Shared living tools</h3>
              <p className="text-sm text-slate-600 mt-2">Make everyday life easier.</p>
            </div>
          </div>
        </div>
      </section>

      {/* Call to action */}
      <section id="discover" className="px-6 md:px-16 pb-20">
        <div className="max-w-7xl mx-auto rounded-[2rem] bg-[#172554] text-white text-center px-7 py-16 md:py-20">
          <p className="text-teal-300 font-semibold tracking-widest text-sm uppercase">
            Your journey begins here
          </p>
          <h2 className="text-4xl md:text-5xl font-bold mt-5">
            Ready to feel at home?
          </h2>
          <p className="text-slate-300 mt-5 max-w-xl mx-auto">
            Find a place that fits your life and people
            who make it feel like home.
          </p>
          <RouteLink href="/register" onNavigate={onNavigate} className="mt-8 inline-flex rounded-full bg-[#14B8A6] px-9 py-4 font-bold hover:bg-teal-500 transition">
            Join ASHRAYA →
          </RouteLink>
        </div>
      </section>

      {/* Footer */}
      <footer id="about" className="border-t border-slate-200 px-6 md:px-16 py-9">
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row justify-between gap-5">
          <div>
            <h2 className="text-xl font-bold tracking-wider">
              ASHRAYA<span className="text-teal-600">.</span>
            </h2>
            <p className="text-sm text-slate-500 mt-2">
              Find your place. Find your people.
            </p>
          </div>
          <p className="text-sm text-slate-500 self-center">
            © {new Date().getFullYear()} ASHRAYA. All rights reserved.
          </p>
        </div>
      </footer>

    </main>
  )
}

function App() {
  const auth = useAuth()
  const [path, setPath] = useState<AppPath>(() =>
    parseAppPath(window.location.pathname),
  )

  useEffect(() => {
    const syncPath = () => {
      setPath(parseAppPath(window.location.pathname))
    }
    window.addEventListener('popstate', syncPath)
    return () => window.removeEventListener('popstate', syncPath)
  }, [])

  const navigate = (nextPath: AppPath | string, replace = false) => {
    const url = new URL(nextPath, window.location.origin)
    const nextAppPath = parseAppPath(url.pathname)
    const nextUrl = `${nextAppPath}${url.search}`
    if (`${window.location.pathname}${window.location.search}` !== nextUrl) {
      if (replace) window.history.replaceState({}, '', nextUrl)
      else window.history.pushState({}, '', nextUrl)
    }
    setPath(nextAppPath)
  }

  const route = resolveAppRoute(path, auth.status)
  if (route.kind === 'initializing') {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#F5F1E8] px-6 text-[#172554]" aria-busy="true">
        <p className="flex items-center gap-3 text-sm font-semibold" role="status">
          <span className="h-5 w-5 animate-spin rounded-full border-2 border-[#14B8A6]/30 border-t-[#14B8A6]" aria-hidden="true" />
          Restoring your session…
        </p>
      </main>
    )
  }
  if (route.kind === 'redirect') {
    return (
      <RedirectToRoute
        destination={route.to}
        onRedirect={(destination) => navigate(destination, true)}
      />
    )
  }
  if (route.kind === 'logout-uncertain') {
    return <LogoutRecovery onNavigate={navigate} />
  }
  if (route.kind === 'login') return <LoginPage onNavigate={navigate} />
  if (route.kind === 'register') return <RegistrationPage onNavigate={navigate} />
  if (route.kind === 'onboarding') {
    return <OnboardingPage onNavigate={navigate} />
  }
  if (route.kind === 'profile') {
    return <ProfilePage onNavigate={navigate} />
  }
  if (route.kind === 'authenticated') {
    return <AuthenticatedHome onNavigate={navigate} />
  }
  return (
    <LandingPage
      onNavigate={navigate}
      notice={auth.notice}
      onRetryRestore={() => void auth.retryRestore()}
    />
  )
}

function RedirectToRoute({
  destination,
  onRedirect,
}: {
  destination: AppPath
  onRedirect: (destination: AppPath) => void
}) {
  useEffect(() => onRedirect(destination), [destination, onRedirect])
  return <main className="min-h-screen bg-[#F5F1E8]" aria-busy="true" />
}

export default App

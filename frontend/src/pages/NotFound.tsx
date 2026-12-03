import { Link, useLocation } from 'react-router-dom'
import { Logo } from '../components/Layout'
import UrlAnatomy from '../components/UrlAnatomy'

export default function NotFound() {
  const loc = useLocation()
  const url = `${window.location.origin}${loc.pathname}${loc.search}`
  return (
    <div className="flex min-h-screen flex-col px-5 py-8 sm:px-10">
      <Link to="/" className="w-fit"><Logo /></Link>
      <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center animate-fade-up">
        <p className="font-display text-[7rem] font-extrabold leading-none tracking-tighter text-blue-500" aria-hidden>404</p>
        <h1 className="mt-2 font-display text-4xl font-bold tracking-tight text-ice">This link is harmless, but it goes nowhere.</h1>
        <p className="mt-3 text-fog">We took the address apart and the path does not match any page.</p>
        <div className="card mt-8"><UrlAnatomy url={url} delay={0.3} /></div>
        <div className="mt-8 flex gap-3">
          <Link to="/" className="btn-primary">Go to the home page</Link>
          <Link to="/scanner" className="btn-secondary">Scan a link</Link>
        </div>
      </div>
    </div>
  )
}

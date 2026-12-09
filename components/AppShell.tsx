'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { APP } from '@/app.config';
import { GuidedTour, startTour } from './GuidedTour';
import { Icon } from './Icons';
import { ToastProvider } from './OutboxToast';

const THEME_KEY = 'coreui-theme';

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [dark, setDark] = useState(false);

  useEffect(() => { setDark(document.documentElement.getAttribute('data-coreui-theme') === 'dark'); }, []);
  useEffect(() => { setOpen(false); }, [pathname]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);

  const toggleTheme = () => {
    const next = dark ? 'light' : 'dark';
    document.documentElement.setAttribute('data-coreui-theme', next);
    localStorage.setItem(THEME_KEY, next);
    setDark(!dark);
  };

  const portUrl = process.env.NEXT_PUBLIC_PORT_URL || '#';
  const f = APP.facts;
  return (
    <ToastProvider>
      <a href="#main" className="skip-link">Skip to content</a>
      <div className="nb-shell">
        <aside className={`nb-side${open ? ' open' : ''}`} aria-label="Main navigation">
          <Link href="/" className="nb-brand nb-link" aria-label={`${APP.name} home`}>
            <span className="nb-logo"><Icon name="shelf" size={26} /></span>
            <span className="nb-wordmark">{APP.name}<small>Demand planning</small></span>
          </Link>
          <nav aria-label="Pages">
            <ul className="nb-nav">
              {APP.nav.map((n) => (
                <li key={n.href}>
                  <Link href={n.href} className={`nb-link${pathname === n.href ? ' active' : ''}`} aria-current={pathname === n.href ? 'page' : undefined}
                    data-tour={n.href === '/how-it-works' ? 'nav-how' : n.href === '/reorder' ? 'nav-reorder' : undefined}>
                    <Icon name={n.icon} size={19} />
                    {n.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
          <div className="nb-side-foot">
            <div className="nb-ws">
              <span className="tile">DS</span>
              <div>
                <b>{f.stores} dark stores</b>
                <span className="small" style={{ color: 'var(--nb-muted)' }}>{f.skus} SKUs · {f.lines} lines</span>
                <br /><span className="pill">Demo data</span>
              </div>
            </div>
          </div>
        </aside>
        <div className={`nb-scrim${open ? ' open' : ''}`} onClick={() => setOpen(false)} aria-hidden />

        <div className="nb-main">
          <header className="nb-top">
            <button type="button" className="btn btn-sm nb-menu" onClick={() => setOpen(!open)} aria-label="Toggle navigation" aria-expanded={open}>
              <Icon name={open ? 'close' : 'menu'} size={18} />
            </button>
            <div className="grow d-flex flex-wrap align-items-center gap-2">
              <span className="nb-chip"><span className="dot" aria-hidden />Today · {f.today}</span>
              <span className="nb-chip mono d-none d-md-inline-flex"><Icon name="store" size={14} />{f.stores} stores</span>
              <span className="nb-chip mono d-none d-lg-inline-flex"><Icon name="box" size={14} />{f.skus} SKUs</span>
            </div>
            <a className="btn btn-sm d-none d-md-inline-flex" href={portUrl} {...(portUrl === '#' ? { title: 'Portfolio hub link coming soon' } : { target: '_blank', rel: 'noreferrer' })}>
              Part of Harshit&apos;s Port <Icon name="arrowUpRight" size={14} />
            </a>
            <button type="button" className="btn btn-sm btn-primary" onClick={startTour}><Icon name="play" size={12} />60-second tour</button>
            <button type="button" className="btn btn-sm" onClick={toggleTheme} aria-label="Toggle light or dark mode"><Icon name={dark ? 'sun' : 'moon'} size={15} />{dark ? 'Light' : 'Dark'}</button>
          </header>
          <main id="main" className="nb-content">{children}</main>
          <footer className="nb-foot">
            <span>Built on free tiers: <b>Vercel · Neon · Gemini · GitHub</b></span>
            <span>
              <a href={APP.repoUrl} target="_blank" rel="noreferrer">View source on GitHub ↗</a> · UI by{' '}
              <a href="https://coreui.io" target="_blank" rel="noreferrer">CoreUI</a> (MIT)
            </span>
          </footer>
        </div>
      </div>
      <GuidedTour />
    </ToastProvider>
  );
}
export default AppShell;

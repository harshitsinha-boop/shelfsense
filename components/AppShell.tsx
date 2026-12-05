'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { CButton, CContainer, CFooter, CHeader, CHeaderNav, CHeaderToggler, CSidebar, CSidebarBrand, CSidebarHeader, CSidebarNav } from '@coreui/react';
import CIcon from '@coreui/icons-react';
import * as icons from '@coreui/icons';
import { APP } from '@/app.config';
import { GuidedTour, startTour } from './GuidedTour';
import { ToastProvider } from './OutboxToast';

const THEME_KEY = 'coreui-theme';

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [dark, setDark] = useState(false);

  useEffect(() => {
    setDark(document.documentElement.getAttribute('data-coreui-theme') === 'dark');
    setOpen(window.innerWidth >= 992);
  }, []);
  useEffect(() => { if (window.innerWidth < 992) setOpen(false); }, [pathname]);

  const toggleTheme = () => {
    const next = dark ? 'light' : 'dark';
    document.documentElement.setAttribute('data-coreui-theme', next);
    localStorage.setItem(THEME_KEY, next);
    setDark(!dark);
  };

  const portUrl = process.env.NEXT_PUBLIC_PORT_URL || '#';
  return (
    <ToastProvider>
      <a href="#main" className="skip-link">Skip to content</a>
      <CSidebar className="border-end" colorScheme="dark" position="fixed" visible={open} onVisibleChange={setOpen}>
        <CSidebarHeader className="border-bottom">
          <CSidebarBrand as={Link} href="/" className="fw-bold">{APP.name}</CSidebarBrand>
        </CSidebarHeader>
        <CSidebarNav>
          {APP.nav.map((n) => (
            <li className="nav-item" key={n.href}>
              <Link href={n.href} className={`nav-link${pathname === n.href ? ' active' : ''}`} data-tour={n.href === '/how-it-works' ? 'nav-how' : n.href === '/reorder' ? 'nav-reorder' : undefined}>
                <CIcon customClassName="nav-icon" icon={(icons as any)[n.icon]} />
                {n.label}
              </Link>
            </li>
          ))}
        </CSidebarNav>
        <div className="p-3 small text-white-50 border-top">{APP.tagline}</div>
      </CSidebar>

      <div className="wrapper d-flex flex-column min-vh-100">
        <CHeader position="sticky" className="mb-4 p-0">
          <CContainer fluid className="border-bottom px-4">
            <CHeaderToggler onClick={() => setOpen(!open)} style={{ marginInlineStart: '-14px' }} aria-label="Toggle navigation">
              <CIcon icon={icons.cilMenu} size="lg" />
            </CHeaderToggler>
            <CHeaderNav className="ms-auto gap-2 align-items-center">
              <a className="btn btn-sm btn-outline-primary d-none d-sm-inline-flex" href={portUrl} {...(portUrl === '#' ? { title: 'Portfolio hub link coming soon' } : { target: '_blank', rel: 'noreferrer' })}>Part of Harshit&apos;s Port ↗</a>
              <CButton color="primary" size="sm" onClick={startTour}>▶ 60-second tour</CButton>
              <CButton color="secondary" variant="outline" size="sm" onClick={toggleTheme} aria-label="Toggle light or dark mode">{dark ? '☀ Light' : '🌙 Dark'}</CButton>
            </CHeaderNav>
          </CContainer>
        </CHeader>
        <main id="main" className="body flex-grow-1">
          <CContainer lg className="px-4 pb-4">{children}</CContainer>
        </main>
        <CFooter className="px-4 d-flex flex-wrap justify-content-between gap-2">
          <span>Built on free tiers: <b>Vercel · Neon · Gemini · GitHub</b></span>
          <span>
            <a href={APP.repoUrl} target="_blank" rel="noreferrer">View source on GitHub ↗</a> · UI by{' '}
            <a href="https://coreui.io" target="_blank" rel="noreferrer">CoreUI</a> (MIT)
          </span>
        </CFooter>
      </div>
      <GuidedTour />
    </ToastProvider>
  );
}
export default AppShell;

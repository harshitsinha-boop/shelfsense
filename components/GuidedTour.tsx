'use client';
import { useCallback, useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { driver } from 'driver.js';
import 'driver.js/dist/driver.css';
import { APP } from '@/app.config';

export const START_TOUR_EVENT = 'start-tour';

/** Lightweight tour (driver.js, MIT). Start with startTour() or by visiting /?tour=1. */
export function GuidedTour() {
  const pathname = usePathname();
  const router = useRouter();

  const run = useCallback(() => {
    const steps = APP.tour
      .filter((s) => document.querySelector(s.selector))
      .map((s) => ({ element: s.selector, popover: { title: s.title, description: s.text } }));
    if (!steps.length) return;
    driver({ showProgress: true, allowClose: true, steps, nextBtnText: 'Next →', prevBtnText: '← Back', doneBtnText: 'Done' }).drive();
  }, []);

  useEffect(() => {
    const h = () => (window.location.pathname === '/' ? run() : router.push('/?tour=1'));
    window.addEventListener(START_TOUR_EVENT, h);
    return () => window.removeEventListener(START_TOUR_EVENT, h);
  }, [run, router]);

  useEffect(() => {
    if (pathname === '/' && new URLSearchParams(window.location.search).get('tour') === '1') {
      const t = setTimeout(() => { run(); router.replace('/'); }, 600);
      return () => clearTimeout(t);
    }
  }, [pathname, run, router]);

  return null;
}
export const startTour = () => window.dispatchEvent(new Event(START_TOUR_EVENT));
export default GuidedTour;

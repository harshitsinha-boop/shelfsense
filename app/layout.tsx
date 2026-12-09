import type { Metadata } from 'next';
import { Archivo_Black, Space_Grotesk, Space_Mono } from 'next/font/google';
import '@coreui/coreui/dist/css/coreui.min.css';
import './globals.css';
import { APP } from '@/app.config';
import { AppShell } from '@/components/AppShell';

const display = Archivo_Black({ weight: '400', subsets: ['latin'], variable: '--font-display', display: 'swap' });
const body = Space_Grotesk({ subsets: ['latin'], variable: '--font-body', display: 'swap' });
const mono = Space_Mono({ weight: ['400', '700'], subsets: ['latin'], variable: '--font-mono', display: 'swap' });

export const metadata: Metadata = {
  title: { default: `${APP.name} – ${APP.tagline}`, template: `%s · ${APP.name}` },
  description: APP.tagline,
};

/** Paper (light) is the house style; dark is opt-in via the toggle, never picked up from the OS. */
const themeScript = `try{var t=localStorage.getItem('coreui-theme')||'light';document.documentElement.setAttribute('data-coreui-theme',t)}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-coreui-theme="light" suppressHydrationWarning className={`${display.variable} ${body.variable} ${mono.variable}`}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}

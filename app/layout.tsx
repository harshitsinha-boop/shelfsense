import type { Metadata } from 'next';
import '@coreui/coreui/dist/css/coreui.min.css';
import './globals.css';
import { APP } from '@/app.config';
import { AppShell } from '@/components/AppShell';

export const metadata: Metadata = {
  title: { default: `${APP.name} – ${APP.tagline}`, template: `%s · ${APP.name}` },
  description: APP.tagline,
};

const themeScript = `try{var t=localStorage.getItem('coreui-theme')||(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light');document.documentElement.setAttribute('data-coreui-theme',t)}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}

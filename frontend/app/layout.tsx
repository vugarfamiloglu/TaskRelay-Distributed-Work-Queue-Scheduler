import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'TaskRelay',
  description: 'Distributed work queue and scheduler.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <body>{children}</body>
    </html>
  );
}

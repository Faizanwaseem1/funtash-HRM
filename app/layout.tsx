import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'HRM — People Operations',
  description: 'Corporate human resource, attendance and payroll management.',
  openGraph: {
    title: 'HRM — People Operations',
    description: 'Corporate human resource, attendance and payroll management.',
    images: [{ url: '/og.png', width: 1536, height: 1024, alt: 'HRM — People operations, made clear.' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'HRM — People Operations',
    description: 'Corporate human resource, attendance and payroll management.',
    images: ['/og.png'],
  },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}

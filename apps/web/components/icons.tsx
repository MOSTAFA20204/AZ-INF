/** Small stroke icons (16px) used beside labels; decorative, so hidden from screen readers. */
const P: Record<string, string> = {
  overview: 'M3 13h4V3H3zm6 0h4V7H9z',
  clients: 'M8 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm-5 6c0-2.8 2.2-4 5-4s5 1.2 5 4',
  projects: 'M2 4h5l1 2h6v7H2z',
  infra: 'M2 3h12v4H2zm0 6h12v4H2zm3-4h.01M5 11h.01',
  costs: 'M8 1v14M11.5 4H6.2a2 2 0 0 0 0 4h3.6a2 2 0 0 1 0 4H4',
  allocation: 'M3 8h4m0 0 3-4h3M7 8l3 4h3',
  profit: 'M2 12l4-4 3 3 5-6M10 5h4v4',
  alerts: 'M8 2a4 4 0 0 0-4 4v3l-1.5 2.5h11L12 9V6a4 4 0 0 0-4-4zM6.5 13.5a1.5 1.5 0 0 0 3 0',
  providers: 'M4.5 12a3 3 0 0 1-.3-6A4 4 0 0 1 12 6.5a2.8 2.8 0 0 1 .2 5.5z',
  settings: 'M8 10a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.4 3.4l1.4 1.4M11.2 11.2l1.4 1.4M3.4 12.6l1.4-1.4M11.2 4.8l1.4-1.4',
  plus: 'M8 3v10M3 8h10',
  check: 'M3.5 8.5l3 3 6-7',
  clock: 'M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12zM8 5v3l2 1.5',
  x: 'M4 4l8 8M12 4l-8 8',
  dot: 'M8 10a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
  warn: 'M8 2l6.5 11.5h-13zM8 6.5v3M8 11.5h.01',
  server: 'M3 2.5h10v5H3zm0 6h10v5H3zM5.5 5h.01M5.5 11h.01',
  layers: 'M8 2l6 3-6 3-6-3zm-6 6l6 3 6-3m-12 3l6 3 6-3',
  user: 'M8 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm-5 6c0-2.8 2.2-4 5-4s5 1.2 5 4',
};

export function Icon({ name, size = 16 }: { name: keyof typeof P | string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={P[name] ?? P.dot} />
    </svg>
  );
}

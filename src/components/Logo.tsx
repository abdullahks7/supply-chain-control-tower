export function Logo({ size = 30 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-label="Keelson" className="shrink-0">
      <defs>
        <linearGradient id="lg-k" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="rgb(var(--accent))" />
          <stop offset="1" stopColor="rgb(var(--violet))" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="8" fill="rgb(var(--panel2))" stroke="rgb(var(--line))" />
      <path d="M8 22 L16 8 L24 22" fill="none" stroke="url(#lg-k)" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M11.5 22 H20.5" stroke="rgb(var(--faint))" strokeWidth="1.6" strokeLinecap="round" />
      <circle cx="16" cy="17.5" r="2.4" fill="rgb(var(--accent))" />
    </svg>
  );
}

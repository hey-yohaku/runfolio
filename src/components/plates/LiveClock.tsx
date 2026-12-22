import { useEffect, useState } from 'react';

function formatNowClock(d: Date): string {
  const h = String(d.getHours()).padStart(2, '0');
  const m = String(d.getMinutes()).padStart(2, '0');
  const s = String(d.getSeconds()).padStart(2, '0');
  return `${h}:${m}:${s}`;
}

/** Isolated 1Hz clock so ticking never re-renders the 8-plate stage or Leaflet map */
export function LiveClock() {
  const [nowClock, setNowClock] = useState(() => formatNowClock(new Date()));

  useEffect(() => {
    const id = window.setInterval(() => {
      setNowClock(formatNowClock(new Date()));
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  return (
    <span
      className="font-din text-[11px] font-semibold tracking-[0.02em]"
      style={{ color: 'var(--poster-ink)' }}
    >
      {nowClock}
    </span>
  );
}

import { memo, useEffect, useState } from 'react';

function formatNowClock(d: Date): string {
  const h = String(d.getHours()).padStart(2, '0');
  const m = String(d.getMinutes()).padStart(2, '0');
  const s = String(d.getSeconds()).padStart(2, '0');
  return `${h}:${m}:${s}`;
}

/**
 * Isolated 1Hz clock synced to second boundaries and paused while hidden.
 * Uses layout/style containment + fixed min-width so ticking never dirties sibling flex layout.
 */
export const LiveClock = memo(function LiveClock() {
  const [nowClock, setNowClock] = useState(() => formatNowClock(new Date()));

  useEffect(() => {
    let timerId: number | null = null;

    const clearTimer = () => {
      if (timerId !== null) {
        window.clearTimeout(timerId);
        timerId = null;
      }
    };

    const scheduleNext = () => {
      clearTimer();
      if (document.hidden) return;
      const now = new Date();
      setNowClock(formatNowClock(now));
      const delay = 1000 - (now.getTime() % 1000);
      timerId = window.setTimeout(scheduleNext, delay);
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        clearTimer();
      } else {
        scheduleNext();
      }
    };

    scheduleNext();
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      clearTimer();
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);

  return (
    <time
      dateTime={nowClock}
      className="inline-block min-w-[48px] font-din text-[11px] font-semibold leading-none tracking-[0.02em] select-none"
      style={{ color: 'var(--poster-ink)', contain: 'layout style' }}
    >
      {nowClock}
    </time>
  );
});

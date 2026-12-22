import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Github, Link2, Mail, User } from 'lucide-react';

type IdentityKey = 'name' | 'website' | 'email' | 'github';

interface IdentityItem {
  key: IdentityKey;
  label: string;
  ariaLabel: string;
  href?: string;
  copyText?: string;
}

const IDENTITY_NAME = 'gavin';
const IDENTITY_DOMAIN = 'run.atgavin.com';
const IDENTITY_EMAIL = `${IDENTITY_NAME}@${IDENTITY_DOMAIN}`;

const ITEMS: IdentityItem[] = [
  {
    key: 'name',
    label: 'Name',
    ariaLabel: 'Gavin · 点击复制名字',
    copyText: 'Gavin',
  },
  {
    key: 'website',
    label: 'Website',
    ariaLabel: '访问主页 run.atgavin.com',
    href: 'https://run.atgavin.com',
  },
  {
    key: 'email',
    label: 'Email',
    ariaLabel: `复制邮箱 ${IDENTITY_EMAIL}`,
    copyText: IDENTITY_EMAIL,
  },
  {
    key: 'github',
    label: 'GitHub',
    ariaLabel: '访问 GitHub 开源仓库',
    href: 'https://github.com/hey-yohaku/runfolio',
  },
];

interface BracketMetrics {
  left: number;
  right: number;
  rightInset: number;
  centerX: number;
}

async function copyToClipboard(text: string): Promise<boolean> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to execCommand fallback
    }
  }
  try {
    const el = document.createElement('textarea');
    el.value = text;
    el.setAttribute('readonly', '');
    el.style.position = 'fixed';
    el.style.opacity = '0';
    document.body.appendChild(el);
    el.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(el);
    return ok;
  } catch {
    return false;
  }
}

/**
 * Interactive identity micro-card: hovering/focusing each icon highlights the matching
 * slice of `gavin@run.atgavin.com` in Periwinkle Iris and glides a GPU-composited dashed
 * architectural bracket (`transform` + `clip-path`, zero layout reflow) beneath it.
 */
export const IdentityHighlightCard = memo(function IdentityHighlightCard() {
  const [activeKey, setActiveKey] = useState<IdentityKey | null>(null);
  const [copiedKey, setCopiedKey] = useState<IdentityKey | null>(null);
  const [bracket, setBracket] = useState<BracketMetrics>({
    left: 0,
    right: 0,
    rightInset: 0,
    centerX: 0,
  });

  const cardRef = useRef<HTMLDivElement | null>(null);
  const textWrapRef = useRef<HTMLDivElement | null>(null);
  const nameRef = useRef<HTMLSpanElement | null>(null);
  const atRef = useRef<HTMLSpanElement | null>(null);
  const domainRef = useRef<HTMLSpanElement | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const lastPointerTypeRef = useRef<string>('mouse');
  const mountedRef = useRef(true);

  const measureBracket = useCallback((key: IdentityKey | null) => {
    if (!key) return;
    const wrap = textWrapRef.current;
    const nameEl = nameRef.current;
    const atEl = atRef.current;
    const domainEl = domainRef.current;
    if (!wrap || !nameEl || !atEl || !domainEl) return;

    const totalW = wrap.offsetWidth;
    let left = 0;
    let right = totalW;

    if (key === 'name') {
      left = nameEl.offsetLeft;
      right = nameEl.offsetLeft + nameEl.offsetWidth;
    } else if (key === 'website') {
      left = domainEl.offsetLeft;
      right = domainEl.offsetLeft + domainEl.offsetWidth;
    } else if (key === 'email') {
      left = 0;
      right = totalW;
    } else if (key === 'github') {
      left = atEl.offsetLeft;
      right = domainEl.offsetLeft + domainEl.offsetWidth;
    }

    setBracket({
      left,
      right,
      rightInset: Math.max(0, totalW - right),
      centerX: (left + right) / 2,
    });
  }, []);

  useLayoutEffect(() => {
    measureBracket(activeKey);
  }, [activeKey, measureBracket]);

  // Re-measure if viewport resizes or webfont finishes loading while an item is active
  useEffect(() => {
    if (!activeKey) return;
    let cancelled = false;
    const onResize = () => measureBracket(activeKey);
    window.addEventListener('resize', onResize, { passive: true });
    document.fonts?.ready
      ?.then(() => {
        if (!cancelled) measureBracket(activeKey);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      window.removeEventListener('resize', onResize);
    };
  }, [activeKey, measureBracket]);

  const clearActive = useCallback(() => {
    setActiveKey(null);
    setCopiedKey(null);
    if (copyTimerRef.current) {
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
  }, []);

  // Allow mobile touch users to dismiss active state naturally by tapping outside the card
  useEffect(() => {
    if (!activeKey) return;
    const onPointerDown = (e: PointerEvent) => {
      if (cardRef.current && !cardRef.current.contains(e.target as Node)) {
        clearActive();
      }
    };
    document.addEventListener('pointerdown', onPointerDown, { passive: true });
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [activeKey, clearActive]);

  // Clean up clipboard feedback timer & track mount state on unmount
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const handleSelect = useCallback((key: IdentityKey) => {
    setActiveKey((prev) => (prev === key ? prev : key));
  }, []);

  const handleAction = useCallback(
    async (item: IdentityItem) => {
      // On touchscreens (no hover), first tap previews the purple highlight + bracket; second tap triggers copy
      if (lastPointerTypeRef.current === 'touch' && activeKey !== item.key) {
        handleSelect(item.key);
        return;
      }
      handleSelect(item.key);
      if (item.copyText) {
        const ok = await copyToClipboard(item.copyText);
        if (!ok || !mountedRef.current) return;
        setCopiedKey(item.key);
        if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = window.setTimeout(() => {
          if (mountedRef.current) setCopiedKey(null);
          copyTimerRef.current = null;
        }, 1500);
      }
    },
    [activeKey, handleSelect]
  );

  const isHighlighted = (segment: 'name' | 'at' | 'domain'): boolean => {
    if (!activeKey) return false;
    if (activeKey === 'name') return segment === 'name';
    if (activeKey === 'website') return segment === 'domain';
    if (activeKey === 'email') return true;
    if (activeKey === 'github') return segment === 'at' || segment === 'domain';
    return false;
  };

  const segmentColor = (segment: 'name' | 'at' | 'domain'): string => {
    if (!activeKey) return 'var(--ink)';
    return isHighlighted(segment) ? 'var(--iris)' : 'var(--line-strong)';
  };

  const activeItem = ITEMS.find((i) => i.key === activeKey);
  const captionText =
    activeKey && copiedKey === activeKey ? 'Copied!' : activeItem?.label ?? '';

  const renderIcon = (key: IdentityKey) => {
    const cls = 'w-3.5 h-3.5';
    switch (key) {
      case 'name':
        return <User className={cls} strokeWidth={1.85} />;
      case 'website':
        return <Link2 className={cls} strokeWidth={1.85} />;
      case 'email':
        return <Mail className={cls} strokeWidth={1.85} />;
      case 'github':
        return <Github className={cls} strokeWidth={1.85} />;
    }
  };

  return (
    <div
      ref={cardRef}
      className="w-full h-full px-3 max-[639px]:py-4 sm:max-[1099px]:py-3.5 min-[1100px]:pt-3 min-[1100px]:pb-2 flex flex-col items-center justify-between"
      onMouseLeave={clearActive}
    >
      {/* Unified Identity String + GPU-Composited Dashed Architectural Bracket & Caption */}
      <div className="flex flex-col items-center justify-center w-full">
        <div
          ref={textWrapRef}
          className="relative inline-flex items-baseline font-din font-bold text-[17px] max-[1099px]:text-[20px] leading-none tracking-[-0.025em] select-text whitespace-nowrap"
        >
          <span
            ref={nameRef}
            className="transition-colors duration-150 ease-[var(--ease-out)]"
            style={{ color: segmentColor('name') }}
          >
            {IDENTITY_NAME}
          </span>
          <span
            ref={atRef}
            className="transition-colors duration-150 ease-[var(--ease-out)]"
            style={{ color: segmentColor('at') }}
          >
            @
          </span>
          <span
            ref={domainRef}
            className="transition-colors duration-150 ease-[var(--ease-out)]"
            style={{ color: segmentColor('domain') }}
          >
            {IDENTITY_DOMAIN}
          </span>

          {/* GPU-only bracket layer: transform ticks + clip-path dashed rule + transform caption */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-[calc(100%+3px)] inset-x-0 h-[18px] transition-opacity duration-150 ease-[var(--ease-out)]"
            style={{ opacity: activeKey ? 1 : 0 }}
          >
            {/* Left vertical corner tick */}
            <span
              className="absolute top-0 left-0 w-[1px] h-[5px] transition-transform duration-200 ease-[var(--ease-out)]"
              style={{
                backgroundColor: 'var(--line-strong)',
                transform: `translate3d(${bracket.left}px, 0, 0)`,
              }}
            />
            {/* Right vertical corner tick */}
            <span
              className="absolute top-0 left-0 w-[1px] h-[5px] transition-transform duration-200 ease-[var(--ease-out)]"
              style={{
                backgroundColor: 'var(--line-strong)',
                transform: `translate3d(${Math.max(bracket.left, bracket.right - 1)}px, 0, 0)`,
              }}
            />
            {/* Full-width crisp dashed rule masked via GPU clip-path (zero layout reflow, zero dash stretch) */}
            <span
              className="absolute top-[4.5px] inset-x-0 h-0 border-b border-dashed transition-[clip-path] duration-200 ease-[var(--ease-out)]"
              style={{
                borderColor: 'var(--line-strong)',
                clipPath: `inset(0 ${bracket.rightInset}px 0 ${bracket.left}px)`,
              }}
            />
            {/* Caption smoothly centered beneath active slice */}
            <span
              className="absolute top-[7px] left-0 font-din text-[11px] font-medium leading-none whitespace-nowrap transition-[transform,color] duration-200 ease-[var(--ease-out)]"
              style={{
                color: copiedKey === activeKey ? 'var(--iris)' : 'var(--ink-secondary)',
                transform: `translate3d(${bracket.centerX}px, 0, 0) translateX(-50%)`,
              }}
            >
              {captionText}
            </span>
          </div>
        </div>
        {/* Reserved height for bracket + caption so layout never shifts */}
        <div className="h-[18px] shrink-0" aria-hidden="true" />
      </div>

      {/* 4 Minimal Interactive Icons */}
      <div
        className="flex items-center justify-center gap-2.5 max-[1099px]:gap-3.5"
        role="group"
        aria-label="个人名片与社交链接"
        onMouseMove={() => {
          if (lastPointerTypeRef.current === 'touch') lastPointerTypeRef.current = 'mouse';
        }}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) {
            clearActive();
          }
        }}
      >
        {ITEMS.map((item) => {
          const isCurrent = activeKey === item.key;
          const isDimmed = activeKey !== null && !isCurrent;
          const sharedProps = {
            'aria-label': item.ariaLabel,
            onPointerDown: (e: ReactPointerEvent) => {
              lastPointerTypeRef.current = e.pointerType;
            },
            onKeyDown: () => {
              lastPointerTypeRef.current = 'keyboard';
            },
            onMouseEnter: () => {
              if (lastPointerTypeRef.current !== 'touch') handleSelect(item.key);
            },
            onFocus: () => {
              if (lastPointerTypeRef.current !== 'touch') handleSelect(item.key);
            },
            className:
              'w-6 h-6 max-[1099px]:w-8 max-[1099px]:h-8 rounded-[4px] inline-flex items-center justify-center cursor-pointer transition-[transform,color,opacity,background-color] duration-150 ease-[var(--ease-out)] active:scale-[0.95] hover:bg-[var(--surface-subtle)]',
            style: {
              color: isCurrent ? 'var(--ink)' : 'var(--ink-muted)',
              opacity: isDimmed ? 0.45 : 1,
            },
          };
          if (item.href) {
            return (
              <a
                key={item.key}
                href={item.href}
                target="_blank"
                rel="noopener noreferrer"
                {...sharedProps}
                onClick={(e) => {
                  if (lastPointerTypeRef.current === 'touch' && activeKey !== item.key) {
                    e.preventDefault();
                    handleSelect(item.key);
                    return;
                  }
                  handleSelect(item.key);
                }}
              >
                {renderIcon(item.key)}
              </a>
            );
          }
          return (
            <button
              key={item.key}
              type="button"
              {...sharedProps}
              onClick={() => void handleAction(item)}
            >
              {renderIcon(item.key)}
            </button>
          );
        })}
      </div>
      <span className="sr-only" role="status" aria-live="polite">
        {activeKey && copiedKey === activeKey ? `${activeItem?.label ?? ''} 已复制` : ''}
      </span>
    </div>
  );
});

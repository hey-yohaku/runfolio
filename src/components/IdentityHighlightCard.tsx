import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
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
const IDENTITY_DOMAIN = 'atgavin.cv';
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
    ariaLabel: '访问主页 atgavin.cv',
    href: 'https://atgavin.cv',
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

interface BracketRect {
  left: number;
  width: number;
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
 * Interactive identity micro-card inspired by substring-highlight contact cards:
 * hovering/focusing each icon highlights the matching slice of `gavin@atgavin.cv`
 * in Periwinkle Iris and glides a crisp dashed architectural bracket + caption beneath it.
 */
export function IdentityHighlightCard() {
  const [activeKey, setActiveKey] = useState<IdentityKey | null>(null);
  const [copiedKey, setCopiedKey] = useState<IdentityKey | null>(null);
  const [bracket, setBracket] = useState<BracketRect>({ left: 0, width: 0 });

  const cardRef = useRef<HTMLDivElement | null>(null);
  const textWrapRef = useRef<HTMLDivElement | null>(null);
  const nameRef = useRef<HTMLSpanElement | null>(null);
  const atRef = useRef<HTMLSpanElement | null>(null);
  const domainRef = useRef<HTMLSpanElement | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  const measureBracket = useCallback((key: IdentityKey | null) => {
    if (!key) return;
    const wrap = textWrapRef.current;
    const nameEl = nameRef.current;
    const atEl = atRef.current;
    const domainEl = domainRef.current;
    if (!wrap || !nameEl || !atEl || !domainEl) return;

    if (key === 'name') {
      setBracket({ left: nameEl.offsetLeft, width: nameEl.offsetWidth });
    } else if (key === 'website') {
      setBracket({ left: domainEl.offsetLeft, width: domainEl.offsetWidth });
    } else if (key === 'email') {
      setBracket({ left: 0, width: wrap.offsetWidth });
    } else if (key === 'github') {
      setBracket({
        left: atEl.offsetLeft,
        width: domainEl.offsetLeft + domainEl.offsetWidth - atEl.offsetLeft,
      });
    }
  }, []);

  useLayoutEffect(() => {
    measureBracket(activeKey);
  }, [activeKey, measureBracket]);

  // Re-measure if viewport resizes or webfont finishes loading while an item is active
  useEffect(() => {
    if (!activeKey) return;
    const onResize = () => measureBracket(activeKey);
    window.addEventListener('resize', onResize, { passive: true });
    document.fonts?.ready?.then(() => measureBracket(activeKey)).catch(() => {});
    return () => window.removeEventListener('resize', onResize);
  }, [activeKey, measureBracket]);

  // Allow mobile touch users to dismiss active state naturally by tapping outside the card
  useEffect(() => {
    if (!activeKey) return;
    const onPointerDown = (e: PointerEvent) => {
      if (cardRef.current && !cardRef.current.contains(e.target as Node)) {
        setActiveKey(null);
      }
    };
    document.addEventListener('pointerdown', onPointerDown, { passive: true });
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [activeKey]);

  // Clean up clipboard feedback timer on unmount
  useEffect(() => {
    return () => {
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const handleSelect = useCallback(
    (key: IdentityKey) => {
      setActiveKey(key);
      measureBracket(key);
    },
    [measureBracket]
  );

  const handleAction = useCallback(
    async (item: IdentityItem) => {
      handleSelect(item.key);
      if (item.href) {
        window.open(item.href, '_blank', 'noopener,noreferrer');
        return;
      }
      if (item.copyText) {
        const ok = await copyToClipboard(item.copyText);
        if (!ok) return;
        setCopiedKey(item.key);
        if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = window.setTimeout(() => {
          setCopiedKey(null);
        }, 1500);
      }
    },
    [handleSelect]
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
  const safeWidth = Math.max(bracket.width, 16);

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
      className="w-full h-full px-3.5 pt-3 pb-2 max-[1099px]:py-3.5 flex flex-col items-center justify-between"
      onMouseLeave={() => setActiveKey(null)}
    >
      {/* Unified Identity String + Gliding Retina Dashed Bracket & Caption */}
      <div className="flex flex-col items-center justify-center w-full">
        <div
          ref={textWrapRef}
          className="relative inline-flex items-baseline font-din font-bold text-[19px] max-[1099px]:text-[21px] leading-none tracking-[-0.025em] select-text"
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

          {/* Dynamic Retina SVG Architectural Bracket anchored directly under active slice */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-[calc(100%+3px)] left-0 flex flex-col items-center transition-[transform,width,opacity] duration-200 ease-[var(--ease-out)]"
            style={{
              transform: `translate3d(${bracket.left}px, 0, 0)`,
              width: `${safeWidth}px`,
              opacity: activeKey ? 1 : 0,
            }}
          >
            <svg
              width={safeWidth}
              height={6}
              viewBox={`0 0 ${safeWidth} 6`}
              className="block w-full h-[6px] overflow-visible"
            >
              <line x1="0.5" y1="0" x2="0.5" y2="5.5" stroke="var(--line-strong)" strokeWidth="1" />
              <line
                x1={safeWidth - 0.5}
                y1="0"
                x2={safeWidth - 0.5}
                y2="5.5"
                stroke="var(--line-strong)"
                strokeWidth="1"
              />
              <line
                x1="1"
                y1="5.5"
                x2={safeWidth - 1}
                y2="5.5"
                stroke="var(--line-strong)"
                strokeWidth="1"
                strokeDasharray="3 2.5"
              />
            </svg>
            <span
              className="mt-0.5 font-din text-[11px] font-medium leading-none whitespace-nowrap"
              style={{ color: copiedKey === activeKey ? 'var(--iris)' : 'var(--ink-secondary)' }}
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
      >
        {ITEMS.map((item) => {
          const isCurrent = activeKey === item.key;
          const isDimmed = activeKey !== null && !isCurrent;
          return (
            <button
              key={item.key}
              type="button"
              aria-label={item.ariaLabel}
              onMouseEnter={() => handleSelect(item.key)}
              onFocus={() => handleSelect(item.key)}
              onBlur={() => setActiveKey(null)}
              onClick={() => handleAction(item)}
              className="w-6 h-6 max-[1099px]:w-8 max-[1099px]:h-8 rounded-[4px] inline-flex items-center justify-center cursor-pointer transition-[transform,color,opacity,background-color] duration-150 ease-[var(--ease-out)] active:scale-[0.95] hover:bg-[var(--surface-subtle)]"
              style={{
                color: isCurrent ? 'var(--ink)' : 'var(--ink-muted)',
                opacity: isDimmed ? 0.45 : 1,
              }}
            >
              {renderIcon(item.key)}
            </button>
          );
        })}
      </div>
    </div>
  );
}

'use client';

import { useEffect, useRef, useState } from 'react';
import { reducedMotionNow } from '@/app/shell/motion';

/** Less than this out of sight is the list's own lower edge. */
const EDGE_PX = 28;

/** Under the scroller right before it, when that is too long to be seen whole: a strip that says so while there is more below, and leads there. */
export default function MoreBelow() {
  const mark = useRef<HTMLSpanElement>(null);
  const [scrolls, setScrolls] = useState(false);
  const [more, setMore] = useState(false);
  useEffect(() => {
    const box = mark.current?.previousElementSibling;
    if (!box) return;
    const look = () => {
      const beyond = box.scrollHeight - box.clientHeight;
      setScrolls(beyond > EDGE_PX);
      setMore(beyond - box.scrollTop > EDGE_PX);
    };
    const sizes = new ResizeObserver(look);
    const watch = () => {
      sizes.disconnect();
      for (const el of [box, ...box.children]) sizes.observe(el);
    };
    const parts = new MutationObserver(watch);
    watch();
    parts.observe(box, { childList: true });
    box.addEventListener('scroll', look, { passive: true });
    return () => {
      sizes.disconnect();
      parts.disconnect();
      box.removeEventListener('scroll', look);
    };
  }, []);
  return (
    // The arrow keys reach what is below by themselves.
    <span
      ref={mark}
      aria-hidden
      className="menu-more"
      data-scrolls={scrolls || undefined}
      data-on={more || undefined}
      onClick={() => mark.current?.previousElementSibling?.scrollBy({ top: 240, behavior: reducedMotionNow() ? 'auto' : 'smooth' })}
    >
      More below
    </span>
  );
}

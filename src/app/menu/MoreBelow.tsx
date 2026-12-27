'use client';

import { useEffect, useRef, useState } from 'react';

/** Over the lower edge of the scroller right before it, as long as something of it is out of sight below: that there is more, and the way there. */
export default function MoreBelow() {
  const mark = useRef<HTMLSpanElement>(null);
  const [more, setMore] = useState(false);
  useEffect(() => {
    const box = mark.current?.previousElementSibling;
    if (!box) return;
    const look = () => setMore(box.scrollHeight - box.clientHeight - box.scrollTop > 28);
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
    <span ref={mark} aria-hidden className="menu-more" data-on={more || undefined}>
      {/* The arrow keys reach what is below by themselves. */}
      <span onClick={() => mark.current?.previousElementSibling?.scrollBy({ top: 240, behavior: 'smooth' })}>More below</span>
    </span>
  );
}

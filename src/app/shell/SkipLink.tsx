/** First Tab stop on hub-shell pages: jumps past the nav to `<main id="content">`. */
export default function SkipLink() {
  return (
    <a
      href="#content"
      className="sr-only z-50 rounded-sm bg-[var(--cta)] px-4 py-3 font-semibold text-[var(--on-cta)] focus:not-sr-only focus:fixed focus:left-3 focus:top-2"
    >
      Skip to content
    </a>
  );
}

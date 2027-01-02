// The loading-screen version of the BuilderDocs mark (see public/builderdocs-mark-transparent.svg):
// the buildings rise into place, then the document behind them appears and its lines draw themselves in —
// "we build it, then we document it," looping. Pure CSS (keyframes in index.css), so it
// degrades to the plain fully-built mark if animations aren't supported, and respects
// prefers-reduced-motion (see the dedicated override in index.css) by showing the same
// fully-built, static mark instead of animating.
//
// Every transform-origin below is an absolute point in this SVG's own 120x120 coordinate
// space (the buildings' horizontal center and the document's left edge, both on the y=108.5 ground line), not transform-box:fill-box — fill-box's bounding-box computation
// on a <g> with multiple children is an inconsistently-supported corner of the CSS
// Transforms spec across browsers, and a plain absolute coordinate has no such dependency.
//
// This is ONLY used here, on the loading screen — the logo everywhere else in the app
// (header, sidebar, favicon) is untouched and still renders from the plain SVG file.
export default function AnimatedBrandMark({ className = 'h-14 w-14' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 120 120"
      className={className}
      // Decorative here: the visible "BuilderDocs" text and loading message right next
      // to this mark already say the same thing, so an aria-label would have a screen
      // reader announce "BuilderDocs" twice for the same loading state.
      aria-hidden="true"
    >
      <rect width="120" height="120" rx="26" fill="#FAF8F4" />

      {/* Fades the whole built scene in, holds it, fades it out — the seam the loop resets
          on. Reduced-motion/no-animation fallback: opacity 1 (see base style + override). */}
      <g className="bd-mark-cycle" style={{ opacity: 1 }}>
        {/* The document is drawn first so it stays behind the buildings, but it appears (scale + fade in)
            only once they are up. Then its two lines draw themselves in, left edge to right.
            pathLength=100 lets the keyframes use one dash length for every line. */}
        <g className="bd-mark-doc" style={{ transformOrigin: '45px 108.5px', opacity: 1, transform: 'scale(1)' }}>
          <path d="M45 34V23a8 8 0 0 1 8-8H85L107 37V97a8 8 0 0 1-8 8H80" fill="none" stroke="#1E2A32" strokeWidth={7.5} strokeLinejoin="round" strokeLinecap="round" />
          <path d="M84 15V31a7 7 0 0 0 7 7H107Z" fill="#C9A15B" />
          <path
            d="M81 57H95"
            pathLength={100}
            fill="none" stroke="#1E2A32" strokeWidth={7} strokeLinecap="round"
            className="bd-mark-line bd-mark-draw-1"
            style={{ strokeDasharray: 100, strokeDashoffset: 0 }}
          />
          <path
            d="M81 74H95"
            pathLength={100}
            fill="none" stroke="#1E2A32" strokeWidth={7} strokeLinecap="round"
            className="bd-mark-line bd-mark-draw-2"
            style={{ strokeDasharray: 100, strokeDashoffset: 0 }}
          />
        </g>

        {/* The buildings rise from the ground line (y=108.5) first. */}
        <g
          className="bd-mark-building bd-mark-rise-2"
          style={{ transformOrigin: '42px 108.5px', transform: 'scaleY(1)' }}
        >
          <path d="M35 55L54 43V108.5H35Z" fill="#1E2A32" />
          <path d="M54 43L72 53V108.5H54Z" fill="#B08A4E" />
          <path d="M12 79L30 69V108.5H12Z" fill="#8C6B38" />
        </g>
      </g>
    </svg>
  );
}

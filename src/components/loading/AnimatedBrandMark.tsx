// The loading-screen version of the BuilderDocs mark (see public/builderdocs-mark-transparent.svg):
// the building rises into place, then the document beside it appears and its lines draw themselves in —
// "we build it, then we document it," looping. Pure CSS (keyframes in index.css), so it
// degrades to the plain fully-built mark if animations aren't supported, and respects
// prefers-reduced-motion (see the dedicated override in index.css) by showing the same
// fully-built, static mark instead of animating.
//
// Every transform-origin below is an absolute point in this SVG's own 512x512 coordinate
// space (the building's horizontal center and the document's left edge, both on the y=420 ground line), not transform-box:fill-box — fill-box's bounding-box computation
// on a <g> with multiple children is an inconsistently-supported corner of the CSS
// Transforms spec across browsers, and a plain absolute coordinate has no such dependency.
//
// This is ONLY used here, on the loading screen — the logo everywhere else in the app
// (header, sidebar, favicon) is untouched and still renders from the plain SVG file.
export default function AnimatedBrandMark({ className = 'h-14 w-14' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 512 512"
      className={className}
      // Decorative here: the visible "BuilderDocs" text and loading message right next
      // to this mark already say the same thing, so an aria-label would have a screen
      // reader announce "BuilderDocs" twice for the same loading state.
      aria-hidden="true"
    >
      <rect width="512" height="512" rx="112" fill="#FAF8F4" />

      {/* Fades the whole built scene in, holds it, fades it out — the seam the loop resets
          on. Reduced-motion/no-animation fallback: opacity 1 (see base style + override). */}
      <g className="bd-mark-cycle" style={{ opacity: 1 }}>
        {/* The building rises from the ground line (y=420) first. transform-origin uses an
            absolute point in the SVG's own coordinate space (the building's horizontal
            center, on the ground line) rather than transform-box:fill-box. */}
        <g
          className="bd-mark-building bd-mark-rise-2"
          style={{ transformOrigin: '162px 420px', transform: 'scaleY(1)' }}
        >
          <path d="M73.6 187.6L251.4 91.8L251.4 420.2L73.6 420.2Z" fill="#1E2A32" />
          <path d="M98.7 230.9H148.8V290.2H98.7ZM176.2 230.9H226.4V290.2H176.2ZM98.7 322.1H148.8V381.4H98.7ZM176.2 322.1H226.4V381.4H176.2Z" fill="#FAF8F4" />
        </g>

        {/* The document shares the building's wall: it appears (scale + fade in) once the
            building is up, then its two lines draw themselves in, left edge to right.
            pathLength=100 lets the keyframes use one dash length for every line. */}
        <g className="bd-mark-doc" style={{ transformOrigin: '251px 420px', opacity: 1, transform: 'scale(1)' }}>
          <path d="M251.4 173.9L360.9 173.9L438.4 251.4L438.4 420.2L251.4 420.2Z" fill="#C9A15B" />
          <path d="M360.9 173.9L360.9 251.4L438.4 251.4Z" fill="#8C6B38" />
          <path
            d="M285.6 313H404.2"
            pathLength={100}
            fill="none" stroke="#1E2A32" strokeWidth={20.5} strokeLinecap="round"
            className="bd-mark-line bd-mark-draw-1"
            style={{ strokeDasharray: 100, strokeDashoffset: 0 }}
          />
          <path
            d="M285.6 363.2H367.7"
            pathLength={100}
            fill="none" stroke="#1E2A32" strokeWidth={20.5} strokeLinecap="round"
            className="bd-mark-line bd-mark-draw-2"
            style={{ strokeDasharray: 100, strokeDashoffset: 0 }}
          />
        </g>
      </g>
    </svg>
  );
}

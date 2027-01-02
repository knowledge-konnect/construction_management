// The loading-screen version of the BuilderDocs mark (see public/builderdocs-mark-transparent.svg):
// the buildings rise into place, then the document behind them appears and its lines draw themselves in —
// "we build it, then we document it," looping. Pure CSS (keyframes in index.css), so it
// degrades to the plain fully-built mark if animations aren't supported, and respects
// prefers-reduced-motion (see the dedicated override in index.css) by showing the same
// fully-built, static mark instead of animating.
//
// The drawing keeps the coordinates of the SVG file and is scaled into this 120x120 box. Every transform-origin is an
// absolute point in that drawing, not transform-box: fill-box, which browsers support unevenly for groups.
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
        <g transform="translate(-0.9 -3.1) scale(0.08703)" fill="#0B2233">
          {/* The document is drawn first so it stays behind the buildings, but it appears (scale + fade in)
              only once they are up. Then its two lines draw themselves in, left edge to right.
              pathLength=100 lets the keyframes use one dash length for every line. */}
          <g className="bd-mark-doc" style={{ transformOrigin: '486px 1100px', opacity: 1, transform: 'scale(1)' }}>
            <path d="M462 606V325A116 116 0 0 1 578 209H1003Q1014 209 1022 216L1208 388Q1222 401 1222 420V953L1176 928V432Q1176 412 1158 412H1050A50 50 0 0 1 1000 362V257H582A72 72 0 0 0 510 329V580Z" />
            <path d="M1013 216L1022 222L1204 391Q1210 398 1206 403Q1202 408 1194 408H1054A42 42 0 0 1 1012 366Z" />
            <path d="M768 468H1090" pathLength={100} fill="none" stroke="#8C6B38" strokeWidth={54} strokeLinecap="round" className="bd-mark-line bd-mark-draw-1" style={{ strokeDasharray: 100, strokeDashoffset: 0 }} />
            <path d="M898 594H1090" pathLength={100} fill="none" stroke="#8C6B38" strokeWidth={54} strokeLinecap="round" className="bd-mark-line bd-mark-draw-2" style={{ strokeDasharray: 100, strokeDashoffset: 0 }} />
          </g>

          {/* The buildings rise from the ground first. */}
          <g className="bd-mark-building bd-mark-rise-2" style={{ transformOrigin: '700px 1109px', transform: 'scaleY(1)' }}>
            <path d="M641 614L788 706V1076Q710 1070 641 1074Z" fill="#8C6B38" />
            <path d="M625 546L869 710V795L836 806V735L625 604Z" />
            <path fillRule="evenodd" d="M431 665L625 546V1076Q525 1082 431 1099ZM468 754L591 689V745L468 808ZM468 866L591 805V860L468 917ZM468 972L591 916V971L468 1024Z" />
            <path fillRule="evenodd" d="M211 823L383 719V1108Q290 1130 211 1167ZM246 866L277 853V911L246 924ZM310 838L344 824V887L310 901ZM246 984L277 970V1028L246 1040ZM310 960L344 946V1006L310 1020Z" />
            <path d="M836 849L915 818V1091L836 1080Z" />
            <path d="M915 818L1215 988V1181L1187 1168V1014L1127 983V1145L1099 1136V968L1032 933V1118L1003 1110V915L930 878V1094L915 1091Z" />
          </g>
          <path d="M148 1241Q690 977 1251 1241Q690 1097 148 1241Z" />
        </g>
      </g>
    </svg>
  );
}

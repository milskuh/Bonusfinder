import type { CSSProperties } from "react";
import styles from "./logo-marquee-background.module.css";
import { LOGO_STRIP } from "./logo-strip";

// Ambient, faded carousel of supermarket logos rendered behind every page
// (mounted once in app/layout.tsx). It drifts down the left & right gutters; a
// centre mask (see the CSS) keeps the deals / filters column clear. Purely
// decorative: the wrapper is aria-hidden and the whole layer sits at z-index
// -10 with pointer-events off.
//
// The logos are one image, public/logos/strip.webp (one set side by side,
// built by scripts/build-logo-strip.mjs), repeated by CSS along each lane. So
// the page has no <img> per logo and React adds no image preloads for them;
// the browser fetches a single small file.

type Row = { offset: number; reverse: boolean; duration: number };

// Five drifting lanes. `offset` starts each lane at a different logo so the same
// logo never lines up vertically between rows; `reverse` alternates drift
// direction; `duration` (seconds, ~34–52) varies the speed so the rows never
// march in lockstep — the effect is organic drift, not a synchronised march.
// Durations are per drift of four logo sets, the distance the old lanes moved.
const ROWS: Row[] = [
  { offset: 0, reverse: false, duration: 46 },
  { offset: 2, reverse: true, duration: 38 },
  { offset: 4, reverse: false, duration: 52 },
  { offset: 1, reverse: true, duration: 34 },
  { offset: 3, reverse: false, duration: 42 },
];

export function LogoMarqueeBackground() {
  return (
    <div
      className={styles.layer}
      aria-hidden="true"
      style={
        {
          "--strip": `url(${LOGO_STRIP.src})`,
          "--strip-w": `${LOGO_STRIP.width}px`,
          "--strip-h": `${LOGO_STRIP.height}px`,
        } as CSSProperties
      }
    >
      {/* Inner carrier holds the tilt so the layer's centre mask stays vertical. */}
      <div className={styles.rotor}>
        {ROWS.map((row, i) => (
          <div key={i} className={styles.row}>
            <div
              className={row.reverse ? `${styles.lane} ${styles.reverse}` : styles.lane}
              style={{
                // One loop moves the lane by one strip width; the old lanes
                // moved four sets per duration, so keep their speed.
                animationDuration: `${row.duration / 4}s`,
                backgroundPositionX: `-${LOGO_STRIP.starts[row.offset]}px`,
              }}
            />
          </div>
        ))}
      </div>
    </div>
  );
}

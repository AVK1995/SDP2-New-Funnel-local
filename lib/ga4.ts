/* ============================================================
   GA4 event helper — once per browser, forever.
   ------------------------------------------------------------
   These are reach/intent counts ("how many people did X"), not
   volume counts, so every event is stamped with a localStorage
   flag and never fires twice in the same browser.

   Deliberately calls window.gtag directly. The existing
   useConversionPush() pushes GTM-shaped objects to dataLayer,
   but this site runs raw gtag.js with no GTM container, so those
   pushes reach nothing — do not route GA4 events through it.

   No value / currency / revenue params on any event: GA4 counts
   stay independent of Meta's monetary numbers.
   ============================================================ */

export type Ga4Event = 'video_play' | 'add_to_cart' | 'initiate_checkout' | 'book_call';

const flagKey = (event: Ga4Event) => `sdp_ga4_${event}_fired`;

function alreadyFired(event: Ga4Event): boolean {
  try {
    return window.localStorage.getItem(flagKey(event)) === '1';
  } catch {
    // Private mode — fire anyway. An extra count beats a lost one.
    return false;
  }
}

function stampFired(event: Ga4Event) {
  try {
    window.localStorage.setItem(flagKey(event), '1');
  } catch {
    /* private mode — best-effort dedup */
  }
}

/**
 * Fire a GA4 event at most once per browser.
 *
 * If GA4 is absent (localhost / preview — the tag is NODE_ENV-gated in
 * app/layout.tsx) we do NOT stamp the flag, otherwise the event would be
 * permanently suppressed for that browser and could never fire in production.
 */
export function trackGa4EventOnce(event: Ga4Event) {
  if (typeof window === 'undefined') return;
  if (alreadyFired(event)) return;

  if (typeof window.gtag !== 'function') return; // no flag stamped — see above

  // Stamp BEFORE the call: a CTA click navigates away immediately after,
  // and an un-stamped flag double-fires on the next visit.
  stampFired(event);

  try {
    window.gtag('event', event);
  } catch {
    /* analytics must never throw into a click handler */
  }
}

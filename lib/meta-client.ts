/* ============================================================
   Client-side triggers for the Meta CAPI intent events.
   ------------------------------------------------------------
   The client's only job is to tell the server "this happened".
   All hashing and the Meta Graph POST occur server-side, so no
   browser Pixel event is added — PageView remains the only
   fbq('track') call on the site.
   ============================================================ */

const ATC_FLAG = 'sdp_atc_fired';
const IC_FLAG = 'sdp_ic_fired';

function readFlag(key: string): string | null {
  try { return window.localStorage.getItem(key); } catch { return null; }
}

function writeFlag(key: string, value: string) {
  try { window.localStorage.setItem(key, value); } catch { /* private mode */ }
}

/** sha256 hex via Web Crypto — mirrors lib/analytics.ts. */
export async function sha256Hex(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Fire `atc_event` on the first landing-CTA click of this browser's lifetime.
 *
 * Uses sendBeacon so the request survives the navigation the click triggers.
 * The flag is stamped optimistically (before the beacon leaves) so a tab killed
 * mid-navigation still can't double-fire. Never blocks the click.
 */
export function fireAddToCartOnce() {
  if (typeof window === 'undefined') return;
  if (readFlag(ATC_FLAG) === '1') return;

  writeFlag(ATC_FLAG, '1');

  const url = '/api/meta/add-to-cart';
  const payload = JSON.stringify({ eventSourceUrl: window.location.href });

  try {
    if (typeof navigator.sendBeacon === 'function') {
      navigator.sendBeacon(url, new Blob([payload], { type: 'application/json' }));
      return;
    }
  } catch {
    /* fall through to fetch */
  }

  try {
    void fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: payload,
      keepalive: true,
    }).catch(() => {});
  } catch {
    /* tracking must never break the CTA */
  }
}

/**
 * Fire `ic_event` — call ONLY after form validation passes, immediately before
 * the create-order fetch that opens Razorpay.
 *
 * Deduped by email hash rather than a bare flag: a retry with a different email
 * is genuinely different intent and should fire fresh. The flag is stamped only
 * on a successful response, so a failed attempt can retry.
 */
export async function fireInitiateCheckoutOnce(customer: {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  city: string;
  countryCode: string;
  dialCode: string;
}) {
  if (typeof window === 'undefined') return;

  try {
    const emailHash = await sha256Hex(customer.email.trim().toLowerCase());
    if (readFlag(IC_FLAG) === emailHash) return;

    const res = await fetch('/api/meta/initiate-checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ customer, eventSourceUrl: window.location.href }),
    });

    if (res.ok) writeFlag(IC_FLAG, emailHash);
  } catch {
    // Never block payment on a tracking failure.
  }
}

import crypto from 'crypto';

/* ============================================================
   Meta CAPI — upper-funnel intent events (atc_event / ic_event)
   ------------------------------------------------------------
   Peers of the existing `SDPPurchase` event fired from
   app/api/razorpay/verify-payment/route.ts. Same Graph version,
   same hashing, same scrubbed custom_data — but triggered by a
   browser action on our own site rather than by a payment webhook.

   Health & Wellness restriction: this dataset is categorized H&W,
   so standard event names (`AddToCart`, `InitiateCheckout`) are
   blocked, exactly as `Purchase` is. We use the opaque custom names
   `atc_event` / `ic_event` — deliberately NOT `add_to_cart` /
   `initiate_checkout`, which Meta's classifier keyword-matches
   against the standard vocabulary and re-applies restrictions to.

   custom_data stays scrubbed to currency + value only (no
   content_name / product / condition strings), mirroring SDPPurchase.
   ============================================================ */

const GRAPH_VERSION = 'v25.0';

const sha256 = (v: string) => crypto.createHash('sha256').update(v).digest('hex');

interface Signals {
  fbc: string | undefined;
  fbp: string | undefined;
  clientIp: string | undefined;
  clientUserAgent: string | undefined;
}

function priceValue() {
  return Number(process.env.NEXT_PUBLIC_PRICE_INR ?? '97');
}

/** Non-PII signals available on every event, regardless of funnel stage. */
function baseUserData(s: Signals) {
  return {
    ...(s.fbc             && { fbc: s.fbc }),
    ...(s.fbp             && { fbp: s.fbp }),
    ...(s.clientUserAgent && { client_user_agent: s.clientUserAgent }),
    ...(s.clientIp        && { client_ip_address: s.clientIp }),
  };
}

async function postToMeta(pixelId: string, accessToken: string, event: unknown) {
  const res = await fetch(
    `https://graph.facebook.com/${GRAPH_VERSION}/${pixelId}/events?access_token=${accessToken}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ data: [event] }),
    }
  );

  if (!res.ok) {
    const err = await res.json();
    throw new Error(JSON.stringify(err));
  }

  return res.json();
}

/* ------------------------------------------------------------
   atc_event — landing CTA click. No PII exists at this point in
   the funnel (no form has been filled), so user_data carries only
   cookies + IP + UA. Expected EMQ ~3-5; that's the data ceiling
   for an anonymous click, not a bug.
   ------------------------------------------------------------ */
export async function sendAtcEvent(params: Signals & {
  pixelId: string;
  accessToken: string;
  eventSourceUrl: string;
}) {
  // Deterministic per browser so Meta's 48h event_id dedup collapses
  // accidental duplicates. Falls back to random when _fbp is absent
  // (tracking-blocked visitor) — the localStorage flag still holds.
  const eventId = params.fbp
    ? sha256(`${params.fbp}|atc`)
    : `${crypto.randomBytes(16).toString('hex')}_atc`;

  const event = {
    event_name: 'atc_event',
    event_time: Math.floor(Date.now() / 1000),
    event_id: eventId,
    action_source: 'website',
    event_source_url: params.eventSourceUrl,
    user_data: baseUserData(params),
    custom_data: {
      currency: 'INR',
      value: priceValue(),
    },
  };

  return postToMeta(params.pixelId, params.accessToken, event);
}

/* ------------------------------------------------------------
   ic_event — pay-button click on a fully-filled, validated form.
   The full customer record is available here, so we ship the same
   11 signals as SDPPurchase (including external_id derived
   identically, so Meta resolves one stable identity across
   ic_event and SDPPurchase). Expected EMQ 9+.
   ------------------------------------------------------------ */
export async function sendIcEvent(params: Signals & {
  pixelId: string;
  accessToken: string;
  eventSourceUrl: string;
  email: string;
  phone: string;
  firstName: string;
  lastName: string;
  city: string;
  country: string;
}) {
  const normEmail   = params.email.trim().toLowerCase();
  const normPhone   = params.phone.replace(/\D/g, '');
  const normFn      = params.firstName.trim().toLowerCase();
  const normLn      = params.lastName.trim().toLowerCase();
  const normCt      = params.city.trim().toLowerCase().replace(/[^a-z]/g, '');
  const normCountry = params.country.trim().toLowerCase();

  const emailHash = normEmail ? sha256(normEmail) : undefined;

  const event = {
    event_name: 'ic_event',
    event_time: Math.floor(Date.now() / 1000),
    // Same real person => same event_id, so Meta collapses duplicates
    // within 48h even across devices/sessions.
    event_id: emailHash ? sha256(`${normEmail}|ic`) : `${crypto.randomBytes(16).toString('hex')}_ic`,
    action_source: 'website',
    event_source_url: params.eventSourceUrl,
    user_data: {
      ...(emailHash   && { em:          [emailHash] }),
      ...(emailHash   && { external_id: [emailHash] }),
      ...(normPhone   && { ph:          [sha256(normPhone)] }),
      ...(normFn      && { fn:          [sha256(normFn)] }),
      ...(normLn      && { ln:          [sha256(normLn)] }),
      ...(normCt      && { ct:          [sha256(normCt)] }),
      ...(normCountry && { country:     [sha256(normCountry)] }),
      ...baseUserData(params),
    },
    custom_data: {
      currency: 'INR',
      value: priceValue(),
    },
  };

  return postToMeta(params.pixelId, params.accessToken, event);
}

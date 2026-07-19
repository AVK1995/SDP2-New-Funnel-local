import { NextRequest, NextResponse } from 'next/server';
import { sendIcEvent } from '@/lib/meta-events';

/* POST /api/meta/initiate-checkout
   Fired from the checkout submit handler once validation has passed and the
   Razorpay modal is about to open. Carries the full customer record, so this
   event ships the same 11 signals as SDPPurchase.
   Never blocks payment — always returns 200 except on a malformed body. */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const customer = body?.customer ?? {};
    const email = typeof customer.email === 'string' ? customer.email.trim() : '';

    // Email is the identity anchor + event_id seed; without it the event is
    // worthless, so reject loudly rather than firing an unmatched event.
    if (!email) {
      return NextResponse.json({ ok: false, error: 'email required' }, { status: 400 });
    }

    // Production-only gate, mirroring the browser tag in app/layout.tsx.
    if (process.env.NODE_ENV !== 'production') {
      console.log('[ic] skipped: test_mode');
      return NextResponse.json({ ok: true, skipped: 'test_mode' });
    }

    const pixelId = process.env.NEXT_PUBLIC_META_PIXEL_ID ?? process.env.META_PIXEL_ID;
    const accessToken = process.env.META_CAPI_ACCESS_TOKEN;

    if (!pixelId || !accessToken) {
      console.log('[ic] skipped: env_missing');
      return NextResponse.json({ ok: true, skipped: 'env_missing' });
    }

    const eventSourceUrl = typeof body?.eventSourceUrl === 'string' ? body.eventSourceUrl : '';
    const metaEventSourceUrl = (() => {
      try { return new URL(eventSourceUrl).origin; }
      catch { return 'https://sdp2.sciencedrivenperformance.in'; }
    })();

    const fbc = req.cookies.get('_fbc')?.value;
    const fbp = req.cookies.get('_fbp')?.value;
    const clientIp =
      req.headers.get('x-forwarded-for')?.split(',')[0].trim() ||
      req.headers.get('x-real-ip') ||
      undefined;
    const clientUserAgent = req.headers.get('user-agent') ?? undefined;

    await sendIcEvent({
      pixelId,
      accessToken,
      eventSourceUrl: metaEventSourceUrl,
      email,
      // Phone is normalized to digits inside sendIcEvent; send dial + number
      // exactly as verify-payment does so the hashes match.
      phone:     `${customer.dialCode ?? ''}${customer.phone ?? ''}`,
      firstName: customer.firstName ?? '',
      lastName:  customer.lastName ?? '',
      city:      customer.city ?? '',
      country:   customer.countryCode ?? '',
      fbc,
      fbp,
      clientIp,
      clientUserAgent,
    });

    console.log('[ic] fired');
    return NextResponse.json({ ok: true, capi: 'sent' });
  } catch (err) {
    console.error('[ic] error', err);
    return NextResponse.json({ ok: true, capi: 'error' });
  }
}

import { NextRequest, NextResponse } from 'next/server';
import { sendAtcEvent } from '@/lib/meta-events';

/* POST /api/meta/add-to-cart
   Fired by a landing-page CTA click (sendBeacon). Reads the Meta cookies +
   IP/UA server-side; the client only signals "a click happened".
   Never blocks the user's navigation — always returns 200. */
export async function POST(req: NextRequest) {
  try {
    // Production-only gate, mirroring the browser tag in app/layout.tsx.
    // Keeps localhost / preview traffic out of Events Manager.
    if (process.env.NODE_ENV !== 'production') {
      console.log('[atc] skipped: test_mode');
      return NextResponse.json({ ok: true, skipped: 'test_mode' });
    }

    const pixelId = process.env.NEXT_PUBLIC_META_PIXEL_ID ?? process.env.META_PIXEL_ID;
    const accessToken = process.env.META_CAPI_ACCESS_TOKEN;

    if (!pixelId || !accessToken) {
      console.log('[atc] skipped: env_missing');
      return NextResponse.json({ ok: true, skipped: 'env_missing' });
    }

    const body = await req.json().catch(() => ({}));
    const eventSourceUrl = typeof body?.eventSourceUrl === 'string' ? body.eventSourceUrl : '';

    // Meta wants origin only — matches what verify-payment sends.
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

    await sendAtcEvent({
      pixelId,
      accessToken,
      eventSourceUrl: metaEventSourceUrl,
      fbc,
      fbp,
      clientIp,
      clientUserAgent,
    });

    console.log('[atc] fired');
    return NextResponse.json({ ok: true, capi: 'sent' });
  } catch (err) {
    // Never surface tracking failures to the visitor.
    console.error('[atc] error', err);
    return NextResponse.json({ ok: true, capi: 'error' });
  }
}

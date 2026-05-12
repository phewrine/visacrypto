// app/api/moonpay/sign-url/route.ts
// Signs a MoonPay widget URL server-side so walletAddress is accepted.
// MoonPay requires HMAC-SHA256 over the query string, base64-encoded.
// SECRET KEY must never leave the server.

import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';

const SECRET_KEY = process.env.MOONPAY_SECRET_KEY!; // sk_live_... or sk_test_...

export async function POST(req: NextRequest) {
  try {
    const { url } = await req.json();

    if (!url || typeof url !== 'string') {
      return NextResponse.json({ error: 'url is required' }, { status: 400 });
    }

    // MoonPay signs only the query string (including the leading `?`)
    const parsed = new URL(url);
    const queryString = parsed.search; // e.g. "?apiKey=pk_...&currencyCode=btc&..."

    if (!queryString) {
      return NextResponse.json({ error: 'URL has no query string' }, { status: 400 });
    }

    // HMAC-SHA256 → base64 (NOT hex)
    const signature = crypto
      .createHmac('sha256', SECRET_KEY)
      .update(queryString)
      .digest('base64');

    // URL-encode the base64 signature before appending
    const signedUrl = `${url}&signature=${encodeURIComponent(signature)}`;

    return NextResponse.json({ signedUrl });
  } catch (err: unknown) {
    console.error('[moonpay/sign-url]', err);
    return NextResponse.json(
      { error: 'URL signing failed' },
      { status: 500 }
    );
  }
}
// app/api/moonpay/webhook/route.ts
//
// Two responsibilities:
//   POST /api/moonpay/webhook          — receives MoonPay webhook events (transaction_updated, etc.)
//   POST /api/moonpay/webhook?verify=1 — called by the frontend after the user returns from MoonPay,
//                                        polls the transaction by ID and returns ISOAuthResult shape.
//
// Set MOONPAY_WEBHOOK_KEY in env to your webhook secret from the MoonPay dashboard.
// Set MOONPAY_API_KEY    to your publishable key  (pk_live_...)
// Set MOONPAY_SECRET_KEY to your secret key       (sk_live_...)

import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';

const WEBHOOK_KEY  = process.env.MOONPAY_WEBHOOK_KEY!;
const API_KEY      = process.env.MOONPAY_API_KEY!;    // pk_live_...
const IS_SANDBOX   = process.env.MOONPAY_SANDBOX === 'true';
const API_BASE     = IS_SANDBOX
  ? 'https://api.moonpay.com'   // sandbox still uses same base, just test keys
  : 'https://api.moonpay.com';

// ─── Webhook signature verification ─────────────────────────────────────────
// MoonPay sends: Moonpay-Signature-V2: t=<timestamp>,s=<hmac>
function verifyWebhookSignature(
  header: string,
  rawBody: string,
  secret: string
): boolean {
  try {
    const parts = Object.fromEntries(
      header.split(',').map(p => p.split('=') as [string, string])
    );
    const timestamp = parts['t'];
    const receivedSig = parts['s'];
    if (!timestamp || !receivedSig) return false;

    const signedPayload = `${timestamp}.${rawBody}`;
    const expected = crypto
      .createHmac('sha256', secret)
      .update(signedPayload)
      .digest('hex');

    return crypto.timingSafeEqual(
      Buffer.from(expected, 'hex'),
      Buffer.from(receivedSig, 'hex')
    );
  } catch {
    return false;
  }
}

// ─── Map MoonPay transaction → your ISOAuthResult shape ──────────────────────
function mapTransaction(tx: MoonPayTransaction) {
  const cardDetails = tx.cardDetails ?? {};
  const authCode    = cardDetails.authCode ?? tx.id.slice(-4).toUpperCase();

  return {
    success: true,
    // Replicate the ISOAuthResult fields your frontend expects
    authCode,
    responseCode:    '00',
    responseLabel:   'Approved',
    isoSTAN:         tx.id.slice(0, 12).toUpperCase(),
    isoRRN:          tx.id.slice(-12).toUpperCase(),
    cardType:        cardDetails.brand?.toUpperCase() ?? 'VISA',
    cardBin:         cardDetails.bin ?? '424242',
    cardLast4:       cardDetails.lastFourDigits ?? '4242',
    cardBank:        cardDetails.issuingBank ?? '—',
    channel:         'card',
    cryptoTxHash:    tx.cryptoTransactionId ?? '',
    cryptoStatus:    tx.status === 'completed' ? 'dispatched' : tx.status,
    intasendRef:     tx.id,          // reuse the field name; now holds moonpay tx id
    paidAt:          tx.updatedAt ?? new Date().toISOString(),
    // Extra fields the frontend uses to repopulate state
    cryptoSymbol:    tx.currency?.code?.toUpperCase() ?? '',
    cryptoAmount:    tx.quoteCurrencyAmount?.toString() ?? '0',
    walletAddress:   tx.walletAddress ?? '',
    email:           tx.customer?.email ?? '',
  };
}

// ─── Types (minimal) ─────────────────────────────────────────────────────────
interface MoonPayTransaction {
  id: string;
  status: string;
  walletAddress?: string;
  cryptoTransactionId?: string;
  quoteCurrencyAmount?: number;
  updatedAt?: string;
  currency?: { code: string };
  customer?: { email: string };
  cardDetails?: {
    authCode?: string;
    brand?: string;
    bin?: string;
    lastFourDigits?: string;
    issuingBank?: string;
  };
}

// ─── Route handler ────────────────────────────────────────────────────────────
export async function POST(req: NextRequest) {
  const searchParams = req.nextUrl.searchParams;
  const isVerify = searchParams.get('verify') === '1';

  // ── Branch 1: frontend calls ?verify=1 after user returns from MoonPay ──
  if (isVerify) {
    try {
      const { transactionId } = await req.json();
      if (!transactionId) {
        return NextResponse.json({ error: 'transactionId is required' }, { status: 400 });
      }

      // Fetch the transaction from MoonPay
      const res = await fetch(
        `${API_BASE}/v3/transactions/${transactionId}?apiKey=${API_KEY}`,
        { headers: { 'Content-Type': 'application/json' } }
      );

      if (!res.ok) {
        const err = await res.text();
        console.error('[moonpay verify] API error:', err);
        return NextResponse.json(
          { error: 'MoonPay transaction lookup failed', detail: err },
          { status: res.status }
        );
      }

      const tx: MoonPayTransaction = await res.json();

      if (tx.status === 'failed') {
        return NextResponse.json({ success: false, error: 'Transaction failed on MoonPay' });
      }

      return NextResponse.json(mapTransaction(tx));
    } catch (err: unknown) {
      console.error('[moonpay verify]', err);
      return NextResponse.json({ error: 'Verification error' }, { status: 500 });
    }
  }

  // ── Branch 2: real webhook from MoonPay ──────────────────────────────────
  const rawBody = await req.text();
  const sigHeader = req.headers.get('Moonpay-Signature-V2') ?? '';

  if (WEBHOOK_KEY && sigHeader) {
    const valid = verifyWebhookSignature(sigHeader, rawBody, WEBHOOK_KEY);
    if (!valid) {
      console.warn('[moonpay webhook] invalid signature');
      return NextResponse.json({ error: 'Invalid signature' }, { status: 401 });
    }
  }

  try {
    const event = JSON.parse(rawBody);
    const { type, data } = event;

    console.log(`[moonpay webhook] ${type}`, data?.id);

    // Handle the events you care about:
    switch (type) {
      case 'transaction_updated':
      case 'transaction_completed': {
        // Persist to your DB here if needed.
        // e.g. await db.transaction.upsert({ where: { id: data.id }, ... })
        break;
      }
      case 'transaction_failed': {
        // Log / notify user
        break;
      }
      default:
        break;
    }

    return NextResponse.json({ received: true });
  } catch (err) {
    console.error('[moonpay webhook] parse error', err);
    return NextResponse.json({ error: 'Bad payload' }, { status: 400 });
  }
}
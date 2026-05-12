// ─────────────────────────────────────────────────────────────────────────────
// MOONPAY MIGRATION — drop these into VisaToCrypto.tsx
//
// Changes from IntaSend:
//   • /api/intasend/checkout  →  client builds a MoonPay widget URL, calls
//                                /api/moonpay/sign-url to get a signed URL,
//                                then redirects.
//   • /api/intasend/verify    →  /api/moonpay/webhook?verify=1  (polls by
//                                transactionId that MoonPay appends to returnUrl)
//   • RedirectOverlay text    →  updated copy
//   • MOONPAY_CURRENCY_CODES  →  new constant (MoonPay uses lowercase codes)
// ─────────────────────────────────────────────────────────────────────────────

// ── 1. Add this constant near the top, alongside CRYPTOS ─────────────────────

const MOONPAY_CODES: Record<string, string> = {
  BTC:  'btc',
  ETH:  'eth',
  SOL:  'sol',
  LTC:  'ltc',
  USDT: 'usdt',   // ERC-20; use 'usdt_tron' for TRC-20 if needed
};

// ── 2. Replace the `pay` function ────────────────────────────────────────────
//
// How MoonPay's hosted flow works:
//   a) Build widget URL with your params
//   b) POST to /api/moonpay/sign-url  (server adds HMAC signature)
//   c) window.location.href = signedUrl
//   d) User completes KYC + card on MoonPay
//   e) MoonPay redirects to returnUrl + ?transactionId=xxx
//   f) useEffect picks up ?transactionId, calls /api/moonpay/webhook?verify=1

const MOONPAY_PK = process.env.NEXT_PUBLIC_MOONPAY_API_KEY!; // pk_live_... in .env.local

const pay = async () => {
  setError('');
  setLoading(true);
  try {
    const returnUrl = `${window.location.origin}${window.location.pathname}`;
    const currencyCode = MOONPAY_CODES[cryptoSymbol] ?? cryptoSymbol.toLowerCase();

    // Build the unsigned widget URL
    const params = new URLSearchParams({
      apiKey:               MOONPAY_PK,
      currencyCode,
      walletAddress:        wallet,
      baseCurrencyCode:     'usd',
      baseCurrencyAmount:   total.toFixed(2),
      email:                email,
      // externalCustomerId lets you correlate in your DB / webhook
      externalCustomerId:   email,
      // externalTransactionId is echoed back in webhook payload
      externalTransactionId: `VTC-${Date.now()}`,
      returnUrl,
      // Skip the amount screen since we already collected it
      lockAmount:           'true',
      // Pre-fill name if MoonPay supports it for your theme
      // (some fields depend on your KYC tier agreement)
    });

    const unsignedUrl = `https://buy.moonpay.com?${params.toString()}`;

    // Sign server-side (secret key never leaves the server)
    const res = await fetch('/api/moonpay/sign-url', {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ url: unsignedUrl }),
    });
    const data = await res.json();

    if (!res.ok || !data.signedUrl) {
      throw new Error(data.error || 'URL signing failed');
    }

    // Redirect — user lands on MoonPay's hosted checkout
    window.location.href = data.signedUrl;
  } catch (err: unknown) {
    setError(err instanceof Error ? err.message : 'Payment initiation failed');
    setLoading(false);
  }
};

// ── 3. Replace the return-URL useEffect ──────────────────────────────────────
//
// Swap the existing useEffect that checks for `?ref` with this one.
// MoonPay appends ?transactionId=<uuid> on return instead of ?ref=.

useEffect(() => {
  const params = new URLSearchParams(window.location.search);
  const transactionId = params.get('transactionId');
  const mock = params.get('mock');  // keep mock support for testing

  if (!transactionId && !mock) return;

  // Clean URL immediately
  window.history.replaceState({}, '', window.location.pathname);
  setVerifying(true);

  fetch('/api/moonpay/webhook?verify=1', {
    method:  'POST',
    headers: { 'Content-Type': 'application/json' },
    body:    JSON.stringify({ transactionId: transactionId ?? 'mock' }),
  })
    .then(r => r.json())
    .then(data => {
      setVerifying(false);
      if (!data.success) {
        setError(data.error || 'Payment verification failed');
        return;
      }
      // applyResult is unchanged — it maps the response onto your ISOAuthResult state
      applyResult(transactionId ?? 'mock', data);
    })
    .catch(() => {
      setVerifying(false);
      setError('Could not verify payment — contact support with ID: ' + transactionId);
    });
}, []); // eslint-disable-line react-hooks/exhaustive-deps

// ── 4. Updated RedirectOverlay copy ──────────────────────────────────────────

function RedirectOverlayMoonPay() {
  return (
    <div style={{
      position: 'fixed', inset: 0, background: 'rgba(8,8,17,.97)',
      display: 'flex', flexDirection: 'column', alignItems: 'center',
      justifyContent: 'center', zIndex: 999, gap: 20, padding: 24,
    }}>
      <div style={{
        width: 56, height: 56,
        border: '3px solid rgba(0,229,160,.2)', borderTopColor: '#00e5a0',
        borderRadius: '50%', animation: 'spin .8s linear infinite',
      }} />
      <div style={{ textAlign: 'center' }}>
        <div style={{ fontSize: 18, fontWeight: 800, color: '#fff', marginBottom: 8 }}>
          Redirecting to MoonPay
        </div>
        <div style={{ fontSize: 12, color: '#33334a', maxWidth: 320, lineHeight: 1.6 }}>
          You'll complete KYC and enter your Visa/Mastercard details on MoonPay's
          secure page. You'll be returned here automatically after payment.
        </div>
      </div>
      <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
        {['MoonPay', 'PCI DSS', '160+ Countries', '256-bit SSL'].map(tag => (
          <span key={tag} style={{
            fontSize: 10, fontWeight: 700, color: '#00e5a0',
            background: 'rgba(0,229,160,.08)', border: '1px solid rgba(0,229,160,.15)',
            borderRadius: 20, padding: '4px 10px',
          }}>{tag}</span>
        ))}
      </div>
    </div>
  );
}

// ── 5. Environment variables to add to .env.local ────────────────────────────
//
// NEXT_PUBLIC_MOONPAY_API_KEY=pk_live_xxxxx   # publishable — safe to expose
// MOONPAY_SECRET_KEY=sk_live_xxxxx            # secret — server only
// MOONPAY_WEBHOOK_KEY=wh_xxxxx               # from MoonPay dashboard → Webhooks
// MOONPAY_SANDBOX=false                       # set to true during development
//
// In MoonPay Dashboard:
//   1. Settings → Domains → add your production domain (required for walletAddress)
//   2. Webhooks  → add  https://yourdomain.com/api/moonpay/webhook
//                  subscribe to: transaction_updated, transaction_completed, transaction_failed
//   3. Customise → set theme to "dark" to match your UI
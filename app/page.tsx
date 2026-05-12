'use client';
import { useState, useEffect, useRef, Fragment } from 'react';

// ─── Types ────────────────────────────────────────────────────────────────────
type Step = 1 | 2 | 3 | 4;
type TxStatus = 'COMPLETED' | 'PENDING' | 'FAILED';

interface Transaction {
  id: string; symbol: string; icon: string;
  amount: number; usd: number; status: TxStatus;
  time: string; source: 'P2P' | 'CARD';
}
interface CryptoPrice {
  symbol: string; name: string; icon: string; price: number; change: number;
}
interface ISOAuthResult {
  authCode: string; responseCode: string; responseLabel: string;
  isoSTAN: string; isoRRN: string; cardType: string; cardBin: string;
  cardLast4: string; cardBank: string; channel: string;
  cryptoTxHash: string; cryptoStatus: string; moonpayRef: string; paidAt: string;
}

// ─── Constants ────────────────────────────────────────────────────────────────
const CRYPTOS = [
  { symbol: 'BTC',  name: 'Bitcoin',  icon: '₿', placeholder: 'bc1q…',  color: '#f7931a', coinbaseId: 'BTC-USD'  },
  { symbol: 'ETH',  name: 'Ethereum', icon: 'Ξ', placeholder: '0x…',    color: '#627eea', coinbaseId: 'ETH-USD'  },
  { symbol: 'SOL',  name: 'Solana',   icon: '◎', placeholder: 'Sol1…',  color: '#9945ff', coinbaseId: 'SOL-USD'  },
  { symbol: 'LTC',  name: 'Litecoin', icon: 'Ł', placeholder: 'ltc1…',  color: '#bfbbbb', coinbaseId: 'LTC-USD'  },
  { symbol: 'USDT', name: 'Tether',   icon: '₮', placeholder: '0x…',    color: '#26a17b', coinbaseId: 'USDT-USD' },
];

// MoonPay currency codes (lowercase, different from ticker in some cases)
const MOONPAY_CODES: Record<string, string> = {
  BTC:  'btc',
  ETH:  'eth',
  SOL:  'sol',
  LTC:  'ltc',
  USDT: 'usdt', // ERC-20; change to 'usdt_tron' for TRC-20
};

const FALLBACK: Record<string, number> = { BTC: 67432, ETH: 2072, SOL: 84, LTC: 53, USDT: 1 };

const WALLET_VALIDATORS: Record<string, { regex: RegExp; hint: string }> = {
  BTC:  { regex: /^(1|3)[a-zA-HJ-NP-Z0-9]{25,33}$|^bc1[a-z0-9]{39,59}$/,  hint: 'BTC address must start with 1, 3, or bc1 (26–62 chars)' },
  ETH:  { regex: /^0x[a-fA-F0-9]{40}$/,                                      hint: 'ETH address must start with 0x followed by 40 hex characters' },
  SOL:  { regex: /^[1-9A-HJ-NP-Za-km-z]{32,44}$/,                           hint: 'SOL address must be 32–44 base58 characters' },
  LTC:  { regex: /^(L|M)[a-zA-HJ-NP-Z0-9]{26,33}$|^ltc1[a-z0-9]{39,59}$/, hint: 'LTC address must start with L, M, or ltc1' },
  USDT: { regex: /^0x[a-fA-F0-9]{40}$/,                                      hint: 'USDT (ERC-20) address must start with 0x followed by 40 hex characters' },
};
function validateWallet(symbol: string, address: string): string | null {
  const v = WALLET_VALIDATORS[symbol];
  if (!v) return null;
  if (!address.trim()) return 'Wallet address is required';
  if (!v.regex.test(address.trim())) return v.hint;
  return null;
}

// ─── Mobile hook ──────────────────────────────────────────────────────────────
function useIsMobile(breakpoint = 768) {
  const [isMobile, setIsMobile] = useState(false);
  useEffect(() => {
    const check = () => setIsMobile(window.innerWidth < breakpoint);
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, [breakpoint]);
  return isMobile;
}

// ─── Animated counter ─────────────────────────────────────────────────────────
function Count({ to, dec = 2 }: { to: number; dec?: number }) {
  const [v, setV] = useState(to);
  const prev = useRef(to);
  useEffect(() => {
    const s = prev.current, t0 = Date.now();
    const tick = () => {
      const p = Math.min((Date.now() - t0) / 400, 1), e = 1 - Math.pow(1 - p, 3);
      setV(s + (to - s) * e);
      if (p < 1) requestAnimationFrame(tick); else prev.current = to;
    };
    requestAnimationFrame(tick);
  }, [to]);
  return <>{v.toFixed(dec)}</>;
}

// ─── Step indicator ───────────────────────────────────────────────────────────
function StepDot({ n, cur, isMobile }: { n: number; cur: number; isMobile: boolean }) {
  const labels = ['ASSET', 'AMOUNT', 'REVIEW', 'DONE'];
  const done = cur > n, active = cur === n;
  const size = isMobile ? 30 : 38;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: isMobile ? 3 : 5 }}>
      <div style={{
        width: size, height: size, borderRadius: isMobile ? 8 : 10,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontSize: isMobile ? 11 : 13, fontWeight: 900,
        background: done ? '#00e5a0' : active ? '#fff' : 'transparent',
        border: `2px solid ${done ? '#00e5a0' : active ? '#fff' : '#1e1e35'}`,
        color: done || active ? '#0a0a14' : '#1e1e35',
        transition: 'all .3s', boxShadow: active ? '0 0 18px rgba(255,255,255,.12)' : 'none',
      }}>
        {done ? '✓' : n}
      </div>
      <span style={{ fontSize: isMobile ? 7 : 9, fontWeight: 800, letterSpacing: '1.2px', fontFamily: "'Space Mono',monospace", color: active ? '#fff' : done ? '#00e5a0' : '#1e1e35' }}>{labels[n - 1]}</span>
    </div>
  );
}

// ─── ISO Auth Block ───────────────────────────────────────────────────────────
function ISOAuth({ auth, isMobile }: { auth: ISOAuthResult; isMobile: boolean }) {
  return (
    <div style={{ background: 'linear-gradient(135deg,rgba(0,229,160,.06),rgba(0,180,120,.03))', border: '1px solid rgba(0,229,160,.2)', borderRadius: 16, padding: isMobile ? 14 : 22, marginBottom: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: isMobile ? 8 : 12, marginBottom: 18, paddingBottom: 16, borderBottom: '1px solid rgba(0,229,160,.1)', flexWrap: 'wrap' as const }}>
        <div style={{ width: 40, height: 40, borderRadius: 11, background: 'rgba(0,229,160,.12)', border: '1px solid rgba(0,229,160,.25)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 18, flexShrink: 0 }}>🛡</div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: isMobile ? 11 : 14, fontWeight: 800, color: '#00e5a0' }}>ISO 8583 · MTI 0110 Authorization Response</div>
          <div style={{ fontSize: 9, color: '#33334a', marginTop: 2, fontFamily: "'Space Mono',monospace" }}>Field 38 returned by card-issuing bank via MoonPay</div>
        </div>
        <div style={{ background: 'rgba(0,229,160,.12)', border: '1px solid rgba(0,229,160,.25)', borderRadius: 20, padding: '5px 12px', fontSize: 9, fontWeight: 900, color: '#00e5a0', letterSpacing: '1.5px' }}>APPROVED</div>
      </div>

      <div style={{ textAlign: 'center', marginBottom: 18 }}>
        <div style={{ fontSize: 9, fontWeight: 800, color: '#33334a', letterSpacing: '2px', fontFamily: "'Space Mono',monospace", marginBottom: 4 }}>FIELD 38 · ISSUER AUTHORIZATION CODE</div>
        <div style={{ fontSize: 10, color: '#22223a', marginBottom: 12 }}>Returned by your card-issuing bank in the MTI 0110 response</div>
        <div style={{ display: 'flex', justifyContent: 'center', gap: isMobile ? 6 : 8 }}>
          {auth.authCode.padEnd(4, '·').slice(0, 4).split('').map((ch, i) => (
            <div key={i} style={{
              width: isMobile ? 44 : 52, height: isMobile ? 52 : 60, borderRadius: 12,
              background: 'rgba(0,229,160,.07)', border: '1.5px solid rgba(0,229,160,.28)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontFamily: "'Space Mono',monospace", fontSize: isMobile ? 20 : 24, fontWeight: 900,
              color: '#00e5a0', boxShadow: '0 4px 14px rgba(0,229,160,.07)',
            }}>{ch}</div>
          ))}
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: isMobile ? 6 : 8 }}>
        {[
          ['MTI',           '0110 — Auth Response'],
          ['Processing',    '010000 — Pre-Auth'],
          ['Field 39',      `${auth.responseCode} — ${auth.responseLabel}`],
          ['Card Network',  auth.cardType],
          ['Card Number',   `${auth.cardBin} ···· ${auth.cardLast4}`],
          ['Issuing Bank',  auth.cardBank || '—'],
          ['Channel',       auth.channel.toUpperCase()],
          ['STAN (DE11)',   auth.isoSTAN],
          ['RRN (DE37)',    auth.isoRRN],
          ['MoonPay Ref',   auth.moonpayRef],
          ['Crypto TX',     auth.cryptoTxHash ? auth.cryptoTxHash.slice(0, 14) + '…' : 'Dispatching…'],
          ['Authorized At', auth.paidAt],
        ].map(([k, v]) => (
          <div key={k} style={{ background: 'rgba(255,255,255,.02)', border: '1px solid rgba(255,255,255,.05)', borderRadius: 8, padding: isMobile ? '6px 8px' : '8px 10px' }}>
            <div style={{ fontSize: 8, color: '#22223a', fontWeight: 700, letterSpacing: '.8px', marginBottom: 3, fontFamily: "'Space Mono',monospace" }}>{k}</div>
            <div style={{ fontSize: isMobile ? 10 : 11, fontWeight: 700, color: '#e8e8f8', wordBreak: 'break-all', fontFamily: ['STAN (DE11)', 'RRN (DE37)', 'MoonPay Ref', 'Card Number', 'Crypto TX'].includes(k) ? "'Space Mono',monospace" : 'inherit' }}>{v}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ─── Asset Button ─────────────────────────────────────────────────────────────
function AssetBtn({ c, selected, onClick, isMobile }: { c: typeof CRYPTOS[number]; selected: boolean; onClick: () => void; isMobile: boolean }) {
  return (
    <button onClick={onClick} style={{
      position: 'relative', padding: isMobile ? '10px 6px' : '16px 10px',
      background: selected ? `${c.color}12` : 'rgba(255,255,255,.02)',
      border: `1px solid ${selected ? c.color : 'rgba(255,255,255,.07)'}`,
      borderRadius: 14, cursor: 'pointer', display: 'flex', flexDirection: 'column',
      alignItems: 'center', gap: isMobile ? 2 : 4, transition: 'all .2s ease', fontFamily: 'inherit',
      transform: selected ? 'translateY(-3px)' : 'none',
      boxShadow: selected ? `0 10px 28px ${c.color}1a` : 'none',
    }}>
      <div style={{ width: isMobile ? 36 : 50, height: isMobile ? 36 : 50, borderRadius: 14, background: `${c.color}1a`, border: `1px solid ${c.color}28`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: isMobile ? 18 : 26, color: c.color, marginBottom: isMobile ? 4 : 8 }}>{c.icon}</div>
      <span style={{ fontWeight: 800, fontSize: isMobile ? 11 : 15, color: selected ? '#fff' : '#555' }}>{c.symbol}</span>
      {!isMobile && <span style={{ fontSize: 10, color: '#33334a', marginTop: 2 }}>{c.name}</span>}
      {selected && <div style={{ position: 'absolute', top: 8, right: 8, width: 7, height: 7, borderRadius: '50%', background: c.color, boxShadow: `0 0 8px ${c.color}` }} />}
    </button>
  );
}

// ─── Sidebar rows ─────────────────────────────────────────────────────────────
function PriceRow({ cp }: { cp: CryptoPrice }) {
  const c = CRYPTOS.find(x => x.symbol === cp.symbol);
  const up = cp.change >= 0;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 0', borderBottom: '1px solid rgba(255,255,255,.04)' }}>
      <div style={{ width: 34, height: 34, borderRadius: 9, background: `${c?.color}18`, border: `1px solid ${c?.color}28`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 15, color: c?.color, flexShrink: 0 }}>{cp.icon}</div>
      <div style={{ flex: 1 }}>
        <div style={{ fontSize: 13, fontWeight: 700, color: '#e8e8f8' }}>{cp.symbol}</div>
        <div style={{ fontSize: 10, color: '#33334a' }}>{cp.name}</div>
      </div>
      <div style={{ textAlign: 'right' }}>
        <div style={{ fontSize: 13, fontWeight: 700, color: '#e8e8f8' }}>${cp.price.toLocaleString()}</div>
        <div style={{ fontSize: 10, fontWeight: 800, color: up ? '#00e5a0' : '#ff5e7a' }}>{up ? '▲' : '▼'} {Math.abs(cp.change).toFixed(2)}%</div>
      </div>
    </div>
  );
}

function TxRow({ tx }: { tx: Transaction }) {
  const c = CRYPTOS.find(x => x.symbol === tx.symbol);
  const sc: Record<TxStatus, string> = { COMPLETED: '#00e5a0', PENDING: '#f59e0b', FAILED: '#ff5e7a' };
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 0', borderBottom: '1px solid rgba(255,255,255,.04)' }}>
      <div style={{ width: 34, height: 34, borderRadius: 9, background: `${c?.color}18`, border: `1px solid ${c?.color}28`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 14, color: c?.color, flexShrink: 0 }}>{tx.icon}</div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 12, fontWeight: 700, color: '#00e5a0', fontFamily: "'Space Mono',monospace", whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>+{tx.amount.toFixed(5)} {tx.symbol}</div>
        <div style={{ fontSize: 10, color: '#33334a', display: 'flex', alignItems: 'center', gap: 5, marginTop: 2 }}>
          {tx.time}
          <span style={{ background: 'rgba(99,102,241,.15)', color: '#818cf8', fontSize: 9, padding: '2px 5px', borderRadius: 4, fontWeight: 700 }}>{tx.source}</span>
        </div>
      </div>
      <div style={{ textAlign: 'right', flexShrink: 0 }}>
        <div style={{ fontSize: 12, fontWeight: 700, color: '#e8e8f8' }}>${tx.usd.toFixed(2)}</div>
        <span style={{ fontSize: 9, fontWeight: 800, color: sc[tx.status], background: `${sc[tx.status]}12`, padding: '2px 6px', borderRadius: 4, display: 'inline-block', marginTop: 2 }}>{tx.status}</span>
      </div>
    </div>
  );
}

// ─── Redirect overlay (MoonPay) ───────────────────────────────────────────────
function RedirectOverlay() {
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(8,8,17,.97)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', zIndex: 999, gap: 20, padding: 24 }}>
      <div style={{ width: 56, height: 56, border: '3px solid rgba(0,229,160,.2)', borderTopColor: '#00e5a0', borderRadius: '50%', animation: 'spin .8s linear infinite' }} />
      <div style={{ textAlign: 'center' }}>
        <div style={{ fontSize: 18, fontWeight: 800, color: '#fff', marginBottom: 8 }}>Redirecting to MoonPay</div>
        <div style={{ fontSize: 12, color: '#33334a', maxWidth: 320, lineHeight: 1.6 }}>
          You'll complete KYC and enter your Visa/Mastercard details on MoonPay's secure page.<br />
          You'll be returned here automatically after payment.
        </div>
      </div>
      <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' as const, justifyContent: 'center' }}>
        {['MoonPay', 'PCI DSS', '160+ Countries', '256-bit SSL'].map(tag => (
          <span key={tag} style={{ fontSize: 10, fontWeight: 700, color: '#00e5a0', background: 'rgba(0,229,160,.08)', border: '1px solid rgba(0,229,160,.15)', borderRadius: 20, padding: '4px 10px' }}>{tag}</span>
        ))}
      </div>
    </div>
  );
}

// ─── Mobile sidebar toggle ────────────────────────────────────────────────────
function MobileSidebar({ prices, txns, open, onClose }: { prices: CryptoPrice[]; txns: Transaction[]; open: boolean; onClose: () => void }) {
  if (!open) return null;
  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 200 }}>
      <div onClick={onClose} style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,.7)' }} />
      <div style={{ position: 'absolute', bottom: 0, left: 0, right: 0, background: '#0d0d1a', borderTop: '1px solid rgba(255,255,255,.1)', borderRadius: '20px 20px 0 0', padding: '20px 16px', maxHeight: '80vh', overflowY: 'auto' }}>
        <div style={{ width: 36, height: 4, borderRadius: 2, background: 'rgba(255,255,255,.15)', margin: '0 auto 20px' }} />
        <div style={{ marginBottom: 20 }}>
          <div style={{ fontSize: 10, fontWeight: 800, color: '#22223a', letterSpacing: '1.5px', marginBottom: 10, fontFamily: "'Space Mono',monospace" }}>LIVE PRICES</div>
          {prices.map(cp => <PriceRow key={cp.symbol} cp={cp} />)}
        </div>
        <div>
          <div style={{ fontSize: 10, fontWeight: 800, color: '#22223a', letterSpacing: '1.5px', marginBottom: 10, fontFamily: "'Space Mono',monospace" }}>RECENT TXS</div>
          {txns.slice(0, 5).map(tx => <TxRow key={tx.id} tx={tx} />)}
        </div>
      </div>
    </div>
  );
}

// ─── Main ─────────────────────────────────────────────────────────────────────
export default function VisaToCrypto() {
  const isMobile = useIsMobile();
  const [step, setStep]           = useState<Step>(1);
  const [error, setError]         = useState('');
  const [loading, setLoading]     = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [nav, setNav]             = useState<'convert' | 'dashboard' | 'settings'>('convert');
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const [cryptoSymbol, setCryptoSymbol] = useState('BTC');
  const [amount, setAmount]             = useState('');
  const [wallet, setWallet]             = useState('');
  const [email, setEmail]               = useState('');
  const [fullName, setFullName]         = useState('');
  const [rate, setRate]                 = useState(FALLBACK.BTC);
  const [cryptoAmt, setCryptoAmt]       = useState(0);
  const [rateLoading, setRateLoading]   = useState(false);

  const [txId, setTxId]       = useState('');
  const [txTime, setTxTime]   = useState('');
  const [isoAuth, setIsoAuth] = useState<ISOAuthResult | null>(null);

  const [prices, setPrices] = useState<CryptoPrice[]>([
    { symbol: 'BTC',  name: 'Bitcoin',  icon: '₿', price: 67432, change:  2.03 },
    { symbol: 'ETH',  name: 'Ethereum', icon: 'Ξ', price:  2072, change:  1.14 },
    { symbol: 'SOL',  name: 'Solana',   icon: '◎', price:    84, change: -0.86 },
    { symbol: 'LTC',  name: 'Litecoin', icon: 'Ł', price:    53, change: -0.96 },
    { symbol: 'USDT', name: 'Tether',   icon: '₮', price:     1, change:  0.00 },
  ]);

  const [txns, setTxns] = useState<Transaction[]>([
    { id: 'VTC-ABX1', symbol: 'BTC',  icon: '₿', amount: 0.00412, usd: 277.62, status: 'COMPLETED', time: 'Today, 08:41', source: 'CARD' },
    { id: 'VTC-ETH2', symbol: 'ETH',  icon: 'Ξ', amount: 0.14230, usd: 561.00, status: 'COMPLETED', time: 'Today, 07:15', source: 'P2P'  },
    { id: 'VTC-USD3', symbol: 'USDT', icon: '₮', amount: 150.000, usd: 150.00, status: 'PENDING',   time: 'Yesterday',   source: 'CARD' },
  ]);

  const sel   = CRYPTOS.find(c => c.symbol === cryptoSymbol)!;
  const fee   = (parseFloat(amount) || 0) * 0.015;
  const total = (parseFloat(amount) || 0) + fee;

  // ── MoonPay return: pick up ?transactionId appended by MoonPay on redirect ──
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const transactionId = params.get('transactionId');
    if (!transactionId) return;

    // Clean URL immediately so refresh doesn't re-trigger
    window.history.replaceState({}, '', window.location.pathname);
    setVerifying(true);

    fetch('/api/moonpay/webhook?verify=1', {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ transactionId }),
    })
      .then(r => r.json())
      .then(data => {
        setVerifying(false);
        if (!data.success) {
          setError(data.error || 'Payment verification failed');
          return;
        }
        applyResult(transactionId, data);
      })
      .catch(() => {
        setVerifying(false);
        setError('Could not verify payment — contact support with ID: ' + transactionId);
      });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Live rate for selected crypto ────────────────────────────────────────────
  useEffect(() => {
    const run = async () => {
      setRateLoading(true);
      try {
        const res = await fetch(`/api/coinbase/price?productId=${sel.coinbaseId}`);
        const data = await res.json();
        setRate(data.price ? parseFloat(data.price) : FALLBACK[cryptoSymbol]);
      } catch { setRate(FALLBACK[cryptoSymbol]); }
      finally { setRateLoading(false); }
    };
    run();
    const t = setInterval(run, 30000);
    return () => clearInterval(t);
  }, [cryptoSymbol]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Live prices for sidebar ──────────────────────────────────────────────────
  useEffect(() => {
    const run = async () => {
      const up = await Promise.all(prices.map(async cp => {
        try {
          const cr = CRYPTOS.find(c => c.symbol === cp.symbol)!;
          const res = await fetch(`/api/coinbase/price?productId=${cr.coinbaseId}`);
          const d = await res.json();
          if (d.price) {
            const np = parseFloat(d.price);
            return { ...cp, price: np, change: parseFloat((((np - cp.price) / cp.price) * 100).toFixed(2)) };
          }
        } catch { /* keep existing */ }
        return cp;
      }));
      setPrices(up);
    };
    run();
    const t = setInterval(run, 60000);
    return () => clearInterval(t);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Derived crypto amount ────────────────────────────────────────────────────
  useEffect(() => {
    const a = parseFloat(amount);
    setCryptoAmt(!isNaN(a) && a > 0 && rate > 0 ? (a * 0.985) / rate : 0);
  }, [amount, rate]);

  // ── Step navigation ──────────────────────────────────────────────────────────
  const go1 = () => { if (!cryptoSymbol) return setError('Select a cryptocurrency'); setError(''); setStep(2); };
  const go2 = () => {
    if (!amount || parseFloat(amount) < 10) return setError('Minimum purchase is $10');
    const walletErr = validateWallet(cryptoSymbol, wallet);
    if (walletErr) return setError(walletErr);
    if (!email.includes('@')) return setError('Enter a valid email address');
    if (!fullName.trim()) return setError('Full name is required');
    setError(''); setStep(3);
  };

  // ── MoonPay payment: build URL → sign server-side → redirect ────────────────
  const pay = async () => {
    setError(''); setLoading(true);
    try {
      const returnUrl = `${window.location.origin}${window.location.pathname}`;
      const currencyCode = MOONPAY_CODES[cryptoSymbol] ?? cryptoSymbol.toLowerCase();

      const params = new URLSearchParams({
        apiKey:                process.env.NEXT_PUBLIC_MOONPAY_API_KEY!,
        currencyCode,
        walletAddress:         wallet,
        baseCurrencyCode:      'usd',
        baseCurrencyAmount:    total.toFixed(2),
        email,
        externalCustomerId:    email,
        externalTransactionId: `VTC-${Date.now()}`,
        returnUrl,
        lockAmount:            'true',  // skip MoonPay's amount screen (we collected it)
      });

      const unsignedUrl = `https://buy.moonpay.com?${params.toString()}`;

      // Sign the URL server-side (secret key never leaves the server)
      const signRes = await fetch('/api/moonpay/sign-url', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ url: unsignedUrl }),
      });
      const signData = await signRes.json();
      if (!signRes.ok || !signData.signedUrl) throw new Error(signData.error || 'URL signing failed');

      window.location.href = signData.signedUrl;
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Payment failed — please try again');
      setLoading(false);
    }
  };

  // ── Apply verified MoonPay result to state ───────────────────────────────────
  const applyResult = (transactionId: string, data: Record<string, string>) => {
    setIsoAuth({
      authCode:      data.authCode      || '————',
      responseCode:  data.responseCode  || '00',
      responseLabel: data.responseLabel || 'Approved',
      isoSTAN:       data.isoSTAN       || '——',
      isoRRN:        data.isoRRN        || '——',
      cardType:      data.cardType      || 'VISA',
      cardBin:       data.cardBin       || '424242',
      cardLast4:     data.cardLast4     || '4242',
      cardBank:      data.cardBank      || '—',
      channel:       data.channel       || 'card',
      cryptoTxHash:  data.cryptoTxHash  || '',
      cryptoStatus:  data.cryptoStatus  || 'dispatched',
      moonpayRef:    data.moonpayRef    || transactionId,
      paidAt:        data.paidAt        || new Date().toISOString(),
    });
    if (data.cryptoSymbol) setCryptoSymbol(data.cryptoSymbol);
    if (data.cryptoAmount) setCryptoAmt(parseFloat(data.cryptoAmount));
    if (data.walletAddress) setWallet(data.walletAddress);
    if (data.email) setEmail(data.email);
    setTxId('VTC-' + transactionId.slice(-8).toUpperCase());
    setTxTime(new Date(data.paidAt).toLocaleString());
    setStep(4);
    setTxns(prev => [{
      id:     transactionId.slice(-8).toUpperCase(),
      symbol: data.cryptoSymbol || cryptoSymbol,
      icon:   CRYPTOS.find(c => c.symbol === (data.cryptoSymbol || cryptoSymbol))?.icon || '₿',
      amount: parseFloat(data.cryptoAmount || '0'),
      usd:    total || 0,
      status: 'COMPLETED',
      time:   'Just now',
      source: 'CARD',
    }, ...prev.slice(0, 4)]);
  };

  const reset = () => {
    setStep(1); setAmount(''); setWallet(''); setEmail('');
    setFullName(''); setTxId(''); setIsoAuth(null);
    setError(''); setLoading(false);
  };

  const cardPad = isMobile ? 16 : 28;
  const inp: React.CSSProperties = {
    width: '100%', padding: '12px 14px',
    background: 'rgba(255,255,255,.03)', border: '1px solid rgba(255,255,255,.08)',
    borderRadius: 11, fontSize: 14, color: '#e8e8f8',
    fontFamily: "'Space Grotesk',sans-serif", transition: 'all .2s',
  };
  const lbl: React.CSSProperties = {
    display: 'block', fontSize: 10, fontWeight: 800, color: '#33334a',
    letterSpacing: '1px', textTransform: 'uppercase', marginBottom: 6,
    fontFamily: "'Space Mono',monospace",
  };

  return (
    <div style={{ minHeight: '100vh', background: '#080811', display: 'flex', justifyContent: 'center', fontFamily: "'Space Grotesk',sans-serif", position: 'relative', overflow: 'hidden' }}>
      {(loading || verifying) && <RedirectOverlay />}
      <div style={{ position: 'fixed', width: 600, height: 600, borderRadius: '50%', background: 'radial-gradient(circle,rgba(0,229,160,.06) 0%,transparent 70%)', top: -150, left: -150, pointerEvents: 'none', animation: 'blobF 12s ease-in-out infinite' }} />
      <div style={{ position: 'fixed', width: 500, height: 500, borderRadius: '50%', background: 'radial-gradient(circle,rgba(99,102,241,.06) 0%,transparent 70%)', bottom: -100, right: -100, pointerEvents: 'none', animation: 'blobF 15s ease-in-out infinite reverse' }} />

      <div style={{ width: '100%', maxWidth: 1100, display: 'flex', flexDirection: 'column', position: 'relative', zIndex: 1 }}>

        {/* ── Nav ── */}
        <nav style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: isMobile ? '0 14px' : '0 24px', height: isMobile ? 52 : 60, background: 'rgba(10,10,20,.92)', borderBottom: '1px solid rgba(255,255,255,.05)', backdropFilter: 'blur(20px)', flexShrink: 0, position: 'sticky', top: 0, zIndex: 100 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <svg width="20" height="20" viewBox="0 0 22 22" fill="none" style={{ flexShrink: 0 }}>
              <polygon points="11,2 20,7 20,15 11,20 2,15 2,7" stroke="#00e5a0" strokeWidth="1.5" fill="none" />
              <polygon points="11,6 16,9 16,13 11,16 6,13 6,9" fill="#00e5a0" opacity=".35" />
            </svg>
            <span style={{ fontSize: isMobile ? 14 : 17, fontWeight: 800, color: '#fff', letterSpacing: '-.5px' }}>VisaToCrypto</span>
            {!isMobile && <span style={{ fontSize: 9, fontWeight: 800, background: 'rgba(0,229,160,.12)', color: '#00e5a0', padding: '3px 8px', borderRadius: 5, letterSpacing: '1px', border: '1px solid rgba(0,229,160,.2)' }}>ISO 8583</span>}
          </div>

          {!isMobile && (
            <div style={{ display: 'flex', gap: 2 }}>
              {(['convert', 'dashboard', 'settings'] as const).map(item => (
                <button key={item} style={{ padding: '6px 14px', background: nav === item ? 'rgba(255,255,255,.07)' : 'none', border: 'none', color: nav === item ? '#e8e8f8' : '#22223a', fontSize: 12, cursor: 'pointer', borderRadius: 8, fontWeight: 600, fontFamily: 'inherit', transition: 'all .2s' }} onClick={() => setNav(item)}>
                  {item === 'convert' ? '⟳ Convert' : item === 'dashboard' ? '◫ Dashboard' : '⚙ Settings'}
                </button>
              ))}
            </div>
          )}

          <div style={{ display: 'flex', alignItems: 'center', gap: isMobile ? 8 : 12 }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 10, fontWeight: 800, color: '#00e5a0', background: 'rgba(0,229,160,.08)', padding: '4px 10px', borderRadius: 20, border: '1px solid rgba(0,229,160,.12)', letterSpacing: '1px' }}>
              <span style={{ width: 6, height: 6, borderRadius: '50%', background: '#00e5a0', animation: 'pulse 2s ease-in-out infinite', display: 'inline-block' }} />
              LIVE
            </span>
            {isMobile && (
              <button onClick={() => setSidebarOpen(true)} style={{ background: 'rgba(255,255,255,.06)', border: '1px solid rgba(255,255,255,.1)', borderRadius: 8, padding: '5px 10px', color: '#e8e8f8', fontSize: 11, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>
                📊 Prices
              </button>
            )}
          </div>
        </nav>

        <div style={{ display: 'flex', flex: 1, minHeight: 0 }}>
          {/* ── Main ── */}
          <main style={{ flex: 1, padding: isMobile ? '16px 14px' : '28px 24px', overflowY: 'auto', minWidth: 0 }}>

            {/* Progress */}
            <div style={{ display: 'flex', alignItems: 'center', marginBottom: isMobile ? 16 : 24 }}>
              {([1, 2, 3, 4] as Step[]).map((n, i) => (
                <Fragment key={n}>
                  <StepDot n={n} cur={step} isMobile={isMobile} />
                  {i < 3 && <div style={{ flex: 1, height: 2, borderRadius: 1, marginBottom: isMobile ? 14 : 20, transition: 'background .4s', background: step > n ? 'linear-gradient(90deg,#00e5a0,#00c07a)' : 'rgba(255,255,255,.04)' }} />}
                </Fragment>
              ))}
            </div>

            {/* Security bar */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: 'rgba(255,255,255,.02)', border: '1px solid rgba(255,255,255,.05)', borderRadius: 8, padding: isMobile ? '7px 10px' : '8px 14px', marginBottom: isMobile ? 12 : 18, fontSize: isMobile ? 9 : 11, color: '#22223a', fontWeight: 600, overflow: 'hidden' }}>
              <span>🔐</span>
              <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>256-bit SSL · PCI DSS · MoonPay · ISO 8583 · 160+ Countries</span>
            </div>

            {/* Error */}
            {error && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, background: 'rgba(255,94,122,.08)', border: '1px solid rgba(255,94,122,.2)', borderRadius: 10, padding: '12px 14px', color: '#ff5e7a', fontSize: 13, marginBottom: 16, fontWeight: 600 }}>
                <span>⚠</span>
                <span style={{ flex: 1 }}>{error}</span>
                <button style={{ background: 'none', border: 'none', color: '#ff5e7a', cursor: 'pointer', fontFamily: 'inherit', fontSize: 14 }} onClick={() => setError('')}>✕</button>
              </div>
            )}

            {/* ── STEP 1 ── */}
            {step === 1 && (
              <div style={{ background: 'rgba(255,255,255,.02)', border: '1px solid rgba(255,255,255,.07)', borderRadius: 20, padding: cardPad, animation: 'fadeUp .3s ease', marginBottom: 16 }}>
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 20 }}>
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
                    <span style={{ fontFamily: "'Space Mono',monospace", fontSize: 11, fontWeight: 700, color: '#22223a', background: 'rgba(255,255,255,.04)', border: '1px solid rgba(255,255,255,.08)', borderRadius: 8, padding: '5px 9px', flexShrink: 0, marginTop: 2 }}>01</span>
                    <div>
                      <h2 style={{ fontSize: isMobile ? 17 : 20, fontWeight: 900, color: '#fff', letterSpacing: '-.5px', lineHeight: 1.2 }}>Select Asset</h2>
                      <p style={{ fontSize: 12, color: '#33334a', marginTop: 4 }}>Choose the cryptocurrency you want to buy</p>
                    </div>
                  </div>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5,1fr)', gap: isMobile ? 6 : 10, marginBottom: 20 }}>
                  {CRYPTOS.map(c => <AssetBtn key={c.symbol} c={c} selected={cryptoSymbol === c.symbol} onClick={() => setCryptoSymbol(c.symbol)} isMobile={isMobile} />)}
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'rgba(0,229,160,.04)', border: '1px solid rgba(0,229,160,.1)', borderRadius: 12, padding: isMobile ? '12px 14px' : '14px 16px', marginBottom: 20, flexWrap: 'wrap' as const, gap: 8 }}>
                  <span style={{ fontSize: 10, color: '#33334a', fontWeight: 700, letterSpacing: '.5px', textTransform: 'uppercase' as const }}>Live Rate · Coinbase</span>
                  {rateLoading
                    ? <span style={{ fontSize: 13, color: '#33334a' }}>Fetching…</span>
                    : <span style={{ fontSize: isMobile ? 13 : 15, fontWeight: 900, color: '#00e5a0', fontFamily: "'Space Mono',monospace" }}>1 {cryptoSymbol} = ${rate.toLocaleString()}</span>
                  }
                </div>
                <button style={{ width: '100%', padding: '15px 24px', background: 'linear-gradient(135deg,#6366f1,#8b5cf6)', color: '#fff', border: 'none', borderRadius: 12, fontSize: 15, fontWeight: 800, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, boxShadow: '0 4px 20px rgba(99,102,241,.25)', fontFamily: 'inherit' }} onClick={go1}>
                  Continue with {cryptoSymbol} →
                </button>
              </div>
            )}

            {/* ── STEP 2 ── */}
            {step === 2 && (
              <div style={{ background: 'rgba(255,255,255,.02)', border: '1px solid rgba(255,255,255,.07)', borderRadius: 20, padding: cardPad, animation: 'fadeUp .3s ease', marginBottom: 16 }}>
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 20 }}>
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
                    <span style={{ fontFamily: "'Space Mono',monospace", fontSize: 11, fontWeight: 700, color: '#22223a', background: 'rgba(255,255,255,.04)', border: '1px solid rgba(255,255,255,.08)', borderRadius: 8, padding: '5px 9px', flexShrink: 0, marginTop: 2 }}>02</span>
                    <div>
                      <h2 style={{ fontSize: isMobile ? 17 : 20, fontWeight: 900, color: '#fff', letterSpacing: '-.5px', lineHeight: 1.2 }}>Amount & Details</h2>
                      <p style={{ fontSize: 12, color: '#33334a', marginTop: 4 }}>How much USD and where to deliver</p>
                    </div>
                  </div>
                  <div style={{ padding: '6px 12px', borderRadius: 8, background: `${sel.color}15`, border: `1px solid ${sel.color}28`, color: sel.color, fontSize: 14, fontWeight: 800, flexShrink: 0 }}>{sel.icon} {cryptoSymbol}</div>
                </div>

                <div style={{ marginBottom: 18 }}>
                  <label style={lbl}>You Pay (USD)</label>
                  <div style={{ display: 'flex', alignItems: 'center', background: 'rgba(255,255,255,.03)', border: '1px solid rgba(255,255,255,.1)', borderRadius: 14, padding: '6px 16px', gap: 8 }}>
                    <span style={{ fontSize: isMobile ? 22 : 30, color: '#33334a', fontWeight: 800 }}>$</span>
                    <input style={{ flex: 1, background: 'none', border: 'none', fontSize: isMobile ? 28 : 38, fontWeight: 900, color: '#fff', fontFamily: "'Space Grotesk',sans-serif", letterSpacing: '-1px', outline: 'none', minWidth: 0 }} type="number" placeholder="0.00" min="10" value={amount} onChange={e => setAmount(e.target.value)} />
                    <span style={{ fontSize: 13, fontWeight: 800, color: '#33334a', background: 'rgba(255,255,255,.06)', padding: '5px 10px', borderRadius: 8, flexShrink: 0 }}>USD</span>
                  </div>
                  {parseFloat(amount) > 0 && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 10, padding: '10px 14px', background: 'rgba(0,229,160,.05)', borderRadius: 10, fontSize: 13, color: '#555' }}>
                      <span>≈ You receive</span>
                      <span style={{ color: '#00e5a0', fontWeight: 900, fontFamily: "'Space Mono',monospace", fontSize: isMobile ? 13 : 16 }}><Count to={cryptoAmt} dec={8} /> {cryptoSymbol}</span>
                    </div>
                  )}
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr', gap: 12, marginBottom: 14 }}>
                  <div><label style={lbl}>Full Name</label><input style={inp} placeholder="John Doe" value={fullName} onChange={e => setFullName(e.target.value)} /></div>
                  <div><label style={lbl}>Email</label><input style={inp} type="email" placeholder="you@email.com" value={email} onChange={e => setEmail(e.target.value)} /></div>
                </div>

                <div style={{ marginBottom: 14 }}>
                  <label style={lbl}>{cryptoSymbol} Destination Wallet</label>
                  <input style={inp} placeholder={sel.placeholder} value={wallet} onChange={e => setWallet(e.target.value)} />
                  <span style={{ fontSize: 10, color: '#22223a', marginTop: 4, display: 'block' }}>
                    ⚠{' '}
                    {cryptoSymbol === 'BTC'  && 'Must start with 1, 3, or bc1'}
                    {cryptoSymbol === 'ETH'  && 'Must start with 0x + 40 hex chars'}
                    {cryptoSymbol === 'SOL'  && 'Must be 32–44 base58 characters'}
                    {cryptoSymbol === 'LTC'  && 'Must start with L, M, or ltc1'}
                    {cryptoSymbol === 'USDT' && 'ERC-20: must start with 0x + 40 hex chars'}
                    {' · Irreversible'}
                  </span>
                </div>

                {parseFloat(amount) >= 10 && (
                  <div style={{ background: 'rgba(255,255,255,.02)', border: '1px solid rgba(255,255,255,.06)', borderRadius: 12, padding: 14, marginBottom: 18 }}>
                    {[['Purchase amount', `$${parseFloat(amount).toFixed(2)}`, '#e8e8f8'], ['Platform fee (1.5%)', `+$${fee.toFixed(2)}`, '#ff5e7a']].map(([k, v, c]) => (
                      <div key={k} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: '#555', marginBottom: 8, fontWeight: 500 }}>
                        <span>{k}</span><span style={{ color: c }}>{v}</span>
                      </div>
                    ))}
                    <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px solid rgba(255,255,255,.06)', paddingTop: 10, marginTop: 4 }}>
                      <span style={{ fontWeight: 700, color: '#e8e8f8' }}>Total charged</span>
                      <span style={{ fontWeight: 900, color: '#fff', fontSize: 16 }}>${total.toFixed(2)} USD</span>
                    </div>
                  </div>
                )}

                <div style={{ display: 'flex', gap: 12, alignItems: 'stretch' }}>
                  <button style={{ padding: '14px 16px', background: 'rgba(255,255,255,.04)', color: '#555', border: '1px solid rgba(255,255,255,.08)', borderRadius: 12, fontSize: 13, fontWeight: 700, cursor: 'pointer', flexShrink: 0, fontFamily: 'inherit' }} onClick={() => setStep(1)}>← Back</button>
                  <button style={{ flex: 1, padding: '15px 24px', background: 'linear-gradient(135deg,#6366f1,#8b5cf6)', color: '#fff', border: 'none', borderRadius: 12, fontSize: 15, fontWeight: 800, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, fontFamily: 'inherit' }} onClick={go2}>Review Order →</button>
                </div>
              </div>
            )}

            {/* ── STEP 3 ── */}
            {step === 3 && (
              <div style={{ background: 'rgba(255,255,255,.02)', border: '1px solid rgba(255,255,255,.07)', borderRadius: 20, padding: cardPad, animation: 'fadeUp .3s ease', marginBottom: 16 }}>
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 20 }}>
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
                    <span style={{ fontFamily: "'Space Mono',monospace", fontSize: 11, fontWeight: 700, color: '#22223a', background: 'rgba(255,255,255,.04)', border: '1px solid rgba(255,255,255,.08)', borderRadius: 8, padding: '5px 9px', flexShrink: 0, marginTop: 2 }}>03</span>
                    <div>
                      <h2 style={{ fontSize: isMobile ? 17 : 20, fontWeight: 900, color: '#fff', letterSpacing: '-.5px', lineHeight: 1.2 }}>Review & Confirm</h2>
                      <p style={{ fontSize: 12, color: '#33334a', marginTop: 4 }}>You'll complete KYC and pay on MoonPay's secure page</p>
                    </div>
                  </div>
                </div>

                {/* Order summary */}
                <div style={{ background: 'rgba(255,255,255,.02)', border: '1px solid rgba(255,255,255,.07)', borderRadius: 14, padding: isMobile ? 14 : 20, marginBottom: 16 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 16, paddingBottom: 14, borderBottom: '1px solid rgba(255,255,255,.05)' }}>
                    <div style={{ width: isMobile ? 48 : 60, height: isMobile ? 48 : 60, borderRadius: 16, background: `${sel.color}1a`, border: `2px solid ${sel.color}35`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: isMobile ? 24 : 30, color: sel.color, flexShrink: 0 }}>{sel.icon}</div>
                    <div>
                      <div style={{ fontSize: isMobile ? 20 : 26, fontWeight: 900, color: '#fff', fontFamily: "'Space Mono',monospace" }}>{cryptoAmt.toFixed(isMobile ? 6 : 8)}</div>
                      <div style={{ fontSize: 13, color: '#33334a', marginTop: 2 }}>{sel.name}</div>
                    </div>
                  </div>
                  {[
                    ['You pay',  `$${total.toFixed(2)} USD`],
                    ['Rate',     `1 ${cryptoSymbol} = $${rate.toLocaleString()}`],
                    ['Wallet',   wallet.length > 18 ? `${wallet.slice(0, 10)}…${wallet.slice(-6)}` : wallet],
                    ['Email',    email],
                    ['Name',     fullName],
                  ].map(([k, v]) => (
                    <div key={k} style={{ display: 'flex', justifyContent: 'space-between', padding: '7px 0', borderBottom: '1px solid rgba(255,255,255,.04)', fontSize: 13 }}>
                      <span style={{ color: '#33334a', flexShrink: 0, marginRight: 8 }}>{k}</span>
                      <span style={{ color: '#e8e8f8', fontWeight: 700, textAlign: 'right', wordBreak: 'break-all' }}>{v}</span>
                    </div>
                  ))}
                </div>

                {/* What happens next */}
                <div style={{ background: 'rgba(99,102,241,.05)', border: '1px solid rgba(99,102,241,.15)', borderRadius: 14, padding: isMobile ? 14 : 18, marginBottom: 14 }}>
                  <div style={{ fontSize: 10, fontWeight: 800, color: '#c4b5fd', marginBottom: 12, letterSpacing: '1px' }}>WHAT HAPPENS NEXT</div>
                  {[
                    ['1', 'Redirect to MoonPay',    'Complete KYC and enter your Visa/MC on MoonPay\'s secure page'],
                    ['2', 'Bank Authorization',      'Your bank processes MTI 0100 → 0110, returns Field 38 auth code'],
                    ['3', 'Funds Captured',          'MTI 0200 debits your card; MoonPay confirms settlement'],
                    ['4', 'Crypto Dispatched',       `${cryptoAmt.toFixed(6)} ${cryptoSymbol} sent to your wallet on-chain`],
                  ].map(([n, label, desc]) => (
                    <div key={n} style={{ display: 'flex', alignItems: 'flex-start', gap: 10, marginBottom: n !== '4' ? 10 : 0 }}>
                      <div style={{ width: 22, height: 22, borderRadius: '50%', background: 'rgba(99,102,241,.2)', border: '1px solid rgba(99,102,241,.3)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, fontWeight: 900, color: '#818cf8', flexShrink: 0 }}>{n}</div>
                      <div>
                        <div style={{ fontSize: 12, fontWeight: 700, color: '#e8e8f8' }}>{label}</div>
                        <div style={{ fontSize: 10, color: '#33334a', marginTop: 2 }}>{desc}</div>
                      </div>
                    </div>
                  ))}
                </div>

                {/* MoonPay trust badge */}
                <div style={{ background: 'rgba(0,229,160,.04)', border: '1px solid rgba(0,229,160,.12)', borderRadius: 12, padding: '12px 14px', marginBottom: 18, display: 'flex', gap: 10, alignItems: 'flex-start', fontSize: 11, color: '#33334a', lineHeight: 1.6 }}>
                  <span style={{ fontSize: 16, flexShrink: 0 }}>🛡</span>
                  <span>We never see your card number. All card processing and KYC is handled by <strong style={{ color: '#00e5a0' }}>MoonPay</strong> (PCI DSS, 160+ countries, MiCA-authorized).</span>
                </div>

                <div style={{ display: 'flex', gap: 12, alignItems: 'stretch', marginBottom: 10 }}>
                  <button style={{ padding: '14px 16px', background: 'rgba(255,255,255,.04)', color: '#555', border: '1px solid rgba(255,255,255,.08)', borderRadius: 12, fontSize: 13, fontWeight: 700, cursor: 'pointer', flexShrink: 0, fontFamily: 'inherit' }} onClick={() => setStep(2)}>← Back</button>
                  <button
                    style={{ flex: 1, padding: '15px 20px', background: 'linear-gradient(135deg,#6366f1,#8b5cf6)', color: '#fff', border: 'none', borderRadius: 12, fontSize: isMobile ? 13 : 15, fontWeight: 800, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, fontFamily: 'inherit', opacity: loading ? 0.6 : 1 }}
                    onClick={pay}
                    disabled={loading}
                  >
                    {loading
                      ? <><span style={{ display: 'inline-block', width: 14, height: 14, border: '2px solid rgba(255,255,255,.3)', borderTopColor: 'white', borderRadius: '50%', animation: 'spin .7s linear infinite', flexShrink: 0 }} />Signing…</>
                      : <>Pay ${total.toFixed(2)} via MoonPay →</>
                    }
                  </button>
                </div>
                <p style={{ textAlign: 'center', fontSize: 10, color: '#1a1a30', lineHeight: 1.5 }}>Redirected to MoonPay · Card details never touch this server</p>
              </div>
            )}

            {/* ── STEP 4 ── */}
            {step === 4 && (
              <div style={{ background: 'rgba(255,255,255,.02)', border: '1px solid rgba(255,255,255,.07)', borderRadius: 20, padding: cardPad, animation: 'fadeUp .3s ease', marginBottom: 16 }}>
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, marginBottom: 22, textAlign: 'center' }}>
                  <div style={{ width: 68, height: 68, borderRadius: '50%', background: 'rgba(0,229,160,.08)', border: '2px solid rgba(0,229,160,.3)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 30, color: '#00e5a0' }}>✓</div>
                  <h2 style={{ color: '#00e5a0', fontWeight: 900, fontSize: isMobile ? 19 : 22, margin: 0 }}>Payment Authorized</h2>
                  <p style={{ color: '#33334a', fontSize: 13, margin: 0 }}>Bank issued Field 38 · {cryptoSymbol} is being dispatched</p>
                </div>

                {isoAuth && <ISOAuth auth={isoAuth} isMobile={isMobile} />}

                <div style={{ background: 'rgba(255,255,255,.02)', border: '1px solid rgba(255,255,255,.07)', borderRadius: 14, padding: isMobile ? 14 : 16, marginBottom: 14 }}>
                  <div style={{ fontSize: 10, fontWeight: 800, color: '#22223a', letterSpacing: '1.5px', fontFamily: "'Space Mono',monospace", marginBottom: 12 }}>TRANSACTION RECEIPT</div>
                  {[
                    ['Transaction ID',    txId,                                                                                      '#818cf8'],
                    ['MoonPay Ref',       isoAuth?.moonpayRef ?? '——',                                                              '#c4b5fd'],
                    ['Field 38 (Issuer)', isoAuth?.authCode   ?? '————',                                                            '#00e5a0'],
                    ['Field 39',         `${isoAuth?.responseCode ?? '00'} — ${isoAuth?.responseLabel ?? 'Approved'}`,              '#00e5a0'],
                    ['Amount Charged',   `$${total.toFixed(2)} USD`,                                                                '#e8e8f8'],
                    ['Crypto Sent',      `${cryptoAmt.toFixed(isMobile ? 6 : 8)} ${cryptoSymbol}`,                                 '#00e5a0'],
                    ['Destination',      wallet ? `${wallet.slice(0, 10)}…${wallet.slice(-6)}` : '—',                              '#e8e8f8'],
                    ['Email',            email,                                                                                     '#e8e8f8'],
                    ['Time',             txTime,                                                                                    '#e8e8f8'],
                  ].map(([k, v, c]) => (
                    <div key={k} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '7px 0', borderBottom: '1px solid rgba(255,255,255,.04)', gap: 8 }}>
                      <span style={{ fontSize: 11, color: '#33334a', fontWeight: 600, flexShrink: 0 }}>{k}</span>
                      <span style={{ fontSize: 12, fontWeight: 700, color: c as string, fontFamily: ['Transaction ID', 'MoonPay Ref', 'Field 38 (Issuer)'].includes(k) ? "'Space Mono',monospace" : 'inherit', textAlign: 'right', wordBreak: 'break-all' }}>{v}</span>
                    </div>
                  ))}
                </div>

                <div style={{ display: 'flex', gap: 10, background: 'rgba(245,158,11,.05)', border: '1px solid rgba(245,158,11,.12)', borderRadius: 10, padding: '12px 14px', fontSize: 12, color: '#666', lineHeight: 1.5, marginBottom: 18 }}>
                  <span>⏱</span>
                  <span>On-chain delivery in <strong style={{ color: '#fff' }}>2–10 minutes</strong>. Confirmation sent to <strong style={{ color: '#fff' }}>{email}</strong>.</span>
                </div>

                <button style={{ width: '100%', padding: '15px 24px', background: 'linear-gradient(135deg,#6366f1,#8b5cf6)', color: '#fff', border: 'none', borderRadius: 12, fontSize: 15, fontWeight: 800, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, fontFamily: 'inherit' }} onClick={reset}>＋ New Transaction</button>
              </div>
            )}

            <p style={{ textAlign: 'center', color: '#11111e', fontSize: 10, marginTop: 20, fontFamily: "'Space Mono',monospace" }}>
              VisaToCrypto · MoonPay · ISO 8583 · PCI DSS
            </p>
          </main>

          {/* Desktop Sidebar */}
          {!isMobile && (
            <aside style={{ width: 290, flexShrink: 0, background: 'rgba(8,8,17,.9)', borderLeft: '1px solid rgba(255,255,255,.05)', padding: '20px 14px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ background: 'rgba(255,255,255,.02)', borderRadius: 14, padding: 14, border: '1px solid rgba(255,255,255,.05)' }}>
                <div style={{ fontSize: 10, fontWeight: 800, color: '#22223a', letterSpacing: '1.5px', marginBottom: 10, fontFamily: "'Space Mono',monospace" }}>LIVE PRICES</div>
                {prices.map(cp => <PriceRow key={cp.symbol} cp={cp} />)}
              </div>
              <div style={{ background: 'rgba(255,255,255,.02)', borderRadius: 14, padding: 14, border: '1px solid rgba(255,255,255,.05)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                  <span style={{ fontSize: 10, fontWeight: 800, color: '#22223a', letterSpacing: '1.5px', fontFamily: "'Space Mono',monospace" }}>RECENT TXS</span>
                  <span style={{ fontSize: 10, color: '#22223a', fontFamily: "'Space Mono',monospace" }}>{txns.length} total</span>
                </div>
                {txns.slice(0, 5).map(tx => <TxRow key={tx.id} tx={tx} />)}
              </div>
            </aside>
          )}
        </div>
      </div>

      {isMobile && <MobileSidebar prices={prices} txns={txns} open={sidebarOpen} onClose={() => setSidebarOpen(false)} />}

      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Space+Mono:wght@400;700&family=Space+Grotesk:wght@400;500;600;700;800;900&display=swap');
        @keyframes spin   { to { transform:rotate(360deg); } }
        @keyframes fadeUp { from{opacity:0;transform:translateY(14px);}to{opacity:1;transform:translateY(0);} }
        @keyframes pulse  { 0%,100%{opacity:1;}50%{opacity:.3;} }
        @keyframes blobF  { 0%,100%{transform:translate(0,0) scale(1);}50%{transform:translate(20px,-20px) scale(1.05);} }
        *{box-sizing:border-box;margin:0;padding:0;}
        input[type=number]::-webkit-inner-spin-button{-webkit-appearance:none;}
        input:focus{outline:none!important;border-color:rgba(99,102,241,.5)!important;}
        button:disabled{cursor:not-allowed;opacity:.5;}
        ::-webkit-scrollbar{width:4px;}::-webkit-scrollbar-thumb{background:#1a1a2e;border-radius:4px;}
        html{-webkit-text-size-adjust:100%;}
      `}</style>
    </div>
  );
}
const crypto = require('crypto');

const SAFEPAY_SANDBOX_HOST = 'https://sandbox.api.getsafepay.com';

function getPaymentMode() {
  return (process.env.PAYMENT_MODE || 'mock').toLowerCase() === 'safepay' ? 'safepay' : 'mock';
}

function getSafepayClient() {
  const SafepayCore = require('@sfpy/node-core');
  const secretKey = process.env.SAFEPAY_SECRET_KEY;
  const apiKey = process.env.SAFEPAY_API_KEY;
  if (!secretKey || !apiKey) {
    throw new Error('SAFEPAY_API_KEY and SAFEPAY_SECRET_KEY must be set when PAYMENT_MODE=safepay.');
  }
  return {
    apiKey,
    secretKey,
    sdk: SafepayCore(secretKey, {
      authType: 'secret',
      host: SAFEPAY_SANDBOX_HOST,
    }),
  };
}

async function createPaymentSession({ ticket, publicBaseUrl }) {
  const mode = getPaymentMode();
  if (mode === 'mock') {
    const tracker = `mock_${crypto.randomUUID()}`;
    const checkoutUrl = `${publicBaseUrl}/api/payments/mock-checkout/${encodeURIComponent(tracker)}`;
    return { provider: 'mock', tracker, checkoutUrl };
  }

  const { apiKey, secretKey, sdk } = getSafepayClient();
  const amountInPaisa = Math.round(ticket.amountPKR * 100);

  const sessionRes = await fetch(`${SAFEPAY_SANDBOX_HOST}/order/payments/v3/`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-SFPY-MERCHANT-SECRET': secretKey,
    },
    body: JSON.stringify({
      merchant_api_key: apiKey,
      intent: 'CYBERSOURCE',
      mode: 'payment',
      entry_mode: 'raw',
      currency: 'PKR',
      amount: amountInPaisa,
      metadata: { source: 'mobile', order_id: String(ticket._id) },
      include_fees: false,
    }),
  });

  const sessionJson = await sessionRes.json();
  const tracker = sessionJson?.data?.tracker?.token;
  if (!sessionRes.ok || !tracker) {
    throw new Error(`Safepay session error: ${JSON.stringify(sessionJson)}`);
  }

  const passportRes = await fetch(`${SAFEPAY_SANDBOX_HOST}/client/passport/v1/token`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-SFPY-MERCHANT-SECRET': secretKey,
    },
  });

  const passportJson = await passportRes.json();
  const tbt = passportJson?.data;
  if (!passportRes.ok || typeof tbt !== 'string') {
    throw new Error(`Safepay passport error: ${JSON.stringify(passportJson)}`);
  }

  const checkoutUrl = sdk.checkouts.payment.create({
    tracker,
    tbt,
    source: 'mobile',
    order_id: String(ticket._id),
    redirect_url: `${publicBaseUrl}/api/payments/callback?tracker=${encodeURIComponent(tracker)}`,
    cancel_url: `${publicBaseUrl}/api/payments/cancel?tracker=${encodeURIComponent(tracker)}`,
  });

  return { provider: 'safepay', tracker, checkoutUrl };
}

async function verifyPaymentSession(ticket) {
  if (ticket.paymentProvider === 'mock') {
    return { isPaid: ticket.mockPaid === true, state: ticket.mockPaid ? 'TRACKER_ENDED' : 'PENDING' };
  }

  const { secretKey } = getSafepayClient();
  const res = await fetch(
    `${SAFEPAY_SANDBOX_HOST}/reporter/api/v1/payments/${encodeURIComponent(ticket.paymentRef)}`,
    {
      method: 'GET',
      headers: { 'X-SFPY-MERCHANT-SECRET': secretKey },
    }
  );

  const json = await res.json();
  if (!res.ok) {
    throw new Error(`Safepay verify error: ${JSON.stringify(json)}`);
  }
  const state = json?.data?.tracker?.state || 'UNKNOWN';
  return { isPaid: state === 'TRACKER_ENDED', state };
}

module.exports = { getPaymentMode, createPaymentSession, verifyPaymentSession };

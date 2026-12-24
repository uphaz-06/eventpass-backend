const express = require('express');
const crypto = require('crypto');
const mongoose = require('mongoose');
const Event = require('../models/Event');
const Ticket = require('../models/Ticket');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const { getPaymentMode, createPaymentSession, verifyPaymentSession } = require('../services/payment');

const router = express.Router();

function getBaseUrl(req) {
  if (process.env.PUBLIC_BASE_URL) {
    return process.env.PUBLIC_BASE_URL.replace(/\/$/, '');
  }
  return `${req.protocol}://${req.get('host')}`;
}

function escapeHtml(str) {
  const amp = String.fromCharCode(38);
  const map = {
    '&': amp + 'amp;',
    '<': amp + 'lt;',
    '>': amp + 'gt;',
    '"': amp + 'quot;',
    "'": amp + '#39;',
  };
  return String(str).replace(/[&<>"']/g, (c) => map[c]);
}

router.post('/initiate', requireAuth, async (req, res) => {
  let ticket = null;
  try {
    const { eventId } = req.body;
    const quantity = Number(req.body.quantity || 1);

    if (!mongoose.isValidObjectId(eventId)) {
      return res.status(400).json({ message: 'Invalid event ID.' });
    }
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 5) {
      return res.status(400).json({ message: 'Quantity must be an integer between 1 and 5.' });
    }
    const event = await Event.findById(eventId);
    if (!event) {
      return res.status(404).json({ message: 'Event not found.' });
    }
    if (event.availableSeats < quantity) {
      return res.status(409).json({ message: 'Not enough seats remaining.' });
    }

    const amountPKR = event.pricePKR * quantity;
    const provider = getPaymentMode();

    ticket = await Ticket.create({
      userId: req.user.id,
      eventId: event._id,
      quantity,
      amountPKR,
      paymentProvider: provider,
      paymentStatus: 'PENDING',
      status: 'PENDING',
    });

    const session = await createPaymentSession({ ticket, publicBaseUrl: getBaseUrl(req) });
    ticket.paymentRef = session.tracker;
    await ticket.save();

    return res.status(201).json({
      ticketId: String(ticket._id),
      tracker: session.tracker,
      provider: session.provider,
      amountPKR,
      checkoutUrl: session.checkoutUrl,
    });
  } catch (err) {
    if (ticket) {
      ticket.paymentStatus = 'FAILED';
      await ticket.save().catch(() => {});
    }
    console.error('Payment initiate error:', err.message);
    return res.status(502).json({ message: err.message || 'Could not start payment session.' });
  }
});

router.post('/verify', requireAuth, async (req, res) => {
  const { ticketId, tracker } = req.body;
  if (!ticketId && !tracker) {
    return res.status(400).json({ message: 'ticketId or tracker is required.' });
  }

  const query = { userId: req.user.id };
  if (ticketId) {
    if (!mongoose.isValidObjectId(ticketId)) {
      return res.status(400).json({ message: 'Invalid ticketId.' });
    }
    query._id = ticketId;
  } else {
    query.paymentRef = String(tracker);
  }

  const ticket = await Ticket.findOne(query);
  if (!ticket) {
    return res.status(404).json({ message: 'Ticket order not found.' });
  }
  if (ticket.paymentStatus === 'PAID') {
    await ticket.populate('eventId');
    return res.json({ ticket });
  }
  if (ticket.paymentStatus === 'PROCESSING') {
    return res.status(409).json({ message: 'Verification already in progress. Try again shortly.' });
  }

  try {
    const check = await verifyPaymentSession(ticket);
    if (!check.isPaid) {
      return res.status(402).json({ message: 'Payment has not completed yet.', state: check.state });
    }

    const claimed = await Ticket.findOneAndUpdate(
      { _id: ticket._id, paymentStatus: 'PENDING' },
      { $set: { paymentStatus: 'PROCESSING' } },
      { returnDocument: 'after' }
    );
    if (!claimed) {
      const latest = await Ticket.findById(ticket._id).populate('eventId');
      return res.json({ ticket: latest });
    }

    const updatedEvent = await Event.findOneAndUpdate(
      { _id: claimed.eventId, availableSeats: { $gte: claimed.quantity } },
      { $inc: { availableSeats: -claimed.quantity } },
      { returnDocument: 'after' }
    );
    if (!updatedEvent) {
      claimed.paymentStatus = 'FAILED';
      await claimed.save();
      return res.status(409).json({ message: 'Event sold out before payment could be finalized.' });
    }

    claimed.paymentStatus = 'PAID';
    claimed.status = 'VALID';
    claimed.qrToken = crypto.randomUUID();
    claimed.paidAt = new Date();
    await claimed.save();
    await claimed.populate('eventId');

    return res.json({ ticket: claimed });
  } catch (err) {
    await Ticket.updateOne(
      { _id: ticket._id, paymentStatus: 'PROCESSING' },
      { $set: { paymentStatus: 'PENDING' } }
    ).catch(() => {});
    console.error('Payment verify error:', err.message);
    return res.status(502).json({ message: 'Could not verify payment with gateway.' });
  }
});

router.get('/mock-checkout/:tracker', async (req, res) => {
  if (getPaymentMode() !== 'mock') {
    return res.status(404).send('Mock checkout is disabled.');
  }
  const ticket = await Ticket.findOne({ paymentRef: req.params.tracker }).populate('eventId');
  if (!ticket) {
    return res.status(404).send('Payment session not found.');
  }

  const eventTitle = escapeHtml(ticket.eventId ? ticket.eventId.title : 'Event Ticket');
  const tracker = escapeHtml(req.params.tracker);
  const amount = ticket.amountPKR.toLocaleString('en-PK');

  return res.send(`<!DOCTYPE html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Sandbox Checkout</title>
  <style>
    body { font-family: system-ui, sans-serif; background: #0f172a; color: #f8fafc; margin: 0; padding: 20px; }
    .card { background: #1e293b; border-radius: 14px; padding: 20px; max-width: 420px; margin: 16px auto; border: 1px solid #334155; }
    .badge { display: inline-block; background: #f59e0b; color: #0f172a; font-weight: 700; font-size: 11px; padding: 4px 8px; border-radius: 6px; margin-bottom: 10px; }
    h2 { margin: 4px 0 8px; font-size: 20px; }
    .summary { background: #0f172a; border-radius: 10px; padding: 12px; margin: 14px 0; font-size: 14px; line-height: 1.6; }
    label { display: block; font-size: 12px; color: #94a3b8; margin: 12px 0 4px; }
    input { width: 100%; box-sizing: border-box; padding: 12px; border-radius: 8px; border: 1px solid #475569; background: #0f172a; color: #fff; font-size: 15px; }
    .row { display: flex; gap: 10px; }
    .row > div { flex: 1; }
    button { width: 100%; padding: 14px; border: none; border-radius: 10px; font-size: 16px; font-weight: 700; margin-top: 16px; cursor: pointer; }
    .pay { background: #4f46e5; color: #fff; }
    .cancel { background: transparent; color: #f87171; border: 1px solid #475569; margin-top: 10px; font-weight: 600; }
    .hint { font-size: 12px; color: #94a3b8; margin-top: 12px; text-align: center; }
  </style>
</head>
<body>
  <div class="card">
    <span class="badge">SANDBOX TEST MODE</span>
    <h2>${eventTitle}</h2>
    <div class="summary">
      <div>Quantity: <strong>${ticket.quantity} ticket(s)</strong></div>
      <div>Total: <strong>PKR ${amount}</strong></div>
    </div>
    <form method="POST" action="/api/payments/mock-checkout/${tracker}/pay">
      <label>Card Number (test)</label>
      <input name="cardNumber" value="4111 1111 1111 1111" inputmode="numeric" required />
      <div class="row">
        <div><label>Expiry</label><input name="expiry" value="12/30" required /></div>
        <div><label>CVV</label><input name="cvv" value="123" inputmode="numeric" required /></div>
      </div>
      <button class="pay" type="submit">Pay PKR ${amount}</button>
    </form>
    <a href="/api/payments/cancel?tracker=${tracker}" style="text-decoration:none;">
      <button class="cancel" type="button">Cancel Payment</button>
    </a>
    <p class="hint">No real money is charged. Test card: 4111 1111 1111 1111</p>
  </div>
</body>
</html>`);
});

router.post('/mock-checkout/:tracker/pay', async (req, res) => {
  if (getPaymentMode() !== 'mock') {
    return res.status(404).send('Mock checkout is disabled.');
  }
  const cardDigits = String(req.body.cardNumber || '').replace(/\D/g, '');
  const cvvDigits = String(req.body.cvv || '').replace(/\D/g, '');
  if (cardDigits.length < 13 || cvvDigits.length < 3) {
    return res.status(400).send('Invalid test card details.');
  }
  const updated = await Ticket.findOneAndUpdate(
    { paymentRef: req.params.tracker, paymentProvider: 'mock' },
    { $set: { mockPaid: true } },
    { returnDocument: 'after' }
  );
  if (!updated) {
    return res.status(404).send('Payment session not found.');
  }
  return res.redirect(`/api/payments/callback?tracker=${encodeURIComponent(req.params.tracker)}`);
});

router.get('/callback', (_req, res) => {
  return res.send('<html><body style="font-family:system-ui;background:#0f172a;color:#fff;padding:40px;text-align:center;"><h2>Payment submitted</h2><p>Verifying your ticket...</p></body></html>');
});

router.get('/cancel', (_req, res) => {
  return res.send('<html><body style="font-family:system-ui;background:#0f172a;color:#fff;padding:40px;text-align:center;"><h2>Payment cancelled</h2><p>Returning to event details...</p></body></html>');
});

// --- Raast P2P Real Transfer + Admin TID Verification ---
router.post('/raast/initiate', requireAuth, async (req, res) => {
  try {
    const iban = (process.env.RAAST_IBAN || '').trim();
    const raastId = (process.env.RAAST_ID || '').trim();
    const accountTitle = (process.env.RAAST_ACCOUNT_TITLE || '').trim();
    const bankName = (process.env.RAAST_BANK_NAME || 'NayaPay').trim();

    if (!iban && !raastId) {
      return res.status(503).json({
        message: 'Raast receiver details are missing. Set RAAST_IBAN or RAAST_ID in Railway Variables.',
      });
    }

    const { eventId } = req.body;
    const quantity = Number(req.body.quantity || 1);

    if (!mongoose.isValidObjectId(eventId)) {
      return res.status(400).json({ message: 'Invalid event ID.' });
    }
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 5) {
      return res.status(400).json({ message: 'Quantity must be an integer between 1 and 5.' });
    }

    const event = await Event.findById(eventId);
    if (!event) {
      return res.status(404).json({ message: 'Event not found.' });
    }
    if (event.availableSeats < quantity) {
      return res.status(409).json({ message: 'Not enough seats remaining.' });
    }

    const amountPKR = event.pricePKR * quantity;
    const ticket = await Ticket.create({
      userId: req.user.id,
      eventId: event._id,
      quantity,
      amountPKR,
      paymentProvider: 'raast',
      paymentStatus: 'PENDING',
      status: 'PENDING',
    });

    return res.status(201).json({
      ticketId: String(ticket._id),
      amountPKR,
      quantity,
      eventTitle: event.title,
      paymentDetails: { bankName, accountTitle, raastId, iban },
    });
  } catch (err) {
    console.error('Raast initiate error:', err.message);
    return res.status(500).json({ message: 'Could not start Raast payment order.' });
  }
});

router.post('/raast/submit-tid', requireAuth, async (req, res) => {
  try {
    const { ticketId } = req.body;
    const tid = String(req.body.tid || '').trim().toUpperCase().replace(/\s+/g, '');
    const senderInfo = String(req.body.senderInfo || '').trim().slice(0, 80);

    if (!mongoose.isValidObjectId(ticketId)) {
      return res.status(400).json({ message: 'Invalid ticketId.' });
    }
    if (!/^[A-Z0-9-]{6,40}$/.test(tid)) {
      return res.status(400).json({
        message: 'Enter a valid Transaction ID (6-40 letters, digits, or hyphens).',
      });
    }

    const ticket = await Ticket.findOne({
      _id: ticketId,
      userId: req.user.id,
      paymentProvider: 'raast',
    });
    if (!ticket) {
      return res.status(404).json({ message: 'Order not found.' });
    }
    if (ticket.paymentStatus !== 'PENDING') {
      return res.status(409).json({
        message: `Order is already in status ${ticket.paymentStatus}.`,
      });
    }

    ticket.paymentRef = tid;
    ticket.senderInfo = senderInfo;
    ticket.paymentStatus = 'AWAITING_VERIFICATION';
    ticket.submittedAt = new Date();
    await ticket.save();
    await ticket.populate('eventId');

    return res.json({ message: 'Payment proof submitted for verification.', ticket });
  } catch (err) {
    if (err.code === 11000) {
      return res.status(409).json({
        message: 'This Transaction ID (TID) has already been used for another ticket.',
      });
    }
    console.error('Raast submit-tid error:', err.message);
    return res.status(500).json({ message: 'Could not submit Transaction ID.' });
  }
});

router.get('/raast/pending', requireAuth, requireAdmin, async (_req, res) => {
  const tickets = await Ticket.find({
    paymentProvider: 'raast',
    paymentStatus: 'AWAITING_VERIFICATION',
  })
    .populate('eventId', 'title venue date pricePKR availableSeats')
    .populate('userId', 'name email')
    .sort({ submittedAt: 1 });

  return res.json({ tickets });
});

router.patch('/raast/:ticketId/review', requireAuth, requireAdmin, async (req, res) => {
  const { ticketId } = req.params;
  const action = String(req.body.action || '').trim().toLowerCase();
  const note = String(req.body.note || '').trim().slice(0, 200);

  if (!mongoose.isValidObjectId(ticketId)) {
    return res.status(400).json({ message: 'Invalid ticketId.' });
  }
  if (action !== 'approve' && action !== 'reject') {
    return res.status(400).json({ message: 'action must be approve or reject.' });
  }

  if (action === 'reject') {
    const rejected = await Ticket.findOneAndUpdate(
      { _id: ticketId, paymentStatus: 'AWAITING_VERIFICATION' },
      {
        $set: {
          paymentStatus: 'FAILED',
          reviewNote: note || 'Transfer not confirmed for the submitted TID.',
          reviewedAt: new Date(),
        },
        $unset: { paymentRef: 1 },
      },
      { returnDocument: 'after' }
    ).populate('eventId', 'title venue date');

    if (!rejected) {
      return res.status(409).json({ message: 'Ticket is no longer awaiting verification.' });
    }
    return res.json({ message: 'Payment rejected.', ticket: rejected });
  }

  const claimed = await Ticket.findOneAndUpdate(
    { _id: ticketId, paymentStatus: 'AWAITING_VERIFICATION' },
    { $set: { paymentStatus: 'PROCESSING' } },
    { returnDocument: 'after' }
  );
  if (!claimed) {
    return res.status(409).json({ message: 'Ticket is no longer awaiting verification.' });
  }

  try {
    const updatedEvent = await Event.findOneAndUpdate(
      { _id: claimed.eventId, availableSeats: { $gte: claimed.quantity } },
      { $inc: { availableSeats: -claimed.quantity } },
      { returnDocument: 'after' }
    );
    if (!updatedEvent) {
      claimed.paymentStatus = 'FAILED';
      claimed.reviewNote = 'Event sold out before payment approval.';
      claimed.reviewedAt = new Date();
      await claimed.save();
      return res.status(409).json({ message: 'Event sold out before approval.' });
    }

    claimed.paymentStatus = 'PAID';
    claimed.status = 'VALID';
    claimed.qrToken = crypto.randomUUID();
    claimed.paidAt = new Date();
    claimed.reviewedAt = new Date();
    claimed.reviewNote = note || 'Transfer verified in Raast account.';
    await claimed.save();
    await claimed.populate('eventId', 'title venue date');
    await claimed.populate('userId', 'name email');

    return res.json({ message: 'Payment approved and QR pass issued!', ticket: claimed });
  } catch (err) {
    await Ticket.updateOne(
      { _id: claimed._id, paymentStatus: 'PROCESSING' },
      { $set: { paymentStatus: 'AWAITING_VERIFICATION' } }
    ).catch(() => {});
    console.error('Raast approve error:', err.message);
    return res.status(500).json({ message: 'Could not approve payment.' });
  }
});

module.exports = router;

const express = require('express');
const Ticket = require('../models/Ticket');
const { requireAuth, requireAdmin } = require('../middleware/auth');

const router = express.Router();

router.get('/mine', requireAuth, async (req, res) => {
  const tickets = await Ticket.find({
    userId: req.user.id,
    paymentStatus: { $in: ['AWAITING_VERIFICATION', 'PAID', 'FAILED'] },
  })
    .populate('eventId')
    .sort({ updatedAt: -1 });
  return res.json({ tickets });
});

router.patch('/check-in', requireAuth, requireAdmin, async (req, res) => {
  const qrToken = String(req.body.qrToken || '').trim();
  if (!qrToken) {
    return res.status(400).json({ message: 'qrToken is required.' });
  }
  const existing = await Ticket.findOne({ qrToken })
    .populate('eventId', 'title venue date')
    .populate('userId', 'name email');
  if (!existing) {
    return res.status(404).json({ message: 'Invalid ticket QR token.' });
  }
  if (existing.status === 'USED') {
    return res.status(409).json({
      message: 'Duplicate entry blocked — ticket already used.',
      usedAt: existing.usedAt,
      ticket: existing,
    });
  }
  const updated = await Ticket.findOneAndUpdate(
    { _id: existing._id, status: 'VALID' },
    { $set: { status: 'USED', usedAt: new Date() } },
    { returnDocument: 'after' }
  )
    .populate('eventId', 'title venue date')
    .populate('userId', 'name email');

  if (!updated) {
    return res.status(409).json({ message: 'Ticket was already checked in.' });
  }
  return res.json({ message: 'Check-in approved!', ticket: updated });
});

module.exports = router;

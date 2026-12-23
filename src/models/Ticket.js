const mongoose = require('mongoose');

const ticketSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    eventId: { type: mongoose.Schema.Types.ObjectId, ref: 'Event', required: true },
    quantity: { type: Number, required: true, min: 1, max: 5 },
    amountPKR: { type: Number, required: true, min: 0 },
    paymentProvider: { type: String, enum: ['safepay', 'mock'], required: true },
    paymentStatus: {
      type: String,
      enum: ['PENDING', 'PROCESSING', 'PAID', 'FAILED'],
      default: 'PENDING',
    },
    paymentRef: { type: String, unique: true, sparse: true, default: undefined },
    mockPaid: { type: Boolean, default: false },
    paidAt: { type: Date },
    qrToken: { type: String, unique: true, sparse: true, default: undefined },
    status: { type: String, enum: ['PENDING', 'VALID', 'USED'], default: 'PENDING' },
    usedAt: { type: Date },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Ticket', ticketSchema);

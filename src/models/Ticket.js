const mongoose = require('mongoose');

const ticketSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    eventId: { type: mongoose.Schema.Types.ObjectId, ref: 'Event', required: true },
    quantity: { type: Number, required: true, min: 1, max: 5 },
    amountPKR: { type: Number, required: true, min: 0 },
    paymentProvider: { type: String, enum: ['safepay', 'mock', 'raast'], required: true },
    paymentStatus: {
      type: String,
      enum: ['PENDING', 'AWAITING_VERIFICATION', 'PROCESSING', 'PAID', 'FAILED'],
      default: 'PENDING',
    },
    paymentRef: { type: String, unique: true, sparse: true, default: undefined },
    senderInfo: { type: String, trim: true, default: '' },
    reviewNote: { type: String, trim: true, default: '' },
    submittedAt: { type: Date },
    reviewedAt: { type: Date },
    mockPaid: { type: Boolean, default: false },
    paidAt: { type: Date },
    qrToken: { type: String, unique: true, sparse: true, default: undefined },
    status: { type: String, enum: ['PENDING', 'VALID', 'USED'], default: 'PENDING' },
    usedAt: { type: Date },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Ticket', ticketSchema);
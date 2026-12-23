const mongoose = require('mongoose');

const eventSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true },
    category: { type: String, required: true, trim: true },
    venue: { type: String, required: true, trim: true },
    date: { type: Date, required: true },
    pricePKR: { type: Number, required: true, min: 0 },
    totalSeats: { type: Number, required: true, min: 1 },
    availableSeats: { type: Number, required: true, min: 0 },
    description: { type: String, default: '' },
    bannerColor: { type: String, default: '#4F46E5' },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Event', eventSchema);

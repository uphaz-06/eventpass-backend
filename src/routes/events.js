const express = require('express');
const mongoose = require('mongoose');
const Event = require('../models/Event');

const router = express.Router();

router.get('/', async (_req, res) => {
  const events = await Event.find().sort({ date: 1 });
  return res.json({ events });
});

router.get('/:id', async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(400).json({ message: 'Invalid event ID.' });
  }
  const event = await Event.findById(req.params.id);
  if (!event) {
    return res.status(404).json({ message: 'Event not found.' });
  }
  return res.json({ event });
});

module.exports = router;

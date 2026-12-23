require('dotenv').config();
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const User = require('./src/models/User');
const Event = require('./src/models/Event');

const SAMPLE_EVENTS = [
  {
    title: 'AI & Deep Learning Workshop',
    category: 'Tech',
    venue: 'Abasyn University Auditorium, Islamabad',
    date: new Date('2027-01-18T10:00:00+05:00'),
    pricePKR: 500,
    totalSeats: 80,
    availableSeats: 80,
    description: 'Hands-on PyTorch session covering CNN transfer learning and deployment.',
    bannerColor: '#4F46E5',
  },
  {
    title: 'Islamabad Indie & Qawwali Night',
    category: 'Music',
    venue: 'PNCA Amphitheatre, F-5/1',
    date: new Date('2027-01-24T19:00:00+05:00'),
    pricePKR: 1500,
    totalSeats: 120,
    availableSeats: 120,
    description: 'Live acoustic sets followed by a classic evening qawwali performance.',
    bannerColor: '#B45309',
  },
  {
    title: 'Twin Cities Tekken & Gaming Cup',
    category: 'Gaming',
    venue: 'Blue Area Esports Arena',
    date: new Date('2027-02-02T14:00:00+05:00'),
    pricePKR: 800,
    totalSeats: 64,
    availableSeats: 64,
    description: 'Double-elimination bracket with cash prizes for top 3 finalists.',
    bannerColor: '#DC2626',
  },
  {
    title: 'Night Futsal Knockout Cup',
    category: 'Sports',
    venue: 'F-9 Park Sports Complex',
    date: new Date('2027-02-08T20:00:00+05:00'),
    pricePKR: 1200,
    totalSeats: 40,
    availableSeats: 40,
    description: 'Spectator & team pass for the floodlit 5-a-side weekend finals.',
    bannerColor: '#059669',
  },
  {
    title: 'Founders & Devs Meetup',
    category: 'Networking',
    venue: 'NIC Islamabad, H-9',
    date: new Date('2027-02-15T16:30:00+05:00'),
    pricePKR: 300,
    totalSeats: 100,
    availableSeats: 100,
    description: 'Lightning demos from local student builders plus open Q&A over chai.',
    bannerColor: '#0284C7',
  },
];

async function run() {
  await mongoose.connect(process.env.MONGO_URI);

  for (const ev of SAMPLE_EVENTS) {
    await Event.findOneAndUpdate(
      { title: ev.title },
      { $setOnInsert: ev },
      { upsert: true, returnDocument: 'after' }
    );
  }

  const adminHash = await bcrypt.hash('Admin@1234', 10);
  await User.findOneAndUpdate(
    { email: 'admin@eventpass.local' },
    { $setOnInsert: { name: 'Gate Admin', email: 'admin@eventpass.local', passwordHash: adminHash, role: 'admin' } },
    { upsert: true }
  );

  const studentHash = await bcrypt.hash('Student@1234', 10);
  await User.findOneAndUpdate(
    { email: 'student@eventpass.local' },
    { $setOnInsert: { name: 'Demo Student', email: 'student@eventpass.local', passwordHash: studentHash, role: 'user' } },
    { upsert: true }
  );

  console.log('Seed complete!');
  console.log('Admin login:   admin@eventpass.local / Admin@1234');
  console.log('Student login: student@eventpass.local / Student@1234');
  await mongoose.disconnect();
}

run().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});

require('dotenv').config({ path: require('node:path').join(__dirname, '..', '.env') });
const mongoose = require('mongoose');
const { User } = require('../models');

const email = String(process.argv[2] || '').trim().toLowerCase();
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  console.error('Usage: npm run admin:promote -- existing-account@example.com');
  process.exitCode = 1;
} else if (!process.env.MONGODB_URI) {
  console.error('Set MONGODB_URI in server/.env before promoting an account.');
  process.exitCode = 1;
} else {
  (async () => {
    try {
      await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
      const user = await User.findOneAndUpdate(
        { email },
        { $set: { role: 'admin' } },
        { new: true, runValidators: true }
      );
      if (!user) throw new Error('No account was found with that email. Register the account first.');
      console.log(`Administrator access granted to ${user.email}.`);
    } finally {
      await mongoose.disconnect();
    }
  })().catch(error => {
    console.error('Unable to promote account:', error.message);
    process.exitCode = 1;
  });
}

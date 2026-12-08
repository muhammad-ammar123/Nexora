require('dotenv').config({ path: require('node:path').join(__dirname, '.env') });
const mongoose = require('mongoose');
const { createApp } = require('./app');
const { Product } = require('./models');
const { products } = require('../js/products');

async function start() {
  const mongoUri = process.env.MONGODB_URI;
  const sessionSecret = process.env.SESSION_SECRET;
  if (!mongoUri) throw new Error('Set MONGODB_URI in server/.env before starting NEXORA.');
  if (!sessionSecret || sessionSecret.length < 32 || sessionSecret === 'replace-this-with-a-long-random-secret') {
    throw new Error('Set SESSION_SECRET to a private random value of at least 32 characters in server/.env.');
  }
  await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 10000 });
  await Product.bulkWrite(products.map(product => ({
    updateOne: { filter: { id: product.id }, update: { $setOnInsert: product }, upsert: true }
  })));
  const legacyProducts = await Product.find({ stockQuantity: { $exists: false } }).select('id inStock').lean();
  if (legacyProducts.length) {
    await Product.bulkWrite(legacyProducts.map(product => ({
      updateOne: {
        filter: { id: product.id, stockQuantity: { $exists: false } },
        update: { $set: { stockQuantity: product.inStock ? 8 : 0 } }
      }
    })));
  }
  const port = Number(process.env.PORT) || 3000;
  const app = createApp();
  const server = app.listen(port, () => {
    console.log(`NEXORA is listening at http://localhost:${port}`);
  });
  const shutdown = async () => {
    server.close(async () => {
      await app.locals.sessionStore.close();
      await mongoose.disconnect();
      process.exit(0);
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

start().catch(error => {
  console.error('Unable to start NEXORA:', error.message);
  process.exitCode = 1;
});

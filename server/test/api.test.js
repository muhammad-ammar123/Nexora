const { after, before, test } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const mongoose = require('mongoose');
const path = require('node:path');
const { MongoMemoryServer } = require('mongodb-memory-server');
const ExcelJS = require('exceljs');
const supertest = require('supertest');
const { User, Product, Order } = require('../models');
const emailService = require('../email');

let mongo;
let server;
let agent;
let storeAdminAgent;
let app;
const uploadedProductImages = [];
const sentPasswordResetEmails = [];
const sentOrderConfirmationEmails = [];
let failNextOrderConfirmationEmail = false;

function parseBinary(response, callback) {
  const chunks = [];
  response.on('data', chunk => chunks.push(Buffer.from(chunk)));
  response.on('end', () => callback(null, Buffer.concat(chunks)));
}

before(async () => {
  mongo = await MongoMemoryServer.create({ instance: { launchTimeout: 60000 } });
  process.env.MONGODB_URI = mongo.getUri();
  process.env.SESSION_SECRET = 'test-session-secret-with-more-than-thirty-two-characters';
  process.env.NODE_ENV = 'test';
  process.env.PUBLIC_BASE_URL = 'https://nexora.example';
  emailService.sendPasswordResetEmail = async (email, resetUrl) => {
    sentPasswordResetEmails.push({ email, resetUrl });
  };
  emailService.sendOrderConfirmationEmail = async (email, order) => {
    if (failNextOrderConfirmationEmail) {
      failNextOrderConfirmationEmail = false;
      throw new Error('Test mail transport failure.');
    }
    sentOrderConfirmationEmails.push({
      email,
      orderId: order.id,
      status: order.status,
      items: order.items.map(item => ({ product: item.product, quantity: item.quantity })),
      total: order.total
    });
  };
  await mongoose.connect(process.env.MONGODB_URI);
  await Product.create({
    id: 'nx-001',
    name: 'Test product',
    category: 'Shoes',
    subcategory: 'Sneakers',
    price: 4000,
    image: 'shose/test.jpg',
    color: 'Black',
    stockQuantity: 5,
    inStock: true
  });
  const { createApp } = require('../app');
  app = createApp();
  server = app.listen(0);
  agent = supertest.agent(server);
});

after(async () => {
  await Promise.all(uploadedProductImages.map(filePath => fs.rm(filePath, { force: true })));
  if (server) await new Promise(resolve => server.close(resolve));
  if (app) await app.locals.sessionStore.close();
  await mongoose.disconnect();
  if (mongo) await mongo.stop();
});

test('register normalizes email, hashes password, and persists the session', async () => {
  const response = await agent.post('/api/auth/register').send({
    name: 'Test Customer',
    email: '  Shopper@Example.COM ',
    phone: '0312-3456789',
    address: '1 Test Road',
    city: 'Lahore',
    password: 'a-private-password'
  });
  assert.equal(response.status, 201);
  assert.equal(response.body.user.email, 'shopper@example.com');
  assert.equal(response.body.user.phone, '0312-3456789');
  assert.equal(response.body.user.address, '1 Test Road');
  assert.equal(response.body.user.city, 'Lahore');

  const storedUser = await User.findOne({ email: 'shopper@example.com' }).select('+passwordHash');
  assert.ok(storedUser.passwordHash);
  assert.notEqual(storedUser.passwordHash, 'a-private-password');
  assert.equal(storedUser.phone, '0312-3456789');
  assert.equal(storedUser.address, '1 Test Road');
  assert.equal(storedUser.city, 'Lahore');

  const sessionResponse = await agent.get('/api/auth/me');
  assert.equal(sessionResponse.status, 200);
  assert.equal(sessionResponse.body.user.id, response.body.user.id);

  const duplicateResponse = await agent.post('/api/auth/register').send({
    name: 'Duplicate',
    email: 'SHOPPER@example.com',
    phone: '0313-3456789',
    address: '2 Test Road',
    city: 'Karachi',
    password: 'a-private-password'
  });
  assert.equal(duplicateResponse.status, 409);

  await agent.post('/api/auth/logout').expect(200);
  const loginResponse = await agent.post('/api/auth/login').send({
    email: ' SHOPPER@EXAMPLE.COM ',
    password: 'a-private-password'
  });
  assert.equal(loginResponse.status, 200);
  assert.equal(loginResponse.body.user.email, 'shopper@example.com');
});

test('registration rejects numbers in the name', async () => {
  const response = await supertest(server).post('/api/auth/register').send({
    name: 'Test1 Customer',
    email: 'invalid-name@example.com',
    phone: '0312-3456789',
    address: '1 Test Road',
    city: 'Lahore',
    password: 'a-private-password'
  });
  assert.equal(response.status, 400);
  assert.match(response.body.error, /3 to 15 letters/);
});

test('login rejects malformed email addresses', async () => {
  const response = await supertest(server).post('/api/auth/login').send({
    email: 'not-an-email',
    password: 'short'
  });
  assert.equal(response.status, 400);
});

test('password reset tokens expire, work once, and invalidate existing sessions', async () => {
  const resetAgent = supertest.agent(server);
  await resetAgent.post('/api/auth/register').send({
    name: 'Reset Customer',
    email: 'reset@example.com',
    phone: '0312-3456789',
    address: '1 Reset Road',
    city: 'Lahore',
    password: 'short'
  }).expect(201);
  const user = await User.findOne({ email: 'reset@example.com' });
  const expiredToken = 'a'.repeat(64);
  const expiredTokenHash = crypto.createHash('sha256').update(expiredToken).digest('hex');
  await User.updateOne({ _id: user._id }, {
    $set: {
      passwordResetTokenHash: expiredTokenHash,
      passwordResetExpiresAt: new Date(Date.now() - 1000)
    }
  });
  await resetAgent.post('/api/auth/reset-password').send({
    token: expiredToken,
    password: 'reset'
  }).expect(400);

  const knownAccountResponse = await resetAgent.post('/api/auth/forgot-password').send({
    email: 'RESET@example.com'
  }).expect(202);
  const unknownAccountResponse = await resetAgent.post('/api/auth/forgot-password').send({
    email: 'not-registered@example.com'
  }).expect(202);
  assert.equal(knownAccountResponse.body.message, unknownAccountResponse.body.message);
  assert.equal(sentPasswordResetEmails.length, 1);
  assert.equal(sentPasswordResetEmails[0].email, 'reset@example.com');
  const resetUrl = new URL(sentPasswordResetEmails[0].resetUrl);
  assert.equal(resetUrl.origin, 'https://nexora.example');
  assert.equal(resetUrl.pathname, '/reset-password.html');
  const validToken = resetUrl.searchParams.get('token');
  assert.match(validToken, /^[a-f\d]{64}$/i);
  const validTokenHash = crypto.createHash('sha256').update(validToken).digest('hex');
  const storedToken = await User.findById(user._id).select('+passwordResetTokenHash');
  assert.equal(storedToken.passwordResetTokenHash, validTokenHash);
  assert.notEqual(storedToken.passwordResetTokenHash, validToken);

  await resetAgent.post('/api/auth/reset-password').send({
    token: validToken,
    password: 'reset'
  }).expect(200);
  await resetAgent.get('/api/profile').expect(401);
  await resetAgent.post('/api/auth/reset-password').send({
    token: validToken,
    password: 'third-private-password'
  }).expect(400);
  await supertest(server).post('/api/auth/login').send({
    email: 'reset@example.com',
    password: 'short'
  }).expect(401);
  await supertest(server).post('/api/auth/login').send({
    email: 'reset@example.com',
    password: 'reset'
  }).expect(200);
});

test('product management requires admin access and updates the storefront catalog', async () => {
  const guestResponse = await supertest(server).get('/api/admin/products');
  assert.equal(guestResponse.status, 401);
  await supertest(server).delete('/api/admin/products/nx-001').expect(401);
  await supertest(server).patch('/api/admin/profile/password').send({
    currentPassword: 'a-private-password',
    newPassword: 'a-different-password'
  }).expect(401);

  const adminAgent = supertest.agent(server);
  await adminAgent.post('/api/auth/register').send({
    name: 'Store Admin',
    email: 'store-admin@example.com',
    phone: '0312-3456789',
    address: '1 Admin Road',
    city: 'Lahore',
    password: 'a-private-password'
  }).expect(201);
  await adminAgent.get('/api/admin/products').expect(403);
  await User.updateOne({ email: 'store-admin@example.com' }, { $set: { role: 'admin' } });
  storeAdminAgent = adminAgent;
  await adminAgent.get('/api/admin/session').expect(200);
  await adminAgent.patch('/api/profile').send({ name: 'Ammar1' }).expect(400);
  await adminAgent.patch('/api/profile').send({ name: 'A B' }).expect(400);
  await adminAgent.patch('/api/profile').send({ phone: '03123456789' }).expect(400);
  await adminAgent.patch('/api/profile').send({ city: 'Lhr' }).expect(400);
  await adminAgent.patch('/api/profile').send({ city: 'A-b-c' }).expect(400);
  await adminAgent.patch('/api/profile').send({ city: 'Lahore1' }).expect(400);
  await adminAgent.patch('/api/profile').send({ address: '   ' }).expect(400);
  const minimumDetails = await adminAgent.patch('/api/profile')
    .send({ name: 'Amm', city: 'Paris' })
    .expect(200);
  assert.equal(minimumDetails.body.user.name, 'Amm');
  assert.equal(minimumDetails.body.user.city, 'Paris');
  const maximumName = 'Abc Defghijklmn';
  assert.equal(maximumName.length, 15);
  const maximumDetails = await adminAgent.patch('/api/profile')
    .send({ name: maximumName })
    .expect(200);
  assert.equal(maximumDetails.body.user.name, maximumName);
  await adminAgent.patch('/api/profile')
    .send({ name: 'Abc Defghijklmno' })
    .expect(400);

  const productPayload = {
    name: 'Admin Test Wallet',
    category: 'Leather Goods',
    subcategory: 'Test Wallets',
    price: 1200,
    previousPrice: null,
    description: 'A practical wallet with a clean finish and space for everyday essentials.',
    keywords: 'wallet, leather, everyday',
    image: '',
    color: 'Navy',
    stockQuantity: 12,
    inStock: true,
    featured: false,
    active: true
  };
  const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000b49444154789c636000020000050001a5f645400000000049454e44ae426082', 'hex');
  const missingImages = await adminAgent.post('/api/admin/products').expect(400);
  assert.match(missingImages.body.error, /between 1 and 4/);
  const created = await adminAgent.post('/api/admin/products')
    .field('name', productPayload.name)
    .field('category', productPayload.category)
    .field('subcategory', productPayload.subcategory)
    .field('price', String(productPayload.price))
    .field('previousPrice', '')
    .field('description', productPayload.description)
    .field('keywords', productPayload.keywords)
    .field('color', productPayload.color)
    .field('stockQuantity', String(productPayload.stockQuantity))
    .field('featured', 'false')
    .field('active', 'true')
    .attach('imageFiles', png, { filename: 'front.png', contentType: 'image/png' })
    .attach('imageFiles', png, { filename: 'back.png', contentType: 'image/png' })
    .expect(201);
  const productId = created.body.product.id;
  assert.match(productId, /^nx-[a-f\d]{24}$/i);
  uploadedProductImages.push(...created.body.product.images.map(image => path.resolve(__dirname, '..', '..', image)));
  assert.match(created.body.product.image, /^uploads\/products\/[a-f\d]{32}\.png$/);
  assert.equal(created.body.product.images.length, 2);
  assert.equal(created.body.product.image, created.body.product.images[0]);
  assert.deepEqual(created.body.product.keywords, ['wallet', 'leather', 'everyday']);
  assert.equal(created.body.product.stockQuantity, 12);
  assert.equal(created.body.product.inStock, true);
  assert.equal(created.body.product.category, 'Leather Goods');
  await adminAgent.patch(`/api/admin/products/${productId}/stock`)
    .send({ stockQuantity: 4 })
    .expect(200)
    .then(response => assert.equal(response.body.product.stockQuantity, 4));
  await adminAgent.patch(`/api/admin/products/${productId}/stock`)
    .send({ stockQuantity: 1.5 })
    .expect(400);
  const catalogProduct = (await supertest(server).get('/api/products')).body.products.find(product => product.id === productId);
  assert.equal(catalogProduct.description, productPayload.description);
  assert.equal(catalogProduct.images.length, 2);
  assert.deepEqual(catalogProduct.keywords, ['wallet', 'leather', 'everyday']);

  const invalidDescription = await adminAgent.post('/api/admin/products')
    .field('name', 'Incomplete Product')
    .field('category', productPayload.category)
    .field('subcategory', productPayload.subcategory)
    .field('price', String(productPayload.price))
    .field('description', 'Too short')
    .field('color', productPayload.color)
    .field('inStock', 'true')
    .field('featured', 'false')
    .field('active', 'true')
    .attach('imageFiles', png, { filename: 'test.png', contentType: 'image/png' })
    .expect(400);
  assert.match(invalidDescription.body.error, /description must be between 10 and 2,000 characters/);

  const invalidCategory = await adminAgent.post('/api/admin/products')
    .field('name', productPayload.name)
    .field('category', '<script>')
    .field('subcategory', productPayload.subcategory)
    .field('price', String(productPayload.price))
    .field('description', productPayload.description)
    .field('color', productPayload.color)
    .field('stockQuantity', String(productPayload.stockQuantity))
    .field('featured', 'false')
    .field('active', 'true')
    .attach('imageFiles', png, { filename: 'invalid-category.png', contentType: 'image/png' })
    .expect(400);
  assert.match(invalidCategory.body.error, /category name/);

  await adminAgent.patch(`/api/admin/products/${productId}`).send({
    ...productPayload,
    image: created.body.product.image,
    keywords: ['wallet', 'gift'],
    price: 1000,
    active: false
  }).expect(200);
  let updatedProduct = (await adminAgent.get('/api/admin/products')).body.products.find(product => product.id === productId);
  assert.equal(updatedProduct.active, false);
  assert.deepEqual(updatedProduct.images, created.body.product.images);
  assert.equal((await supertest(server).get('/api/products')).body.products.some(product => product.id === productId), false);

  const replacement = await adminAgent.patch(`/api/admin/products/${productId}`)
    .field('name', productPayload.name)
    .field('category', productPayload.category)
    .field('subcategory', productPayload.subcategory)
    .field('price', String(productPayload.price))
    .field('previousPrice', '')
    .field('description', productPayload.description)
    .field('keywords', productPayload.keywords)
    .field('color', productPayload.color)
    .field('stockQuantity', String(productPayload.stockQuantity))
    .field('featured', 'false')
    .field('active', 'true')
    .attach('imageFiles', png, { filename: 'left.png', contentType: 'image/png' })
    .attach('imageFiles', png, { filename: 'right.png', contentType: 'image/png' })
    .attach('imageFiles', png, { filename: 'detail.png', contentType: 'image/png' })
    .attach('imageFiles', png, { filename: 'back.png', contentType: 'image/png' })
    .expect(200);
  uploadedProductImages.push(...replacement.body.product.images.map(image => path.resolve(__dirname, '..', '..', image)));
  assert.equal(replacement.body.product.images.length, 4);
  assert.equal(replacement.body.product.image, replacement.body.product.images[0]);

  const invalidImage = await adminAgent.post('/api/admin/products')
    .field('name', productPayload.name)
    .attach('imageFiles', Buffer.from('not an image'), { filename: 'fake.png', contentType: 'image/png' })
    .expect(400);
  assert.match(invalidImage.body.error, /valid JPEG, PNG, or WebP/);
  const unsupportedImage = await adminAgent.post('/api/admin/products')
    .field('name', productPayload.name)
    .attach('imageFiles', png, { filename: 'image.svg', contentType: 'image/svg+xml' })
    .expect(400);
  assert.match(unsupportedImage.body.error, /supported images/);

  const tooManyImages = await adminAgent.post('/api/admin/products')
    .attach('imageFiles', png, { filename: 'one.png', contentType: 'image/png' })
    .attach('imageFiles', png, { filename: 'two.png', contentType: 'image/png' })
    .attach('imageFiles', png, { filename: 'three.png', contentType: 'image/png' })
    .attach('imageFiles', png, { filename: 'four.png', contentType: 'image/png' })
    .attach('imageFiles', png, { filename: 'five.png', contentType: 'image/png' })
    .expect(400);
  assert.match(tooManyImages.body.error, /1-4|no more than 4/);

  const replacementPaths = replacement.body.product.images.map(image => path.resolve(__dirname, '..', '..', image));
  await adminAgent.delete(`/api/admin/products/${productId}`).expect(200);
  assert.equal(await Product.exists({ id: productId }), null);
  for (const imagePath of replacementPaths) {
    await assert.rejects(fs.access(imagePath), error => error.code === 'ENOENT');
  }
  await adminAgent.delete(`/api/admin/products/${productId}`).expect(404);

  await adminAgent.patch('/api/admin/profile/password').send({
    currentPassword: 'incorrect-password',
    newPassword: 'another-private-password'
  }).expect(400);
  await adminAgent.patch('/api/admin/profile/password').send({
    currentPassword: 'a-private-password',
    newPassword: '1234'
  }).expect(400);
  await adminAgent.patch('/api/admin/profile/password').send({
    currentPassword: 'a-private-password',
    newPassword: 'short'
  }).expect(200);
  await adminAgent.get('/api/admin/session').expect(200);
  const updatedAdmin = await User.findOne({ email: 'store-admin@example.com' }).select('+passwordHash');
  assert.equal(await bcrypt.compare('short', updatedAdmin.passwordHash), true);
  assert.equal(await bcrypt.compare('a-private-password', updatedAdmin.passwordHash), false);
});

test('orders require login and use database prices instead of submitted prices', async () => {
  const customer = {
    name: 'Test Customer',
    email: 'shopper@example.com',
    phone: '0312-3456789',
    address: '1 Test Road',
    city: 'Lahore'
  };
  const orderPayload = {
    customer,
    items: [{ id: 'nx-001', quantity: 1, price: 1 }],
    paymentMethod: 'Cash on delivery'
  };

  const guestResponse = await supertest(server).post('/api/orders').send(orderPayload);
  assert.equal(guestResponse.status, 401);

  const orderResponse = await agent.post('/api/orders').send(orderPayload);
  assert.equal(orderResponse.status, 201);
  assert.equal(orderResponse.body.emailSent, true);
  assert.equal(orderResponse.body.order.subtotal, 4000);
  assert.equal(orderResponse.body.order.delivery, 200);
  assert.equal(orderResponse.body.order.total, 4200);

  const savedOrder = await Order.findById(orderResponse.body.order.id);
  const confirmationEmail = sentOrderConfirmationEmails.find(email => email.orderId === savedOrder.id);
  assert.equal(confirmationEmail.email, customer.email);
  assert.equal(confirmationEmail.status, 'Booked');
  assert.deepEqual(confirmationEmail.items, [{ product: 'Test product', quantity: 1 }]);
  assert.equal(confirmationEmail.total, 4200);
  assert.equal(savedOrder.items[0].price, 4000);
  assert.equal(savedOrder.inventoryReserved, true);
  assert.equal((await Product.findOne({ id: 'nx-001' })).stockQuantity, 4);

  const oversold = await agent.post('/api/orders').send({
    ...orderPayload,
    items: [{ id: 'nx-001', quantity: 5 }]
  });
  assert.equal(oversold.status, 409);
  assert.equal((await Product.findOne({ id: 'nx-001' })).stockQuantity, 4);

  await agent.patch(`/api/orders/${orderResponse.body.order.id}/cancel`).expect(200);
  assert.equal((await Product.findOne({ id: 'nx-001' })).stockQuantity, 5);
  await agent.patch(`/api/orders/${orderResponse.body.order.id}/cancel`).expect(409);

  const simultaneousOrders = await Promise.all([1, 2].map(() => agent.post('/api/orders').send({
    ...orderPayload,
    items: [{ id: 'nx-001', quantity: 3 }]
  })));
  assert.deepEqual(simultaneousOrders.map(response => response.status).sort(), [201, 409]);
  assert.equal((await Product.findOne({ id: 'nx-001' })).stockQuantity, 2);
  const acceptedOrder = simultaneousOrders.find(response => response.status === 201);
  await agent.patch(`/api/orders/${acceptedOrder.body.order.id}/cancel`).expect(200);
  assert.equal((await Product.findOne({ id: 'nx-001' })).stockQuantity, 5);

  const withinWindowOrder = await agent.post('/api/orders').send(orderPayload).expect(201);
  await Order.collection.updateOne(
    { _id: new mongoose.Types.ObjectId(withinWindowOrder.body.order.id) },
    { $set: { createdAt: new Date(Date.now() - 2 * 60 * 60 * 1000 + 1000) } }
  );
  await agent.patch(`/api/orders/${withinWindowOrder.body.order.id}/cancel`).expect(200);

  const expiredOrder = await agent.post('/api/orders').send(orderPayload).expect(201);
  await Order.collection.updateOne(
    { _id: new mongoose.Types.ObjectId(expiredOrder.body.order.id) },
    { $set: { createdAt: new Date(Date.now() - 2 * 60 * 60 * 1000 - 1000) } }
  );
  const expiredCancellation = await agent.patch(`/api/orders/${expiredOrder.body.order.id}/cancel`).expect(409);
  assert.match(expiredCancellation.body.error, /within 2 hours/);
  assert.equal((await Order.findById(expiredOrder.body.order.id)).status, 'Booked');
  assert.equal((await Product.findOne({ id: 'nx-001' })).stockQuantity, 4);

  failNextOrderConfirmationEmail = true;
  const mailFailureOrder = await agent.post('/api/orders').send(orderPayload).expect(201);
  assert.equal(mailFailureOrder.body.emailSent, false);
  assert.match(mailFailureOrder.body.emailNotice, /confirmation email could not be sent/);
  assert.ok(await Order.findById(mailFailureOrder.body.order.id));

  const dateParts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Karachi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(new Date());
  const dateValues = Object.fromEntries(dateParts.map(part => [part.type, part.value]));
  const reportDate = `${dateValues.year}-${dateValues.month}-${dateValues.day}`;
  const pakistanDayStart = Date.parse(`${reportDate}T00:00:00.000Z`) - 5 * 60 * 60 * 1000;
  await Order.collection.updateOne(
    { _id: new mongoose.Types.ObjectId(expiredOrder.body.order.id) },
    { $set: { createdAt: new Date(pakistanDayStart - 1000) } }
  );

  const reportPath = '/api/admin/reports/daily-sales.xlsx';
  await supertest(server).get(reportPath).query({ date: reportDate }).expect(401);
  await agent.get(reportPath).query({ date: reportDate }).expect(403);
  await storeAdminAgent.get(reportPath).query({ date: '2026-02-31' }).expect(400);
  const reportResponse = await storeAdminAgent.get(reportPath)
    .query({ date: reportDate })
    .buffer(true)
    .parse(parseBinary)
    .expect(200);
  assert.match(reportResponse.headers['content-type'], /spreadsheetml\.sheet/);
  assert.match(reportResponse.headers['content-disposition'], new RegExp(`nexora-daily-sales-${reportDate}\\.xlsx`));
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(reportResponse.body);
  const summary = workbook.getWorksheet('Summary');
  const details = workbook.getWorksheet('Orders');
  assert.equal(summary.getCell('B2').value, reportDate);
  assert.equal(summary.getCell('B3').value, 1);
  assert.equal(summary.getCell('B4').value, 4200);
  assert.equal(details.rowCount, 2);
  const reportOrder = details.getRow(2);
  assert.equal(reportOrder.getCell(1).value, mailFailureOrder.body.order.id);
  assert.equal(reportOrder.getCell(3).value, customer.name);
  assert.equal(reportOrder.getCell(4).value, customer.email);
  assert.equal(reportOrder.getCell(5).value, customer.phone);
  assert.equal(reportOrder.getCell(6).value, customer.address);
  assert.equal(reportOrder.getCell(7).value, customer.city);
  assert.match(reportOrder.getCell(8).value, /Test product x1 @ PKR 4000/);
  assert.equal(reportOrder.getCell(9).value, 'Cash on delivery');
  assert.equal(reportOrder.getCell(14).value, 4200);
  assert.notEqual(reportOrder.getCell(1).value, orderResponse.body.order.id);
});

test('customers can track orders while admins advance only the next delivery stage', async () => {
  const trackedOrder = await agent.post('/api/orders').send({
    customer: {
      name: 'Test Customer',
      email: 'shopper@example.com',
      phone: '0312-3456789',
      address: '1 Test Road',
      city: 'Lahore'
    },
    items: [{ id: 'nx-001', quantity: 1 }],
    paymentMethod: 'Cash on delivery'
  }).expect(201);
  assert.equal(trackedOrder.body.order.status, 'Booked');
  assert.ok(new Date(trackedOrder.body.order.estimatedDeliveryAt).getTime() > Date.now());
  assert.deepEqual(trackedOrder.body.order.trackingHistory.map(event => event.status), ['Booked']);

  const shopper = await User.findOne({ email: 'shopper@example.com' });
  const historyPath = `/api/admin/users/${shopper.id}/orders`;
  await supertest(server).get(historyPath).expect(401);
  await agent.get(historyPath).expect(403);
  const orderId = trackedOrder.body.order.id;
  await agent.patch(`/api/admin/orders/${orderId}/status`).send({ status: 'Packing' }).expect(403);
  const history = await storeAdminAgent.get(historyPath).expect(200);
  assert.ok(history.body.orders.some(order => order.id === orderId));
  await storeAdminAgent.patch(`/api/admin/orders/${orderId}/status`).send({ status: 'Delivered' }).expect(409);
  await storeAdminAgent.patch(`/api/admin/orders/${orderId}/status`).send({ status: 'Unknown' }).expect(400);

  await storeAdminAgent.patch(`/api/admin/orders/${orderId}/status`).send({ status: 'Packing' }).expect(200);
  let customerOrder = (await agent.get('/api/orders').expect(200)).body.orders
    .find(order => order.id === orderId);
  assert.equal(customerOrder.status, 'Packing');
  assert.deepEqual(customerOrder.trackingHistory.map(event => event.status), ['Booked', 'Packing']);
  await storeAdminAgent.patch(`/api/admin/orders/${orderId}/status`).send({ status: 'Out for delivery' }).expect(200);
  await storeAdminAgent.patch(`/api/admin/orders/${orderId}/status`).send({ status: 'Delivered' }).expect(200);
  await storeAdminAgent.patch(`/api/admin/orders/${orderId}/status`).send({ status: 'Packing' }).expect(409);
  customerOrder = (await agent.get('/api/orders').expect(200)).body.orders
    .find(order => order.id === orderId);
  assert.equal(customerOrder.status, 'Delivered');
  assert.deepEqual(customerOrder.trackingHistory.map(event => event.status), [
    'Booked', 'Packing', 'Out for delivery', 'Delivered'
  ]);
  await agent.patch(`/api/orders/${orderId}/cancel`).expect(409);
});

test('admin user management lists accounts and safely returns purchase history', async () => {
  await supertest(server).get('/api/admin/users').expect(401);
  await agent.get('/api/admin/users').expect(403);

  const adminAgent = supertest.agent(server);
  await adminAgent.post('/api/auth/register').send({
    name: 'User Manager',
    email: 'user-manager@example.com',
    phone: '0314-3456789',
    address: '1 Admin Road',
    city: 'Lahore',
    password: 'a-private-password'
  }).expect(201);
  await User.updateOne({ email: 'user-manager@example.com' }, { $set: { role: 'admin' } });

  const shopper = await User.findOne({ email: 'shopper@example.com' });
  const order = await Order.create({
    user: shopper._id,
    customer: {
      name: shopper.name,
      email: shopper.email,
      phone: shopper.phone,
      address: shopper.address,
      city: shopper.city
    },
    items: [{ id: 'nx-001', product: 'Test product', price: 4000, quantity: 2 }],
    subtotal: 8000,
    delivery: 0,
    total: 8000,
    paymentMethod: 'EasyPaisa',
    paymentStatus: 'Pending verification',
    transactionId: 'private-transaction',
    paymentReceipt: {
      name: 'private-receipt.pdf',
      type: 'application/pdf',
      dataUrl: 'data:application/pdf;base64,SGVsbG8='
    }
  });

  await adminAgent.get('/api/admin/users').expect(200);
  await adminAgent.get('/api/admin/session').expect(200);
  const usersResponse = await adminAgent.get('/api/admin/users')
    .query({ page: 1, search: 'shopper@example.com' })
    .expect(200);
  assert.equal(usersResponse.body.users.length, 1);
  assert.equal(usersResponse.body.users[0].email, 'shopper@example.com');
  assert.equal(usersResponse.body.users[0].orderCount >= 1, true);
  assert.equal(usersResponse.body.users[0].orderValue, 20600);
  assert.equal('passwordHash' in usersResponse.body.users[0], false);

  const historyResponse = await adminAgent.get(`/api/admin/users/${usersResponse.body.users[0].id}/orders`).expect(200);
  assert.equal(historyResponse.body.user.email, 'shopper@example.com');
  const returnedOrder = historyResponse.body.orders.find(item => item.id === order.id);
  assert.equal(returnedOrder.items[0].product, 'Test product');
  assert.equal(returnedOrder.items[0].quantity, 2);
  assert.equal(returnedOrder.total, 8000);
  assert.equal(returnedOrder.status, 'Booked');
  assert.equal(returnedOrder.trackingHistory[0].status, 'Booked');
  assert.ok(returnedOrder.estimatedDeliveryAt);
  assert.equal('paymentReceipt' in returnedOrder, false);
  assert.equal('transactionId' in returnedOrder, false);
  await adminAgent.get('/api/admin/users/not-an-id/orders').expect(400);
  await adminAgent.get('/api/admin/users').query({ page: 0 }).expect(400);

  const shopperId = usersResponse.body.users[0].id;
  const userDeletePath = `/api/admin/users/${shopperId}`;
  await supertest(server).delete(userDeletePath).expect(401);
  await agent.delete(userDeletePath).expect(403);
  await adminAgent.delete('/api/admin/users/not-an-id').expect(400);
  const adminUser = await User.findOne({ email: 'user-manager@example.com' });
  await adminAgent.delete(`/api/admin/users/${adminUser.id}`).expect(403);

  const shopperOrders = await Order.find({ user: shopper._id }).select('status inventoryReserved items').lean();
  const expectedRestock = shopperOrders.reduce((total, shopperOrder) => {
    if (!shopperOrder.inventoryReserved || ['Cancelled', 'Delivered'].includes(shopperOrder.status)) return total;
    return total + shopperOrder.items.reduce((quantity, item) => quantity + item.quantity, 0);
  }, 0);
  const stockBeforeDelete = (await Product.findOne({ id: 'nx-001' })).stockQuantity;
  const deletion = await adminAgent.delete(userDeletePath).expect(200);
  assert.equal(deletion.body.deletedOrders, shopperOrders.length);
  assert.equal(await User.findById(shopperId), null);
  assert.equal(await Order.countDocuments({ user: shopperId }), 0);
  assert.equal((await Product.findOne({ id: 'nx-001' })).stockQuantity, stockBeforeDelete + expectedRestock);
  await adminAgent.delete(userDeletePath).expect(404);
});

test('serves the storefront without exposing server files', async () => {
  const storefront = await supertest(server).get('/');
  assert.equal(storefront.status, 200);
  const adminPage = await supertest(server).get('/admin/').expect(200);
  assert.match(adminPage.text, /Product catalog/);
  assert.match(adminPage.text, /id="dailySalesDate"/);
  assert.match(adminPage.text, /id="downloadDailySales"/);
  assert.equal((await supertest(server).get('/admin/admin.js')).status, 200);
  assert.equal((await supertest(server).get('/admin.html')).status, 301);
  assert.equal(storefront.headers['x-powered-by'], undefined);
  assert.equal((await supertest(server).get('/server/.env.example')).status, 404);
  assert.equal((await supertest(server).get('/server/models.js')).status, 404);
});

test('allows Live Server requests only from configured local origins', async () => {
  const allowed = await supertest(server).options('/api/auth/register')
    .set('Origin', 'http://127.0.0.1:5500')
    .set('Access-Control-Request-Method', 'POST')
    .set('Access-Control-Request-Headers', 'content-type');
  assert.equal(allowed.status, 204);
  assert.equal(allowed.headers['access-control-allow-origin'], 'http://127.0.0.1:5500');
  assert.equal(allowed.headers['access-control-allow-credentials'], 'true');
  const deleteAllowed = await supertest(server).options('/api/admin/products/nx-001')
    .set('Origin', 'http://127.0.0.1:5500')
    .set('Access-Control-Request-Method', 'DELETE');
  assert.equal(deleteAllowed.status, 204);
  assert.match(deleteAllowed.headers['access-control-allow-methods'], /DELETE/);

  const rejected = await supertest(server).options('/api/auth/register')
    .set('Origin', 'https://untrusted.example')
    .set('Access-Control-Request-Method', 'POST');
  assert.equal(rejected.status, 403);
});

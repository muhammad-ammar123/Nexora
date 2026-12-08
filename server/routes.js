const express = require('express');
const bcrypt = require('bcryptjs');
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const mongoose = require('mongoose');
const multer = require('multer');
const rateLimit = require('express-rate-limit');
const ExcelJS = require('exceljs');
const { User, Product, Order } = require('./models');
const { sendPasswordResetEmail, sendOrderConfirmationEmail } = require('./email');

const router = express.Router();
const emailPattern = /^(?!\.)(?!.*\.\.)[a-z\d!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z\d!#$%&'*+/=?^_`{|}~-]+)*@(?:[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?\.)+[a-z]{2,63}$/i;
const namePattern = /^\p{L}+(?: \p{L}+)*$/u;
const cityPattern = /^\p{L}+(?:[ '-]\p{L}+)*$/u;
const whatsappPattern = /^03\d{2}-\d{7}$/;
const orderCancellationWindowMs = 2 * 60 * 60 * 1000;
const orderTrackingStages = ['Booked', 'Packing', 'Out for delivery', 'Delivered'];
const pakistanUtcOffsetMs = 5 * 60 * 60 * 1000;
const nextOrderStatus = {
  Booked: 'Packing',
  Packing: 'Out for delivery',
  'Out for delivery': 'Delivered'
};
const cancellableOrderStatuses = ['Pending', 'Booked', 'Packing', 'Out for delivery'];
const allowedReceiptTypes = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);
const storefrontRoot = path.resolve(__dirname, '..');
const productUploadDirectory = path.join(storefrontRoot, 'uploads', 'products');
const productIdPattern = /^nx-(?:\d{3}|[a-f\d]{24})$/i;
const productImageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 4, fields: 20, fieldSize: 10 * 1024, parts: 24 },
  fileFilter(req, file, callback) {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype)) {
      return callback(new multer.MulterError('LIMIT_UNEXPECTED_FILE', file.fieldname));
    }
    return callback(null, true);
  }
}).array('imageFiles', 4);
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many account attempts. Please wait a few minutes and try again.' }
});
const passwordResetLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many password reset requests. Please wait and try again.' }
});

router.use((req, res, next) => {
  if (req.body === undefined) req.body = {};
  if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
    return res.status(400).json({ error: 'Request data must be a JSON object.' });
  }
  return next();
});

function asyncRoute(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

function normalizeEmail(value) {
  return String(value || '').trim().toLowerCase();
}

function isValidName(value) {
  const letterCount = (value.match(/\p{L}/gu) || []).length;
  return value.length <= 15 && letterCount >= 3 && letterCount <= 15 && namePattern.test(value);
}

function isValidWhatsAppNumber(value) {
  return whatsappPattern.test(value);
}

function isValidCity(value) {
  const letterCount = (value.match(/\p{L}/gu) || []).length;
  return value.length <= 100 && letterCount >= 5 && cityPattern.test(value);
}

function addBusinessDays(value, days) {
  if (!value) return null;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  let remaining = days;
  while (remaining > 0) {
    date.setDate(date.getDate() + 1);
    if (date.getDay() !== 0 && date.getDay() !== 6) remaining -= 1;
  }
  return date;
}

function normalizedOrderStatus(status) {
  return status === 'Pending' ? 'Booked' : status;
}

function pakistanDateString(value) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Karachi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(value);
  const dateParts = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return `${dateParts.year}-${dateParts.month}-${dateParts.day}`;
}

function pakistanDayRange(dateString) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateString)) return null;
  const utcMidnight = Date.parse(`${dateString}T00:00:00.000Z`);
  if (!Number.isFinite(utcMidnight) || new Date(utcMidnight).toISOString().slice(0, 10) !== dateString) return null;
  const start = new Date(utcMidnight - pakistanUtcOffsetMs);
  return { start, end: new Date(start.getTime() + 24 * 60 * 60 * 1000) };
}

function formatPakistanDateTime(value) {
  return new Intl.DateTimeFormat('en-PK', {
    timeZone: 'Asia/Karachi',
    dateStyle: 'medium',
    timeStyle: 'short'
  }).format(new Date(value));
}

function orderTrackingFields(order) {
  const createdAt = order.createdAt;
  const history = Array.isArray(order.trackingHistory) ? order.trackingHistory : [];
  const trackingHistory = history.map(event => ({ status: event.status, at: event.at }));
  if (!trackingHistory.some(event => event.status === 'Booked') && createdAt) {
    trackingHistory.unshift({ status: 'Booked', at: createdAt });
  }
  return {
    status: normalizedOrderStatus(order.status),
    estimatedDeliveryAt: order.estimatedDeliveryAt || addBusinessDays(createdAt, 5),
    trackingHistory
  };
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function publicUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    phone: user.phone,
    address: user.address,
    city: user.city
  };
}

async function establishSession(req, user) {
  await new Promise((resolve, reject) => {
    req.session.regenerate(error => error ? reject(error) : resolve());
  });
  req.session.userId = user.id;
  req.session.authVersion = user.authVersion || 0;
  await new Promise((resolve, reject) => {
    req.session.save(error => error ? reject(error) : resolve());
  });
}

const requireAuth = asyncRoute(async (req, res, next) => {
  if (!req.session.userId) {
    return res.status(401).json({ error: 'Log in to view your account or order history.' });
  }
  const user = await User.findById(req.session.userId);
  if (!user) {
    req.session.destroy(() => {});
    return res.status(401).json({ error: 'Your session has expired. Please log in again.' });
  }
  if (req.session.authVersion !== (user.authVersion || 0)) {
    req.session.destroy(() => {});
    return res.status(401).json({ error: 'Your session has expired. Please log in again.' });
  }
  req.user = user;
  return next();
});

function requireAdmin(req, res, next) {
  if (req.user.role !== 'admin') {
    return res.status(403).json({ error: 'This account does not have administrator access.' });
  }
  return next();
}

async function validateProductInput(body, images) {
  const name = String(body.name || '').trim();
  const category = String(body.category || '').trim();
  const subcategory = String(body.subcategory || '').trim();
  const color = String(body.color || '').trim();
  const description = String(body.description || '').trim();
  const rawKeywords = Array.isArray(body.keywords)
    ? body.keywords
    : typeof body.keywords === 'string'
      ? body.keywords.split(',')
      : [];
  const keywords = [...new Set(rawKeywords.map(keyword => String(keyword).trim()).filter(Boolean))];
  const categoryPattern = /^[\p{L}\p{N}][\p{L}\p{N} &'\/-]*$/u;
  const stockQuantity = body.stockQuantity === undefined
    ? body.inStock === true || body.inStock === 'true'
      ? 8
      : body.inStock === false || body.inStock === 'false'
        ? 0
        : null
    : Number(body.stockQuantity);
  const featured = body.featured === true || body.featured === 'true'
    ? true
    : body.featured === false || body.featured === 'false'
      ? false
      : null;
  const active = body.active === true || body.active === 'true'
    ? true
    : body.active === false || body.active === 'false'
      ? false
      : null;
  const price = body.price === '' || body.price === null || body.price === undefined
    ? Number.NaN
    : Number(body.price);
  const previousPrice = body.previousPrice === '' || body.previousPrice === null || body.previousPrice === undefined
    ? null
    : Number(body.previousPrice);

  if (name.length < 2 || name.length > 120) return { error: 'Product name must be between 2 and 120 characters.' };
  if (category.length < 2 || category.length > 40 || !categoryPattern.test(category)) {
    return { error: 'Enter a category name with 2 to 40 letters, numbers, spaces, apostrophes, ampersands, slashes, or hyphens.' };
  }
  if (!subcategory || subcategory.length > 80) return { error: 'Enter a product type no longer than 80 characters.' };
  if (description.length < 10 || description.length > 2000) return { error: 'Product description must be between 10 and 2,000 characters.' };
  if (keywords.length > 20 || keywords.some(keyword => keyword.length > 40)) {
    return { error: 'Use up to 20 keywords, with no keyword longer than 40 characters.' };
  }
  if (!Number.isFinite(price) || price < 0) return { error: 'Enter a valid product price.' };
  if (previousPrice !== null && (!Number.isFinite(previousPrice) || previousPrice < price)) {
    return { error: 'The previous price must be greater than or equal to the current price.' };
  }
  if (!color || color.length > 40) return { error: 'Enter a product color no longer than 40 characters.' };
  if (!Number.isInteger(stockQuantity) || stockQuantity < 0 || stockQuantity > 1000000) {
    return { error: 'Enter a whole stock quantity from 0 to 1,000,000.' };
  }
  if (featured === null || active === null) return { error: 'Choose valid featured and store visibility settings.' };
  if (!Array.isArray(images) || images.length < 1 || images.length > 4) {
    return { error: 'Choose between 1 and 4 product images.' };
  }
  const validatedImages = [];
  for (const imageValue of images) {
    const image = String(imageValue || '').trim().replace(/\\/g, '/');
    let decodedImage;
    try {
      decodedImage = image.split('/').map(segment => decodeURIComponent(segment)).join(path.sep);
    } catch {
      return { error: 'Use safe relative paths to JPG, PNG, WebP, or SVG images.' };
    }
    if (!image || image.length > 500 || image.startsWith('/') ||
        decodedImage.split(/[\\/]/).some(segment => segment === '..' || segment === '.') ||
        !['.jpg', '.jpeg', '.png', '.webp', '.svg'].includes(path.extname(decodedImage).toLowerCase())) {
      return { error: 'Use safe relative paths to JPG, PNG, WebP, or SVG images.' };
    }

    const imagePath = path.resolve(storefrontRoot, decodedImage);
    const relativePath = path.relative(storefrontRoot, imagePath);
    if (relativePath === '..' || relativePath.startsWith(`..${path.sep}`) || path.isAbsolute(relativePath)) {
      return { error: 'Product images must be inside the storefront folder.' };
    }
    try {
      const stats = await fs.stat(imagePath);
      if (!stats.isFile()) return { error: 'Product image paths must point to files.' };
    } catch (error) {
      if (error.code === 'ENOENT') return { error: 'A product image file could not be found in the storefront folder.' };
      throw error;
    }
    validatedImages.push(image);
  }

  return {
    product: {
      name,
      category,
      subcategory,
      price,
      previousPrice,
      image: validatedImages[0],
      images: validatedImages,
      description,
      keywords,
      color,
      stockQuantity,
      inStock: stockQuantity > 0,
      featured,
      active
    }
  };
}

function getUploadedImageExtension(file) {
  const buffer = file.buffer;
  if (file.mimetype === 'image/jpeg' && buffer.length >= 3 &&
      buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return '.jpg';
  if (file.mimetype === 'image/png' && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return '.png';
  if (file.mimetype === 'image/webp' && buffer.length >= 12 &&
      buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') return '.webp';
  return null;
}

async function saveProductImage(file) {
  const extension = getUploadedImageExtension(file);
  if (!extension) return { error: 'The uploaded file is not a valid JPEG, PNG, or WebP image.' };
  await fs.mkdir(productUploadDirectory, { recursive: true });
  const filename = `${crypto.randomBytes(16).toString('hex')}${extension}`;
  const absolutePath = path.join(productUploadDirectory, filename);
  await fs.writeFile(absolutePath, file.buffer, { flag: 'wx' });
  return {
    absolutePath,
    relativePath: path.relative(storefrontRoot, absolutePath).split(path.sep).join('/')
  };
}

async function removeProductImage(image) {
  if (!image) return;
  try {
    await fs.unlink(image.absolutePath);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}

async function removeProductImages(images) {
  await Promise.all(images.map(removeProductImage));
}

async function saveProductImages(files) {
  const uploadedImages = [];
  try {
    for (const file of files) {
      const image = await saveProductImage(file);
      if (image.error) {
        await removeProductImages(uploadedImages);
        return { error: image.error };
      }
      uploadedImages.push(image);
    }
    return {
      uploadedImages,
      paths: uploadedImages.map(image => image.relativePath)
    };
  } catch (error) {
    await removeProductImages(uploadedImages);
    throw error;
  }
}

function getProductImages(product) {
  return Array.isArray(product.images) && product.images.length
    ? product.images
    : [product.image];
}

async function removeUploadedProductImages(product) {
  const images = getProductImages(product).map(image => path.resolve(storefrontRoot, image));
  const uploadedImages = images.filter(absolutePath => {
    const relativePath = path.relative(productUploadDirectory, absolutePath);
    return relativePath && relativePath !== '..' &&
      !relativePath.startsWith(`..${path.sep}`) && !path.isAbsolute(relativePath);
  }).map(absolutePath => ({ absolutePath }));
  await removeProductImages(uploadedImages);
}

async function restoreReservedStock(reservations) {
  for (const reservation of reservations) {
    await Product.updateOne(
      { id: reservation.id },
      { $inc: { stockQuantity: reservation.quantity }, $set: { inStock: true } }
    );
  }
}

router.get('/health', (req, res) => res.json({ status: 'ok' }));

router.get('/products', asyncRoute(async (req, res) => {
  const filter = { active: { $ne: false } };
  if (typeof req.query.category === 'string' && req.query.category.trim()) {
    filter.category = req.query.category.trim();
  }
  const products = await Product.find(filter)
    .select('id name category subcategory price previousPrice image images description keywords color stockQuantity inStock featured addedOrder')
    .sort({ addedOrder: -1, id: 1 }).lean();
  res.json({ products });
}));

router.get('/admin/session', requireAuth, requireAdmin, (req, res) => {
  res.json({ user: { name: req.user.name, email: req.user.email } });
});

router.patch('/admin/profile/password', requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  const currentPassword = String(req.body.currentPassword || '');
  const newPassword = String(req.body.newPassword || '');
  if (!currentPassword || currentPassword.length > 128) {
    return res.status(400).json({ error: 'Enter your current password.' });
  }
  if (newPassword.length < 5 || newPassword.length > 128) {
    return res.status(400).json({ error: 'Your new password must be between 5 and 128 characters.' });
  }

  const user = await User.findById(req.user.id).select('+passwordHash');
  if (!user || !(await bcrypt.compare(currentPassword, user.passwordHash))) {
    return res.status(400).json({ error: 'Your current password is incorrect.' });
  }
  if (await bcrypt.compare(newPassword, user.passwordHash)) {
    return res.status(400).json({ error: 'Choose a password different from your current password.' });
  }

  const passwordHash = await bcrypt.hash(newPassword, 12);
  const updatedUser = await User.findOneAndUpdate(
    { _id: user._id, authVersion: req.user.authVersion },
    { $set: { passwordHash }, $inc: { authVersion: 1 } },
    { new: true }
  );
  if (!updatedUser) return res.status(409).json({ error: 'Your session changed. Sign in again before changing your password.' });

  req.session.authVersion = updatedUser.authVersion;
  await new Promise((resolve, reject) => {
    req.session.save(error => error ? reject(error) : resolve());
  });
  res.json({ success: true });
}));

router.get('/admin/reports/daily-sales.xlsx', requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  if (typeof req.query.date !== 'undefined' && typeof req.query.date !== 'string') {
    return res.status(400).json({ error: 'Choose a valid report date.' });
  }
  const reportDate = typeof req.query.date === 'undefined' ? pakistanDateString(new Date()) : req.query.date;
  const dateRange = pakistanDayRange(reportDate);
  if (!dateRange) return res.status(400).json({ error: 'Choose a valid report date.' });

  const orders = await Order.find({
    createdAt: { $gte: dateRange.start, $lt: dateRange.end },
    status: { $ne: 'Cancelled' }
  })
    .select('customer items subtotal delivery total paymentMethod paymentStatus status createdAt')
    .sort({ createdAt: 1, _id: 1 })
    .lean();

  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'NEXORA';
  workbook.created = new Date();
  const summary = workbook.addWorksheet('Summary');
  summary.columns = [
    { width: 34 },
    { width: 22 },
    { width: 22 }
  ];
  summary.mergeCells('A1:C1');
  summary.getCell('A1').value = 'NEXORA Daily Sales Report';
  summary.getCell('A1').font = { bold: true, size: 16, color: { argb: 'FFFFFFFF' } };
  summary.getCell('A1').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF263642' } };
  summary.getCell('A1').alignment = { vertical: 'middle' };
  summary.getRow(1).height = 28;
  summary.addRows([
    ['Report date (Asia/Karachi)', reportDate],
    ['Non-cancelled orders', orders.length],
    ['Order value incl. delivery (PKR)', orders.reduce((total, order) => total + order.total, 0)],
    ['Product subtotal (PKR)', orders.reduce((total, order) => total + order.subtotal, 0)],
    ['Delivery fees (PKR)', orders.reduce((total, order) => total + order.delivery, 0)],
    [],
    ['Payment method', 'Orders', 'Order value (PKR)']
  ]);
  summary.getRow(8).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  summary.getRow(8).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF263642' } };
  const paymentTotals = new Map();
  orders.forEach(order => {
    const totals = paymentTotals.get(order.paymentMethod) || { count: 0, value: 0 };
    totals.count += 1;
    totals.value += order.total;
    paymentTotals.set(order.paymentMethod, totals);
  });
  paymentTotals.forEach((totals, method) => summary.addRow([method, totals.count, totals.value]));
  [4, 5, 6].forEach(row => {
    summary.getCell(row, 2).numFmt = '#,##0;[Red]-#,##0';
    summary.getCell(row, 2).font = { bold: true };
  });
  for (let row = 9; row <= summary.rowCount; row += 1) {
    summary.getCell(row, 3).numFmt = '#,##0;[Red]-#,##0';
  }
  summary.views = [{ state: 'frozen', ySplit: 1 }];

  const details = workbook.addWorksheet('Orders', { views: [{ state: 'frozen', ySplit: 1 }] });
  details.columns = [
    { header: 'Order ID', key: 'orderId', width: 28 },
    { header: 'Booked at (PKT)', key: 'bookedAt', width: 24 },
    { header: 'Customer name', key: 'name', width: 20 },
    { header: 'Email', key: 'email', width: 32 },
    { header: 'WhatsApp number', key: 'phone', width: 20 },
    { header: 'Delivery address', key: 'address', width: 38 },
    { header: 'City', key: 'city', width: 20 },
    { header: 'Products', key: 'products', width: 48 },
    { header: 'Payment method', key: 'paymentMethod', width: 22 },
    { header: 'Payment status', key: 'paymentStatus', width: 22 },
    { header: 'Order status', key: 'status', width: 20 },
    { header: 'Subtotal (PKR)', key: 'subtotal', width: 18 },
    { header: 'Delivery (PKR)', key: 'delivery', width: 18 },
    { header: 'Total (PKR)', key: 'total', width: 18 }
  ];
  details.addRows(orders.map(order => ({
    orderId: order._id.toString(),
    bookedAt: formatPakistanDateTime(order.createdAt),
    name: order.customer.name,
    email: order.customer.email,
    phone: order.customer.phone,
    address: order.customer.address,
    city: order.customer.city,
    products: order.items.map(item => `${item.product} x${item.quantity} @ PKR ${item.price}`).join('\n'),
    paymentMethod: order.paymentMethod,
    paymentStatus: order.paymentStatus,
    status: normalizedOrderStatus(order.status),
    subtotal: order.subtotal,
    delivery: order.delivery,
    total: order.total
  })));
  const orderHeader = details.getRow(1);
  orderHeader.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  orderHeader.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF263642' } };
  orderHeader.alignment = { vertical: 'middle', wrapText: true };
  orderHeader.height = 32;
  details.autoFilter = { from: 'A1', to: 'N1' };
  ['subtotal', 'delivery', 'total'].forEach(column => {
    details.getColumn(column).numFmt = '#,##0;[Red]-#,##0';
  });
  details.getColumn('products').alignment = { wrapText: true, vertical: 'top' };

  const file = await workbook.xlsx.writeBuffer();
  res.set({
    'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'Content-Disposition': `attachment; filename="nexora-daily-sales-${reportDate}.xlsx"`,
    'Cache-Control': 'no-store'
  });
  res.send(Buffer.from(file));
}));

router.get('/admin/users', requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  const page = req.query.page === undefined ? 1 : Number(req.query.page);
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
  if (!Number.isInteger(page) || page < 1 || page > 100000) {
    return res.status(400).json({ error: 'Choose a valid user-list page.' });
  }
  if (typeof req.query.search !== 'undefined' && typeof req.query.search !== 'string') {
    return res.status(400).json({ error: 'Enter a valid user search.' });
  }
  if (search.length > 80) return res.status(400).json({ error: 'User search must be 80 characters or fewer.' });

  const filter = search
    ? { $or: ['name', 'email', 'phone', 'city'].map(field => ({ [field]: new RegExp(escapeRegex(search), 'i') })) }
    : {};
  const pageSize = 25;
  const total = await User.countDocuments(filter);
  const pageCount = Math.ceil(total / pageSize);
  if (page > Math.max(1, pageCount)) return res.status(400).json({ error: 'That user-list page does not exist.' });

  const users = await User.find(filter)
    .select('name email phone city role createdAt')
    .sort({ createdAt: -1, _id: 1 })
    .skip((page - 1) * pageSize)
    .limit(pageSize)
    .lean();
  const userIds = users.map(user => user._id);
  const orderSummaries = userIds.length
    ? await Order.aggregate([
      { $match: { user: { $in: userIds } } },
      {
        $group: {
          _id: '$user',
          orderCount: { $sum: 1 },
          orderValue: {
            $sum: { $cond: [{ $ne: ['$status', 'Cancelled'] }, '$total', 0] }
          }
        }
      }
    ])
    : [];
  const summaryByUser = new Map(orderSummaries.map(summary => [summary._id.toString(), summary]));

  res.json({
    users: users.map(user => {
      const summary = summaryByUser.get(user._id.toString());
      return {
        id: user._id.toString(),
        name: user.name,
        email: user.email,
        phone: user.phone,
        city: user.city,
        role: user.role,
        createdAt: user.createdAt,
        orderCount: summary ? summary.orderCount : 0,
        orderValue: summary ? summary.orderValue : 0
      };
    }),
    pagination: { page, pageSize, total, pages: pageCount }
  });
}));

router.delete('/admin/users/:id', requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  if (!/^[a-f\d]{24}$/i.test(req.params.id)) {
    return res.status(400).json({ error: 'Invalid user identifier.' });
  }
  const user = await User.findById(req.params.id).select('role');
  if (!user) return res.status(404).json({ error: 'User not found.' });
  if (user.id === req.user.id || user.role === 'admin') {
    return res.status(403).json({ error: 'Administrator accounts cannot be deleted from user management.' });
  }

  const orders = await Order.find({ user: user._id }).select('_id').lean();
  for (const order of orders) {
    const cancelledAt = new Date();
    const reservedOrder = await Order.findOneAndUpdate(
      {
        _id: order._id,
        user: user._id,
        status: { $in: cancellableOrderStatuses },
        inventoryReserved: true
      },
      {
        $set: { status: 'Cancelled', inventoryReserved: false, cancelledAt },
        $push: { trackingHistory: { status: 'Cancelled', at: cancelledAt } }
      },
      { new: true }
    ).select('items').lean();
    if (reservedOrder) {
      await restoreReservedStock(reservedOrder.items.map(item => ({ id: item.id, quantity: item.quantity })));
    }
  }

  const deletedOrders = await Order.deleteMany({ user: user._id });
  const deletedUser = await User.deleteOne({ _id: user._id });
  if (!deletedUser.deletedCount) return res.status(409).json({ error: 'The user account changed before it could be deleted.' });
  res.json({ success: true, deletedOrders: deletedOrders.deletedCount });
}));

router.get('/admin/users/:id/orders', requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  if (!/^[a-f\d]{24}$/i.test(req.params.id)) return res.status(400).json({ error: 'Invalid user identifier.' });
  const user = await User.findById(req.params.id)
    .select('name email phone city role createdAt')
    .lean();
  if (!user) return res.status(404).json({ error: 'User not found.' });

  const orders = await Order.find({ user: user._id })
    .select('_id createdAt status estimatedDeliveryAt trackingHistory paymentMethod paymentStatus subtotal delivery total items')
    .sort({ createdAt: -1 })
    .lean();
  res.json({
    user: {
      id: user._id.toString(),
      name: user.name,
      email: user.email,
      phone: user.phone,
      city: user.city,
      role: user.role,
      createdAt: user.createdAt
    },
    orders: orders.map(order => ({
      id: order._id.toString(),
      createdAt: order.createdAt,
      ...orderTrackingFields(order),
      paymentMethod: order.paymentMethod,
      paymentStatus: order.paymentStatus,
      subtotal: order.subtotal,
      delivery: order.delivery,
      total: order.total,
      items: order.items.map(item => ({
        id: item.id,
        product: item.product,
        price: item.price,
        quantity: item.quantity
      }))
    }))
  });
}));

router.patch('/admin/orders/:id/status', requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  if (!/^[a-f\d]{24}$/i.test(req.params.id)) {
    return res.status(400).json({ error: 'Invalid order identifier.' });
  }
  const requestedStatus = req.body.status;
  if (!orderTrackingStages.includes(requestedStatus) || requestedStatus === 'Booked') {
    return res.status(400).json({ error: 'Choose a valid next order status.' });
  }
  const existingOrder = await Order.findById(req.params.id).select('status');
  if (!existingOrder) return res.status(404).json({ error: 'Order not found.' });
  const currentStatus = normalizedOrderStatus(existingOrder.status);
  if (nextOrderStatus[currentStatus] !== requestedStatus) {
    return res.status(409).json({ error: 'Orders can only move to the next delivery stage.' });
  }
  const at = new Date();
  const order = await Order.findOneAndUpdate(
    { _id: req.params.id, status: existingOrder.status },
    { $set: { status: requestedStatus }, $push: { trackingHistory: { status: requestedStatus, at } } },
    { new: true, runValidators: true }
  ).lean();
  if (!order) return res.status(409).json({ error: 'This order was updated by another administrator. Refresh and try again.' });
  res.json({
    order: {
      id: order._id.toString(),
      status: normalizedOrderStatus(order.status),
      ...orderTrackingFields(order)
    }
  });
}));

router.get('/admin/products', requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  const products = await Product.find()
    .select('id name category subcategory price previousPrice image images description keywords color stockQuantity inStock featured active addedOrder')
    .sort({ addedOrder: -1, id: 1 }).lean();
  res.json({ products });
}));

router.post('/admin/products', requireAuth, requireAdmin, productImageUpload, asyncRoute(async (req, res) => {
  const files = req.files || [];
  if (!files.length) return res.status(400).json({ error: 'Choose between 1 and 4 JPEG, PNG, or WebP product images.' });
  let uploadedImages = [];
  try {
    const uploads = await saveProductImages(files);
    if (uploads.error) return res.status(400).json({ error: uploads.error });
    uploadedImages = uploads.uploadedImages;
    const result = await validateProductInput(req.body, uploads.paths);
    if (result.error) {
      await removeProductImages(uploadedImages);
      uploadedImages = [];
      return res.status(400).json({ error: result.error });
    }
    const id = `nx-${new mongoose.Types.ObjectId().toString()}`;
    const product = await Product.create({ ...result.product, id, addedOrder: Date.now() });
    uploadedImages = [];
    res.status(201).json({ product });
  } catch (error) {
    await removeProductImages(uploadedImages);
    throw error;
  }
}));

router.patch('/admin/products/:id', requireAuth, requireAdmin, productImageUpload, asyncRoute(async (req, res) => {
  if (!productIdPattern.test(req.params.id)) return res.status(400).json({ error: 'Invalid product identifier.' });
  const existingProduct = await Product.findOne({ id: req.params.id }).lean();
  if (!existingProduct) return res.status(404).json({ error: 'Product not found.' });
  const files = req.files || [];
  let uploadedImages = [];
  try {
    let images = getProductImages(existingProduct);
    if (files.length) {
      const uploads = await saveProductImages(files);
      if (uploads.error) return res.status(400).json({ error: uploads.error });
      uploadedImages = uploads.uploadedImages;
      images = uploads.paths;
    }
    const result = await validateProductInput(req.body, images);
    if (result.error) {
      await removeProductImages(uploadedImages);
      uploadedImages = [];
      return res.status(400).json({ error: result.error });
    }
    const product = await Product.findOneAndUpdate(
      { id: req.params.id },
      { $set: result.product },
      { new: true, runValidators: true }
    ).lean();
    if (!product) {
      await removeProductImages(uploadedImages);
      uploadedImages = [];
      return res.status(404).json({ error: 'Product not found.' });
    }
    uploadedImages = [];
    res.json({ product });
  } catch (error) {
    await removeProductImages(uploadedImages);
    throw error;
  }
}));

router.delete('/admin/products/:id', requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  if (!productIdPattern.test(req.params.id)) return res.status(400).json({ error: 'Invalid product identifier.' });
  const product = await Product.findOneAndDelete({ id: req.params.id }).lean();
  if (!product) return res.status(404).json({ error: 'Product not found.' });
  try {
    await removeUploadedProductImages(product);
  } catch (error) {
    console.error('Product was deleted, but uploaded image cleanup failed.', error);
    return res.status(500).json({ error: 'The product was deleted, but some uploaded photos could not be removed.' });
  }
  res.json({ success: true });
}));

router.patch('/admin/products/:id/visibility', requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  if (!productIdPattern.test(req.params.id)) return res.status(400).json({ error: 'Invalid product identifier.' });
  if (typeof req.body.active !== 'boolean') return res.status(400).json({ error: 'Choose a valid visibility setting.' });
  const product = await Product.findOneAndUpdate(
    { id: req.params.id },
    { $set: { active: req.body.active } },
    { new: true, runValidators: true }
  ).lean();
  if (!product) return res.status(404).json({ error: 'Product not found.' });
  res.json({ product });
}));

router.patch('/admin/products/:id/stock', requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  if (!productIdPattern.test(req.params.id)) return res.status(400).json({ error: 'Invalid product identifier.' });
  const stockQuantity = req.body.stockQuantity;
  if (!Number.isInteger(stockQuantity) || stockQuantity < 0 || stockQuantity > 1000000) {
    return res.status(400).json({ error: 'Enter a whole stock quantity from 0 to 1,000,000.' });
  }
  const product = await Product.findOneAndUpdate(
    { id: req.params.id },
    { $set: { stockQuantity, inStock: stockQuantity > 0 } },
    { new: true, runValidators: true }
  ).lean();
  if (!product) return res.status(404).json({ error: 'Product not found.' });
  res.json({ product });
}));

router.get('/auth/me', asyncRoute(async (req, res) => {
  if (!req.session.userId) return res.json({ user: null });
  const user = await User.findById(req.session.userId);
  if (!user || req.session.authVersion !== (user.authVersion || 0)) {
    req.session.destroy(() => {});
    return res.json({ user: null });
  }
  res.json({ user: publicUser(user) });
}));

router.post('/auth/register', authLimiter, asyncRoute(async (req, res) => {
  const name = String(req.body.name || '').trim();
  const email = normalizeEmail(req.body.email);
  const phone = String(req.body.phone || '').trim();
  const address = String(req.body.address || '').trim();
  const city = String(req.body.city || '').trim();
  const password = String(req.body.password || '');
  if (!isValidName(name)) {
    return res.status(400).json({ error: 'Enter a name with 3 to 15 letters. Spaces between names are allowed; numbers are not.' });
  }
  if (!emailPattern.test(email) || email.length > 254) {
    return res.status(400).json({ error: 'Enter a valid email address.' });
  }
  if (!isValidWhatsAppNumber(phone)) {
    return res.status(400).json({ error: 'Enter your WhatsApp number in the format 0312-3456789.' });
  }
  if (!address || address.length > 300) {
    return res.status(400).json({ error: 'Enter a delivery address no longer than 300 characters.' });
  }
  if (!isValidCity(city)) {
    return res.status(400).json({ error: 'Enter a city with at least 5 letters.' });
  }
  if (password.length < 5 || password.length > 128) {
    return res.status(400).json({ error: 'Your password must be between 5 and 128 characters.' });
  }
  const passwordHash = await bcrypt.hash(password, 12);
  const user = await User.create({ name, email, phone, address, city, passwordHash });
  await establishSession(req, user);
  res.status(201).json({ user: publicUser(user) });
}));

router.post('/auth/login', authLimiter, asyncRoute(async (req, res) => {
  const email = normalizeEmail(req.body.email);
  const password = String(req.body.password || '');
  if (!emailPattern.test(email) || email.length > 254 || !password || password.length > 128) {
    return res.status(400).json({ error: 'Enter your email address and password.' });
  }
  const user = await User.findOne({ email }).select('+passwordHash');
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
    return res.status(401).json({ error: 'Email or password is incorrect.' });
  }
  await establishSession(req, user);
  res.json({ user: publicUser(user) });
}));

router.post('/auth/forgot-password', passwordResetLimiter, asyncRoute(async (req, res) => {
  const email = normalizeEmail(req.body.email);
  if (!emailPattern.test(email) || email.length > 254) {
    return res.status(400).json({ error: 'Enter a valid email address.' });
  }

  const user = await User.findOne({ email });
  if (user) {
    const token = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    await User.updateOne(
      { _id: user._id },
      {
        $set: {
          passwordResetTokenHash: tokenHash,
          passwordResetExpiresAt: new Date(Date.now() + 60 * 60 * 1000)
        }
      }
    );

    try {
      const baseUrl = new URL(process.env.PUBLIC_BASE_URL);
      const secureBaseUrl = process.env.NODE_ENV === 'production'
        ? baseUrl.protocol === 'https:'
        : ['http:', 'https:'].includes(baseUrl.protocol);
      if (!secureBaseUrl) {
        throw new Error('PUBLIC_BASE_URL must use HTTPS in production and HTTP or HTTPS in development.');
      }
      const resetUrl = new URL('/reset-password.html', baseUrl);
      resetUrl.searchParams.set('token', token);
      await sendPasswordResetEmail(email, resetUrl.href);
    } catch (error) {
      await User.updateOne(
        { _id: user._id, passwordResetTokenHash: tokenHash },
        { $unset: { passwordResetTokenHash: 1, passwordResetExpiresAt: 1 } }
      );
      console.error('Unable to deliver a password reset email.', error);
    }
  }

  res.status(202).json({
    message: 'If an account exists for that email, a password reset link will be sent shortly.'
  });
}));

router.post('/auth/reset-password', passwordResetLimiter, asyncRoute(async (req, res) => {
  const token = String(req.body.token || '');
  const password = String(req.body.password || '');
  if (!/^[a-f\d]{64}$/i.test(token)) {
    return res.status(400).json({ error: 'This password reset link is invalid or expired. Request a new one.' });
  }
  if (password.length < 5 || password.length > 128) {
    return res.status(400).json({ error: 'Your password must be between 5 and 128 characters.' });
  }

  const passwordHash = await bcrypt.hash(password, 12);
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  const user = await User.findOneAndUpdate(
    { passwordResetTokenHash: tokenHash, passwordResetExpiresAt: { $gt: new Date() } },
    {
      $set: { passwordHash },
      $unset: { passwordResetTokenHash: 1, passwordResetExpiresAt: 1 },
      $inc: { authVersion: 1 }
    },
    { new: true, runValidators: true }
  );
  if (!user) {
    return res.status(400).json({ error: 'This password reset link is invalid or expired. Request a new one.' });
  }
  res.json({ message: 'Your password has been reset. Please log in with your new password.' });
}));

router.post('/auth/logout', asyncRoute(async (req, res) => {
  await new Promise((resolve, reject) => {
    req.session.destroy(error => error ? reject(error) : resolve());
  });
  res.clearCookie('nexora.sid', { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production' });
  res.json({ success: true });
}));

router.get('/profile', requireAuth, (req, res) => res.json({ user: publicUser(req.user) }));

router.patch('/profile', requireAuth, asyncRoute(async (req, res) => {
  const updates = {};
  for (const field of ['name', 'phone', 'address', 'city']) {
    if (typeof req.body[field] === 'string') updates[field] = req.body[field].trim();
  }
  if (updates.name !== undefined && !isValidName(updates.name)) {
    return res.status(400).json({ error: 'Enter a name with 3 to 15 letters. Spaces between names are allowed; numbers are not.' });
  }
  if (updates.phone !== undefined && !isValidWhatsAppNumber(updates.phone)) {
    return res.status(400).json({ error: 'Enter your WhatsApp number in the format 0312-3456789.' });
  }
  if (updates.address !== undefined && (!updates.address || updates.address.length > 300)) {
    return res.status(400).json({ error: 'Enter a delivery address no longer than 300 characters.' });
  }
  if (updates.city !== undefined && !isValidCity(updates.city)) {
    return res.status(400).json({ error: 'Enter a city with at least 5 letters.' });
  }
  const user = await User.findByIdAndUpdate(req.user.id, { $set: updates }, { new: true, runValidators: true });
  res.json({ user: publicUser(user) });
}));

router.get('/orders', requireAuth, asyncRoute(async (req, res) => {
  const orders = await Order.find({ user: req.user.id, status: { $ne: 'Cancelled' } }).sort({ createdAt: -1 }).lean();
  res.json({
    orders: orders.map(order => ({
      ...order,
      id: order._id.toString(),
      ...orderTrackingFields(order)
    }))
  });
}));

router.post('/orders', requireAuth, asyncRoute(async (req, res) => {
  const customerInput = req.body.customer || {};
  const customer = {
    name: String(customerInput.name || '').trim(),
    email: normalizeEmail(customerInput.email),
    phone: String(customerInput.phone || '').trim(),
    address: String(customerInput.address || '').trim(),
    city: String(customerInput.city || '').trim()
  };
  if (!isValidName(customer.name) ||
      !emailPattern.test(customer.email) || customer.email.length > 254 ||
      !isValidWhatsAppNumber(customer.phone) ||
      !customer.address || customer.address.length > 300 ||
      !isValidCity(customer.city)) {
    return res.status(400).json({ error: 'Enter a valid name, email, WhatsApp number, delivery address, and city.' });
  }
  if (!Array.isArray(req.body.items) || req.body.items.length < 1 || req.body.items.length > 100) {
    return res.status(400).json({ error: 'Your order must contain between 1 and 100 different products.' });
  }
  const itemQuantities = new Map();
  for (const item of req.body.items) {
    const id = String(item.id || '');
    const quantity = Number(item.quantity);
    if (!productIdPattern.test(id) || !Number.isInteger(quantity) || quantity < 1 || quantity > 99 || itemQuantities.has(id)) {
      return res.status(400).json({ error: 'One or more order items are invalid.' });
    }
    itemQuantities.set(id, quantity);
  }
  const paymentMethod = String(req.body.paymentMethod || '');
  if (!['Cash on delivery', 'EasyPaisa'].includes(paymentMethod)) {
    return res.status(400).json({ error: 'Choose a supported payment method.' });
  }
  const transactionId = paymentMethod === 'EasyPaisa' ? String(req.body.transactionId || '').trim() : null;
  const receipt = paymentMethod === 'EasyPaisa' ? req.body.paymentReceipt : null;
  if (paymentMethod === 'EasyPaisa') {
    if (!transactionId || transactionId.length > 100) {
      return res.status(400).json({ error: 'Enter a valid EasyPaisa transaction ID.' });
    }
    const dataPrefix = receipt && allowedReceiptTypes.has(receipt.type) ? `data:${receipt.type};base64,` : '';
    const encodedReceipt = receipt && typeof receipt.dataUrl === 'string' && dataPrefix &&
      receipt.dataUrl.startsWith(dataPrefix) ? receipt.dataUrl.slice(dataPrefix.length) : '';
    const validBase64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encodedReceipt);
    if (!receipt || !allowedReceiptTypes.has(receipt.type) ||
        typeof receipt.name !== 'string' || receipt.name.length > 255 ||
        !validBase64 || !encodedReceipt ||
        Buffer.from(encodedReceipt, 'base64').length > 1024 * 1024) {
      return res.status(400).json({ error: 'Upload a JPEG, PNG, WebP, or PDF receipt no larger than 1 MB.' });
    }
  }
  if (req.user.email !== customer.email) {
    return res.status(400).json({ error: 'Use the same email address as your signed-in account.' });
  }
  const reservations = [];
  let order;
  try {
    const items = [];
    for (const [id, quantity] of itemQuantities) {
      const product = await Product.findOneAndUpdate(
        { id, active: { $ne: false }, stockQuantity: { $gte: quantity } },
        { $inc: { stockQuantity: -quantity } },
        { new: true }
      ).lean();
      if (!product) throw new Error('INVENTORY_UNAVAILABLE');
      reservations.push({ id, quantity });
      await Product.updateOne(
        { id, stockQuantity: product.stockQuantity },
        { $set: { inStock: product.stockQuantity > 0 } }
      );
      items.push({
        id: product.id,
        product: product.name,
        price: product.price,
        quantity
      });
    }
    const subtotal = items.reduce((sum, item) => sum + item.price * item.quantity, 0);
    const delivery = subtotal >= 5000 ? 0 : 200;
    const bookedAt = new Date();
    order = await Order.create({
      user: req.user.id,
      customer,
      items,
      inventoryReserved: true,
      subtotal,
      delivery,
      total: subtotal + delivery,
      paymentMethod,
      paymentStatus: paymentMethod === 'EasyPaisa' ? 'Pending verification' : 'Pay on delivery',
      transactionId,
      paymentReceipt: receipt,
      status: 'Booked',
      estimatedDeliveryAt: addBusinessDays(bookedAt, 5),
      trackingHistory: [{ status: 'Booked', at: bookedAt }]
    });
  } catch (error) {
    await restoreReservedStock(reservations);
    if (error.message === 'INVENTORY_UNAVAILABLE') {
      return res.status(409).json({ error: 'Available stock changed. Update your cart and try again.' });
    }
    throw error;
  }
  let emailSent = true;
  let emailNotice;
  try {
    await sendOrderConfirmationEmail(req.user.email, order);
  } catch (error) {
    console.error('Order was saved, but its confirmation email could not be sent.', error);
    emailSent = false;
    emailNotice = 'Your order is booked, but its confirmation email could not be sent. You can view the order in your account.';
  }
  res.status(201).json({
    order: { ...order.toObject(), id: order.id },
    emailSent,
    ...(emailNotice ? { emailNotice } : {})
  });
}));

router.patch('/orders/:id/cancel', requireAuth, asyncRoute(async (req, res) => {
  if (!/^[a-f\d]{24}$/i.test(req.params.id)) {
    return res.status(400).json({ error: 'Invalid order identifier.' });
  }
  const cancellationCutoff = new Date(Date.now() - orderCancellationWindowMs);
  const cancelledAt = new Date();
  const order = await Order.findOneAndUpdate(
    {
      _id: req.params.id,
      user: req.user.id,
      status: { $in: cancellableOrderStatuses },
      createdAt: { $gt: cancellationCutoff }
    },
    {
      $set: { status: 'Cancelled', cancelledAt },
      $push: { trackingHistory: { status: 'Cancelled', at: cancelledAt } }
    },
    { new: true }
  );
  if (!order) {
    const existingOrder = await Order.findOne({ _id: req.params.id, user: req.user.id }).select('status createdAt');
    if (!existingOrder) return res.status(404).json({ error: 'Order not found.' });
    if (cancellableOrderStatuses.includes(existingOrder.status) &&
        (!existingOrder.createdAt || existingOrder.createdAt <= cancellationCutoff)) {
      return res.status(409).json({ error: 'Orders can only be cancelled within 2 hours of placing them.' });
    }
    return res.status(409).json({ error: 'This order can no longer be cancelled.' });
  }
  if (order.inventoryReserved) {
    await restoreReservedStock(order.items.map(item => ({ id: item.id, quantity: item.quantity })));
  }
  res.json({ success: true });
}));

router.use((error, req, res, next) => {
  if (error instanceof multer.MulterError) {
    if (error.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'Product images must be 5 MB or smaller.' });
    if (error.code === 'LIMIT_FILE_COUNT') return res.status(400).json({ error: 'Choose no more than 4 product images.' });
    return res.status(400).json({ error: 'Upload 1-4 supported images using the imageFiles field.' });
  }
  if (error && error.code === 11000) {
    const isProduct = req.path.startsWith('/admin/products');
    return res.status(409).json({ error: isProduct ? 'A product with this identifier already exists.' : 'An account with that email already exists.' });
  }
  if (error && error.name === 'ValidationError') return res.status(400).json({ error: 'Some submitted details are invalid.' });
  return next(error);
});

module.exports = router;

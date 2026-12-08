const mongoose = require('mongoose');

const emailPattern = /^(?!\.)(?!.*\.\.)[a-z\d!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z\d!#$%&'*+/=?^_`{|}~-]+)*@(?:[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?\.)+[a-z]{2,63}$/i;
const namePattern = /^\p{L}+(?: \p{L}+)*$/u;
const cityPattern = /^\p{L}+(?:[ '-]\p{L}+)*$/u;
const whatsappPattern = /^03\d{2}-\d{7}$/;

const userSchema = new mongoose.Schema({
  name: {
    type: String, required: true, trim: true, minlength: 3, maxlength: 15, match: namePattern,
    validate: value => (value.match(/\p{L}/gu) || []).length >= 3
  },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 254, match: emailPattern },
  passwordHash: { type: String, required: true, select: false },
  passwordResetTokenHash: { type: String, select: false, index: true },
  passwordResetExpiresAt: { type: Date, select: false },
  authVersion: { type: Number, default: 0 },
  role: { type: String, enum: ['customer', 'admin'], default: 'customer' },
  phone: { type: String, required: true, trim: true, match: whatsappPattern },
  address: { type: String, required: true, trim: true, maxlength: 300 },
  city: {
    type: String, required: true, trim: true, minlength: 5, maxlength: 100, match: cityPattern,
    validate: value => (value.match(/\p{L}/gu) || []).length >= 5
  }
}, { timestamps: true });

const productSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true, index: true },
  name: { type: String, required: true },
  category: { type: String, required: true, index: true },
  subcategory: { type: String, required: true },
  price: { type: Number, required: true, min: 0 },
  previousPrice: { type: Number, default: null },
  image: { type: String, required: true },
  images: { type: [String], default: undefined },
  description: { type: String, trim: true, maxlength: 2000, default: '' },
  keywords: { type: [{ type: String, trim: true, maxlength: 40 }], default: [] },
  color: { type: String, required: true },
  stockQuantity: { type: Number, required: true, default: 0, min: 0, max: 1000000, validate: Number.isInteger },
  inStock: { type: Boolean, default: true },
  featured: { type: Boolean, default: false },
  active: { type: Boolean, default: true },
  addedOrder: { type: Number, default: 0 }
}, { timestamps: true, versionKey: false });

const orderItemSchema = new mongoose.Schema({
  id: { type: String, required: true },
  product: { type: String, required: true },
  price: { type: Number, required: true, min: 0 },
  quantity: { type: Number, required: true, min: 1, max: 99 }
}, { _id: false });

const orderTrackingEventSchema = new mongoose.Schema({
  status: { type: String, enum: ['Booked', 'Packing', 'Out for delivery', 'Delivered', 'Cancelled'], required: true },
  at: { type: Date, required: true }
}, { _id: false });

const orderSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },
  customer: {
    name: {
      type: String, required: true, trim: true, minlength: 3, maxlength: 15, match: namePattern,
      validate: value => (value.match(/\p{L}/gu) || []).length >= 3
    },
    email: { type: String, required: true, lowercase: true, trim: true, maxlength: 254, match: emailPattern },
    phone: { type: String, required: true, trim: true, match: whatsappPattern },
    address: { type: String, required: true, trim: true, maxlength: 300 },
    city: {
      type: String, required: true, trim: true, minlength: 5, maxlength: 100, match: cityPattern,
      validate: value => (value.match(/\p{L}/gu) || []).length >= 5
    }
  },
  items: { type: [orderItemSchema], required: true },
  inventoryReserved: { type: Boolean, default: false },
  subtotal: { type: Number, required: true, min: 0 },
  delivery: { type: Number, required: true, min: 0 },
  total: { type: Number, required: true, min: 0 },
  paymentMethod: { type: String, enum: ['Cash on delivery', 'EasyPaisa'], required: true },
  paymentStatus: { type: String, required: true },
  transactionId: { type: String, default: null, maxlength: 100 },
  paymentReceipt: {
    name: { type: String, maxlength: 255 },
    type: { type: String, enum: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'] },
    dataUrl: { type: String, maxlength: 1500000 }
  },
  status: { type: String, enum: ['Pending', 'Booked', 'Packing', 'Out for delivery', 'Delivered', 'Cancelled'], default: 'Booked' },
  estimatedDeliveryAt: { type: Date, default: null },
  trackingHistory: { type: [orderTrackingEventSchema], default: [] },
  cancelledAt: { type: Date, default: null }
}, { timestamps: true });

module.exports = {
  User: mongoose.model('User', userSchema),
  Product: mongoose.model('Product', productSchema),
  Order: mongoose.model('Order', orderSchema)
};

const nodemailer = require('nodemailer');

let transporter;
let transporterConfig;

function getTransporter() {
  const host = String(process.env.SMTP_HOST || '').trim();
  const port = Number(process.env.SMTP_PORT);
  const from = String(process.env.SMTP_FROM || '').trim();
  const user = String(process.env.SMTP_USER || '').trim();
  const pass = String(process.env.SMTP_PASS || '');
  if (!host || !from || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('Configure SMTP_HOST, SMTP_PORT, and SMTP_FROM before sending email.');
  }
  if (Boolean(user) !== Boolean(pass)) {
    throw new Error('Configure both SMTP_USER and SMTP_PASS, or leave both blank for an unauthenticated relay.');
  }
  const secure = process.env.SMTP_SECURE === 'true';
  const currentConfig = JSON.stringify({ host, port, secure, user, pass, from });
  if (!transporter || currentConfig !== transporterConfig) {
    transporter = nodemailer.createTransport({
      host,
      port,
      secure,
      ...(user ? { auth: { user, pass } } : {})
    });
    transporterConfig = currentConfig;
  }
  return { transporter, from };
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[character]);
}

function formatPrice(value) {
  return `PKR ${new Intl.NumberFormat('en-PK').format(value)}`;
}

function formatOrderDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'To be confirmed';
  return new Intl.DateTimeFormat('en-PK', {
    dateStyle: 'long',
    timeZone: 'Asia/Karachi'
  }).format(date);
}

async function sendPasswordResetEmail(email, resetUrl) {
  const { transporter: mailTransport, from } = getTransporter();
  const safeUrl = escapeHtml(resetUrl);
  await mailTransport.sendMail({
    from,
    to: email,
    subject: 'Reset your NEXORA password',
    text: `Use this link to reset your NEXORA password. It expires in one hour:\n\n${resetUrl}\n\nIf you did not request this, you can ignore this email.`,
    html: `<p>We received a request to reset your NEXORA password.</p><p><a href="${safeUrl}">Reset your password</a></p><p>This link expires in one hour. If you did not request this, you can ignore this email.</p>`
  });
}

async function sendOrderConfirmationEmail(email, order) {
  const { transporter: mailTransport, from } = getTransporter();
  const customerName = String(order.customer.name || 'Customer');
  const safeName = escapeHtml(customerName);
  const safeOrderId = escapeHtml(order.id);
  const safePaymentMethod = escapeHtml(order.paymentMethod);
  const safePaymentStatus = escapeHtml(order.paymentStatus);
  const safeAddress = escapeHtml(order.customer.address);
  const safeCity = escapeHtml(order.customer.city);
  const estimatedDelivery = formatOrderDate(order.estimatedDeliveryAt);
  const itemLines = order.items.map(item =>
    `${item.product} — ${item.quantity} × ${formatPrice(item.price)} = ${formatPrice(item.quantity * item.price)}`
  );
  const itemRows = order.items.map(item => `
    <tr>
      <td style="padding:10px;border-bottom:1px solid #e8e3da;">${escapeHtml(item.product)}</td>
      <td style="padding:10px;border-bottom:1px solid #e8e3da;text-align:center;">${item.quantity}</td>
      <td style="padding:10px;border-bottom:1px solid #e8e3da;text-align:right;">${formatPrice(item.quantity * item.price)}</td>
    </tr>`).join('');
  const address = `${order.customer.address}, ${order.customer.city}`;
  await mailTransport.sendMail({
    from,
    to: email,
    subject: `NEXORA order confirmation ${order.id}`,
    text: [
      `Hello ${customerName},`,
      '',
      `Your order ${order.id} is booked.`,
      `Estimated delivery: ${estimatedDelivery}`,
      `Delivery address: ${address}`,
      `Payment: ${order.paymentMethod} (${order.paymentStatus})`,
      '',
      'Order items:',
      ...itemLines,
      '',
      `Subtotal: ${formatPrice(order.subtotal)}`,
      `Delivery: ${formatPrice(order.delivery)}`,
      `Total: ${formatPrice(order.total)}`,
      '',
      'You can cancel this order from your NEXORA account within two hours of placing it.'
    ].join('\n'),
    html: `<!doctype html><html><body style="margin:0;background:#f7f5f0;color:#202830;font-family:Arial,sans-serif;">
      <div style="max-width:640px;margin:24px auto;padding:28px;background:#ffffff;border:1px solid #e8e3da;">
        <p style="margin:0 0 8px;color:#987642;font-size:12px;font-weight:bold;letter-spacing:2px;">NEXORA</p>
        <h1 style="margin:0 0 16px;font-size:24px;">Your order is booked</h1>
        <p>Hello ${safeName},</p>
        <p>We received your order <strong>${safeOrderId}</strong>. Estimated delivery: <strong>${escapeHtml(estimatedDelivery)}</strong>.</p>
        <p><strong>Delivery address:</strong> ${safeAddress}, ${safeCity}</p>
        <p><strong>Payment:</strong> ${safePaymentMethod} (${safePaymentStatus})</p>
        <table style="width:100%;margin:20px 0;border-collapse:collapse;text-align:left;">
          <thead><tr><th style="padding:10px;background:#f1eee8;">Item</th><th style="padding:10px;background:#f1eee8;text-align:center;">Qty</th><th style="padding:10px;background:#f1eee8;text-align:right;">Total</th></tr></thead>
          <tbody>${itemRows}</tbody>
        </table>
        <p style="text-align:right;">Subtotal: <strong>${formatPrice(order.subtotal)}</strong></p>
        <p style="text-align:right;">Delivery: <strong>${formatPrice(order.delivery)}</strong></p>
        <p style="text-align:right;font-size:18px;">Order total: <strong>${formatPrice(order.total)}</strong></p>
        <p style="margin-top:24px;color:#5e6870;font-size:13px;">You can cancel this order from your NEXORA account within two hours of placing it.</p>
      </div>
    </body></html>`
  });
}

module.exports = { sendPasswordResetEmail, sendOrderConfirmationEmail };

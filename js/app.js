(function () {
  let products = [];
  let productById = new Map();
  const elements = {
    grid: document.querySelector('#productGrid'),
    showMore: document.querySelector('#showMoreProducts'),
    count: document.querySelector('#resultCount'),
    empty: document.querySelector('#emptyState'),
    category: document.querySelector('#categorySelect'),
    stock: document.querySelector('#stockSelect'),
    minPrice: document.querySelector('#minPrice'),
    maxPrice: document.querySelector('#maxPrice'),
    colorOptions: document.querySelector('#colorOptions'),
    activeFilters: document.querySelector('#activeFilters'),
    priceError: document.querySelector('#priceError'),
    filterPanel: document.querySelector('#filterPanel'),
    filterToggle: document.querySelector('#filterToggle'),
    quickView: document.querySelector('#quickView'),
    quickViewContent: document.querySelector('#quickViewContent'),
    cartDialog: document.querySelector('#cartDialog'),
    checkoutDialog: document.querySelector('#checkoutDialog'),
    checkoutForm: document.querySelector('#checkoutForm'),
    checkoutProfileStatus: document.querySelector('#checkoutProfileStatus'),
    editCheckoutInfo: document.querySelector('#editCheckoutInfo'),
    easypaisaInstructions: document.querySelector('#easypaisaInstructions'),
    confirmationDialog: document.querySelector('#confirmationDialog'),
    toast: document.querySelector('#toast')
  };

  const state = { category: 'all', stock: 'all', min: '', max: '', colors: [] };
  const productsPerPage = 10;
  const lowStockThreshold = 5;
  const prices = new Intl.NumberFormat('en-PK');
  let visibleProductCount = productsPerPage;
  let offlineCatalog = false;
  const filterColors = [
    'Black', 'Blue', 'Brown', 'Gold', 'Green', 'Grey',
    'Multi', 'Navy', 'Rose Gold', 'Silver', 'Tortoise', 'White'
  ];
  const checkoutConfig = {
    deliveryFee: 200,
    freeDeliveryMinimum: 5000,
    easyPaisaAccountName: 'Muhammad Ammar',
    easyPaisaAccountNumber: '0312-3456789'
  };
  let checkoutItems = null;
  let clearCartAfterCheckout = false;
  let checkoutProfile = null;
  let checkoutInfoEditing = false;
  let toastTimer;
  let mobileMenuOpen = false;
  const heroSlides = [
    { category: 'Watches', image: 'watches/a1696993910053_3228.jpg' },
    { category: 'Shoes', image: 'shose/cmp_i1736172275998_9828_0_0.jpg' },
    { category: 'Wallets', image: 'wallets/IMG-20231216-WA0105.jpg' },
    { category: 'Sunglasses', image: 'Sunglasses/2ceebe33.jpg' }
  ];
  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function formatPKR(value) {
    return `PKR ${prices.format(value)}`;
  }

  function formatDeliveryDate(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime())
      ? 'to be confirmed'
      : new Intl.DateTimeFormat(undefined, { dateStyle: 'long' }).format(date);
  }

  function bindPattern(input, pattern, message, minimumLength, maximumLength, minimumLetters) {
    const validate = () => {
      const value = input.value.trim();
      const lengthIsInvalid = value && (
        (minimumLength && value.length < minimumLength) ||
        (maximumLength && value.length > maximumLength)
      );
      const letterCount = (value.match(/\p{L}/gu) || []).length;
      input.setCustomValidity(value && (lengthIsInvalid || letterCount < minimumLetters || !pattern.test(value)) ? message : '');
    };
    input.addEventListener('input', validate);
    input.addEventListener('blur', validate);
    validate();
  }

  document.querySelectorAll('[data-name-only]').forEach(input => {
    bindPattern(input, /^\p{L}+(?: \p{L}+)*$/u, 'Use 3 to 15 letters, with spaces only between names.', 3, 15, 3);
  });
  document.querySelectorAll('[data-city-only]').forEach(input => {
    bindPattern(input, /^\p{L}+(?:[ '-]\p{L}+)*$/u, 'Use at least 5 letters for the city name; spaces, apostrophes, and hyphens are allowed.', 5, 100, 5);
  });
  document.querySelectorAll('[data-whatsapp-number]').forEach(input => {
    bindPattern(input, /^03\d{2}-\d{7}$/, 'Enter your WhatsApp number as 0312-3456789.');
  });
  document.querySelectorAll('[data-trimmed-required]').forEach(input => {
    const validate = () => input.setCustomValidity(input.value.trim() ? '' : 'This field is required.');
    input.addEventListener('input', validate);
    input.addEventListener('blur', validate);
    validate();
  });

  function getStockQuantity(product) {
    return Number.isInteger(product.stockQuantity) ? product.stockQuantity : product.inStock ? 8 : 0;
  }

  function getAvailability(product) {
    const quantity = getStockQuantity(product);
    if (quantity === 0) return 'Out of stock';
    return quantity <= lowStockThreshold ? `Low stock · only ${quantity} left` : 'In stock';
  }

  function readCart() {
    try {
      const saved = JSON.parse(localStorage.getItem('nexora_cart') || '[]');
      return Array.isArray(saved) ? saved.filter(item => productById.has(item.id) && Number.isInteger(item.quantity) && item.quantity > 0 && item.quantity <= 99) : [];
    } catch (error) {
      console.error('Unable to read the saved cart.', error);
      return [];
    }
  }

  function saveCart(cart) {
    try {
      localStorage.setItem('nexora_cart', JSON.stringify(cart));
    } catch (error) {
      console.error('Unable to save the cart.', error);
      showToast('Your browser could not save the cart.');
    }
    updateCart();
  }

  function getCart() {
    return readCart();
  }

  function updateCart() {
    const cart = readCart();
    const count = cart.reduce((total, item) => total + item.quantity, 0);
    document.querySelector('#bagCount').textContent = count;
    document.querySelector('#cartItemCount').textContent = count ? `(${count})` : '';
    document.querySelector('#cartItems').innerHTML = cart.map(item => {
      const product = productById.get(item.id);
      const stockQuantity = getStockQuantity(product);
      const unavailable = item.quantity > stockQuantity;
      return `<article class="cart-item">
        <img src="${product.image}" alt="${escapeHtml(product.name)}">
        <div class="cart-item-info"><h3>${escapeHtml(product.name)}</h3><p>${escapeHtml(product.category)} · ${formatPKR(product.price)}</p>
          <p class="cart-stock-note${unavailable ? ' is-unavailable' : ''}">${stockQuantity === 0 ? 'Out of stock' : unavailable ? `Only ${stockQuantity} available · reduce quantity` : stockQuantity <= lowStockThreshold ? `Only ${stockQuantity} left` : 'In stock'}</p>
          <div class="quantity-control"><button type="button" data-quantity="-1" data-id="${product.id}" aria-label="Remove one ${escapeHtml(product.name)}">−</button><span>${item.quantity}</span><button type="button" data-quantity="1" data-id="${product.id}" aria-label="Add one ${escapeHtml(product.name)}" ${item.quantity >= Math.min(stockQuantity, 99) ? 'disabled' : ''}>+</button></div>
        </div><button class="remove-item" type="button" data-remove="${product.id}" aria-label="Remove ${escapeHtml(product.name)}">×</button>
      </article>`;
    }).join('');
    const subtotal = cart.reduce((total, item) => total + productById.get(item.id).price * item.quantity, 0);
    document.querySelector('#cartSubtotal').textContent = formatPKR(subtotal);
    document.querySelector('#cartSummary').hidden = !cart.length;
    document.querySelector('#cartEmpty').hidden = cart.length > 0;
    const checkoutButton = document.querySelector('#cartCheckout');
    checkoutButton.hidden = cart.length === 0;
    checkoutButton.disabled = cart.some(item => item.quantity > getStockQuantity(productById.get(item.id)));
    checkoutButton.textContent = checkoutButton.disabled ? 'Update quantities to continue' : 'Proceed to checkout →';
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, character => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[character]);
  }

  function showToast(message) {
    elements.toast.textContent = message;
    elements.toast.classList.add('visible');
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => elements.toast.classList.remove('visible'), 2600);
  }

  function activeProducts() {
    const min = state.min === '' ? null : Number(state.min);
    const max = state.max === '' ? null : Number(state.max);
    return products.filter(product => {
      if (state.category !== 'all' && product.category !== state.category) return false;
      const stockQuantity = getStockQuantity(product);
      if (state.stock === 'in-stock' && stockQuantity === 0) return false;
      if (state.stock === 'out-of-stock' && stockQuantity > 0) return false;
      if (min !== null && product.price < min) return false;
      if (max !== null && product.price > max) return false;
      if (state.colors.length && !state.colors.includes(product.color.trim().toLocaleLowerCase())) return false;
      return true;
    });
  }

  function renderProducts() {
    const matches = activeProducts();
    elements.count.textContent = `${matches.length} ${matches.length === 1 ? 'piece' : 'pieces'}${offlineCatalog ? ' · offline preview' : ''}`;
    elements.grid.hidden = matches.length === 0;
    elements.empty.hidden = matches.length !== 0;
    const visibleProducts = matches.slice(0, visibleProductCount);
    elements.grid.innerHTML = visibleProducts.map(product => {
      const stockQuantity = getStockQuantity(product);
      const isOutOfStock = stockQuantity === 0;
      const lowStockBadge = !isOutOfStock && stockQuantity <= lowStockThreshold
        ? `<span class="inventory-low">Only ${stockQuantity} left</span>`
        : '';
      return `<article class="product-card">
        <button class="product-image-button" type="button" data-quick-view="${product.id}" aria-label="View ${escapeHtml(product.name)}">
          <span class="product-image-wrap"><img src="${product.image}" alt="${escapeHtml(product.name)}" loading="lazy">${isOutOfStock ? '<span class="sold-out">Out of stock</span>' : lowStockBadge}<span class="quick-view-hint">Quick view&nbsp; ↗</span></span>
        </button>
        <div class="product-info"><div class="product-meta"><span>${escapeHtml(product.category)}</span><span>${escapeHtml(product.subcategory)}</span></div>
          <p class="product-color">Color: ${escapeHtml(product.color)}</p>
          <h3><button class="product-name" type="button" data-quick-view="${product.id}">${escapeHtml(product.name)}</button></h3>
          <div class="product-bottom"><div class="price-line"><strong>${formatPKR(product.price)}</strong>${product.previousPrice ? `<del>${formatPKR(product.previousPrice)}</del>` : ''}</div>
            <div class="product-actions">
              <button class="add-button" type="button" data-add="${product.id}" ${isOutOfStock ? 'disabled' : ''}>Add to cart</button>
              <button class="buy-button" type="button" data-buy="${product.id}" ${isOutOfStock ? 'disabled' : ''}>Buy now</button>
            </div>
          </div>
        </div>
      </article>`;
    }).join('');
    elements.showMore.hidden = visibleProducts.length >= matches.length;
    renderActiveFilters();
  }

  function showMoreProducts() {
    visibleProductCount += productsPerPage;
    renderProducts();
  }

  function setCategory(category) {
    if (category !== 'all' && !products.some(product => product.category === category)) return;
    elements.category.value = category;
    if (!applyPriceAndRender(false)) {
      elements.category.value = state.category;
      return;
    }
    document.querySelector('#collection').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function renderActiveFilters() {
    const tags = [];
    if (state.category !== 'all') tags.push(state.category);
    if (state.stock !== 'all') tags.push(state.stock === 'in-stock' ? 'In stock' : 'Out of stock');
    if (state.min !== '') tags.push(`From ${formatPKR(Number(state.min))}`);
    if (state.max !== '') tags.push(`Up to ${formatPKR(Number(state.max))}`);
    state.colors.forEach(color => tags.push(`Color: ${filterColors.find(option => option.toLocaleLowerCase() === color) || color}`));
    elements.activeFilters.innerHTML = tags.map(tag => `<span class="active-filter">${escapeHtml(tag)}</span>`).join('');
  }

  function renderColorOptions() {
    elements.colorOptions.innerHTML = filterColors.map(color => {
      const value = color.toLocaleLowerCase();
      return `<label class="check-row"><input type="checkbox" value="${escapeHtml(value)}"><span>${escapeHtml(color)}</span></label>`;
    }).join('');
  }

  function renderCategoryOptions() {
    const standardCategories = ['Shoes', 'Watches', 'Wallets', 'Sunglasses'];
    const availableCategories = [...new Set(products
      .map(product => String(product.category || '').trim())
      .filter(Boolean))];
    const categories = [
      ...standardCategories.filter(category => availableCategories.includes(category)),
      ...availableCategories.filter(category => !standardCategories.includes(category)).sort((a, b) => a.localeCompare(b))
    ];
    elements.category.innerHTML = `<option value="all">All products</option>${categories.map(category =>
      `<option value="${escapeHtml(category)}">${escapeHtml(category)}</option>`
    ).join('')}`;
  }

  function applyPriceAndRender(closePanel = true) {
    const min = elements.minPrice.value.trim();
    const max = elements.maxPrice.value.trim();
    elements.priceError.textContent = '';
    if ((min && (!Number.isFinite(Number(min)) || Number(min) < 0)) ||
        (max && (!Number.isFinite(Number(max)) || Number(max) < 0))) {
      elements.priceError.textContent = 'Enter valid prices in PKR. Prices cannot be negative.';
      return false;
    }
    if (min && max && Number(min) > Number(max)) {
      elements.priceError.textContent = 'Minimum price cannot exceed maximum price.';
      return false;
    }
    state.category = elements.category.value;
    state.stock = elements.stock.value;
    state.min = min;
    state.max = max;
    state.colors = [...elements.colorOptions.querySelectorAll('input:checked')].map(input => input.value);
    visibleProductCount = productsPerPage;
    document.querySelector('#collectionHeading').textContent = state.category === 'all' ? 'The collection' : `${state.category}, considered`;
    renderProducts();
    if (closePanel) {
      elements.filterPanel.classList.remove('open');
      elements.filterToggle.setAttribute('aria-expanded', 'false');
    }
    return true;
  }

  function clearFilters() {
    state.category = 'all';
    state.stock = 'all';
    state.min = '';
    state.max = '';
    state.colors = [];
    visibleProductCount = productsPerPage;
    elements.category.value = 'all';
    elements.stock.value = 'all';
    elements.minPrice.value = '';
    elements.maxPrice.value = '';
    elements.colorOptions.querySelectorAll('input').forEach(input => { input.checked = false; });
    elements.priceError.textContent = '';
    document.querySelector('#collectionHeading').textContent = 'The collection';
    renderProducts();
  }

  function addToCart(id) {
    const product = productById.get(id);
    if (!product) return;
    const stockQuantity = getStockQuantity(product);
    if (stockQuantity === 0) {
      showToast('This product is out of stock.');
      return;
    }
    const cart = getCart();
    const item = cart.find(entry => entry.id === id);
    if (item && item.quantity >= Math.min(stockQuantity, 99)) {
      showToast(`Only ${stockQuantity} ${stockQuantity === 1 ? 'unit is' : 'units are'} available.`);
      return;
    } else if (item) item.quantity += 1;
    else cart.push({ id, quantity: 1 });
    saveCart(cart);
    showToast(`${product.name} added to your cart.`);
  }

  function updateCheckoutSummary(items) {
    const validItems = items.filter(item => {
      const product = productById.get(item.id);
      return product && Number.isInteger(item.quantity) && item.quantity > 0 && item.quantity <= getStockQuantity(product);
    });
    const subtotal = validItems.reduce((sum, item) => sum + productById.get(item.id).price * item.quantity, 0);
    const delivery = subtotal >= checkoutConfig.freeDeliveryMinimum ? 0 : checkoutConfig.deliveryFee;
    document.querySelector('#checkoutItems').innerHTML = validItems.map(item => {
      const product = productById.get(item.id);
      return `<div class="checkout-item"><img src="${product.image}" alt=""><span>${escapeHtml(product.name)} <small>× ${item.quantity}</small></span><strong>${formatPKR(product.price * item.quantity)}</strong></div>`;
    }).join('');
    document.querySelector('#checkoutSubtotal').textContent = formatPKR(subtotal);
    document.querySelector('#checkoutDelivery').textContent = delivery === 0 ? 'Complimentary' : formatPKR(delivery);
    document.querySelector('#checkoutTotal').textContent = formatPKR(subtotal + delivery);
    document.querySelector('#paymentAccountName').textContent = checkoutConfig.easyPaisaAccountName;
    document.querySelector('#paymentAccountNumber').textContent = checkoutConfig.easyPaisaAccountNumber;
    return { validItems, subtotal, delivery, total: subtotal + delivery };
  }

  function readReceiptFile(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.addEventListener('load', () => {
        if (typeof reader.result !== 'string') {
          reject(new Error('The receipt file could not be read.'));
          return;
        }
        resolve({ name: file.name, type: file.type, dataUrl: reader.result });
      });
      reader.addEventListener('error', () => reject(new Error('The receipt file could not be read.')));
      reader.readAsDataURL(file);
    });
  }

  function setCheckoutProfile(user) {
    checkoutProfile = user;
    const hasCompleteDetails = user && ['name', 'email', 'phone', 'address', 'city']
      .every(field => typeof user[field] === 'string' && user[field].trim());
    const needsEditing = Boolean(user) && !hasCompleteDetails;
    checkoutInfoEditing = needsEditing;
    const fields = {
      name: document.querySelector('#buyerName'),
      email: document.querySelector('#buyerEmail'),
      phone: document.querySelector('#buyerPhone'),
      address: document.querySelector('#buyerAddress'),
      city: document.querySelector('#buyerCity')
    };
    Object.keys(fields).forEach(field => {
      fields[field].value = user && typeof user[field] === 'string' ? user[field] : '';
      fields[field].readOnly = Boolean(user) && !needsEditing;
    });
    if (user) fields.email.readOnly = true;
    elements.editCheckoutInfo.hidden = !user;
    elements.editCheckoutInfo.textContent = needsEditing ? 'Save info' : 'Edit info';
    elements.editCheckoutInfo.setAttribute('aria-pressed', String(needsEditing));
    elements.checkoutProfileStatus.textContent = needsEditing
      ? 'Complete your saved delivery details before placing the order.'
      : user
        ? 'Using the details saved to your account.'
        : 'No signed-in account. Log in to use saved delivery details.';
  }

  function setCheckoutInfoEditing(editing) {
    checkoutInfoEditing = editing;
    ['buyerName', 'buyerPhone', 'buyerAddress', 'buyerCity'].forEach(id => {
      document.querySelector(`#${id}`).readOnly = !editing;
    });
    document.querySelector('#buyerEmail').readOnly = true;
    elements.editCheckoutInfo.textContent = editing ? 'Save info' : 'Edit info';
    elements.editCheckoutInfo.setAttribute('aria-pressed', String(editing));
    elements.checkoutProfileStatus.textContent = editing
      ? 'Update your delivery details, then save them to your account.'
      : 'Using the details saved to your account.';
  }

  async function saveCheckoutProfile() {
    const button = elements.editCheckoutInfo;
    const requiredFields = ['buyerName', 'buyerEmail', 'buyerPhone', 'buyerAddress', 'buyerCity']
      .map(id => document.querySelector(`#${id}`));
    const invalidField = requiredFields.find(field => !field.checkValidity());
    if (invalidField) {
      invalidField.reportValidity();
      return false;
    }
    button.disabled = true;
    document.querySelector('#checkoutError').textContent = '';
    const updates = Object.fromEntries(['name', 'phone', 'address', 'city'].map(field => [
      field,
      document.querySelector(`#buyer${field[0].toUpperCase()}${field.slice(1)}`).value.trim()
    ]));
    try {
      const { user } = await window.nexoraApi('/profile', {
        method: 'PATCH',
        body: JSON.stringify(updates)
      });
      setCheckoutProfile(user);
      elements.checkoutProfileStatus.textContent = 'Your updated details are saved to your account.';
      return true;
    } catch (error) {
      console.error('Unable to save checkout delivery details.', error);
      document.querySelector('#checkoutError').textContent = error.message || 'Your delivery details could not be saved.';
      return false;
    } finally {
      button.disabled = false;
    }
  }

  async function openCheckout(items, clearCart = false) {
    const validItems = items.filter(item => {
      const product = productById.get(item.id);
      return product && Number.isInteger(item.quantity) && item.quantity > 0 && item.quantity <= getStockQuantity(product);
    });
    if (!validItems.length) {
      showToast('There are no available products to check out.');
      return;
    }
    if (validItems.length !== items.length) {
      showToast('Some cart quantities exceed available stock. Update your cart and try again.');
      return;
    }
    resetCheckoutForm();
    checkoutItems = validItems.map(item => ({ ...item }));
    clearCartAfterCheckout = clearCart;
    updateCheckoutSummary(checkoutItems);
    document.querySelector('#checkoutError').textContent = '';
    elements.checkoutDialog.showModal();
    elements.checkoutProfileStatus.textContent = 'Loading saved details…';
    try {
      const { user } = await window.nexoraApi('/auth/me');
      setCheckoutProfile(user);
    } catch (error) {
      console.error('Unable to load saved checkout details.', error);
      setCheckoutProfile(null);
      elements.checkoutProfileStatus.textContent = 'Saved details could not be loaded. You can still enter them below.';
      document.querySelector('#checkoutError').textContent = error.message || 'Saved account details could not be loaded.';
    }
  }

  function resetCheckoutForm() {
    elements.checkoutForm.reset();
    elements.easypaisaInstructions.hidden = true;
    document.querySelector('#transactionId').required = false;
    document.querySelector('#paymentReceipt').required = false;
    document.querySelector('#paymentConfirmed').required = false;
  }

  async function placeOrder(event) {
    event.preventDefault();
    if (checkoutInfoEditing && checkoutProfile && !(await saveCheckoutProfile())) return;
    const formData = new FormData(elements.checkoutForm);
    const paymentMethod = formData.get('payment') === 'COD' ? 'Cash on delivery' : 'EasyPaisa';
    const transactionId = String(formData.get('transactionId') || '').trim();
    const receiptFile = document.querySelector('#paymentReceipt').files[0];
    if (paymentMethod === 'EasyPaisa' && !transactionId) {
      document.querySelector('#checkoutError').textContent = 'Enter your EasyPaisa transaction ID to continue.';
      document.querySelector('#transactionId').focus();
      return;
    }
    if (paymentMethod === 'EasyPaisa' && !receiptFile) {
      document.querySelector('#checkoutError').textContent = 'Upload your EasyPaisa receipt to continue.';
      document.querySelector('#paymentReceipt').focus();
      return;
    }
    if (paymentMethod === 'EasyPaisa' && !['image/jpeg', 'image/png', 'image/webp', 'application/pdf'].includes(receiptFile.type)) {
      document.querySelector('#checkoutError').textContent = 'Choose a JPEG, PNG, WebP, or PDF receipt.';
      document.querySelector('#paymentReceipt').value = '';
      document.querySelector('#paymentReceipt').focus();
      return;
    }
    if (paymentMethod === 'EasyPaisa' && receiptFile.size > 1024 * 1024) {
      document.querySelector('#checkoutError').textContent = 'The receipt file must be 1 MB or smaller.';
      document.querySelector('#paymentReceipt').value = '';
      document.querySelector('#paymentReceipt').focus();
      return;
    }
    if (paymentMethod === 'EasyPaisa' && !document.querySelector('#paymentConfirmed').checked) {
      document.querySelector('#checkoutError').textContent = 'Please confirm that you have transferred the payment.';
      document.querySelector('#paymentConfirmed').focus();
      return;
    }
    const summary = updateCheckoutSummary(checkoutItems || []);
    if (!summary.validItems.length || summary.validItems.length !== checkoutItems.length) {
      document.querySelector('#checkoutError').textContent = 'Your selected items are no longer available.';
      return;
    }
    let receipt = null;
    if (paymentMethod === 'EasyPaisa') {
      const placeOrderButton = elements.checkoutForm.querySelector('.place-order');
      placeOrderButton.disabled = true;
      try {
        receipt = await readReceiptFile(receiptFile);
      } catch (error) {
        console.error('Unable to read the EasyPaisa receipt.', error);
        document.querySelector('#checkoutError').textContent = 'We could not read that receipt. Please choose the file again.';
        return;
      } finally {
        placeOrderButton.disabled = false;
      }
    }
    const orderPayload = {
      customer: {
        name: String(formData.get('name')).trim(),
        email: String(formData.get('email')).trim(),
        phone: String(formData.get('phone')).trim(),
        address: String(formData.get('address')).trim(),
        city: String(formData.get('city')).trim()
      },
      items: summary.validItems.map(item => ({ id: item.id, quantity: item.quantity })),
      paymentMethod,
      transactionId: paymentMethod === 'EasyPaisa' ? transactionId : null,
      paymentReceipt: receipt
    };
    const placeOrderButton = elements.checkoutForm.querySelector('.place-order');
    placeOrderButton.disabled = true;
    try {
      const { order, emailSent, emailNotice } = await window.nexoraApi('/orders', {
        method: 'POST',
        body: JSON.stringify(orderPayload)
      });
      checkoutItems.forEach(item => {
        const product = productById.get(item.id);
        if (!product) return;
        product.stockQuantity = Math.max(0, getStockQuantity(product) - item.quantity);
        product.inStock = product.stockQuantity > 0;
      });
      if (clearCartAfterCheckout) saveCart([]);
      renderProducts();
      updateCart();
      elements.checkoutDialog.close();
      const emailMessage = emailSent
        ? `A confirmation email was sent to ${order.customer.email}.`
        : emailNotice || 'Your order is booked, but its confirmation email could not be sent.';
      document.querySelector('#confirmationMessage').textContent = `Thank you, ${order.customer.name}. Your order ${order.id} is booked. Estimated delivery: ${formatDeliveryDate(order.estimatedDeliveryAt)}. Track delivery updates from your Account page. ${emailMessage} ${paymentMethod === 'EasyPaisa' ? 'Your manual payment is pending verification.' : 'Payment is due on delivery.'}`;
      document.querySelector('#confirmationDetails').innerHTML = `<p><span>Order total</span><strong>${formatPKR(order.total)}</strong></p><p><span>Payment</span><strong>${escapeHtml(order.paymentStatus)}</strong></p>${order.transactionId ? `<p><span>Transaction ID</span><strong>${escapeHtml(order.transactionId)}</strong></p>` : ''}${order.paymentReceipt ? `<p><span>Receipt</span><strong>${escapeHtml(order.paymentReceipt.name)}</strong></p>` : ''}`;
      resetCheckoutForm();
      elements.confirmationDialog.showModal();
    } catch (error) {
      console.error('Unable to submit the order.', error);
      document.querySelector('#checkoutError').textContent = error.message || 'We could not save your order. Please try again.';
      if (error.status === 409) {
        try {
          const result = await window.nexoraApi('/products');
          if (Array.isArray(result.products)) {
            products = result.products;
            productById = new Map(products.map(product => [product.id, product]));
            renderProducts();
            updateCart();
          }
        } catch (refreshError) {
          console.error('Unable to refresh product inventory.', refreshError);
        }
      }
    } finally {
      placeOrderButton.disabled = false;
    }
  }

  function showQuickView(id) {
    const product = productById.get(id);
    if (!product) return;
    const images = Array.isArray(product.images) && product.images.length
      ? product.images
      : [product.image];
    const descriptions = {
      Shoes: `These ${product.color.toLocaleLowerCase()} ${product.subcategory.toLocaleLowerCase()} add a considered finishing touch to everyday outfits.`,
      Watches: `This ${product.color.toLocaleLowerCase()} ${product.subcategory.toLocaleLowerCase()} brings a polished accent to your everyday style.`,
      Wallets: `This ${product.color.toLocaleLowerCase()} ${product.subcategory.toLocaleLowerCase()} offers a refined way to carry your essentials.`,
      Sunglasses: `These ${product.color.toLocaleLowerCase()} ${product.subcategory.toLocaleLowerCase()} add a distinctive finishing touch to your look.`
    };
    elements.quickViewContent.innerHTML = `<div class="quick-view-layout">
      <div class="quick-view-gallery${images.length > 1 ? ' has-thumbnails' : ''}">
        <div class="quick-view-image"><img data-gallery-main src="${escapeHtml(images[0])}" alt="${escapeHtml(product.name)} product photo 1"></div>
        ${images.length > 1 ? `<div class="quick-view-thumbnails" role="group" aria-label="Product photos">${images.map((image, index) => `
          <button type="button" data-gallery-image="${escapeHtml(image)}" data-gallery-index="${index}" data-gallery-name="${escapeHtml(product.name)}" aria-label="Show product photo ${index + 1}" aria-pressed="${index === 0}">
            <img src="${escapeHtml(image)}" alt="">
          </button>`).join('')}
        </div>` : ''}
      </div>
      <div class="quick-view-details"><p class="eyebrow">${escapeHtml(product.category)} · ${escapeHtml(product.subcategory)}</p><h2 id="quickViewTitle">${escapeHtml(product.name)}</h2>
        <div class="quick-view-price"><strong>${formatPKR(product.price)}</strong>${product.previousPrice ? `<del>${formatPKR(product.previousPrice)}</del>` : ''}</div>
        <p class="quick-view-description">${escapeHtml(product.description || descriptions[product.category] || product.name)}</p>
        <dl class="spec-list"><div><dt>Category</dt><dd>${escapeHtml(product.category)}</dd></div><div><dt>Type</dt><dd>${escapeHtml(product.subcategory)}</dd></div><div><dt>Color</dt><dd>${escapeHtml(product.color)}</dd></div><div><dt>Availability</dt><dd>${escapeHtml(getAvailability(product))}</dd></div></dl>
        <div class="quick-view-actions">
          <button class="button button-dark quick-add" data-add="${product.id}" type="button" ${getStockQuantity(product) === 0 ? 'disabled' : ''}>Add to cart</button>
          <button class="button button-gold quick-buy" data-buy="${product.id}" type="button" ${getStockQuantity(product) === 0 ? 'disabled' : ''}>Buy now</button>
        </div>
      </div>
    </div>`;
    elements.quickView.showModal();
  }

  function closeMenu() {
    mobileMenuOpen = false;
    document.querySelector('#mainNav').classList.remove('open');
    document.querySelector('#menuToggle').setAttribute('aria-expanded', 'false');
  }

  document.querySelectorAll('[data-nav-category], [data-category-card]').forEach(button => {
    button.addEventListener('click', event => {
      event.preventDefault();
      setCategory(button.dataset.navCategory || button.dataset.categoryCard);
      closeMenu();
    });
  });
  document.querySelector('#applyFilters').addEventListener('click', applyPriceAndRender);
  elements.showMore.addEventListener('click', showMoreProducts);
  document.querySelector('#clearFilters').addEventListener('click', clearFilters);
  document.querySelector('#emptyClear').addEventListener('click', clearFilters);
  document.querySelector('#filterToggle').addEventListener('click', () => {
    const open = elements.filterPanel.classList.toggle('open');
    elements.filterToggle.setAttribute('aria-expanded', String(open));
  });
  document.querySelector('#productGrid').addEventListener('click', event => {
    const addButton = event.target.closest('[data-add]');
    const buyButton = event.target.closest('[data-buy]');
    const quickButton = event.target.closest('[data-quick-view]');
    if (addButton) addToCart(addButton.dataset.add);
    else if (buyButton) openCheckout([{ id: buyButton.dataset.buy, quantity: 1 }]);
    else if (quickButton) showQuickView(quickButton.dataset.quickView);
  });
  elements.quickViewContent.addEventListener('click', event => {
    const galleryButton = event.target.closest('[data-gallery-image]');
    const button = event.target.closest('[data-add]');
    const buyButton = event.target.closest('[data-buy]');
    if (galleryButton) {
      const mainImage = elements.quickViewContent.querySelector('[data-gallery-main]');
      mainImage.src = galleryButton.dataset.galleryImage;
      mainImage.alt = `${galleryButton.dataset.galleryName} product photo ${Number(galleryButton.dataset.galleryIndex) + 1}`;
      elements.quickViewContent.querySelectorAll('[data-gallery-image]').forEach(imageButton => {
        imageButton.setAttribute('aria-pressed', String(imageButton === galleryButton));
      });
    } else if (button) {
      addToCart(button.dataset.add);
      elements.quickView.close();
    } else if (buyButton) {
      elements.quickView.close();
      openCheckout([{ id: buyButton.dataset.buy, quantity: 1 }]);
    }
  });
  document.querySelector('#closeQuickView').addEventListener('click', () => elements.quickView.close());
  document.querySelector('#openCart').addEventListener('click', () => {
    updateCart();
    elements.cartDialog.showModal();
  });
  document.querySelector('#closeCart').addEventListener('click', () => elements.cartDialog.close());
  document.querySelector('#continueShopping').addEventListener('click', () => elements.cartDialog.close());
  document.querySelector('#cartCheckout').addEventListener('click', () => {
    const cart = getCart();
    elements.cartDialog.close();
    openCheckout(cart, true);
  });
  document.querySelector('#cartItems').addEventListener('click', event => {
    const removeButton = event.target.closest('[data-remove]');
    const quantityButton = event.target.closest('[data-quantity]');
    const cart = getCart();
    if (removeButton) {
      saveCart(cart.filter(item => item.id !== removeButton.dataset.remove));
    } else if (quantityButton) {
      const item = cart.find(entry => entry.id === quantityButton.dataset.id);
      if (item && Number(quantityButton.dataset.quantity) > 0) {
        const product = productById.get(item.id);
        const stockQuantity = product ? getStockQuantity(product) : 0;
        if (item.quantity >= Math.min(stockQuantity, 99)) {
          showToast(`Only ${stockQuantity} ${stockQuantity === 1 ? 'unit is' : 'units are'} available.`);
          return;
        }
      }
      if (item) item.quantity += Number(quantityButton.dataset.quantity);
      saveCart(cart.filter(item => item.quantity > 0));
    }
  });
  document.querySelector('#menuToggle').addEventListener('click', event => {
    mobileMenuOpen = !mobileMenuOpen;
    document.querySelector('#mainNav').classList.toggle('open', mobileMenuOpen);
    event.currentTarget.setAttribute('aria-expanded', String(mobileMenuOpen));
  });
  document.querySelector('#mainNav').addEventListener('click', event => {
    if (event.target.closest('a')) closeMenu();
  });
  document.querySelector('#newsletterForm').addEventListener('submit', event => {
    event.preventDefault();
    document.querySelector('#newsletterMessage').textContent = 'Thank you — you’re on the list.';
    event.currentTarget.reset();
  });
  elements.colorOptions.addEventListener('change', event => {
    if (event.target.matches('input[type="checkbox"]')) {
      event.target.checked ? event.target.setAttribute('checked', '') : event.target.removeAttribute('checked');
    }
  });
  elements.checkoutForm.addEventListener('change', event => {
    if (event.target.name === 'payment') {
      const easyPaisa = event.target.value === 'EasyPaisa';
      elements.easypaisaInstructions.hidden = !easyPaisa;
      document.querySelector('#transactionId').required = easyPaisa;
      document.querySelector('#paymentReceipt').required = easyPaisa;
      document.querySelector('#paymentConfirmed').required = easyPaisa;
    }
  });
  elements.editCheckoutInfo.addEventListener('click', async () => {
    if (checkoutInfoEditing) {
      await saveCheckoutProfile();
      return;
    }
    setCheckoutInfoEditing(true);
    document.querySelector('#checkoutError').textContent = '';
  });
  elements.checkoutForm.addEventListener('submit', placeOrder);
  document.querySelector('#closeCheckout').addEventListener('click', () => elements.checkoutDialog.close());
  document.querySelector('#closeConfirmation').addEventListener('click', () => elements.confirmationDialog.close());
  document.querySelector('#finishOrder').addEventListener('click', () => elements.confirmationDialog.close());
  document.querySelector('#copyAccountNumber').addEventListener('click', async event => {
    try {
      await navigator.clipboard.writeText(checkoutConfig.easyPaisaAccountNumber);
      showToast('EasyPaisa number copied.');
    } catch (error) {
      console.error('Unable to copy the EasyPaisa number.', error);
      showToast('Copy is unavailable. Please select and copy the number.');
    }
    event.preventDefault();
  });
  function displayCatalog(catalog, query) {
    products = catalog;
    productById = new Map(products.map(product => [product.id, product]));
    renderCategoryOptions();
    const requestedCategory = query.get('category');
    if (requestedCategory && products.some(product => product.category === requestedCategory)) {
      state.category = requestedCategory;
      elements.category.value = requestedCategory;
      document.querySelector('#collectionHeading').textContent = `${requestedCategory}, considered`;
    }
    renderColorOptions();
    updateCart();
    renderProducts();
    if (query.get('openCart') === '1') elements.cartDialog.showModal();
  }

  async function initializeStore() {
    const query = new URLSearchParams(window.location.search);
    try {
      const result = await window.nexoraApi('/products');
      if (!Array.isArray(result.products) || result.products.length === 0) {
        throw new Error('The store catalog is currently unavailable.');
      }
      displayCatalog(result.products, query);
    } catch (error) {
      const fallbackProducts = window.NEXORA_PRODUCTS;
      if (Array.isArray(fallbackProducts) && fallbackProducts.length > 0) {
        console.warn('The server catalog is unavailable; showing the offline catalog preview.', error);
        offlineCatalog = true;
        displayCatalog(fallbackProducts, query);
        showToast('Offline catalog preview. Log in and connect to MongoDB to place orders.');
        return;
      }
      console.error('Unable to load the store catalog.', error);
      elements.grid.hidden = true;
      elements.showMore.hidden = true;
      elements.empty.hidden = false;
      elements.empty.innerHTML = '<p>The catalog could not be loaded. Start the NEXORA server and check its MongoDB connection, then refresh this page.</p>';
      elements.count.textContent = 'Store unavailable';
      showToast(error.message || 'The store server is unavailable.');
    }
  }
  initializeStore();
  const heroImage = document.querySelector('#heroImage');
  const heroCounter = document.querySelector('.hero-caption span');
  let slideIndex = 0;
  const preloadedHeroImages = heroSlides.map(slide => {
    const image = new Image();
    image.onerror = () => console.error(`Unable to load the ${slide.category} hero image: ${slide.image}`);
    image.src = slide.image;
    return image;
  });
  if (!prefersReducedMotion) {
    window.setInterval(() => {
      const nextIndex = (slideIndex + 1) % heroSlides.length;
      const nextImage = preloadedHeroImages[nextIndex];
      const showNextSlide = () => {
        heroImage.classList.add('changing');
        window.setTimeout(() => {
          slideIndex = nextIndex;
          heroImage.src = heroSlides[slideIndex].image;
          heroCounter.textContent = `0${slideIndex + 1} / 0${heroSlides.length}`;
          window.requestAnimationFrame(() => heroImage.classList.remove('changing'));
        }, 350);
      };
      if (nextImage.complete && nextImage.naturalWidth > 0) showNextSlide();
      else {
        nextImage.onload = showNextSlide;
        nextImage.onerror = () => console.error(`Unable to load the ${heroSlides[nextIndex].category} hero image: ${heroSlides[nextIndex].image}`);
      }
    }, 4500);
  }
})();

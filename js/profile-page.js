(function () {
  const fields = ['name', 'email', 'phone', 'address', 'city'];
  const form = document.querySelector('#profileForm');
  const status = document.querySelector('#profileStatus');
  const details = document.querySelector('#profileDetails');
  const orderList = document.querySelector('#profileOrderList');
  const orderSummary = document.querySelector('#profileOrderSummary');
  const openOrderHistoryButton = document.querySelector('#viewProfileOrders');
  const orderHistoryDialog = document.querySelector('#profileOrdersDialog');
  const orderHistoryDialogSummary = document.querySelector('#profileOrderDialogSummary');
  const orderHistoryPosition = document.querySelector('#profileOrderPosition');
  const previousOrderButton = document.querySelector('#previousProfileOrder');
  const nextOrderButton = document.querySelector('#nextProfileOrder');
  const editDialog = document.querySelector('#profileEditDialog');
  const cancelOrderDialog = document.querySelector('#cancelOrderDialog');
  const forgotPasswordDialog = document.querySelector('#forgotPasswordDialog');
  const forgotPasswordForm = document.querySelector('#forgotPasswordForm');
  const profileAccess = document.querySelector('#profileAccess');
  const profileDashboard = document.querySelector('#profileDashboard');
  const registerForm = document.querySelector('#profileRegisterForm');
  const loginForm = document.querySelector('#profileLoginForm');
  const registerError = document.querySelector('#profileRegisterError');
  const loginError = document.querySelector('#profileLoginError');
  const accessTitle = document.querySelector('#profileAccessTitle');
  let orderToCancel = null;
  let currentProfile = null;
  let currentOrders = [];
  let renderedOrderCards = [];
  let currentOrderIndex = 0;
  let orderCancellationTimer = null;
  const orderCancellationWindowMs = 2 * 60 * 60 * 1000;

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, character => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[character]);
  }

  function formatPKR(value) {
    return `PKR ${new Intl.NumberFormat('en-PK').format(value)}`;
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

  function formatOrderDate(value) {
    if (!value) return 'Order time unavailable';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return 'Order time unavailable';
    return date.toLocaleString(undefined, {
      year: 'numeric', month: 'short', day: 'numeric',
      hour: 'numeric', minute: '2-digit'
    });
  }

  function formatDeliveryDate(value) {
    if (!value) return 'To be confirmed';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return 'To be confirmed';
    return date.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
  }

  function updateProfileDetails(profile) {
    const labels = { name: 'Full name', email: 'Email address', phone: 'WhatsApp number', address: 'Delivery address', city: 'City' };
    details.innerHTML = fields.map(field => `<div class="profile-detail-row"><dt>${labels[field]}</dt><dd>${escapeHtml(profile[field] || 'Not provided')}</dd></div>`).join('');
  }

  function populateEditor(profile) {
    ['name', 'phone', 'address', 'city'].forEach(field => {
      const input = document.querySelector(`#profile${field[0].toUpperCase()}${field.slice(1)}`);
      input.value = typeof profile[field] === 'string' ? profile[field] : '';
    });
    document.querySelector('#profileEmail').value = typeof profile.email === 'string' ? profile.email : '';
  }

  function clearOrderCancellationTimer() {
    if (orderCancellationTimer !== null) {
      window.clearTimeout(orderCancellationTimer);
      orderCancellationTimer = null;
    }
  }

  function renderCurrentOrder() {
    const orderCount = renderedOrderCards.length;
    orderList.innerHTML = orderCount
      ? renderedOrderCards[currentOrderIndex]
      : '<p class="profile-empty">Your placed orders will appear here.</p>';
    orderList.scrollTop = 0;
    orderHistoryPosition.textContent = orderCount ? `${currentOrderIndex + 1} of ${orderCount}` : '0 of 0';
    orderHistoryDialogSummary.textContent = orderCount
      ? 'Review your items, payment, and delivery progress.'
      : 'No orders to show yet.';
    previousOrderButton.disabled = orderCount === 0 || currentOrderIndex === 0;
    nextOrderButton.disabled = orderCount === 0 || currentOrderIndex === orderCount - 1;
  }

  function renderOrders(orders) {
    clearOrderCancellationTimer();
    currentOrders = orders;
    const now = Date.now();
    let nextCancellationDeadline = Infinity;
    renderedOrderCards = orders.map(order => {
      const orderItems = Array.isArray(order.items) ? order.items : [];
      const items = orderItems.map(item => `${escapeHtml(item.product || 'Product')} × ${Number(item.quantity) || 0}`).join(', ');
      const orderId = escapeHtml(order.id || order._id || '');
      const currentStatus = typeof order.status === 'string' ? order.status : 'Booked';
      const createdAt = new Date(order.createdAt).getTime();
      const cancellationDeadline = Number.isFinite(createdAt) ? createdAt + orderCancellationWindowMs : null;
      const canCancel = ['pending', 'booked', 'packing', 'out for delivery'].includes(currentStatus.toLocaleLowerCase()) &&
        cancellationDeadline !== null && createdAt <= now && now < cancellationDeadline;
      if (canCancel) nextCancellationDeadline = Math.min(nextCancellationDeadline, cancellationDeadline);
      const trackingStages = ['Booked', 'Packing', 'Out for delivery', 'Delivered'];
      const trackingHistory = Array.isArray(order.trackingHistory) ? order.trackingHistory : [];
      const currentStageIndex = trackingStages.indexOf(currentStatus === 'Pending' ? 'Booked' : currentStatus);
      const trackingTimeline = trackingStages.map((stage, index) => {
        const event = trackingHistory.find(entry => entry.status === stage);
        const isComplete = Boolean(event) || (currentStageIndex >= 0 && index < currentStageIndex);
        const isCurrent = currentStageIndex === index;
        const timestamp = event
          ? `<time datetime="${escapeHtml(event.at)}">${escapeHtml(formatOrderDate(event.at))}</time>`
          : '';
        return `<li class="order-tracking-step${isComplete ? ' is-complete' : ''}${isCurrent ? ' is-current' : ''}">
          <strong>${escapeHtml(stage)}</strong>${timestamp}
        </li>`;
      }).join('');
      const bookingTime = order.createdAt
        ? `<time datetime="${escapeHtml(order.createdAt)}">${escapeHtml(formatOrderDate(order.createdAt))}</time>`
        : '<span>Order time unavailable</span>';
      const receiptTypes = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
      const savedReceipt = order.paymentReceipt;
      const receiptUrl = savedReceipt && receiptTypes.includes(savedReceipt.type) &&
        typeof savedReceipt.dataUrl === 'string' && savedReceipt.dataUrl.startsWith(`data:${savedReceipt.type};base64,`)
        ? savedReceipt.dataUrl
        : '';
      const receipt = receiptUrl
        ? `<a class="order-receipt" href="${escapeHtml(receiptUrl)}" download="${escapeHtml(savedReceipt.name || 'payment-receipt')}">View payment receipt</a>`
        : '';
      return `<article class="profile-order" data-order-id="${orderId}">
        <div class="profile-order-top"><strong>Order ${orderId || 'details'}</strong>${bookingTime}</div>
        <p>${items || 'Order details unavailable'}</p>
        <div class="profile-order-bottom"><span class="order-status">${escapeHtml(currentStatus)} · ${escapeHtml(order.paymentStatus || 'Payment status unavailable')}</span><strong>${formatPKR(Number(order.total) || 0)}</strong></div>
        <section class="order-tracking-panel" aria-label="Order delivery tracking">
          <div class="order-tracking-heading"><strong>Delivery progress</strong><span>${escapeHtml(currentStatus)}</span></div>
          <ol class="order-tracking-timeline">${trackingTimeline}</ol>
          ${currentStatus === 'Delivered'
            ? '<p class="order-delivery-estimate">Your order has been delivered.</p>'
            : `<p class="order-delivery-estimate">Estimated delivery: <strong>${escapeHtml(formatDeliveryDate(order.estimatedDeliveryAt))}</strong></p>`}
        </section>
        ${order.transactionId ? `<p>Transaction ID: ${escapeHtml(order.transactionId)}</p>` : ''}
        ${receipt}
        ${canCancel ? `<button class="button button-outline cancel-order-button" type="button" data-cancel-order="${orderId}">Cancel order</button>` : ''}
      </article>`;
    });
    currentOrderIndex = Math.min(currentOrderIndex, Math.max(0, renderedOrderCards.length - 1));
    orderSummary.textContent = orders.length
      ? `${orders.length} ${orders.length === 1 ? 'order' : 'orders'} in your purchase history.`
      : 'Your placed orders will appear here.';
    openOrderHistoryButton.disabled = orders.length === 0;
    renderCurrentOrder();
    if (Number.isFinite(nextCancellationDeadline)) {
      orderCancellationTimer = window.setTimeout(() => {
        orderCancellationTimer = null;
        renderOrders(currentOrders);
      }, Math.max(0, nextCancellationDeadline - Date.now() + 1));
    }
  }

  async function loadDashboard(profile) {
    currentProfile = profile;
    profileAccess.hidden = true;
    profileDashboard.hidden = false;
    status.textContent = '';
    updateProfileDetails(profile);
    currentOrders = [];
    renderedOrderCards = [];
    currentOrderIndex = 0;
    orderSummary.textContent = 'Loading your orders…';
    openOrderHistoryButton.disabled = true;
    renderCurrentOrder();
    try {
      const { orders } = await window.nexoraApi('/orders');
      renderOrders(Array.isArray(orders) ? orders : []);
    } catch (error) {
      console.error('Unable to load order history.', error);
      orderSummary.textContent = 'Your order history could not be loaded.';
      renderCurrentOrder();
      status.textContent = error.message || 'Your order history could not be loaded.';
    }
  }

  function setAuthMode(mode) {
    const showRegister = mode === 'register';
    registerForm.hidden = !showRegister;
    loginForm.hidden = showRegister;
    document.querySelector('#showRegister').setAttribute('aria-pressed', String(showRegister));
    document.querySelector('#showLogin').setAttribute('aria-pressed', String(!showRegister));
    accessTitle.textContent = showRegister ? 'Create an account' : 'Welcome back';
    registerError.textContent = '';
    loginError.textContent = '';
  }

  async function loadProfile() {
    clearOrderCancellationTimer();
    try {
      const { user } = await window.nexoraApi('/auth/me');
      if (user) {
        await loadDashboard(user);
      } else {
        currentProfile = null;
        if (orderHistoryDialog.open) orderHistoryDialog.close();
        profileDashboard.hidden = true;
        profileAccess.hidden = false;
        currentOrders = [];
        renderedOrderCards = [];
        currentOrderIndex = 0;
        openOrderHistoryButton.disabled = true;
        setAuthMode('register');
      }
    } catch (error) {
      console.error('Unable to check the account session.', error);
      if (orderHistoryDialog.open) orderHistoryDialog.close();
      profileDashboard.hidden = true;
      profileAccess.hidden = false;
      currentOrders = [];
      renderedOrderCards = [];
      currentOrderIndex = 0;
      openOrderHistoryButton.disabled = true;
      setAuthMode('login');
      loginError.textContent = error.message || 'The account service is unavailable. Try again later.';
    }
  }

  document.querySelector('#showRegister').addEventListener('click', () => setAuthMode('register'));
  document.querySelector('#showLogin').addEventListener('click', () => setAuthMode('login'));
  document.querySelector('#forgotPasswordLink').addEventListener('click', () => {
    const enteredEmail = String(loginForm.elements.email.value || '').trim();
    forgotPasswordForm.reset();
    forgotPasswordForm.elements.email.value = enteredEmail;
    document.querySelector('#forgotPasswordError').textContent = '';
    document.querySelector('#forgotPasswordStatus').textContent = '';
    forgotPasswordDialog.showModal();
  });
  document.querySelector('#closeForgotPassword').addEventListener('click', () => forgotPasswordDialog.close());
  forgotPasswordForm.addEventListener('submit', async event => {
    event.preventDefault();
    const button = forgotPasswordForm.querySelector('[type="submit"]');
    const errorMessage = document.querySelector('#forgotPasswordError');
    const statusMessage = document.querySelector('#forgotPasswordStatus');
    const email = String(new FormData(forgotPasswordForm).get('email') || '').trim();
    errorMessage.textContent = '';
    statusMessage.textContent = '';
    button.disabled = true;
    try {
      const result = await window.nexoraApi('/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email })
      });
      statusMessage.textContent = result.message;
    } catch (error) {
      console.error('Unable to request a password reset.', error);
      errorMessage.textContent = error.message || 'The reset request could not be submitted.';
    } finally {
      button.disabled = false;
    }
  });
  document.querySelectorAll('[data-password-toggle]').forEach(button => {
    button.addEventListener('click', () => {
      const input = document.getElementById(button.dataset.passwordToggle);
      const isVisible = input.type === 'password';
      input.type = isVisible ? 'text' : 'password';
      button.textContent = isVisible ? 'Hide' : 'Show';
      button.setAttribute('aria-label', `${isVisible ? 'Hide' : 'Show'} password`);
      button.setAttribute('aria-pressed', String(isVisible));
    });
  });

  registerForm.addEventListener('submit', async event => {
    event.preventDefault();
    registerError.textContent = '';
    const submitButton = registerForm.querySelector('[type="submit"]');
    submitButton.disabled = true;
    const data = new FormData(registerForm);
    try {
      const { user } = await window.nexoraApi('/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          name: String(data.get('name') || '').trim(),
          email: String(data.get('email') || '').trim(),
          phone: String(data.get('phone') || '').trim(),
          address: String(data.get('address') || '').trim(),
          city: String(data.get('city') || '').trim(),
          password: String(data.get('password') || '')
        })
      });
      registerForm.reset();
      await loadDashboard(user);
    } catch (error) {
      console.error('Unable to register the account.', error);
      if (error.status === 409) {
        setAuthMode('login');
        loginError.textContent = 'An account already exists for that email. Log in with its password.';
      } else {
        registerError.textContent = error.message || 'The account could not be created.';
      }
    } finally {
      submitButton.disabled = false;
    }
  });

  loginForm.addEventListener('submit', async event => {
    event.preventDefault();
    loginError.textContent = '';
    const submitButton = loginForm.querySelector('[type="submit"]');
    submitButton.disabled = true;
    const data = new FormData(loginForm);
    try {
      const { user } = await window.nexoraApi('/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          email: String(data.get('email') || '').trim(),
          password: String(data.get('password') || '')
        })
      });
      loginForm.reset();
      await loadDashboard(user);
    } catch (error) {
      console.error('Unable to log in.', error);
      loginError.textContent = error.message || 'You could not be logged in.';
    } finally {
      submitButton.disabled = false;
    }
  });

  document.querySelector('#profileSignOut').addEventListener('click', async () => {
    try {
      await window.nexoraApi('/auth/logout', { method: 'POST' });
      await loadProfile();
      setAuthMode('login');
    } catch (error) {
      console.error('Unable to sign out.', error);
      status.textContent = error.message || 'You could not be signed out.';
    }
  });

  document.querySelector('#editProfile').addEventListener('click', () => {
    populateEditor(currentProfile || {});
    status.textContent = '';
    editDialog.showModal();
  });

  openOrderHistoryButton.addEventListener('click', () => {
    if (!renderedOrderCards.length) return;
    renderCurrentOrder();
    orderHistoryDialog.showModal();
  });
  document.querySelector('#closeProfileOrders').addEventListener('click', () => orderHistoryDialog.close());
  previousOrderButton.addEventListener('click', () => {
    if (currentOrderIndex === 0) return;
    currentOrderIndex -= 1;
    renderCurrentOrder();
  });
  nextOrderButton.addEventListener('click', () => {
    if (currentOrderIndex >= renderedOrderCards.length - 1) return;
    currentOrderIndex += 1;
    renderCurrentOrder();
  });

  document.querySelector('#closeProfileEdit').addEventListener('click', () => editDialog.close());
  document.querySelector('#cancelProfileEdit').addEventListener('click', () => editDialog.close());

  form.addEventListener('submit', async event => {
    event.preventDefault();
    const submitButton = form.querySelector('[type="submit"]');
    submitButton.disabled = true;
    const data = new FormData(form);
    const updates = Object.fromEntries(['name', 'phone', 'address', 'city'].map(field => [
      field,
      String(data.get(field) || '').trim()
    ]));
    try {
      const { user } = await window.nexoraApi('/profile', {
        method: 'PATCH',
        body: JSON.stringify(updates)
      });
      currentProfile = user;
      updateProfileDetails(user);
      status.textContent = 'Your profile has been saved.';
      editDialog.close();
    } catch (error) {
      console.error('Unable to save the profile.', error);
      status.textContent = error.message || 'The profile could not be saved.';
    } finally {
      submitButton.disabled = false;
    }
  });

  orderList.addEventListener('click', event => {
    const button = event.target.closest('[data-cancel-order]');
    if (!button) return;
    orderToCancel = button.dataset.cancelOrder;
    cancelOrderDialog.showModal();
  });

  document.querySelector('#keepOrder').addEventListener('click', () => {
    orderToCancel = null;
    cancelOrderDialog.close();
  });
  document.querySelector('#confirmCancelOrder').addEventListener('click', async () => {
    if (!orderToCancel) return;
    const orderId = orderToCancel;
    const button = document.querySelector('#confirmCancelOrder');
    button.disabled = true;
    try {
      await window.nexoraApi(`/orders/${encodeURIComponent(orderId)}/cancel`, { method: 'PATCH' });
      cancelOrderDialog.close();
      orderToCancel = null;
      await loadProfile();
      status.textContent = `Order ${orderId} was cancelled.`;
    } catch (error) {
      console.error('Unable to cancel the order.', error);
      const message = error.message || 'The order could not be cancelled.';
      cancelOrderDialog.close();
      orderToCancel = null;
      if (error.status === 409) await loadProfile();
      status.textContent = message;
    } finally {
      button.disabled = false;
    }
  });

  loadProfile();
})();

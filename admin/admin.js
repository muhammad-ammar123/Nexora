(function () {
  const loginPanel = document.querySelector('#adminLoginPanel');
  const loginForm = document.querySelector('#adminLoginForm');
  const dashboard = document.querySelector('#adminDashboard');
  const loginError = document.querySelector('#adminLoginError');
  const forgotPasswordDialog = document.querySelector('#adminForgotPasswordDialog');
  const forgotPasswordForm = document.querySelector('#adminForgotPasswordForm');
  const logoutButton = document.querySelector('#adminLogout');
  const profileButton = document.querySelector('#adminMyProfile');
  const profileDialog = document.querySelector('#adminProfileDialog');
  const passwordForm = document.querySelector('#adminPasswordForm');
  const passwordStatus = document.querySelector('#adminPasswordStatus');
  const identity = document.querySelector('#adminIdentity');
  const dailySalesDate = document.querySelector('#dailySalesDate');
  const downloadDailySalesButton = document.querySelector('#downloadDailySales');
  const dailySalesStatus = document.querySelector('#dailySalesStatus');
  const adminTitle = document.querySelector('#adminTitle');
  const productManagementView = document.querySelector('#productManagementView');
  const userManagementView = document.querySelector('#userManagementView');
  const usersSearch = document.querySelector('#userSearch');
  const userRows = document.querySelector('#adminUserRows');
  const userListStatus = document.querySelector('#userListStatus');
  const previousUserPage = document.querySelector('#previousUserPage');
  const nextUserPage = document.querySelector('#nextUserPage');
  const userPageLabel = document.querySelector('#userPageLabel');
  const userOrdersDialog = document.querySelector('#userOrdersDialog');
  const userOrderProfile = document.querySelector('#userOrderProfile');
  const userOrderStatus = document.querySelector('#userOrderStatus');
  const userOrderHistory = document.querySelector('#userOrderHistory');
  const userDeleteDialog = document.querySelector('#userDeleteDialog');
  const userDeletePrompt = document.querySelector('#userDeletePrompt');
  const userDeleteError = document.querySelector('#userDeleteError');
  const userDeleteButton = document.querySelector('#confirmUserDelete');
  const productRows = document.querySelector('#adminProductRows');
  const productListStatus = document.querySelector('#productListStatus');
  const productSearch = document.querySelector('#productSearch');
  const categoryFilter = document.querySelector('#productCategoryFilter');
  const productDialog = document.querySelector('#productDialog');
  const productForm = document.querySelector('#productForm');
  const productCategory = document.querySelector('#productCategory');
  const productFormError = document.querySelector('#productFormError');
  const saveButton = document.querySelector('#saveProduct');
  const imageInput = document.querySelector('#productImageFile');
  const imageFileHint = document.querySelector('#imageFileHint');
  const imagePreviewWrap = document.querySelector('#imagePreviewWrap');
  const imagePreview = document.querySelector('#productImagePreview');
  const deleteDialog = document.querySelector('#productDeleteDialog');
  const deleteError = document.querySelector('#productDeleteError');
  const deleteButton = document.querySelector('#confirmProductDelete');
  const newCategoryDialog = document.querySelector('#newCategoryDialog');
  const newCategoryForm = document.querySelector('#newCategoryForm');
  const newCategoryError = document.querySelector('#newCategoryError');
  const categoryOptions = ['Shoes', 'Watches', 'Wallets', 'Sunglasses'];
  const addCategoryOption = '__add_category__';
  const lowStockThreshold = 5;
  let products = [];
  let users = [];
  let userPage = 1;
  let userPages = 1;
  let userLoadSequence = 0;
  let userHistorySequence = 0;
  let userSearchTimer;
  let currentUserHistoryId = null;
  let deletingUserId = null;
  let editingProductId = null;
  let deletingProductId = null;
  let previousCategorySelection = '';
  let previewUrls = [];
  let currentProductImages = [];

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, character => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[character]);
  }

  function formatPrice(value) {
    return `PKR ${new Intl.NumberFormat('en-PK').format(value)}`;
  }

  function formatDate(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime())
      ? 'Date unavailable'
      : new Intl.DateTimeFormat('en-PK', { dateStyle: 'medium' }).format(date);
  }

  function getPakistanDate(value) {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Karachi',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).formatToParts(value);
    const dateParts = Object.fromEntries(parts.map(part => [part.type, part.value]));
    return `${dateParts.year}-${dateParts.month}-${dateParts.day}`;
  }

  function getNextDeliveryStatus(status) {
    return {
      Booked: 'Packing',
      Packing: 'Out for delivery',
      'Out for delivery': 'Delivered'
    }[status] || '';
  }

  function getStockQuantity(product) {
    return Number.isInteger(product.stockQuantity) ? product.stockQuantity : product.inStock ? 8 : 0;
  }

  function setAuthenticated(user) {
    loginPanel.hidden = true;
    dashboard.hidden = false;
    logoutButton.hidden = false;
    profileButton.hidden = false;
    identity.textContent = `Signed in as ${user.name} (${user.email})`;
    document.querySelector('#adminProfileName').textContent = user.name;
    document.querySelector('#adminProfileEmail').textContent = user.email;
  }

  function showLogin(message) {
    loginPanel.hidden = false;
    dashboard.hidden = true;
    logoutButton.hidden = true;
    profileButton.hidden = true;
    if (profileDialog.open) profileDialog.close();
    loginError.textContent = message || '';
  }

  function refreshCategoryOptions() {
    const categories = [...new Set([
      ...categoryOptions,
      ...products.map(product => String(product.category || '').trim()).filter(Boolean)
    ])].sort((a, b) => a.localeCompare(b));
    const selectedFilter = categoryFilter.value;
    categoryFilter.replaceChildren(
      new Option('All categories', 'all'),
      ...categories.map(category => new Option(category, category))
    );
    categoryFilter.value = categories.includes(selectedFilter) ? selectedFilter : 'all';

    const selectedCategory = productCategory.value;
    productCategory.replaceChildren(
      new Option('Choose category', ''),
      ...categories.map(category => new Option(category, category)),
      new Option('+ Add new category…', addCategoryOption)
    );
    productCategory.value = categories.includes(selectedCategory) ? selectedCategory : '';
    previousCategorySelection = productCategory.value;
  }

  function updateSummary() {
    document.querySelector('#totalProducts').textContent = products.length;
    document.querySelector('#stockUnits').textContent = products.reduce((total, product) => total + getStockQuantity(product), 0);
    document.querySelector('#lowStockProducts').textContent = products.filter(product => {
      const quantity = getStockQuantity(product);
      return quantity > 0 && quantity <= lowStockThreshold;
    }).length;
    document.querySelector('#outOfStockProducts').textContent = products.filter(product => getStockQuantity(product) === 0).length;
  }

  function renderProducts() {
    const query = productSearch.value.trim().toLowerCase();
    const category = categoryFilter.value;
    const filtered = products.filter(product =>
      (category === 'all' || product.category === category) &&
      `${product.name} ${product.category} ${product.subcategory} ${product.description || ''} ${(product.keywords || []).join(' ')} ${product.id} ${getStockQuantity(product)}`.toLowerCase().includes(query)
    );
    productRows.innerHTML = filtered.map(product => `
      <tr>
        <td><div class="admin-product-info">
          <img src="../${escapeHtml(product.image)}" alt="" loading="lazy">
          <div class="admin-product-copy"><strong>${escapeHtml(product.name)}</strong><small>${escapeHtml(product.id)}</small><small class="admin-product-description">${escapeHtml(product.description || 'No description added yet.')}</small></div>
        </div></td>
        <td>${escapeHtml(product.category)}<small>${escapeHtml(product.subcategory)}</small></td>
        <td>${formatPrice(product.price)}${product.previousPrice ? `<small><del>${formatPrice(product.previousPrice)}</del></small>` : ''}</td>
        <td><div class="admin-inventory-cell">
          <span class="admin-status ${getStockQuantity(product) === 0 ? 'is-out' : getStockQuantity(product) <= lowStockThreshold ? 'is-low' : 'is-healthy'}">${getStockQuantity(product) === 0 ? 'Out of stock' : getStockQuantity(product) <= lowStockThreshold ? 'Low stock' : 'In stock'}</span>
          <strong>${getStockQuantity(product).toLocaleString('en-PK')} units</strong>
          <div class="admin-stock-adjust"><input id="stock-${escapeHtml(product.id)}" data-stock-input aria-label="Update stock for ${escapeHtml(product.name)}" type="number" min="0" max="1000000" step="1" value="${getStockQuantity(product)}" required><button type="button" data-save-stock="${escapeHtml(product.id)}">Update</button></div>
        </div></td>
        <td><span class="admin-status ${product.active === false ? 'is-hidden' : ''}">${product.active === false ? 'Hidden' : 'Visible'}</span></td>
        <td><div class="admin-row-actions">
          <button type="button" data-edit-product="${escapeHtml(product.id)}">Edit</button>
          <button type="button" data-toggle-product="${escapeHtml(product.id)}">${product.active === false ? 'Show' : 'Hide'}</button>
          <button class="delete-product-button" type="button" data-delete-product="${escapeHtml(product.id)}">Delete</button>
        </div></td>
      </tr>`).join('');
    productListStatus.textContent = `${filtered.length} of ${products.length} products`;
    if (!filtered.length) {
      productRows.innerHTML = `<tr><td colspan="6">${products.length ? 'No products match your filters.' : 'No products found. Add your first product.'}</td></tr>`;
    }
    updateSummary();
  }

  function renderUsers(result) {
    users = result.users;
    userPage = result.pagination.page;
    userPages = result.pagination.pages;
    userRows.innerHTML = users.map(user => `
      <tr>
        <td><div class="admin-product-copy"><strong>${escapeHtml(user.name)}</strong><small>${escapeHtml(user.email)}</small></div></td>
        <td><div class="admin-user-contact"><strong>${escapeHtml(user.phone || 'No phone provided')}</strong><small>${escapeHtml(user.city || 'No city provided')}</small></div></td>
        <td><span class="admin-user-role${user.role === 'admin' ? ' is-admin' : ''}">${escapeHtml(user.role || 'customer')}</span></td>
        <td>${formatDate(user.createdAt)}</td>
        <td>${Number(user.orderCount) || 0}</td>
        <td>${formatPrice(Number(user.orderValue) || 0)}</td>
        <td><div class="admin-row-actions admin-user-actions">
          ${user.role === 'admin' ? '<span class="admin-user-role is-admin-account">Admin account</span>' : `<button class="admin-user-history-button" type="button" data-user-history="${escapeHtml(user.id)}">View purchases</button><button class="delete-user-button" type="button" data-delete-user="${escapeHtml(user.id)}">Delete user</button>`}
        </div></td>
      </tr>`).join('');
    userListStatus.textContent = `${result.pagination.total} registered ${result.pagination.total === 1 ? 'user' : 'users'}`;
    if (!users.length) {
      userRows.innerHTML = '<tr><td colspan="7">No users match your search.</td></tr>';
    }
    userPageLabel.textContent = `Page ${userPage} of ${Math.max(1, userPages)}`;
    previousUserPage.disabled = userPage <= 1;
    nextUserPage.disabled = userPage >= userPages;
  }

  async function loadUsers(page = 1) {
    const requestSequence = ++userLoadSequence;
    userListStatus.textContent = 'Loading users…';
    const query = new URLSearchParams({
      page: String(page),
      search: usersSearch.value.trim()
    });
    try {
      const result = await window.nexoraApi(`/admin/users?${query}`);
      if (requestSequence !== userLoadSequence) return;
      renderUsers(result);
    } catch (error) {
      if (requestSequence !== userLoadSequence) return;
      console.error('Unable to load registered users.', error);
      userRows.replaceChildren();
      userListStatus.textContent = error.message || 'Users could not be loaded.';
    }
  }

  function setAdminView(view) {
    const showUsers = view === 'users';
    productManagementView.hidden = showUsers;
    userManagementView.hidden = !showUsers;
    adminTitle.textContent = showUsers ? 'User management' : 'Product catalog';
    document.querySelector('#showProductsView').classList.toggle('is-selected', !showUsers);
    document.querySelector('#showProductsView').setAttribute('aria-pressed', String(!showUsers));
    document.querySelector('#showUsersView').classList.toggle('is-selected', showUsers);
    document.querySelector('#showUsersView').setAttribute('aria-pressed', String(showUsers));
    if (showUsers) loadUsers(1);
  }

  async function openUserHistory(userId) {
    const requestSequence = ++userHistorySequence;
    currentUserHistoryId = userId;
    userOrderProfile.replaceChildren();
    userOrderHistory.replaceChildren();
    userOrderStatus.textContent = 'Loading purchase history…';
    userOrderStatus.classList.remove('admin-error');
    if (!userOrdersDialog.open) userOrdersDialog.showModal();
    try {
      const result = await window.nexoraApi(`/admin/users/${encodeURIComponent(userId)}/orders`);
      if (requestSequence !== userHistorySequence || !userOrdersDialog.open) return;
      const user = result.user;
      userOrderProfile.innerHTML = `
        <div><span>Name</span><strong>${escapeHtml(user.name)}</strong></div>
        <div><span>Email address</span><strong>${escapeHtml(user.email)}</strong></div>
        <div><span>WhatsApp number</span><strong>${escapeHtml(user.phone || 'Not provided')}</strong></div>
        <div><span>City</span><strong>${escapeHtml(user.city || 'Not provided')}</strong></div>`;
      userOrderStatus.textContent = result.orders.length
        ? `${result.orders.length} ${result.orders.length === 1 ? 'order' : 'orders'} in purchase history`
        : 'No purchases have been recorded for this user.';
      userOrderHistory.innerHTML = result.orders.map(order => {
        const nextStatus = getNextDeliveryStatus(order.status);
        return `<article class="admin-order-card">
          <div class="admin-order-heading">
            <div><strong>Order ${escapeHtml(order.id)}</strong><small>${formatDate(order.createdAt)}</small></div>
            <div class="admin-order-total">${formatPrice(order.total)}</div>
          </div>
          <div class="admin-order-meta">
            <span class="admin-status${order.status === 'Cancelled' ? ' is-hidden' : order.status === 'Delivered' ? ' is-delivered' : ' is-progress'}">${escapeHtml(order.status)}</span>
            <span>Estimated delivery: ${formatDate(order.estimatedDeliveryAt)}</span>
            <span>${escapeHtml(order.paymentMethod)}</span>
            <span>${escapeHtml(order.paymentStatus)}</span>
          </div>
          <div class="admin-order-history">
            ${order.trackingHistory.map(event => `<span><strong>${escapeHtml(event.status)}</strong> · ${formatDate(event.at)}</span>`).join('')}
          </div>
          <div class="admin-order-items">
            ${order.items.map(item => `<div class="admin-order-item">
              <span><strong>${escapeHtml(item.product)}</strong><small>Product ${escapeHtml(item.id)} · ${item.quantity} × ${formatPrice(item.price)}</small></span>
              <strong>${formatPrice(item.quantity * item.price)}</strong>
            </div>`).join('')}
          </div>
          <div class="admin-order-meta">
            <span>Subtotal: ${formatPrice(order.subtotal)}</span>
            <span>Delivery: ${formatPrice(order.delivery)}</span>
            <strong>Total: ${formatPrice(order.total)}</strong>
          </div>
          ${nextStatus ? `<button class="button button-outline admin-order-advance" type="button" data-advance-user-order="${escapeHtml(order.id)}" data-next-status="${escapeHtml(nextStatus)}">Mark as ${escapeHtml(nextStatus)}</button>` : ''}
        </article>`;
      }).join('');
    } catch (error) {
      if (requestSequence !== userHistorySequence || !userOrdersDialog.open) return;
      console.error('Unable to load user purchase history.', error);
      userOrderStatus.textContent = error.message || 'Purchase history could not be loaded.';
      userOrderStatus.classList.add('admin-error');
    }
  }

  async function advanceUserOrderStatus(button) {
    const userId = currentUserHistoryId;
    const orderId = button.dataset.advanceUserOrder;
    const historySequence = userHistorySequence;
    if (!userId) return;
    button.disabled = true;
    userOrderStatus.textContent = 'Updating delivery status…';
    userOrderStatus.classList.remove('admin-error');
    try {
      await window.nexoraApi(`/admin/orders/${encodeURIComponent(orderId)}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: button.dataset.nextStatus })
      });
      if (historySequence !== userHistorySequence || currentUserHistoryId !== userId || !userOrdersDialog.open) return;
      await openUserHistory(userId);
    } catch (error) {
      console.error('Unable to update order delivery status.', error);
      userOrderStatus.textContent = error.message || 'The order status could not be updated.';
      userOrderStatus.classList.add('admin-error');
      button.disabled = false;
    }
  }

  async function loadProducts() {
    productListStatus.textContent = 'Loading products…';
    try {
      const result = await window.nexoraApi('/admin/products');
      products = result.products;
      refreshCategoryOptions();
      renderProducts();
    } catch (error) {
      console.error('Unable to load admin products.', error);
      productListStatus.textContent = error.message || 'Products could not be loaded.';
    }
  }

  async function updateProductStock(button) {
    const input = button.closest('tr').querySelector('[data-stock-input]');
    if (!input.reportValidity()) return;
    const stockQuantity = Number(input.value);
    if (!Number.isInteger(stockQuantity) || stockQuantity < 0 || stockQuantity > 1000000) {
      input.setCustomValidity('Enter a whole quantity from 0 to 1,000,000.');
      input.reportValidity();
      input.setCustomValidity('');
      return;
    }
    button.disabled = true;
    try {
      await window.nexoraApi(`/admin/products/${encodeURIComponent(button.dataset.saveStock)}/stock`, {
        method: 'PATCH',
        body: JSON.stringify({ stockQuantity })
      });
      await loadProducts();
    } catch (error) {
      console.error('Unable to update product stock.', error);
      productListStatus.textContent = error.message || 'Product stock could not be updated.';
    } finally {
      button.disabled = false;
    }
  }

  async function loadAdmin() {
    try {
      const { user } = await window.nexoraApi('/admin/session');
      setAuthenticated(user);
      await loadProducts();
    } catch (error) {
      showLogin(error.status === 403
        ? 'This account does not have administrator access.'
        : error.status === 401
          ? ''
          : error.message || 'The admin service is unavailable.');
    }
  }

  async function downloadDailySales() {
    const reportDate = dailySalesDate.value;
    if (!reportDate) {
      dailySalesDate.reportValidity();
      return;
    }
    downloadDailySalesButton.disabled = true;
    dailySalesStatus.classList.remove('admin-error');
    dailySalesStatus.textContent = 'Preparing Excel report…';
    try {
      const blob = await window.nexoraApiDownload(`/admin/reports/daily-sales.xlsx?date=${encodeURIComponent(reportDate)}`);
      const downloadUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = downloadUrl;
      link.download = `nexora-daily-sales-${reportDate}.xlsx`;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
      dailySalesStatus.textContent = `Downloaded report for ${reportDate}.`;
    } catch (error) {
      console.error('Unable to download the daily sales report.', error);
      dailySalesStatus.textContent = error.message || 'The sales report could not be downloaded.';
      dailySalesStatus.classList.add('admin-error');
    } finally {
      downloadDailySalesButton.disabled = false;
    }
  }

  function clearPreview() {
    previewUrls.forEach(url => URL.revokeObjectURL(url));
    previewUrls = [];
    imagePreview.replaceChildren();
    imagePreviewWrap.hidden = true;
  }

  function renderImagePreviews(images) {
    clearPreview();
    images.forEach((image, index) => {
      const figure = document.createElement('figure');
      figure.className = 'admin-image-preview-item';
      const preview = document.createElement('img');
      preview.src = image.file ? URL.createObjectURL(image.file) : image.src;
      if (image.file) previewUrls.push(preview.src);
      preview.alt = `Product photo ${index + 1}`;
      const caption = document.createElement('figcaption');
      caption.textContent = image.label;
      figure.append(preview, caption);
      imagePreview.append(figure);
    });
    imagePreviewWrap.hidden = images.length === 0;
  }

  function renderCurrentImagePreviews() {
    renderImagePreviews(currentProductImages.map((image, index) => ({
      src: new URL(`../${image}`, window.location.href).href,
      label: index === 0 ? `Current photo ${index + 1} · cover` : `Current photo ${index + 1}`
    })));
  }

  function resetProductForm() {
    currentProductImages = [];
    productForm.reset();
    editingProductId = null;
    previousCategorySelection = '';
    imageInput.required = true;
    imageFileHint.textContent = 'Choose 1–4 photos (max 5 MB each). On edit, selecting photos replaces the current gallery.';
    document.querySelector('#productDialogTitle').textContent = 'Add product';
    saveButton.textContent = 'Save product';
    document.querySelector('#productStockQuantity').value = '0';
    document.querySelector('#productActive').checked = true;
    productFormError.textContent = '';
    clearPreview();
  }

  function openProductForm(product) {
    resetProductForm();
    if (product) {
      editingProductId = product.id;
      imageInput.required = false;
      currentProductImages = Array.isArray(product.images) && product.images.length
        ? product.images
        : [product.image];
      document.querySelector('#productDialogTitle').textContent = 'Edit product';
      saveButton.textContent = 'Save changes';
      ['name', 'category', 'subcategory', 'color', 'price', 'previousPrice', 'description', 'stockQuantity'].forEach(field => {
        productForm.elements[field].value = product[field] === null ? '' : product[field];
      });
      previousCategorySelection = product.category;
      productForm.elements.stockQuantity.value = String(getStockQuantity(product));
      productForm.elements.keywords.value = (product.keywords || []).join(', ');
      document.querySelector('#productFeatured').checked = product.featured;
      document.querySelector('#productActive').checked = product.active !== false;
      renderCurrentImagePreviews();
      imageFileHint.textContent = 'Current gallery shown below. Choose 1–4 photos to replace it.';
    }
    productDialog.showModal();
  }

  function updateImagePreview() {
    const files = Array.from(imageInput.files);
    if (!files.length) {
      renderCurrentImagePreviews();
      return;
    }
    if (files.length > 4) {
      imageInput.setCustomValidity('Choose no more than 4 product photos.');
      imageInput.reportValidity();
      imageInput.setCustomValidity('');
      imageInput.value = '';
      renderCurrentImagePreviews();
      return;
    }
    if (files.some(file => file.size > 5 * 1024 * 1024)) {
      imageInput.setCustomValidity('Each product photo must be no larger than 5 MB.');
      imageInput.reportValidity();
      imageInput.setCustomValidity('');
      imageInput.value = '';
      renderCurrentImagePreviews();
      return;
    }
    renderImagePreviews(files.map(file => ({
      file,
      label: file.name
    })));
    imageFileHint.textContent = `${files.length} photo${files.length === 1 ? '' : 's'} selected · first photo is the cover`;
  }

  function buildProductFormData() {
    const data = new FormData();
    ['name', 'category', 'subcategory', 'color', 'price', 'previousPrice', 'description', 'keywords', 'stockQuantity'].forEach(field => {
      data.set(field, String(productForm.elements[field].value || '').trim());
    });
    data.set('featured', String(document.querySelector('#productFeatured').checked));
    data.set('active', String(document.querySelector('#productActive').checked));
    Array.from(imageInput.files).forEach(file => data.append('imageFiles', file));
    return data;
  }

  loginForm.addEventListener('submit', async event => {
    event.preventDefault();
    loginError.textContent = '';
    const button = loginForm.querySelector('[type="submit"]');
    button.disabled = true;
    try {
      const formData = new FormData(loginForm);
      await window.nexoraApi('/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          email: String(formData.get('email') || '').trim(),
          password: String(formData.get('password') || '')
        })
      });
      loginForm.reset();
      await loadAdmin();
    } catch (error) {
      console.error('Unable to sign in to the admin dashboard.', error);
      loginError.textContent = error.message || 'Sign in failed.';
    } finally {
      button.disabled = false;
    }
  });

  document.querySelector('#adminForgotPasswordLink').addEventListener('click', () => {
    const enteredEmail = String(loginForm.elements.email.value || '').trim();
    forgotPasswordForm.reset();
    forgotPasswordForm.elements.email.value = enteredEmail;
    document.querySelector('#adminForgotPasswordError').textContent = '';
    document.querySelector('#adminForgotPasswordStatus').textContent = '';
    forgotPasswordDialog.showModal();
  });
  document.querySelector('#closeAdminForgotPassword').addEventListener('click', () => forgotPasswordDialog.close());
  forgotPasswordForm.addEventListener('submit', async event => {
    event.preventDefault();
    const button = forgotPasswordForm.querySelector('[type="submit"]');
    const errorMessage = document.querySelector('#adminForgotPasswordError');
    const statusMessage = document.querySelector('#adminForgotPasswordStatus');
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
      console.error('Unable to request an admin password reset.', error);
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
      const label = button.getAttribute('aria-label').replace(/^(Show|Hide) /, '');
      button.setAttribute('aria-label', `${isVisible ? 'Hide' : 'Show'} ${label}`);
      button.setAttribute('aria-pressed', String(isVisible));
    });
  });

  logoutButton.addEventListener('click', async () => {
    try {
      await window.nexoraApi('/auth/logout', { method: 'POST' });
      showLogin('');
    } catch (error) {
      console.error('Unable to sign out of the admin dashboard.', error);
      productListStatus.textContent = error.message || 'Sign out failed.';
    }
  });

  profileButton.addEventListener('click', () => {
    passwordForm.reset();
    passwordStatus.textContent = '';
    passwordStatus.classList.remove('admin-error');
    profileDialog.showModal();
  });
  document.querySelector('#closeAdminProfile').addEventListener('click', () => profileDialog.close());
  document.querySelector('#cancelAdminProfile').addEventListener('click', () => profileDialog.close());
  passwordForm.addEventListener('submit', async event => {
    event.preventDefault();
    const currentPassword = passwordForm.elements.currentPassword.value;
    const newPassword = passwordForm.elements.newPassword.value;
    if (newPassword !== passwordForm.elements.confirmPassword.value) {
      passwordStatus.textContent = 'The new passwords do not match.';
      passwordStatus.classList.add('admin-error');
      return;
    }

    const button = document.querySelector('#updateAdminPassword');
    button.disabled = true;
    passwordStatus.textContent = '';
    passwordStatus.classList.remove('admin-error');
    try {
      await window.nexoraApi('/admin/profile/password', {
        method: 'PATCH',
        body: JSON.stringify({ currentPassword, newPassword })
      });
      passwordForm.reset();
      passwordStatus.textContent = 'Your password has been updated.';
    } catch (error) {
      console.error('Unable to update the admin password.', error);
      passwordStatus.textContent = error.message || 'The password could not be updated.';
      passwordStatus.classList.add('admin-error');
    } finally {
      button.disabled = false;
    }
  });

  document.querySelector('#addProduct').addEventListener('click', () => openProductForm(null));
  dailySalesDate.value = getPakistanDate(new Date());
  downloadDailySalesButton.addEventListener('click', downloadDailySales);
  document.querySelector('#showProductsView').addEventListener('click', () => setAdminView('products'));
  document.querySelector('#showUsersView').addEventListener('click', () => setAdminView('users'));
  usersSearch.addEventListener('input', () => {
    window.clearTimeout(userSearchTimer);
    userSearchTimer = window.setTimeout(() => loadUsers(1), 250);
  });
  previousUserPage.addEventListener('click', () => {
    if (userPage > 1) loadUsers(userPage - 1);
  });
  nextUserPage.addEventListener('click', () => {
    if (userPage < userPages) loadUsers(userPage + 1);
  });
  userRows.addEventListener('click', event => {
    const historyButton = event.target.closest('[data-user-history]');
    if (historyButton) {
      openUserHistory(historyButton.dataset.userHistory);
      return;
    }
    const removeButton = event.target.closest('[data-delete-user]');
    if (!removeButton) return;
    const user = users.find(item => item.id === removeButton.dataset.deleteUser);
    if (!user || user.role === 'admin') return;
    deletingUserId = user.id;
    userDeleteError.textContent = '';
    const orderCount = Number(user.orderCount) || 0;
    userDeletePrompt.textContent = `Delete ${user.name} and ${orderCount} associated ${orderCount === 1 ? 'order' : 'orders'} permanently? This also removes purchase history. Reserved stock from unfulfilled orders will be returned to inventory.`;
    userDeleteDialog.showModal();
  });
  userOrderHistory.addEventListener('click', event => {
    const updateButton = event.target.closest('[data-advance-user-order]');
    if (updateButton) advanceUserOrderStatus(updateButton);
  });
  document.querySelector('#closeUserOrders').addEventListener('click', () => userOrdersDialog.close());
  document.querySelector('#closeUserOrdersFooter').addEventListener('click', () => userOrdersDialog.close());
  document.querySelector('#closeUserDelete').addEventListener('click', () => {
    deletingUserId = null;
    userDeleteDialog.close();
  });
  document.querySelector('#cancelUserDelete').addEventListener('click', () => {
    deletingUserId = null;
    userDeleteDialog.close();
  });
  userDeleteButton.addEventListener('click', async () => {
    if (!deletingUserId) return;
    userDeleteButton.disabled = true;
    userDeleteError.textContent = '';
    const deletedUserId = deletingUserId;
    try {
      const result = await window.nexoraApi(`/admin/users/${encodeURIComponent(deletedUserId)}`, { method: 'DELETE' });
      userDeleteDialog.close();
      deletingUserId = null;
      await loadUsers(1);
      const deletedOrders = Number(result.deletedOrders) || 0;
      userListStatus.textContent = `User and ${deletedOrders} associated ${deletedOrders === 1 ? 'order' : 'orders'} permanently deleted.`;
    } catch (error) {
      console.error('Unable to delete user.', error);
      userDeleteError.textContent = error.message || 'The user could not be deleted.';
    } finally {
      userDeleteButton.disabled = false;
    }
  });
  document.querySelector('#closeProductDialog').addEventListener('click', () => productDialog.close());
  document.querySelector('#cancelProduct').addEventListener('click', () => productDialog.close());
  productSearch.addEventListener('input', renderProducts);
  categoryFilter.addEventListener('change', renderProducts);
  imageInput.addEventListener('change', updateImagePreview);
  productCategory.addEventListener('change', () => {
    if (productCategory.value === addCategoryOption) {
      productCategory.value = previousCategorySelection;
      newCategoryForm.reset();
      newCategoryError.textContent = '';
      newCategoryDialog.showModal();
      return;
    }
    previousCategorySelection = productCategory.value;
  });
  document.querySelector('#closeNewCategory').addEventListener('click', () => newCategoryDialog.close());
  document.querySelector('#cancelNewCategory').addEventListener('click', () => newCategoryDialog.close());
  newCategoryForm.addEventListener('submit', event => {
    event.preventDefault();
    const category = String(newCategoryForm.elements.category.value || '').trim();
    const categoryPattern = /^[\p{L}\p{N}][\p{L}\p{N} &'\/-]*$/u;
    if (category.length < 2 || category.length > 40 || !categoryPattern.test(category)) {
      newCategoryError.textContent = 'Use 2 to 40 letters, numbers, spaces, apostrophes, ampersands, slashes, or hyphens.';
      return;
    }
    const duplicate = [...productCategory.options].find(option =>
      option.value !== addCategoryOption && option.value.toLocaleLowerCase() === category.toLocaleLowerCase()
    );
    if (duplicate) {
      productCategory.value = duplicate.value;
      previousCategorySelection = duplicate.value;
    } else {
      const option = new Option(category, category);
      productCategory.insertBefore(option, productCategory.querySelector(`option[value="${addCategoryOption}"]`));
      productCategory.value = category;
      previousCategorySelection = category;
    }
    newCategoryDialog.close();
  });

  productRows.addEventListener('click', async event => {
    const editButton = event.target.closest('[data-edit-product]');
    const toggleButton = event.target.closest('[data-toggle-product]');
    const stockButton = event.target.closest('[data-save-stock]');
    const removeButton = event.target.closest('[data-delete-product]');
    if (editButton) {
      openProductForm(products.find(product => product.id === editButton.dataset.editProduct));
      return;
    }
    if (stockButton) {
      await updateProductStock(stockButton);
      return;
    }
    if (removeButton) {
      const product = products.find(item => item.id === removeButton.dataset.deleteProduct);
      if (!product) return;
      deletingProductId = product.id;
      deleteError.textContent = '';
      document.querySelector('#productDeletePrompt').textContent =
        `“${product.name}” will be permanently removed from the store catalog.`;
      deleteDialog.showModal();
      return;
    }
    if (!toggleButton) return;
    const product = products.find(item => item.id === toggleButton.dataset.toggleProduct);
    if (!product) return;
    const active = product.active === false;
    try {
      await window.nexoraApi(`/admin/products/${encodeURIComponent(product.id)}/visibility`, {
        method: 'PATCH',
        body: JSON.stringify({ active })
      });
      await loadProducts();
    } catch (error) {
      console.error('Unable to update product visibility.', error);
      productListStatus.textContent = error.message || 'Product visibility could not be updated.';
    }
  });

  document.querySelector('#closeProductDelete').addEventListener('click', () => deleteDialog.close());
  document.querySelector('#cancelProductDelete').addEventListener('click', () => deleteDialog.close());
  deleteButton.addEventListener('click', async () => {
    if (!deletingProductId) return;
    deleteButton.disabled = true;
    deleteError.textContent = '';
    try {
      await window.nexoraApi(`/admin/products/${encodeURIComponent(deletingProductId)}`, { method: 'DELETE' });
      deleteDialog.close();
      deletingProductId = null;
      await loadProducts();
    } catch (error) {
      console.error('Unable to delete product.', error);
      const message = error.message || 'The product could not be deleted.';
      await loadProducts();
      deleteError.textContent = message;
    } finally {
      deleteButton.disabled = false;
    }
  });

  productForm.addEventListener('submit', async event => {
    event.preventDefault();
    productFormError.textContent = '';
    saveButton.disabled = true;
    const data = buildProductFormData();
    try {
      const path = editingProductId
        ? `/admin/products/${encodeURIComponent(editingProductId)}`
        : '/admin/products';
      await window.nexoraApi(path, {
        method: editingProductId ? 'PATCH' : 'POST',
        body: data
      });
      productDialog.close();
      resetProductForm();
      await loadProducts();
    } catch (error) {
      console.error('Unable to save product.', error);
      productFormError.textContent = error.message || 'The product could not be saved.';
    } finally {
      saveButton.disabled = false;
    }
  });

  loadAdmin();
})();

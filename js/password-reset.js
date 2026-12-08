(function () {
  const requestForm = document.querySelector('#requestResetForm');
  const resetForm = document.querySelector('#setNewPasswordForm');
  const status = document.querySelector('#resetPasswordStatus');
  const returnToLogin = document.querySelector('#returnToLogin');
  const token = new URLSearchParams(window.location.search).get('token') || '';

  function setStatus(message, isError) {
    status.textContent = message;
    status.className = isError ? 'signup-error' : 'signup-status';
  }

  if (token) {
    requestForm.hidden = true;
    resetForm.hidden = false;
    document.querySelector('#resetPageTitle').textContent = 'Choose a new password.';
    document.querySelector('.profile-page-banner > p:last-child').textContent =
      'Choose a new password for your NEXORA account.';
  }

  requestForm.addEventListener('submit', async event => {
    event.preventDefault();
    const button = requestForm.querySelector('[type="submit"]');
    const error = document.querySelector('#requestResetError');
    const email = String(new FormData(requestForm).get('email') || '').trim();
    error.textContent = '';
    button.disabled = true;
    try {
      const result = await window.nexoraApi('/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email })
      });
      setStatus(result.message, false);
    } catch (requestError) {
      console.error('Unable to request a password reset.', requestError);
      error.textContent = requestError.message || 'The reset request could not be submitted.';
    } finally {
      button.disabled = false;
    }
  });

  resetForm.addEventListener('submit', async event => {
    event.preventDefault();
    const button = resetForm.querySelector('[type="submit"]');
    const error = document.querySelector('#setPasswordError');
    const data = new FormData(resetForm);
    const password = String(data.get('password') || '');
    const confirmation = String(data.get('confirmPassword') || '');
    error.textContent = '';
    if (password !== confirmation) {
      error.textContent = 'The passwords do not match.';
      return;
    }

    button.disabled = true;
    try {
      const result = await window.nexoraApi('/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({ token, password })
      });
      resetForm.reset();
      resetForm.hidden = true;
      returnToLogin.hidden = false;
      setStatus(result.message, false);
      window.history.replaceState(null, '', window.location.pathname);
    } catch (requestError) {
      console.error('Unable to reset the password.', requestError);
      error.textContent = requestError.message || 'The password could not be reset.';
    } finally {
      button.disabled = false;
    }
  });
})();

(function () {
  const menuToggle = document.querySelector('#menuToggle');
  const mainNav = document.querySelector('#mainNav');
  if (menuToggle && mainNav) {
    menuToggle.addEventListener('click', () => {
      const open = mainNav.classList.toggle('open');
      menuToggle.setAttribute('aria-expanded', String(open));
    });
    mainNav.addEventListener('click', event => {
      if (event.target.closest('a')) {
        mainNav.classList.remove('open');
        menuToggle.setAttribute('aria-expanded', 'false');
      }
    });
  }

  const contactForm = document.querySelector('#contactForm');
  const contactSuccessDialog = document.querySelector('#contactSuccessDialog');
  if (contactForm && contactSuccessDialog) {
    contactForm.addEventListener('submit', event => {
      event.preventDefault();
      contactForm.reset();
      contactSuccessDialog.showModal();
    });
    document.querySelector('#closeContactSuccess').addEventListener('click', () => contactSuccessDialog.close());
    document.querySelector('#dismissContactSuccess').addEventListener('click', () => contactSuccessDialog.close());
    contactSuccessDialog.addEventListener('click', event => {
      if (event.target === contactSuccessDialog) contactSuccessDialog.close();
    });
  }

  const newsletterForm = document.querySelector('#newsletterForm');
  if (newsletterForm) {
    newsletterForm.addEventListener('submit', event => {
      event.preventDefault();
      document.querySelector('#newsletterMessage').textContent = 'Thank you. This demo form does not send email.';
      newsletterForm.reset();
    });
  }
})();

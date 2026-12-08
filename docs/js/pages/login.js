// Log in / Sign up page (Figure 1)
(function () {
  // Already logged in? Go straight to the home page for this role.
  const existing = getCurrentUser();
  if (existing) {
    location.replace(homeFor(existing.role));
    return;
  }

  const alertBox = $('#alert');
  const loginForm = $('#login-form');
  const signupForm = $('#signup-form');
  let chosenRole = 'learner';

  function showTab(name) {
    document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.dataset.tab === name));
    loginForm.hidden = name !== 'login';
    signupForm.hidden = name !== 'signup';
    clearAlert(alertBox);
  }

  document.querySelectorAll('.tab').forEach(tab =>
    tab.addEventListener('click', () => showTab(tab.dataset.tab)));
  document.querySelectorAll('[data-goto]').forEach(link =>
    link.addEventListener('click', e => { e.preventDefault(); showTab(link.dataset.goto); }));

  // Learner / Peer tutor choice
  document.querySelectorAll('#role-options .option').forEach(option => {
    option.addEventListener('click', () => {
      chosenRole = option.dataset.role;
      document.querySelectorAll('#role-options .option').forEach(o => o.classList.toggle('selected', o === option));
    });
  });

  // Which input belongs to each field name in an error (for the red border)
  // Never show an old email or password when the page comes back (for example
  // with the Back button after log out). Empty both forms every time it is shown.
  window.addEventListener('pageshow', () => {
    if (getCurrentUser()) return location.replace(homeFor(getCurrentUser().role));
    loginForm.reset();
    signupForm.reset();
  });

  const loginFields = { email: '#login-email', password: '#login-password' };
  const signupFields = { name: '#su-name', email: '#su-email', password: '#su-password', confirm: '#su-confirm', role: '#role-options' };

  loginForm.addEventListener('submit', e => {
    e.preventDefault();
    const user = tryAction(() => logIn($('#login-email').value, $('#login-password').value), alertBox, null, loginFields);
    if (user) {
      loginForm.reset();
      location.replace(homeFor(user.role));
    }
  });

  signupForm.addEventListener('submit', e => {
    e.preventDefault();
    const email = $('#su-email').value;
    const password = $('#su-password').value;
    const user = tryAction(() => {
      // Check the confirmation after the other fields so the first error shown is the first field
      if (!$('#su-name').value.trim() || !email.trim() || !password) return registerUser($('#su-name').value, email, password, chosenRole);
      if (password !== $('#su-confirm').value) throw fieldError('confirm', 'The two passwords do not match.');
      return registerUser($('#su-name').value, email, password, chosenRole);
    }, alertBox, null, signupFields);
    if (user) {
      logIn(email, password);
      signupForm.reset();
      location.replace(user.role === 'tutor' ? 'my-profile.html' : homeFor(user.role));
    }
  });

  // Show / hide password buttons
  document.querySelectorAll('.show-pass').forEach(btn => {
    btn.addEventListener('click', () => {
      const input = document.getElementById(btn.dataset.target);
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      btn.textContent = show ? 'Hide' : 'Show';
      btn.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
    });
  });

  showTab(getParam('tab') === 'signup' ? 'signup' : 'login');
})();

// Log in page - interactive effects (decoration only, nothing is saved).
// Moving background, sliding tabs, button ripple, shake on error,
// greeting and password strength.
(function () {
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function ripple(e, el) {
    const r = el.getBoundingClientRect();
    const dot = document.createElement('span');
    const size = Math.max(r.width, r.height);
    dot.className = 'ripple';
    dot.style.cssText = `width:${size}px;height:${size}px;left:${e.clientX - r.left - size / 2}px;top:${e.clientY - r.top - size / 2}px`;
    el.appendChild(dot);
    setTimeout(() => dot.remove(), 600);
  }

  /* ---------- 1. Background moves with the mouse ---------- */
  const side = document.getElementById('auth-side');
  if (side && !reduceMotion) {
    const blobs = side.querySelectorAll('.fx-blobs span');
    side.addEventListener('mousemove', e => {
      const r = side.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width - 0.5;
      const y = (e.clientY - r.top) / r.height - 0.5;
      blobs.forEach((b, n) => { b.style.transform = `translate(${x * (n + 1) * 18}px, ${y * (n + 1) * 18}px)`; });
    });
  }

  /* ---------- 2. Sliding tab underline ---------- */
  const ink = document.getElementById('tab-ink');
  function moveInk() {
    const active = document.querySelector('.auth-card .tab.active');
    if (!ink || !active) return;
    ink.style.left = active.offsetLeft + 'px';
    ink.style.width = active.offsetWidth + 'px';
  }
  document.querySelectorAll('.auth-card .tab, [data-goto]').forEach(el => el.addEventListener('click', () => setTimeout(moveInk, 0)));
  window.addEventListener('resize', moveInk);
  setTimeout(moveInk, 50);

  /* ---------- 3. Ripple on the form buttons + shake on error ---------- */
  document.querySelectorAll('.auth-card .btn').forEach(b => b.addEventListener('click', e => ripple(e, b)));
  const alertBox = document.getElementById('alert');
  const authCard = document.querySelector('.auth-card');
  if (alertBox && authCard) {
    new MutationObserver(() => {
      if (alertBox.querySelector('.alert-error, .error') || /error/i.test(alertBox.innerHTML)) {
        authCard.classList.remove('shake');
        void authCard.offsetWidth;
        authCard.classList.add('shake');
      }
    }).observe(alertBox, { childList: true, subtree: true });
    authCard.addEventListener('animationend', () => authCard.classList.remove('shake'));
  }

  /* ---------- 4. Greeting by time of day ---------- */
  const greet = document.querySelector('#greet span:last-child');
  if (greet) {
    const h = new Date().getHours();
    greet.textContent = h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
  }

  /* ---------- 5. Password strength ---------- */
  const pw = document.getElementById('su-password');
  const meter = document.getElementById('strength');
  const meterText = document.getElementById('strength-text');
  if (pw && meter) {
    const labels = ['8 to 64 characters, with at least one letter and one number.', 'Too weak: keep going', 'Okay: add a number or a letter', 'Good password', 'Strong password 💪'];
    pw.addEventListener('input', () => {
      const v = pw.value;
      let level = 0;
      if (v.length) level = 1;
      if (v.length >= 8 && /[a-z]/i.test(v) && /\d/.test(v)) level = 3;
      else if (v.length >= 6) level = 2;
      if (level === 3 && v.length >= 12 && /[^a-z0-9]/i.test(v)) level = 4;
      meter.dataset.level = level;
      meterText.textContent = labels[level];
    });
  }
})();

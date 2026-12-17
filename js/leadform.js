/* Loads the reCAPTCHA widget for the lead forms, and makes sure nobody's
   request is lost to it.

   It is the heaviest thing on any page that carries one — about 766KB across
   its script, its stylesheet and the Roboto face it pulls in, which is more
   than everything else on the page put together, and most visitors never fill
   a form in. See the comment on the triggers below for why it loads when it
   does. api.js auto-renders whatever .g-recaptcha elements it finds when it
   arrives, so injecting it late is safe.

   The space it will occupy is reserved in CSS, and marked as loading, so it
   neither shifts the layout nor reads as broken while it is on its way.

   Why the submit check below matters: Salesforce Web-to-Lead quietly throws
   away a lead that arrives without a ticked "I'm not a robot" box, yet still
   sends the visitor on to the thank-you page. So someone who skipped the box
   would think they had reached us when we never got their request. We stop
   the send in the browser instead and tell them what is missing. */
(function () {
  var forms = document.querySelectorAll('.lead-form');
  if (!forms.length) return;

  var PHONE = '(765) 376-1197';
  var MSG_UNTICKED = 'Please tick “I’m not a robot” just above the button, so your request reaches us.';
  var MSG_FAILED = 'The “I’m not a robot” check didn’t load. Check your connection and tap any field to try again, or call us at ' + PHONE + '.';

  // One small message line per form, added just after the reCAPTCHA box the
  // first time it's needed. It reuses the design system's field-error style
  // (.np-field--error .np-help), so it needs no CSS of its own. role="alert"
  // makes screen readers announce it the moment it appears.
  function message(form, text) {
    var box = form.querySelector('.lead-form__check');
    if (!text) { if (box) box.hidden = true; return; }
    if (!box) {
      box = document.createElement('div');
      box.className = 'np-field np-field--error lead-form__check';
      var p = document.createElement('p');
      p.className = 'np-help';
      p.setAttribute('role', 'alert');
      box.appendChild(p);
      var widget = form.querySelector('.g-recaptcha');
      if (widget && widget.parentNode) widget.parentNode.insertBefore(box, widget.nextSibling);
      else form.appendChild(box);
    }
    box.firstChild.textContent = text;
    box.hidden = false;
  }

  // The reCAPTCHA answer lives in a hidden textarea that Google adds inside
  // each form's widget. Empty (or missing) means the box isn't ticked yet,
  // or the tick has expired (it does after about two minutes).
  function answer(form) {
    var field = form.querySelector('[name="g-recaptcha-response"]');
    return field ? field.value.trim() : '';
  }

  var state = 'idle'; // idle → loading → ready, or back to idle if it fails
  function loadRecaptcha(form) {
    if (state !== 'ready') form.classList.add('is-verifying');
    if (state !== 'idle') return;
    state = 'loading';
    var s = document.createElement('script');
    s.src = 'https://www.google.com/recaptcha/api.js';
    s.async = true;
    s.defer = true;
    s.onload = function () {
      state = 'ready';
      // If an earlier try failed, its "didn't load" note is out of date now.
      Array.prototype.forEach.call(forms, function (f) { message(f, ''); });
    };
    // Blocked or offline: say so, instead of leaving "Loading verification…"
    // on screen forever, and let the next tap on a field try again.
    s.onerror = function () {
      state = 'idle';
      if (s.parentNode) s.parentNode.removeChild(s);
      Array.prototype.forEach.call(forms, function (f) {
        f.classList.remove('is-verifying');
        message(f, MSG_FAILED);
      });
    };
    document.head.appendChild(s);
  }

  // Two triggers, because neither alone is right.
  //
  // Loading on scroll-proximity meant reading to the bottom of a page bought
  // the whole 766KB for someone who never intended to fill anything in.
  // Waiting for the first keystroke fixed that but moved the download after
  // it, and on a throttled phone the widget then took about 2.4 seconds to
  // become usable — the customer sees an empty box at exactly the moment
  // they are trying to finish.
  //
  // Preconnecting first was tried and is not the answer: it saved about 70ms,
  // because the cost here is the bytes, not the handshake.
  //
  // So: dwell, or touch. Someone who scrolls the form into view and stays
  // there for a moment is considering it, and gets the download started while
  // they read. Someone who scrolls straight past pays nothing. And anyone who
  // reaches a field before the dwell fires triggers it immediately anyway.
  // (The touch listeners stay on, rather than firing once, so that a failed
  // download can be retried; loadRecaptcha does nothing once it's loading.)
  var DWELL_MS = 1200;

  Array.prototype.forEach.call(forms, function (form) {
    function now() { loadRecaptcha(form); }
    form.addEventListener('focusin', now);
    form.addEventListener('pointerdown', now, { passive: true });

    // The safety net described at the top of this file. The browser has
    // already checked the required fields by the time this runs.
    form.addEventListener('submit', function (e) {
      if (!form.querySelector('.g-recaptcha')) return; // a form without the box
      if (answer(form)) { message(form, ''); return; }
      e.preventDefault();
      loadRecaptcha(form);
      message(form, state === 'idle' ? MSG_FAILED : MSG_UNTICKED);
    });

    if (!('IntersectionObserver' in window)) { now(); return; }

    var timer = null;
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          if (timer === null) {
            timer = setTimeout(function () { io.disconnect(); now(); }, DWELL_MS);
          }
        } else if (timer !== null) {
          clearTimeout(timer);
          timer = null;
        }
      });
    }, { threshold: 0.25 });
    io.observe(form);
  });

  /* Keeps each form's Salesforce Web-to-Lead captcha_settings timestamp fresh
     until its box is ticked, and clears the "please tick" message as soon as
     it is. Only runs on pages that have a lead form (we returned early
     above otherwise), and the guard stops it ever starting twice. */
  if (window.__npcsTimestamp) return;
  window.__npcsTimestamp = setInterval(function () {
    Array.prototype.forEach.call(forms, function (form) {
      if (answer(form)) {
        var box = form.querySelector('.lead-form__check');
        if (box && !box.hidden) message(form, '');
        return;
      }
      var field = form.querySelector('[name="captcha_settings"]');
      if (!field) return;
      try {
        var settings = JSON.parse(field.value);
        settings.ts = JSON.stringify(new Date().getTime());
        field.value = JSON.stringify(settings);
      } catch (err) { /* leave a malformed value alone rather than break the page */ }
    });
  }, 500);
})();

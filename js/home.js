/* Home page: the house that opens as you scroll, the six trade panels, the
   siding colours and the before/after photos. Everything works in some form
   without this file; it only adds the movement and the switching. */
(function () {
  var all = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  var wide = window.matchMedia('(min-width: 901px)');

  /* ---------- The six trades ---------- */
  var trades = all('.trade');
  function openTrade(li) {
    trades.forEach(function (t) {
      var on = t === li;
      t.classList.toggle('is-open', on);
      t.querySelector('.trade__open').setAttribute('aria-expanded', on ? 'true' : 'false');
    });
  }
  trades.forEach(function (t) {
    t.querySelector('.trade__open').addEventListener('click', function () { openTrade(t); });
    t.addEventListener('mouseenter', function () { if (wide.matches) openTrade(t); });
  });
  // The labels on the house jump to their own panel.
  all('.part').forEach(function (a) {
    a.addEventListener('click', function (e) {
      var li = document.querySelector(a.getAttribute('href'));
      if (!li) return;
      e.preventDefault();
      openTrade(li);
      var list = li.parentNode;
      if (!wide.matches) list.scrollLeft = li.offsetLeft - list.offsetLeft - 20;
      document.getElementById('services').scrollIntoView();
      li.querySelector('.trade__links a').focus({ preventScroll: true });
    });
  });

  /* ---------- Siding colours ---------- */
  var colors = document.querySelector('.colors');
  all('.colors__swatches button').forEach(function (b, i, list) {
    b.addEventListener('click', function () {
      list.forEach(function (o) { o.setAttribute('aria-pressed', o === b ? 'true' : 'false'); });
      all('.colors__house img').forEach(function (img) { showColor(img, img.dataset.color === b.dataset.color); });
      colors.querySelector('.colors__name').textContent = b.getAttribute('aria-label');
      colors.style.setProperty('--wall', b.dataset.wall);
    });
  });
  function showColor(img, on) {
    img.classList.toggle('is-on', on);
    if (on) img.removeAttribute('aria-hidden'); else img.setAttribute('aria-hidden', 'true');
  }
  all('.colors__house img').forEach(function (img) { showColor(img, img.classList.contains('is-on')); });

  /* ---------- Before / after photos ---------- */
  all('.job').forEach(function (b) {
    b.addEventListener('click', function () {
      var word = b.toggleAttribute('data-before') ? 'Before' : 'After';
      b.querySelector('.job__tag').textContent = word;
      b.setAttribute('aria-label', word + ': ' + b.dataset.title + '. Press to compare.');
    });
  });

  /* ---------- The house ----------
     Three stops: closed, half open, open. Scrolling picks the stop; the
     pictures in between then play at a fixed speed, one whole picture at a
     time. Tying them to the finger instead looked jerky on phones, and mixing
     two pictures to hide that looked blurred.

     The pictures are fetched after the page has finished loading, and each is
     unpacked once, up front, so nothing is decoded while someone scrolls. */
  var stage = document.getElementById('stage');
  if (!stage || !stage.classList) return;
  var COUNT = 40, STOPS = [0, 20, 39], PER_MS = 0.034;
  var canvas = stage.querySelector('.stage__canvas'), ctx = canvas.getContext('2d');
  var pin = stage.querySelector('.stage__pin'), steps = all('.stage__step', stage);
  var still = window.matchMedia('(prefers-reduced-motion: reduce)');
  var saving = navigator.connection && navigator.connection.saveData;
  var small = !wide.matches;
  var dir = '/assets/house/' + (small ? 'frames-sm/' : 'frames-lg/');
  var frames = [], step = -1, pos = 0, goal = 0, drawn = -1, raf = 0, last = 0, run = 1;

  function nearest(n) {
    for (var d = 0; d < COUNT; d++) {
      if (frames[n - d]) return n - d;
      if (frames[n + d]) return n + d;
    }
    return -1;
  }
  function draw() {
    var i = nearest(Math.round(pos));
    if (i >= 0 && i !== drawn) {
      drawn = i;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(frames[i], 0, 0, canvas.width, canvas.height);
      if (canvas.hidden) {
        canvas.hidden = false;
        stage.querySelector('.stage__still').style.visibility = 'hidden';
      }
    }
    stage.classList.toggle('is-open', step === 2 && pos === goal);
  }
  function loop(now) {
    raf = 0;
    var move = Math.min(50, Math.max(0, now - last)) * PER_MS, left = goal - pos;
    pos = still.matches || Math.abs(left) <= move ? goal : pos + (left > 0 ? move : -move);
    last = now;
    draw();
    if (pos !== goal) wake();
  }
  function wake() {
    if (raf) return;
    if (pos === goal) last = performance.now();
    raf = requestAnimationFrame(loop);
  }
  function read() {
    var p = window.scrollY / run, n = p < 0.2 ? 0 : p < 0.55 ? 1 : 2;
    if (n === step) return;
    step = n;
    steps.forEach(function (el, i) { el.classList.toggle('is-on', i === n); });
    last = performance.now();
    goal = STOPS[n];
    wake();
  }
  function measure() { run = Math.max(1, stage.offsetHeight - pin.offsetHeight); read(); }

  function load(i) {
    return new Promise(function (done) {
      var img = new Image();
      img.onload = function () {
        var keep = function (f) { frames[i] = f; if (nearest(Math.round(pos)) !== drawn) wake(); done(); };
        if (window.createImageBitmap) createImageBitmap(img).then(keep, function () { keep(img); });
        else keep(img);
      };
      img.onerror = done; // no AVIF, or offline: the still picture stays
      img.src = dir + (i < 10 ? '0' : '') + i + '.avif';
    });
  }
  var started = false;
  function start() {
    if (started) return;
    started = true;
    // The stops first, then every 8th picture, every 4th, every 2nd, the rest,
    // so an early scroll already has something close to show.
    var asked = {}, rounds = [STOPS];
    if (!still.matches && !saving) [8, 4, 2, 1].forEach(function (gap) {
      var r = []; for (var i = 0; i < COUNT; i += gap) r.push(i); rounds.push(r);
    });
    rounds.reduce(function (before, list) {
      return before.then(function () {
        return Promise.all(list.filter(function (i) { return !asked[i] && (asked[i] = true); }).map(load));
      });
    }, Promise.resolve());
  }

  canvas.width = small ? 900 : 1404;
  canvas.height = Math.round(canvas.width / 1.3);
  stage.classList.add('is-live');
  measure();
  window.addEventListener('scroll', function () { start(); read(); }, { passive: true });
  window.addEventListener('resize', measure);
  function later() { (window.requestIdleCallback || function (f) { setTimeout(f, 200); })(start); }
  if (document.readyState === 'complete') later(); else window.addEventListener('load', later);
})();

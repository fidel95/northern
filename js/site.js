/* Northern Pines — shared page behaviour. Every block looks for its own
   markup and does nothing when the page doesn't carry it, so one file
   serves every page.

   Every page is built from /design-system/ and carries the same .site-head
   header. */
(function () {
  var desktop = window.matchMedia('(min-width: 941px)');

  /* ---------- Design-system header: Services menu ---------- */
  (function () {
    var toggle = document.querySelector('.site-nav__toggle');
    if (!toggle) return;
    var group = toggle.parentNode;
    var menu = document.getElementById(toggle.getAttribute('aria-controls'));
    // A button whose menu is missing would throw on the first click and stop
    // the rest of this file from running, so leave it alone instead.
    if (!menu) return;
    var hoverTimer = null;

    function setOpen(open) {
      menu.hidden = !open;
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    }
    var hoverOpenedAt = 0;
    toggle.addEventListener('click', function () {
      // A mouse reaches the button by hovering, which has already opened the
      // menu; that click should leave it open, not shut it again.
      if (!menu.hidden && Date.now() - hoverOpenedAt < 600) return;
      setOpen(menu.hidden);
    });
    group.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !menu.hidden) { setOpen(false); toggle.focus(); }
    });
    // Tabbing out of the menu closes it, rather than leaving it open over
    // whatever the keyboard has moved on to.
    group.addEventListener('focusout', function (e) {
      if (!group.contains(e.relatedTarget)) setOpen(false);
    });
    document.addEventListener('click', function (e) {
      if (!menu.hidden && !group.contains(e.target)) setOpen(false);
    });
    menu.addEventListener('click', function (e) { if (e.target.closest('a')) setOpen(false); });

    // With a mouse, open on hover as people expect; a short grace period
    // stops it snapping shut on the way from the button to the panel.
    if (window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
      group.addEventListener('mouseenter', function () {
        clearTimeout(hoverTimer);
        if (menu.hidden) hoverOpenedAt = Date.now();
        setOpen(true);
      });
      group.addEventListener('mouseleave', function () {
        hoverTimer = setTimeout(function () { setOpen(false); }, 160);
      });
    }
  })();

  /* ---------- Design-system header: mobile drawer ---------- */
  (function () {
    var burger = document.querySelector('.site-head__burger');
    if (!burger) return;
    var drawer = document.getElementById(burger.getAttribute('aria-controls'));
    if (!drawer) return;

    function setOpen(open) {
      drawer.hidden = !open;
      burger.setAttribute('aria-expanded', open ? 'true' : 'false');
    }
    // Tabbing past the last link closes the menu, so focus never lands on
    // the page hidden behind it.
    burger.closest('.site-head').addEventListener('focusout', function (e) {
      if (!drawer.hidden && e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpen(false);
    });
    burger.addEventListener('click', function () { setOpen(drawer.hidden); });
    drawer.addEventListener('click', function (e) { if (e.target.closest('a')) setOpen(false); });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !drawer.hidden) { setOpen(false); burger.focus(); }
    });
    // Close the drawer if the window grows to desktop width. Safari before
    // version 14 only knows the older addListener name for this.
    function onWiden(e) { if (e.matches) setOpen(false); }
    if (desktop.addEventListener) desktop.addEventListener('change', onWiden);
    else if (desktop.addListener) desktop.addListener(onWiden);
  })();

  /* ---------- Before / after comparison ---------- */
  Array.prototype.forEach.call(document.querySelectorAll('.ba'), function (ba) {
    var range = ba.querySelector('.ba__range');
    if (!range) return;
    function update() {
      var v = Math.round(+range.value);
      ba.style.setProperty('--v', v / 100);
      range.setAttribute('aria-valuetext', v + '% before, ' + (100 - v) + '% after');
    }
    range.addEventListener('input', update);
    update();
  });

  /* ---------- Tabs (projects by service) ----------
     Without JavaScript every panel shows, each under its own heading, and
     the tab row stays hidden. */
  Array.prototype.forEach.call(document.querySelectorAll('[role="tablist"]'), function (list) {
    var tabs = Array.prototype.slice.call(list.querySelectorAll('[role="tab"]'));
    var panels = tabs.map(function (t) { return document.getElementById(t.getAttribute('aria-controls')); });
    if (!tabs.length || panels.indexOf(null) !== -1) return;

    function select(i, focus) {
      tabs.forEach(function (t, j) {
        var on = i === j;
        t.setAttribute('aria-selected', on ? 'true' : 'false');
        t.tabIndex = on ? 0 : -1;
        panels[j].hidden = !on;
      });
      if (focus) tabs[i].focus();
    }
    tabs.forEach(function (t, i) {
      t.addEventListener('click', function () { select(i, false); });
    });
    list.addEventListener('keydown', function (e) {
      var i = tabs.indexOf(document.activeElement);
      if (i === -1) return;
      var next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
      if (next === undefined) return;
      e.preventDefault();
      select((next + tabs.length) % tabs.length, true);
    });

    var start = tabs.findIndex(function (t) { return t.getAttribute('aria-selected') === 'true'; });
    select(start === -1 ? 0 : start, false);
    list.hidden = false;
    (list.closest('section') || list.parentNode).classList.add('has-tabs');
  });

  /* ---------- Estimate form ----------
     The CRM reads the "Projects:" line to file the job, so the services ticked
     here travel inside the description, ahead of whatever was typed. */
  (function () {
    var form = document.querySelector('.estimate-form');
    if (!form) return;
    var desc = form.querySelector('[name="description"]');
    var boxes = Array.prototype.slice.call(form.querySelectorAll('.svc-pick input[type="checkbox"]'));
    // Which page sent the lead. Each page's form names itself in
    // data-source; the home page's form has none.
    var TAG = form.getAttribute('data-source') || 'Home page estimate request';

    function tick(name) {
      boxes.forEach(function (b) {
        if (b.value.toLowerCase() === String(name).toLowerCase()) b.checked = true;
      });
    }
    // "Get a free roofing estimate" and friends pre-tick their service, as
    // does a link from elsewhere ending in ?service=roofing#estimate.
    Array.prototype.forEach.call(document.querySelectorAll('a[data-service]'), function (a) {
      a.addEventListener('click', function () { tick(a.getAttribute('data-service')); });
    });
    var fromUrl = new URLSearchParams(window.location.search).get('service');
    if (fromUrl) tick(fromUrl);

    // Matches the label this script puts at the top of the description, so a
    // second send doesn't stack a second copy. The label is escaped first, in
    // case a page's data-source ever contains a character like ( or + that
    // means something special inside a regular expression.
    var escaped = TAG.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    var previous = new RegExp('^' + escaped + '\\n(Projects: .*\\n)?\\n?');

    form.addEventListener('submit', function (e) {
      // js/leadform.js stops the send when "I'm not a robot" isn't ticked;
      // leave the description untouched in that case.
      if (e.defaultPrevented || !desc) return;
      // Strip what an earlier submit added, in case someone comes back to
      // the page and sends it again.
      var typed = desc.value.replace(previous, '').trim();
      var picked = boxes.filter(function (b) { return b.checked; }).map(function (b) { return b.value; });
      var head = TAG + '\n' + (picked.length ? 'Projects: ' + picked.join(', ') + '\n' : '');
      desc.value = head + (typed ? '\n' + typed : '');
    });
  })();
})();

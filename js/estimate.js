(function () {
  var root = document.querySelector('[data-estimate]');
  if (!root) return;

  // Windows: flat Good/Better/Best tiers — the single source of truth for
  // window pricing site-wide. No per-style/per-option pricing anymore; every
  // operating style, frame color, glass package, and grille is available
  // within each tier (configured visually in the Visualizer), not priced
  // separately.
  var WINDOW_TIERS = [
    { id: 'good', name: 'Good', price: 850, features: ['Professional installation included', '10-year warranty'] },
    { id: 'better', name: 'Better', price: 1200, features: ['Professional installation included', '20-year warranty'], badge: 'Most Popular' },
    { id: 'best', name: 'Best', price: 1600, features: ['Professional installation included', 'Lifetime warranty'] }
  ];

  // Patio and entry doors keep their existing per-option pricing model —
  // out of scope for the window tier rework.
  var PRICING = {
    sizes: [
      { id: 'small', name: 'Small', sub: 'up to 3×4 ft', mult: 0.85 },
      { id: 'standard', name: 'Standard', sub: '~3×5 ft', mult: 1.0 },
      { id: 'large', name: 'Large', sub: 'up to 4×6 ft', mult: 1.25 },
      { id: 'xl', name: 'Extra Large', sub: '4×6 ft +', mult: 1.5 }
    ],
    frameColors: [
      { id: 'white', name: 'White', hex: '#FFFFFF', add: 0 },
      { id: 'black', name: 'Black', hex: '#1B1C1E', add: 45 },
      { id: 'bronze', name: 'Bronze', hex: '#7A5C3E', add: 65 },
      { id: 'gray', name: 'Stone Gray', hex: '#55555d', add: 45 }
    ],
    glass: [
      { id: 'standard', name: 'Standard Low-E', add: 0 },
      { id: 'triple', name: 'Triple-Pane Energy', add: 95 },
      { id: 'tinted', name: 'Tinted / Privacy', add: 60 }
    ],
    // Doors are quoted as installed ranges rather than point prices. What a
    // door costs moves with the opening far more than a window does, so a
    // single figure here would be precision we do not have. Multi-slide gets
    // no range at all: those are priced by the linear foot and start where
    // this configurator's largest size class runs out, so it asks for a
    // measure instead of guessing.
    patioStyles: [
      { id: 'sliding', name: 'Sliding', low: 1800, high: 3400 },
      { id: 'french', name: 'Hinged / French', low: 2500, high: 5000 },
      { id: 'multislide', name: 'Multi-Slide', quoteOnly: true, from: 5000 }
    ],
    entryStyles: [
      { id: 'single', name: 'Single Door', low: 900, high: 2400 },
      { id: 'double', name: 'Double Door', low: 2000, high: 5000 },
      { id: 'sidelights', name: 'With Sidelights', low: 1900, high: 4600 }
    ],
    entryFinish: [
      { id: 'paint', name: 'Paint-Grade', add: 0 },
      { id: 'stain', name: 'Stain-Grade Wood Look', add: 220 },
      { id: 'fiberglass', name: 'Premium Fiberglass', add: 180 }
    ],
    entryHardware: [
      { id: 'standard', name: 'Standard', add: 0 },
      { id: 'designer', name: 'Designer Hardware', add: 85 }
    ]
  };

  // The visualizer configures window options the tiers include but don't price
  // separately (see WINDOW_TIERS above). These map its option ids onto the
  // names it shows, so the estimate can repeat the customer's choices back in
  // the same words rather than silently dropping them — which is what happened
  // before, since the URL params were only ever read for the patio tab.
  var VISUALIZER_LABELS = {
    style: { doublehung: 'Double Hung', casement: 'Casement', picture: 'Picture', slider: 'Sliding', awning: 'Awning', baybow: 'Bay & bow' },
    color: { white: 'White', black: 'Black', bronze: 'Bronze', gray: 'Stone Gray' },
    glass: { clear: 'Clear', lowe: 'Low-E', obscure: 'Obscure' },
    grille: { none: 'No grilles', sixoversix: '6-over-6 grilles', prairie: 'Prairie grilles' }
  };
  var VISUALIZER_SUFFIX = { color: ' frame', glass: ' glass' };

  function visualizerSpecLine() {
    var v = state.win.fromVisualizer;
    if (!v) return '';
    var parts = [];
    ['style', 'color', 'glass', 'grille'].forEach(function (key) {
      var label = VISUALIZER_LABELS[key][v[key]];
      if (label) parts.push(label + (VISUALIZER_SUFFIX[key] || ''));
    });
    return parts.join(' · ');
  }

  var initialNote = '';
  var money = function (n) { return '$' + Math.round(n).toLocaleString('en-US'); };
  var moneyRange = function (r) { return money(r.low) + ' – ' + money(r.high); };
  var find = function (list, id) { return list.filter(function (x) { return x.id === id; })[0] || list[0]; };

  var state = {
    tab: 'windows',
    win: { tier: 'better', fromVisualizer: null },
    winQty: 1,
    patio: { style: 'sliding', size: 'standard', color: 'white', glass: 'standard' },
    entry: { style: 'single', finish: 'paint', hardware: 'standard' },
    qty: 1,
    cart: []
  };

  // The cart only ever lived in memory, so a refresh — or a trip to the
  // visualizer and back — silently discarded everything the customer had
  // configured, price range and all. Persist the parts of state that are the
  // customer's choices; `qty` is the configurator's own spinner and is meant
  // to start fresh.
  var STORAGE_KEY = 'npcs.estimate.v2';
  var STORAGE_TTL = 7 * 24 * 60 * 60 * 1000;

  function saveState() {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify({
        ts: Date.now(),
        tab: state.tab,
        win: state.win,
        winQty: state.winQty,
        patio: state.patio,
        entry: state.entry,
        cart: state.cart
      }));
    } catch (e) {
      // Private browsing and a full quota both throw here. Losing the cart is
      // the old behaviour, not a reason to break the page.
    }
  }

  function restoreState() {
    var saved = null;
    try {
      saved = JSON.parse(window.localStorage.getItem(STORAGE_KEY));
    } catch (e) {
      return;
    }
    if (!saved || typeof saved !== 'object') return;
    if (!saved.ts || Date.now() - saved.ts > STORAGE_TTL) {
      try { window.localStorage.removeItem(STORAGE_KEY); } catch (e) {}
      return;
    }

    if (['windows', 'patio', 'entry'].indexOf(saved.tab) > -1) state.tab = saved.tab;
    if (saved.win && typeof saved.win === 'object') {
      if (find(WINDOW_TIERS, saved.win.tier).id === saved.win.tier) state.win.tier = saved.win.tier;
      // visualizerSpecLine() already skips values it has no label for.
      if (saved.win.fromVisualizer) state.win.fromVisualizer = saved.win.fromVisualizer;
    }
    if (isFinite(saved.winQty)) state.winQty = Math.min(60, Math.max(1, Math.round(saved.winQty)));

    // Unknown option ids fall through find()'s first-item default, the same as
    // every other lookup in this file.
    ['patio', 'entry'].forEach(function (group) {
      var g = saved[group];
      if (!g || typeof g !== 'object') return;
      Object.keys(state[group]).forEach(function (opt) {
        if (typeof g[opt] === 'string') state[group][opt] = g[opt];
      });
    });

    if (Array.isArray(saved.cart)) {
      state.cart = saved.cart.filter(function (c) {
        return c && typeof c.title === 'string' && typeof c.meta === 'string'
          && isFinite(c.qty) && isFinite(c.unitLow) && isFinite(c.unitHigh)
          && isFinite(c.subLow) && isFinite(c.subHigh);
      });
    }
  }

  var els = {
    tabs: root.querySelector('.est-tabs'),
    groups: root.querySelector('.est-groups'),
    qtyRow: root.querySelector('.est-qty-row'),
    qtyNum: root.querySelector('.est-qty-num'),
    unitLabel: root.querySelector('.est-unit-label'),
    unitPrice: root.querySelector('.est-unit-price'),
    addBtn: root.querySelector('.est-add-btn'),
    note: root.querySelector('.est-note'),
    dec: root.querySelector('.est-qty-dec'),
    inc: root.querySelector('.est-qty-inc'),
    cartHead: root.querySelector('.est-cart__head h2'),
    cartCount: root.querySelector('.est-cart__count'),
    cartBody: root.querySelector('.est-cart__body'),
    rangeBlock: root.querySelector('.est-cart__range'),
    rangeLabel: root.querySelector('.est-cart__range-label'),
    rangeText: root.querySelector('.est-cart__range-value'),
    rangeNote: root.querySelector('.est-cart__range-note'),
    live: root.querySelector('[data-est-live]'),
    desc: document.getElementById('description-estimate')
  };

  // The installed range for the current configuration, or null when the style
  // is quote-only. Options move both ends together rather than narrowing the
  // band: a wider opening costs more at the cheap end of a product and at the
  // dear end alike.
  function unitRange() {
    if (state.tab === 'patio') {
      var p = state.patio;
      var ps = find(PRICING.patioStyles, p.style);
      if (ps.quoteOnly) return null;
      var mult = find(PRICING.sizes, p.size).mult;
      var addP = find(PRICING.frameColors, p.color).add + find(PRICING.glass, p.glass).add;
      return { low: ps.low * mult + addP, high: ps.high * mult + addP };
    }
    var e = state.entry;
    var es = find(PRICING.entryStyles, e.style);
    if (es.quoteOnly) return null;
    var addE = find(PRICING.entryFinish, e.finish).add + find(PRICING.entryHardware, e.hardware).add;
    return { low: es.low + addE, high: es.high + addE };
  }

  function noun() { return state.tab === 'patio' ? 'patio door' : 'entry door'; }

  function makeOptBtn(o, bucket, key, activeId, kind) {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'est-opt';
    var selected = o.id === activeId;
    btn.setAttribute('aria-pressed', selected ? 'true' : 'false');
    var nameWrap = document.createElement('span');
    nameWrap.className = 'est-opt__name';
    if (o.hex) {
      var sw = document.createElement('span');
      sw.className = 'est-opt__swatch';
      sw.style.background = o.hex;
      nameWrap.appendChild(sw);
    }
    nameWrap.appendChild(document.createTextNode(o.name));
    btn.appendChild(nameWrap);
    var priceEl = document.createElement('span');
    priceEl.className = 'est-opt__price';
    priceEl.textContent = kind === 'size' ? o.sub
      : o.quoteOnly ? 'From ' + money(o.from)
      : o.low !== undefined ? moneyRange(o)
      : o.add > 0 ? '+' + money(o.add)
      : 'Included';
    btn.appendChild(priceEl);
    btn.addEventListener('click', function () {
      state[bucket][key] = o.id;
      render();
    });
    return btn;
  }

  function group(label, list, activeId, bucket, key, kind) {
    var fieldset = document.createElement('fieldset');
    fieldset.className = 'est-group';
    var legend = document.createElement('legend');
    legend.textContent = label;
    fieldset.appendChild(legend);
    var grid = document.createElement('div');
    grid.className = 'est-options';
    list.forEach(function (o) { grid.appendChild(makeOptBtn(o, bucket, key, activeId, kind)); });
    fieldset.appendChild(grid);
    return fieldset;
  }

  function addToCart() {
    var unit = unitRange();
    if (!unit) return;
    var title, meta;
    if (state.tab === 'patio') {
      var p = state.patio;
      title = find(PRICING.patioStyles, p.style).name + ' Patio Door';
      meta = [find(PRICING.sizes, p.size).name, find(PRICING.frameColors, p.color).name + ' frame',
        find(PRICING.glass, p.glass).name].join(' · ');
    } else {
      var e = state.entry;
      title = find(PRICING.entryStyles, e.style).name;
      meta = [find(PRICING.entryFinish, e.finish).name, find(PRICING.entryHardware, e.hardware).name + ' hardware'].join(' · ');
    }
    state.cart.push({
      key: Date.now() + Math.random(), title: title, meta: meta, qty: state.qty,
      unitLow: unit.low, unitHigh: unit.high,
      subLow: unit.low * state.qty, subHigh: unit.high * state.qty
    });
    state.qty = 1;
    render();
  }

  // --- Windows: Good/Better/Best tier comparison -----------------------

  function renderWindowsTiers() {
    // Everything the visualizer configures is included in every tier rather
    // than priced per option, so this is a statement of what's carried over,
    // not a control. Showing it is what makes "See This Configuration's Price"
    // an honest link: the customer's choices visibly survived the trip.
    var spec = visualizerSpecLine();
    if (spec) {
      var carried = document.createElement('p');
      carried.className = 'est-note est-visualizer-spec';
      carried.innerHTML = '<strong>From your visualizer:</strong> ' + spec
        + ' <span>&mdash; included in every tier below</span>';
      els.groups.appendChild(carried);
    }

    var wrap = document.createElement('div');
    wrap.className = 'est-tiers';

    WINDOW_TIERS.forEach(function (t) {
      var selected = t.id === state.win.tier;
      var card = document.createElement('div');
      card.className = 'est-tier-card' + (selected ? ' is-selected' : '') + (t.badge ? ' est-tier-card--featured' : '');

      if (t.badge) {
        var badge = document.createElement('span');
        badge.className = 'est-tier-card__badge';
        badge.textContent = t.badge;
        card.appendChild(badge);
      }

      var name = document.createElement('span');
      name.className = 'est-tier-card__name';
      name.textContent = t.name;
      card.appendChild(name);

      var price = document.createElement('div');
      price.className = 'est-tier-card__price';
      price.innerHTML = money(t.price) + '<small>/window</small>';
      card.appendChild(price);

      var feats = document.createElement('ul');
      feats.className = 'est-tier-card__features';
      t.features.forEach(function (f) {
        var li = document.createElement('li');
        li.textContent = f;
        feats.appendChild(li);
      });
      card.appendChild(feats);

      var total = document.createElement('div');
      total.className = 'est-tier-card__total';
      total.innerHTML = money(t.price * state.winQty) + ' <span>total for ' + state.winQty + (state.winQty === 1 ? ' window' : ' windows') + '</span>';
      card.appendChild(total);

      var selectBtn = document.createElement('button');
      selectBtn.type = 'button';
      selectBtn.className = 'est-tier-card__select';
      selectBtn.setAttribute('aria-pressed', selected ? 'true' : 'false');
      selectBtn.textContent = selected ? 'Selected' : 'Select ' + t.name;
      selectBtn.addEventListener('click', function () {
        state.win.tier = t.id;
        render();
      });
      card.appendChild(selectBtn);

      wrap.appendChild(card);
    });

    els.groups.appendChild(wrap);

    var qtyRow = document.createElement('div');
    qtyRow.className = 'est-qty-row est-qty-row--tiers';
    qtyRow.innerHTML =
      '<div><span class="est-qty-label">Number of windows</span>' +
      '<div class="est-qty-controls">' +
      '<button type="button" class="est-qty-btn" data-win-dec aria-label="Decrease number of windows">−</button>' +
      '<span class="est-qty-num">' + state.winQty + '</span>' +
      '<button type="button" class="est-qty-btn" data-win-inc aria-label="Increase number of windows">+</button>' +
      '</div></div>';
    els.groups.appendChild(qtyRow);
    qtyRow.querySelector('[data-win-dec]').addEventListener('click', function () { state.winQty = Math.max(1, state.winQty - 1); render(); });
    qtyRow.querySelector('[data-win-inc]').addEventListener('click', function () { state.winQty = Math.min(60, state.winQty + 1); render(); });

    var disclaimer = document.createElement('p');
    disclaimer.className = 'est-note est-tier-disclaimer';
    disclaimer.textContent = 'Final pricing is confirmed after an on-site measurement.';
    els.groups.appendChild(disclaimer);
  }

  function renderWindowsAside() {
    var tier = find(WINDOW_TIERS, state.win.tier);
    var total = tier.price * state.winQty;

    els.cartHead.textContent = 'Your windows';
    els.cartCount.textContent = state.winQty + (state.winQty === 1 ? ' WINDOW' : ' WINDOWS');

    els.cartBody.innerHTML = '';
    var row = document.createElement('div');
    row.className = 'est-cart__item';
    row.innerHTML =
      '<div style="min-width:0"><strong class="est-cart__item-title">' + state.winQty + '&times; ' + tier.name + ' Tier Window' + (state.winQty === 1 ? '' : 's') + '</strong>' +
      '<span class="est-cart__item-meta">' + tier.features.join(' · ') + ' · ' + money(tier.price) + ' each</span></div>' +
      '<div class="est-cart__item-right"><span class="est-cart__item-sub">' + money(total) + '</span></div>';
    els.cartBody.appendChild(row);

    els.rangeBlock.style.display = '';
    els.rangeLabel.textContent = 'YOUR TOTAL, INSTALLED';
    els.rangeText.textContent = money(total);
    els.rangeNote.textContent = 'Final pricing is confirmed after an on-site measurement.';
  }

  function updateDescriptionForWindows() {
    if (!els.desc) return;
    var tier = find(WINDOW_TIERS, state.win.tier);
    var total = tier.price * state.winQty;
    var spec = visualizerSpecLine();
    els.desc.value = 'INSTANT ESTIMATE\n' +
      state.winQty + '× ' + tier.name + ' tier window' + (state.winQty === 1 ? '' : 's') + ' (' + money(tier.price) + '/window, ' + tier.features.join(' · ') + ')\n' +
      (spec ? 'Configured in the visualizer: ' + spec + '\n' : '') +
      'Estimated total: ' + money(total) + '\n' +
      '(Final pricing is confirmed after an on-site measurement.)' +
      (initialNote ? '\n\n' + initialNote : '');
  }

  // --- Shared render ------------------------------------------------------

  // draw() throws the old buttons away and builds new ones, which would drop
  // keyboard focus back to the top of the page after every press. So render()
  // notes which button had focus, redraws, then focuses the one that took its
  // place, and tells screen readers what the new price is.
  function render() {
    var active = document.activeElement;
    var box = [els.groups, els.cartBody].filter(function (b) { return b.contains(active); })[0];
    var index = box ? Array.prototype.indexOf.call(box.querySelectorAll('button'), active) : -1;

    draw();

    if (index > -1) {
      var buttons = box.querySelectorAll('button');
      // Removing the last cart line leaves no button there; use the heading.
      (buttons[Math.min(index, buttons.length - 1)] || els.cartHead).focus();
    }
    announce();
  }

  // Speaks through the hidden role="status" line. Says nothing on page load,
  // because nothing has changed yet.
  var lastSpoken = null;
  function announce() {
    if (!els.live) return;
    var text = state.tab === 'windows'
      ? els.cartCount.textContent.toLowerCase() + ', ' + find(WINDOW_TIERS, state.win.tier).name + ' tier, total ' + els.rangeText.textContent
      : els.unitLabel.textContent + ': ' + els.unitPrice.textContent + '. Quantity ' + state.qty + '. '
        + (state.cart.length ? 'Your project: ' + els.cartCount.textContent.toLowerCase() + ', ' + els.rangeText.textContent : 'Nothing added yet');
    if (lastSpoken !== null && text !== lastSpoken) els.live.textContent = text;
    lastSpoken = text;
  }

  function draw() {
    els.tabs.querySelectorAll('.est-tab').forEach(function (btn) {
      var on = btn.getAttribute('data-tab') === state.tab;
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });

    els.groups.innerHTML = '';

    if (state.tab === 'windows') {
      renderWindowsTiers();
      els.qtyRow.style.display = 'none';
      els.addBtn.style.display = 'none';
      els.note.style.display = 'none';
      renderWindowsAside();
      updateDescriptionForWindows();
      // This branch returns before the saveState() that ends draw(), so it
      // has to persist on its own. Without this the tier and the window count
      // never reach localStorage, and state.tab keeps whatever a door tab last
      // wrote — so a trip to the visualizer and back lands on Entry Doors.
      saveState();
      return;
    }

    els.qtyRow.style.display = '';
    els.addBtn.style.display = '';
    els.note.style.display = '';
    els.note.textContent = 'These are installed ranges — they cover the door, tear-out, installation and disposal. What a door costs moves with the opening, so the on-site measure sets the final figure. Applicable sales tax is added at contract.';
    els.cartHead.textContent = 'Your project';
    els.rangeLabel.textContent = 'ESTIMATED RANGE, INSTALLED';

    if (state.tab === 'patio') {
      var p = state.patio;
      els.groups.appendChild(group('Door type', PRICING.patioStyles, p.style, 'patio', 'style'));
      els.groups.appendChild(group('Size class', PRICING.sizes, p.size, 'patio', 'size', 'size'));
      els.groups.appendChild(group('Frame color', PRICING.frameColors, p.color, 'patio', 'color'));
      els.groups.appendChild(group('Glass package', PRICING.glass, p.glass, 'patio', 'glass'));
    } else {
      var e = state.entry;
      els.groups.appendChild(group('Configuration', PRICING.entryStyles, e.style, 'entry', 'style'));
      els.groups.appendChild(group('Slab finish', PRICING.entryFinish, e.finish, 'entry', 'finish'));
      els.groups.appendChild(group('Hardware', PRICING.entryHardware, e.hardware, 'entry', 'hardware'));
    }

    var unit = unitRange();
    if (unit) {
      els.qtyNum.textContent = state.qty;
      els.unitLabel.textContent = 'Installed range per ' + noun();
      els.unitPrice.textContent = moneyRange(unit);
      els.addBtn.textContent = 'Add ' + state.qty + ' ' + noun() + (state.qty > 1 ? 's' : '') + ' to estimate';
    } else {
      // Nothing honest to put in the box, so stop collecting a quantity and
      // send them to the measure instead of leaving them at a dead end.
      var qs = state.tab === 'patio'
        ? find(PRICING.patioStyles, state.patio.style)
        : find(PRICING.entryStyles, state.entry.style);
      els.qtyRow.style.display = 'none';
      els.addBtn.style.display = 'none';
      els.unitLabel.textContent = 'Priced by the opening width';
      els.unitPrice.textContent = 'Quote only';
      els.note.textContent = qs.name + ' doors are priced by the width of the opening rather than by the unit, and they start around ' + money(qs.from) + ' installed. Send the form below and we will measure yours and quote it properly.';
    }

    var units = state.cart.reduce(function (a, c) { return a + c.qty; }, 0);
    els.cartCount.textContent = units + (units === 1 ? ' UNIT' : ' UNITS');
    els.cartBody.innerHTML = '';
    if (!state.cart.length) {
      var empty = document.createElement('p');
      empty.className = 'est-cart__empty';
      empty.textContent = 'Nothing added yet. Configure an opening on the left and add it — you can mix patio and entry doors in one estimate.';
      els.cartBody.appendChild(empty);
    } else {
      state.cart.forEach(function (c) {
        var row = document.createElement('div');
        row.className = 'est-cart__item';
        // Built as nodes rather than an innerHTML string. c.title and c.meta
        // come back out of localStorage now that the cart persists, and
        // anything restored from storage is untrusted: a transient script
        // injection elsewhere could otherwise leave a poisoned cart behind
        // that re-runs on every later visit, outliving the bug that planted
        // it. textContent makes that impossible rather than unlikely.
        var left = document.createElement('div');
        left.style.minWidth = '0';
        var title = document.createElement('strong');
        title.className = 'est-cart__item-title';
        title.textContent = c.qty + '\u00d7 ' + c.title;
        var meta = document.createElement('span');
        meta.className = 'est-cart__item-meta';
        meta.textContent = c.meta + ' \u00b7 ' + moneyRange({ low: c.unitLow, high: c.unitHigh }) + ' each';
        left.appendChild(title);
        left.appendChild(meta);

        var right = document.createElement('div');
        right.className = 'est-cart__item-right';
        var sub = document.createElement('span');
        sub.className = 'est-cart__item-sub';
        sub.textContent = moneyRange({ low: c.subLow, high: c.subHigh });
        var removeBtn = document.createElement('button');
        removeBtn.type = 'button';
        removeBtn.className = 'est-cart__remove';
        removeBtn.textContent = 'REMOVE';
        removeBtn.setAttribute('aria-label', 'Remove ' + c.qty + '\u00d7 ' + c.title);
        right.appendChild(sub);
        right.appendChild(removeBtn);

        row.appendChild(left);
        row.appendChild(right);
        removeBtn.addEventListener('click', function () {
          state.cart = state.cart.filter(function (x) { return x.key !== c.key; });
          render();
        });
        els.cartBody.appendChild(row);
      });
    }

    var low = state.cart.reduce(function (a, c) { return a + c.subLow; }, 0);
    var high = state.cart.reduce(function (a, c) { return a + c.subHigh; }, 0);
    var itemCount = state.cart.reduce(function (a, c) { return a + c.qty; }, 0);

    if (state.cart.length) {
      els.rangeBlock.style.display = '';
      els.rangeText.textContent = money(low) + ' – ' + money(high);
      els.rangeNote.textContent = 'Includes tear-out, installation, disposal, and the lifetime glass and frame warranty. Applicable sales tax is added at contract. Final pricing follows the on-site measure.';
    } else {
      els.rangeBlock.style.display = 'none';
    }

    if (els.desc) {
      if (state.cart.length) {
        els.desc.value = 'INSTANT ESTIMATE CART\n' +
          state.cart.map(function (c) { return c.qty + '× ' + c.title + ' — ' + c.meta + ' — ' + moneyRange({ low: c.subLow, high: c.subHigh }); }).join('\n') +
          '\n\nEstimated installed range: ' + money(low) + ' – ' + money(high) +
          '\n(' + itemCount + (itemCount === 1 ? ' unit' : ' units') + ' configured on the website.)' +
          (initialNote ? '\n\n' + initialNote : '');
      } else {
        els.desc.value = initialNote || 'Estimate page inquiry — no cart configured yet.';
      }
    }

    saveState();
  }

  els.tabs.querySelectorAll('.est-tab').forEach(function (btn) {
    btn.addEventListener('click', function () {
      state.tab = btn.getAttribute('data-tab');
      state.qty = 1;
      render();
    });
  });
  els.dec.addEventListener('click', function () { state.qty = Math.max(1, state.qty - 1); render(); });
  els.inc.addEventListener('click', function () { state.qty = Math.min(30, state.qty + 1); render(); });
  els.addBtn.addEventListener('click', addToCart);

  restoreState();

  var params = new URLSearchParams(location.search);
  var tab = params.get('tab');
  var style = params.get('style');
  var color = params.get('color');
  var glass = params.get('glass');
  initialNote = params.get('note') || '';

  var grille = params.get('grille');
  if (tab === 'windows' || tab === 'patio' || tab === 'entry') state.tab = tab;
  if (style) {
    if (PRICING.patioStyles.some(function (s) { return s.id === style; })) { state.tab = 'patio'; state.patio.style = style; }
    else if (PRICING.entryStyles.some(function (s) { return s.id === style; })) { state.tab = 'entry'; state.entry.style = style; }
  }
  if (color && PRICING.frameColors.some(function (c) { return c.id === color; }) && state.tab === 'patio') {
    state.patio.color = color;
  }
  if (glass && PRICING.glass.some(function (g) { return g.id === glass; }) && state.tab === 'patio') {
    state.patio.glass = glass;
  }

  // The visualizer's window vocabulary is its own — doublehung/clear/prairie,
  // none of which are ids in PRICING — so these are recognised against
  // VISUALIZER_LABELS instead. Previously they were only ever applied when the
  // tab happened to be 'patio', which for a link from the visualizer's window
  // panel it never is, so a customer's whole window configuration was quietly
  // discarded on arrival.
  if (state.tab === 'windows') {
    var carried = {};
    var any = false;
    ['style', 'color', 'glass', 'grille'].forEach(function (key) {
      var value = { style: style, color: color, glass: glass, grille: grille }[key];
      if (value && VISUALIZER_LABELS[key][value]) { carried[key] = value; any = true; }
    });
    if (any) state.win.fromVisualizer = carried;
  }

  render();
})();

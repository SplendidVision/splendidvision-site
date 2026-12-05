/* Shared by every page: opens and closes the drop-downs (Tools, Games) in the top menu.
   Click or press Enter/Space to open. Arrow keys move through the links, Escape closes and returns to the button. */
(function () {
  'use strict';

  var menus = [];
  var nodes = document.querySelectorAll('[data-menu]');
  for (var i = 0; i < nodes.length; i++) {
    var root = nodes[i];
    var btn = root.querySelector('.menu-btn');
    var list = root.querySelector('.menu-list');
    if (btn && list) menus.push({ root: root, btn: btn, list: list });
  }
  if (!menus.length) return;

  function links(m) { return Array.prototype.slice.call(m.list.querySelectorAll('a')); }

  function track(m) {
    try {
      if (window.svAnalytics && typeof window.svAnalytics.track === 'function') {
        var name = m.root.getAttribute('data-menu') || 'tools';
        window.svAnalytics.track('nav_' + name + '_open', { label: (m.btn.textContent || name).replace(/\s+/g, ' ').trim() });
      }
    } catch (e) { /* analytics must never break the menu */ }
  }

  /* Keep the list inside the screen: right-aligned under the button when there is room, otherwise nudged to fit. */
  function place(m) {
    m.list.style.left = '0px';
    var rootBox = m.root.getBoundingClientRect();
    var btnBox = m.btn.getBoundingClientRect();
    var width = m.list.offsetWidth;
    var vw = document.documentElement.clientWidth;
    var edge = 8;
    var x = Math.min(Math.max(btnBox.right - width, edge), vw - edge - width);
    m.list.style.left = Math.round(x - rootBox.left) + 'px';
  }

  function isOpen(m) { return m.btn.getAttribute('aria-expanded') === 'true'; }

  function open(m, focusFirst) {
    menus.forEach(function (o) { if (o !== m) close(o, false); });
    if (!isOpen(m)) {
      m.list.hidden = false;
      m.btn.setAttribute('aria-expanded', 'true');
      place(m);
      track(m);
    }
    if (focusFirst) {
      var first = links(m)[0];
      if (first) first.focus();
    }
  }

  function close(m, returnFocus) {
    if (!isOpen(m)) return;
    m.list.hidden = true;
    m.btn.setAttribute('aria-expanded', 'false');
    if (returnFocus) m.btn.focus();
  }

  menus.forEach(function (m) {
    m.btn.addEventListener('click', function () {
      if (isOpen(m)) close(m, false); else open(m, false);
    });

    m.btn.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown') { e.preventDefault(); open(m, true); }
      else if (e.key === 'Escape') { close(m, false); }
    });

    m.list.addEventListener('keydown', function (e) {
      var items = links(m);
      var at = items.indexOf(document.activeElement);
      if (e.key === 'Escape') { e.preventDefault(); close(m, true); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); items[(at + 1) % items.length].focus(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); items[(at - 1 + items.length) % items.length].focus(); }
      else if (e.key === 'Home') { e.preventDefault(); items[0].focus(); }
      else if (e.key === 'End') { e.preventDefault(); items[items.length - 1].focus(); }
      else if (e.key === 'Tab') { close(m, false); }
    });
  });

  /* Click or tap outside closes. Moving keyboard focus outside closes as well. */
  document.addEventListener('pointerdown', function (e) {
    menus.forEach(function (m) { if (!m.root.contains(e.target)) close(m, false); });
  });
  document.addEventListener('focusin', function (e) {
    menus.forEach(function (m) { if (!m.root.contains(e.target)) close(m, false); });
  });
  window.addEventListener('resize', function () {
    menus.forEach(function (m) { if (isOpen(m)) place(m); });
  });
  window.addEventListener('pagehide', function () {
    menus.forEach(function (m) { close(m, false); });
  });
})();

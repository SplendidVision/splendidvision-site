/* Splendidvision site analytics (Google Analytics 4), shared by every page.
 *
 * Nothing is sent to Google unless this script decides it may be:
 *   - CONSENT_MODE 'regional' (default): visitors whose browser looks to be in the EEA, UK or Switzerland are asked first
 *     (a small bar with Accept / Decline) and nothing loads until they accept. Everyone else is counted straight away.
 *     "Looks to be" = the browser's time zone and language settings; it is a best effort, not a lookup of the visitor's location.
 *   - A browser that sends Do Not Track or Global Privacy Control is never counted.
 *   - Visit /?notrack=1 once in a browser to keep that browser out of the numbers for good (/?notrack=0 undoes it).
 *   - The privacy page has an on/off switch for the visitor (window.svAnalytics.set).
 * Ads features are off: no ad storage, no ad personalization, no Google signals.
 *
 * Click tracking: any element with data-track="event_name" sends that event when clicked (optional data-track-label).
 * Event names are snake_case and show up under Reports > Engagement > Events in Google Analytics.
 */
(function () {
  'use strict';

  var CONFIG = {
    MEASUREMENT_ID: 'G-X7N8BW7S12',
    CONSENT_MODE: 'regional',      // 'regional' | 'everyone' (ask every visitor first) | 'off' (never load analytics)
    PRIVACY_URL: 'privacy.html'
  };

  var CHOICE_KEY = 'sv_analytics_choice';   // 'granted' | 'denied'
  var NOTRACK_KEY = 'sv_notrack';           // '1' = never count this browser
  var EUROPE = 'AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE IS LI NO GB CH'.split(' ');
  var EU_ZONES = ['Atlantic/Azores', 'Atlantic/Madeira', 'Atlantic/Canary', 'Atlantic/Faroe', 'Atlantic/Reykjavik', 'Africa/Ceuta',
    'Asia/Nicosia', 'Asia/Famagusta', 'Indian/Reunion', 'Indian/Mayotte', 'America/Martinique', 'America/Guadeloupe', 'America/Cayenne'];

  var id = CONFIG.MEASUREMENT_ID;
  var loaded = false;
  var disabled = false;
  var bar = null;

  function getItem(key) { try { return window.localStorage.getItem(key); } catch (e) { return null; } }
  function setItem(key, value) { try { window.localStorage.setItem(key, value); } catch (e) { /* private mode: the choice just lasts this page */ } }
  function removeItem(key) { try { window.localStorage.removeItem(key); } catch (e) { /* ignore */ } }

  /* ---------- Who gets counted ---------- */
  function privacySignal() {
    return navigator.globalPrivacyControl === true || navigator.doNotTrack === '1' || window.doNotTrack === '1' || navigator.msDoNotTrack === '1';
  }

  function looksEuropean() {
    var tz = '';
    try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) { /* unknown */ }
    if (!tz) return true;                                       // cannot tell: ask
    if (/^Europe\//.test(tz) || EU_ZONES.indexOf(tz) !== -1) return true;
    var langs = (navigator.languages && navigator.languages.length) ? navigator.languages : [navigator.language || ''];
    for (var i = 0; i < langs.length; i++) {
      var m = /[-_]([A-Za-z]{2})\b/.exec(langs[i] || '');
      if (m && EUROPE.indexOf(m[1].toUpperCase()) !== -1) return true;
    }
    return false;
  }

  function mustAsk() {
    return CONFIG.CONSENT_MODE === 'everyone' || (CONFIG.CONSENT_MODE === 'regional' && looksEuropean());
  }

  /* ---------- Google tag ---------- */
  function load() {
    if (loaded) return;
    loaded = true;
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () { window.dataLayer.push(arguments); };
    window.gtag('consent', 'default', { ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', analytics_storage: 'granted' });
    window.gtag('js', new Date());
    window.gtag('config', id, { allow_google_signals: false, allow_ad_personalization_signals: false });
    var s = document.createElement('script');
    s.async = true;
    s.src = 'https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(id);
    document.head.appendChild(s);
  }

  function track(name, params) {
    if (!loaded || disabled || !window.gtag) return;
    var p = params || {};
    p.transport_type = 'beacon';
    window.gtag('event', name, p);
  }

  function clearCookies() {
    var host = window.location.hostname;
    var domains = ['', host, '.' + host];
    document.cookie.split(';').forEach(function (c) {
      var name = c.split('=')[0].replace(/^\s+/, '');
      if (name !== '_ga' && name.indexOf('_ga_') !== 0) return;
      domains.forEach(function (d) {
        document.cookie = name + '=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/' + (d ? '; domain=' + d : '');
      });
    });
  }

  /* ---------- Banner ---------- */
  function hideBar() { if (bar && bar.parentNode) bar.parentNode.removeChild(bar); bar = null; }

  function showBar() {
    if (bar || !document.body) return;
    var css = document.createElement('style');
    css.textContent =
      '.sv-consent{position:fixed;left:12px;right:12px;bottom:12px;z-index:60;max-width:760px;margin:0 auto;display:flex;flex-wrap:wrap;align-items:center;gap:10px 16px;padding:14px 16px;' +
      'background:var(--panel,#0b101d);border:1px solid var(--line,#1c2539);border-radius:12px;color:var(--ink,#e9edf7);font:400 .95rem/1.5 var(--font-body,system-ui,sans-serif);box-shadow:0 8px 30px rgba(0,0,0,.45)}' +
      '.sv-consent p{margin:0;flex:1 1 320px}.sv-consent a{color:var(--accent,#e5b76f)}.sv-consent .sv-btns{display:flex;gap:8px}' +
      '.sv-consent button{font:inherit;font-weight:600;min-height:40px;padding:0 18px;border-radius:999px;cursor:pointer;border:1px solid var(--accent,#e5b76f);background:transparent;color:var(--ink,#e9edf7)}' +
      '.sv-consent button:hover{background:rgba(229,183,111,.14)}.sv-consent button:focus-visible,.sv-consent a:focus-visible{outline:2px solid var(--accent,#e5b76f);outline-offset:3px}';
    bar = document.createElement('div');
    bar.className = 'sv-consent';
    bar.setAttribute('role', 'region');
    bar.setAttribute('aria-label', 'Analytics choice');
    bar.appendChild(css);
    var p = document.createElement('p');
    p.appendChild(document.createTextNode('We use Google Analytics to count visits and see which buttons get used. It sets cookies, so we ask first. '));
    var a = document.createElement('a');
    a.href = CONFIG.PRIVACY_URL;
    a.textContent = 'Privacy';
    p.appendChild(a);
    bar.appendChild(p);
    var btns = document.createElement('div');
    btns.className = 'sv-btns';
    [['Decline', 'denied'], ['Accept', 'granted']].forEach(function (r) {
      var b = document.createElement('button');
      b.type = 'button';
      b.textContent = r[0];
      b.addEventListener('click', function () { api.set(r[1]); });
      btns.appendChild(b);
    });
    bar.appendChild(btns);
    document.body.appendChild(bar);
  }

  /* ---------- For the privacy page ---------- */
  var api = window.svAnalytics = {
    /* Lets other scripts on the site send an event. It does nothing unless analytics is allowed and loaded. */
    track: track,
    status: function () {
      return {
        on: loaded && !disabled,
        choice: getItem(CHOICE_KEY),
        blockedBySignal: privacySignal(),
        ownerBrowser: getItem(NOTRACK_KEY) === '1',
        mode: CONFIG.CONSENT_MODE
      };
    },
    set: function (choice) {
      hideBar();
      if (choice === 'denied') {
        setItem(CHOICE_KEY, 'denied');
        disabled = true;
        window['ga-disable-' + id] = true;
        clearCookies();
        return true;
      }
      if (choice === 'granted') {
        if (privacySignal() || getItem(NOTRACK_KEY) === '1' || CONFIG.CONSENT_MODE === 'off') return false;
        setItem(CHOICE_KEY, 'granted');
        disabled = false;
        window['ga-disable-' + id] = false;
        load();
        return true;
      }
      return false;
    }
  };

  /* ---------- Click events ---------- */
  document.addEventListener('click', function (e) {
    var t = e.target;
    var el = t && t.closest ? t.closest('[data-track]') : null;
    if (!el) return;
    var label = el.getAttribute('data-track-label') || (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 60);
    var params = { label: label };
    if (el.href) params.link_url = el.href;
    track(el.getAttribute('data-track'), params);
  }, true);

  /* ---------- Start ---------- */
  function start() {
    try {
      var q = new URLSearchParams(window.location.search).get('notrack');
      if (q === '1') setItem(NOTRACK_KEY, '1');
      else if (q === '0') removeItem(NOTRACK_KEY);
    } catch (e) { /* old browser: ignore the switch */ }

    if (CONFIG.CONSENT_MODE === 'off') return;
    if (getItem(NOTRACK_KEY) === '1' || privacySignal()) return;

    var choice = getItem(CHOICE_KEY);
    if (choice === 'denied') { disabled = true; return; }
    if (choice === 'granted' || !mustAsk()) { load(); return; }
    showBar();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();

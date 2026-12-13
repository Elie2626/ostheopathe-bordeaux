/* ─── Google Ads : balise, consentement (RGPD) et suivi des RDV Doctolib ─── */
(function () {
  var AW_ID = 'AW-18613339597';
  var CONVERSION = AW_ID + '/8Jh0CPO7u8UdEM2LxKtF';
  var STORAGE_KEY = 'consent_ads_v1';

  window.dataLayer = window.dataLayer || [];
  function gtag() { window.dataLayer.push(arguments); }
  window.gtag = gtag;

  // Par défaut, aucun cookie publicitaire tant que le visiteur n'a pas accepté.
  gtag('consent', 'default', {
    ad_storage: 'denied',
    ad_user_data: 'denied',
    ad_personalization: 'denied',
    analytics_storage: 'denied',
    wait_for_update: 500
  });

  var saved = null;
  try { saved = localStorage.getItem(STORAGE_KEY); } catch (e) {}
  if (saved === 'granted') {
    gtag('consent', 'update', {
      ad_storage: 'granted',
      ad_user_data: 'granted',
      ad_personalization: 'granted',
      analytics_storage: 'granted'
    });
  }

  var s = document.createElement('script');
  s.async = true;
  s.src = 'https://www.googletagmanager.com/gtag/js?id=' + AW_ID;
  document.head.appendChild(s);

  gtag('js', new Date());
  gtag('config', AW_ID);

  function setConsent(value) {
    try { localStorage.setItem(STORAGE_KEY, value); } catch (e) {}
    if (value === 'granted') {
      gtag('consent', 'update', {
        ad_storage: 'granted',
        ad_user_data: 'granted',
        ad_personalization: 'granted',
        analytics_storage: 'granted'
      });
    }
  }

  function showBanner() {
    var bar = document.createElement('div');
    bar.setAttribute('role', 'dialog');
    bar.setAttribute('aria-label', 'Gestion des cookies');
    // Petite barre discrète en bas d'écran (Refuser aussi visible qu'Accepter, comme l'exige la CNIL).
    bar.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:9999;' +
      'display:flex;align-items:center;justify-content:center;gap:10px;flex-wrap:wrap;' +
      'background:rgba(255,255,255,.96);color:#444;border-top:1px solid #e5e5e5;padding:6px 12px;' +
      'font:12px/1.4 "DM Sans",system-ui,sans-serif;';
    var btn = 'padding:3px 12px;border-radius:999px;border:1px solid #bbb;background:#fff;color:#222;cursor:pointer;font:inherit';
    bar.innerHTML =
      '<span>Cookies de mesure des annonces Google. <a href="politique-confidentialite.html" style="color:inherit">Infos</a></span>' +
      '<span style="display:flex;gap:6px">' +
      '<button type="button" data-choice="denied" style="' + btn + '">Refuser</button>' +
      '<button type="button" data-choice="granted" style="' + btn + '">Accepter</button>' +
      '</span>';
    bar.addEventListener('click', function (e) {
      var choice = e.target && e.target.getAttribute('data-choice');
      if (!choice) return;
      setConsent(choice);
      bar.remove();
    });
    document.body.appendChild(bar);
  }

  // Compte chaque clic vers la prise de rendez-vous Doctolib comme une conversion.
  function trackBookingClicks() {
    document.addEventListener('click', function (e) {
      var link = e.target.closest && e.target.closest('a[href*="doctolib.fr/osteopathe"]');
      if (!link) return;
      gtag('event', 'conversion', {
        send_to: CONVERSION,
        value: 1.0,
        currency: 'EUR',
        transport_type: 'beacon'
      });
    });
  }

  function init() {
    trackBookingClicks();
    if (saved !== 'granted' && saved !== 'denied') showBanner();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();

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
    // Barre sombre sur une seule ligne en bas d'écran : texte, Ok / Non / Infos, croix (= refus).
    bar.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:9999;' +
      'display:flex;align-items:center;justify-content:center;gap:8px;white-space:nowrap;' +
      'background:#1a1a1a;color:#fff;padding:5px 8px;font:12px/1.3 "DM Sans",system-ui,sans-serif;';
    var btn = 'flex:none;padding:1px 7px;border-radius:3px;border:0;background:#e8e8e8;color:#222;cursor:pointer;font:inherit;text-decoration:none';
    bar.innerHTML =
      '<span style="overflow:hidden;text-overflow:ellipsis;min-width:0">Cookies de mesure d\'audience</span>' +
      '<button type="button" data-choice="granted" style="' + btn + '">Ok</button>' +
      '<button type="button" data-choice="denied" style="' + btn + '">Non</button>' +
      '<a href="politique-confidentialite.html" style="' + btn + ';border-radius:999px">En savoir plus</a>' +
      '<button type="button" data-choice="denied" aria-label="Fermer (refuser)" ' +
      'style="flex:none;background:none;border:0;color:#aaa;font-size:18px;line-height:1;padding:0 2px;cursor:pointer">&times;</button>';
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

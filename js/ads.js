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
    // Barre sombre en bas d'écran : Ok / Non / En savoir plus, et une croix (= refus).
    bar.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:9999;' +
      'background:#1a1a1a;color:#fff;text-align:center;padding:14px 44px 14px;' +
      'font:15px/1.5 "DM Sans",system-ui,sans-serif;';
    var btn = 'padding:3px 8px;border-radius:4px;border:0;background:#e8e8e8;color:#222;cursor:pointer;font:inherit;text-decoration:none;display:inline-block';
    bar.innerHTML =
      '<p style="margin:0 0 10px">Nous utilisons des cookies pour mesurer l\'efficacité de nos annonces. ' +
      'Vous êtes libre de les accepter ou de les refuser.</p>' +
      '<div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap">' +
      '<button type="button" data-choice="granted" style="' + btn + '">Ok</button>' +
      '<button type="button" data-choice="denied" style="' + btn + '">Non</button>' +
      '<a href="politique-confidentialite.html" style="' + btn + ';border-radius:999px">En savoir plus</a>' +
      '</div>' +
      '<button type="button" data-choice="denied" aria-label="Fermer (refuser)" ' +
      'style="position:absolute;right:12px;top:50%;transform:translateY(-50%);background:none;border:0;color:#aaa;font-size:26px;line-height:1;cursor:pointer">&times;</button>';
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

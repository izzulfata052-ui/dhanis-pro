try {
  var savedPrefs = JSON.parse(localStorage.getItem('dhanis_pro_prefs_v1') || '{}');
  if (savedPrefs && (savedPrefs.theme === 'dark' || savedPrefs.theme === 'light')) {
    document.documentElement.setAttribute('data-theme', savedPrefs.theme);
  }
} catch (err) {
  // Ignore storage access restrictions on initial paint.
}

if (typeof window !== 'undefined' && window.location && window.location.search.indexOf('nopreloader=1') === -1) {
  document.documentElement.classList.add('is-preloading');
  window.__dhanisPreloaderStart = Date.now();
  window.__dhanisPreloaderFailsafe = window.setTimeout(function () {
    document.documentElement.classList.remove('is-preloading');
    var el = document.getElementById('app-preloader');
    if (el) {
      el.hidden = true;
      el.setAttribute('aria-hidden', 'true');
      el.classList.remove('is-exiting');
    }
  }, 2600);
} else if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', function () {
    var el = document.getElementById('app-preloader');
    if (el) {
      el.hidden = true;
      el.setAttribute('aria-hidden', 'true');
    }
  }, { once: true });
}

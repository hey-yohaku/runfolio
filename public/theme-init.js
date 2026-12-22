(function () {
  try {
    var saved = localStorage.getItem('runfolio-theme') || localStorage.getItem('gavin-run-theme');
    var theme;
    if (saved === 'light' || saved === 'dark') {
      theme = saved;
    } else {
      var prefersDark =
        window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
      theme = prefersDark ? 'dark' : 'light';
    }
    document.documentElement.setAttribute('data-theme', theme);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'dark' ? '#090a0c' : '#f5f5f4');
  } catch (e) {}
})();

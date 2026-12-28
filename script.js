// Help Me Gator — site scripts

// Current year in footer
document.querySelectorAll('#year').forEach(function (el) {
  el.textContent = new Date().getFullYear();
});

// Mobile nav toggle
var toggle = document.querySelector('.nav-toggle');
var links = document.querySelector('.nav-links');
if (toggle && links) {
  toggle.addEventListener('click', function () {
    var open = links.classList.toggle('open');
    toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
  });
  links.querySelectorAll('a').forEach(function (a) {
    a.addEventListener('click', function () {
      links.classList.remove('open');
      toggle.setAttribute('aria-expanded', 'false');
    });
  });
}

// Show form error banner if redirected back with ?error=...
var errBanner = document.getElementById('form-error');
if (errBanner && new URLSearchParams(window.location.search).has('error')) {
  errBanner.hidden = false;
  errBanner.scrollIntoView({ block: 'center' });
}

// Email links are put together here so address scrapers don't find them in the page
document.querySelectorAll('a[data-mail]').forEach(function (a) {
  var address = a.getAttribute('data-mail') + '@' + 'helpmegator.com';
  a.href = 'mailto:' + address;
  a.textContent = address;
});

// Scroll reveal
var observer = new IntersectionObserver(function (entries) {
  entries.forEach(function (entry) {
    if (entry.isIntersecting) {
      entry.target.classList.add('visible');
      observer.unobserve(entry.target);
    }
  });
}, { threshold: 0.12 });

document.querySelectorAll('.reveal').forEach(function (el) {
  observer.observe(el);
});

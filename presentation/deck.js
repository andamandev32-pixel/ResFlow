/* ควบคุมสไลด์ สารบัญ ธีม และส่งออก PDF */
const slides = $$('.slide');
let cur = 0;
const view = $('.view'), stage = $('.stage'), app = $('.app');
function layout() {
  const W = view.clientWidth, H = view.clientHeight, full = !!document.fullscreenElement;
  const pad = full ? 0 : 14;
  const k = Math.min((W - pad * 2) / 1280, (H - pad * 2) / 720);
  stage.style.transform = `scale(${k})`;
  stage.style.left = (W - 1280 * k) / 2 + 'px';
  stage.style.top = (H - 720 * k) / 2 + 'px';
}
function go(n, push = true) {
  n = Math.max(0, Math.min(slides.length - 1, n));
  if (n !== cur) closeZoom();
  cur = n;
  slides.forEach((s, i) => s.classList.toggle('on', i === n));
  $$('.toc a').forEach((a) => a.classList.toggle('on', a.getAttribute('href') === '#s-' + (n + 1)));
  const on = $('.toc a.on'); if (on) on.scrollIntoView({ block: 'nearest' });
  $('#count').textContent = `${n + 1} / ${slides.length}`;
  $('#now').textContent = slides[n].dataset.title;
  $('.prog i').style.width = (n + 1) / slides.length * 100 + '%';
  view.scrollTop = view.scrollLeft = 0;
  if (push) history.replaceState(null, '', '#s-' + (n + 1));
}
const fromHash = () => { const m = /^#s-(\d+)$/.exec(location.hash); return m ? +m[1] - 1 : 0; };
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href^="#s-"]'); if (!a) return;
  e.preventDefault(); go(+a.getAttribute("href").slice(3) - 1);
  if (innerWidth <= 900) app.classList.add("no-toc");
});
const toc = () => { app.classList.toggle('no-toc'); layout(); };
const full = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen());
const theme = () => { const h = document.documentElement; h.dataset.theme = h.dataset.theme === 'dark' ? 'light' : 'dark'; $('#bTheme').innerHTML = ic(h.dataset.theme === 'dark' ? 'sun' : 'moon'); };
const pdf = () => { closeZoom(); window.print(); };
$('#bToc').onclick = toc; $('#bPrev').onclick = () => go(cur - 1); $('#bNext').onclick = () => go(cur + 1);
$('#bFull').onclick = full; $('#bTheme').onclick = theme; $('#bPdf').onclick = pdf;
addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const t = e.target, tag = t.tagName;
  if (/INPUT|SELECT|TEXTAREA/.test(tag)) return;
  if (tag === 'BUTTON' && (e.key === ' ' || e.key === 'Enter')) return;
  const k = e.key, L = e.code;
  if (k === 'ArrowRight' || k === 'PageDown' || k === ' ') go(cur + 1);
  else if (k === 'ArrowLeft' || k === 'PageUp') go(cur - 1);
  else if (k === 'Home') go(0); else if (k === 'End') go(slides.length - 1);
  else if (L === 'KeyT') toc(); else if (L === 'KeyF') full(); else if (L === 'KeyD') theme(); else if (L === 'KeyP') pdf();
  else if (k === 'Escape') closeZoom(); else return;
  e.preventDefault();
});
addEventListener('resize', layout);
document.addEventListener('fullscreenchange', () => setTimeout(layout, 60));
addEventListener('hashchange', () => go(fromHash(), false));
new ResizeObserver(layout).observe(view);
if (innerWidth < 1400) app.classList.add('no-toc');
layout(); go(fromHash(), false);

// すぐ出るツールチップ。data-tooltip と title を、ブラウザの遅いツールチップの代わりに出す
// 「?」や項目名はすぐ、ほかはちらつかないよう少し待ってから出す
const TOOLTIP_INSTANT_SELECTOR = '.tip, .settings-label, .cmd-status, .keycap, .side-heading-label';
const TOOLTIP_DELAY_MS = 350;
const TOOLTIP_MARGIN = 8;

let tooltipEl = null;
let tooltipTarget = null;
let tooltipTimer = null;

// title はブラウザのツールチップが出ないよう data-tooltip へ移す。付け直された title も新しい方を使う
function tooltipTextOf(el) {
  if (el.hasAttribute('title')) {
    const t = el.getAttribute('title');
    el.removeAttribute('title');
    el.dataset.tooltip = t;
  }
  return el.dataset.tooltip || '';
}

function findTooltipTarget(node) {
  let el = node instanceof Element ? node : null;
  while (el && el !== document.body) {
    if (el.hasAttribute('title') || el.dataset.tooltip) return el;
    el = el.parentElement;
  }
  return null;
}

function showTooltip(el) {
  const text = tooltipTextOf(el);
  if (!text) return;
  if (!tooltipEl) {
    tooltipEl = document.createElement('div');
    tooltipEl.id = 'tooltip';
    tooltipEl.setAttribute('role', 'tooltip');
    document.body.appendChild(tooltipEl);
  }
  tooltipEl.textContent = text;
  tooltipEl.classList.add('show');

  const r = el.getBoundingClientRect();
  const tw = tooltipEl.offsetWidth;
  const th = tooltipEl.offsetHeight;
  let top = r.bottom + TOOLTIP_MARGIN;
  if (top + th > window.innerHeight - TOOLTIP_MARGIN) top = r.top - th - TOOLTIP_MARGIN;
  let left = r.left + r.width / 2 - tw / 2;
  left = Math.max(TOOLTIP_MARGIN, Math.min(window.innerWidth - tw - TOOLTIP_MARGIN, left));
  tooltipEl.style.top = `${Math.max(TOOLTIP_MARGIN, top)}px`;
  tooltipEl.style.left = `${left}px`;
}

function hideTooltip() {
  clearTimeout(tooltipTimer);
  tooltipTarget = null;
  if (tooltipEl) tooltipEl.classList.remove('show');
}

function scheduleTooltip(el) {
  if (el === tooltipTarget) return;
  hideTooltip();
  tooltipTarget = el;
  const instant = el.matches(TOOLTIP_INSTANT_SELECTOR) || !!el.closest('.tip');
  tooltipTimer = setTimeout(() => { if (tooltipTarget === el) showTooltip(el); }, instant ? 0 : TOOLTIP_DELAY_MS);
}

document.addEventListener('pointerover', (e) => {
  const el = findTooltipTarget(e.target);
  if (el) scheduleTooltip(el);
  else if (tooltipTarget) hideTooltip();
});
document.addEventListener('pointerdown', hideTooltip, true);
document.addEventListener('focusin', (e) => { // キーボードで移ったときも出す
  const el = findTooltipTarget(e.target);
  if (el && e.target.matches(':focus-visible')) scheduleTooltip(el);
});
document.addEventListener('focusout', hideTooltip);
window.addEventListener('scroll', hideTooltip, true);
window.addEventListener('keydown', (e) => { if (e.key === 'Escape') hideTooltip(); });

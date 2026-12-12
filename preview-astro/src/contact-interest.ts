type Channel = 'phone' | 'email';
type Interaction = 'movement' | 'focus' | 'tap' | 'click';
declare global {
  interface Window { elegsoTrackContactInterest?: (channel: Channel, action: Interaction) => boolean }
}

const sent = new Set<Channel>();
const pending = new Map<Channel, Interaction>();

function flush() {
  for (const [contact_type, interaction] of pending) {
    if (!window.elegsoTrackContactInterest?.(contact_type, interaction)) continue;
    pending.delete(contact_type);
    sent.add(contact_type);
    window.dispatchEvent(new CustomEvent('elegso:contact-interest', { detail: { contact_type, interaction } }));
  }
}
export function trackContact(channel: Channel, action: Interaction) {
  if (sent.has(channel)) return;
  if (!pending.has(channel)) pending.set(channel, action);
  flush();
}
// The shared counter initializes on the vendor's load event. A slow tag must
// still receive the first intentional disclosure, once, as soon as it is ready.
document.addEventListener('load', e => {
  if (e.target instanceof HTMLScriptElement && e.target.hasAttribute('data-elegso-always-on-metrika')) {
    setTimeout(flush, 0);
  }
}, true);

const valueSelector = '[data-contact-value]';
const linkSelector = 'a[href^="tel:" i],a[href^="mailto:" i]';
const selector = valueSelector + ',' + linkSelector;
const contacts = /[\w.%+-]+@[\w.-]+\.[a-zа-я]{2,}|(?:\+7|\b8)(?:[\s()-]*\d){10}(?!\d)/gi;
const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
  acceptNode(node) {
    if (!/[+@8]/.test(node.textContent || '') || node.parentElement?.closest(
      'script,style,noscript,template,textarea,input,pre,code,option,.o2c-block,[contenteditable="true"],[data-contact-value]'
    )) return NodeFilter.FILTER_REJECT;
    return NodeFilter.FILTER_ACCEPT;
  }
});
const nodes: Text[] = [];
while (walker.nextNode()) nodes.push(walker.currentNode as Text);
for (const node of nodes) {
  const text = node.data;
  const matches = [...text.matchAll(contacts)];
  if (!matches.length) continue;
  const fragment = document.createDocumentFragment();
  let start = 0;
  for (const match of matches) {
    const value = match[0], index = match.index!;
    fragment.append(text.slice(start, index));
    const existingLink = node.parentElement?.closest('a');
    const mark = document.createElement(existingLink ? 'span' : 'a');
    const kind = value.includes('@') ? 'email' : 'phone';
    if (mark instanceof HTMLAnchorElement) mark.href = kind === 'email' ? 'mailto:' + value : 'tel:' + value.replace(/^8/, '+7').replace(/[^\d+]/g, '');
    mark.dataset.contactValue = kind;
    mark.textContent = value;
    fragment.append(mark);
    start = index + value.length;
  }
  fragment.append(text.slice(start));
  node.replaceWith(fragment);
}
function target(event: Event) {
  if (!(event.target instanceof Element)) return null;
  const el = event.target.closest<HTMLElement>(selector);
  return el?.closest<HTMLElement>(linkSelector) || el;
}
function values(el: HTMLElement) {
  return el.matches(valueSelector) ? [el] : Array.from(el.querySelectorAll<HTMLElement>(valueSelector));
}
function reveal(el: HTMLElement, action: Interaction) {
  for (const value of values(el)) value.classList.add('contact-shown');
  const email = el.dataset.contactValue === 'email' || (el instanceof HTMLAnchorElement && el.protocol === 'mailto:');
  trackContact(email ? 'email' : 'phone', action);
}
let pointer: { el: HTMLElement; x: number; y: number; distance: number } | null = null;
let touch = false;
document.addEventListener('pointerover', e => {
  const el = target(e);
  if (el !== pointer?.el) pointer = el ? { el, x: e.clientX, y: e.clientY, distance: 0 } : null;
}, { passive: true });
document.addEventListener('pointermove', e => {
  if (!pointer || e.pointerType === 'touch' || target(e) !== pointer.el) return;
  pointer.distance += Math.hypot(e.clientX - pointer.x, e.clientY - pointer.y);
  pointer.x = e.clientX; pointer.y = e.clientY;
  if (pointer.distance >= 10) { reveal(pointer.el, 'movement'); pointer = null; }
}, { passive: true });
document.addEventListener('pointerdown', e => { touch = e.pointerType === 'touch'; }, { passive: true });
document.addEventListener('keydown', () => { touch = false; });
document.addEventListener('focusin', e => {
  const el = target(e);
  if (el && !touch && el.matches(':focus-visible')) reveal(el, 'focus');
});
document.addEventListener('click', e => {
  const el = target(e);
  if (!el) return;
  // Only a tap on the masked text is spent revealing it. Explicit call and
  // mail buttons, icons, the second tap and all desktop clicks work natively.
  const hiddenValue = e.target instanceof Element && e.target.closest(valueSelector + ':not(.contact-shown)');
  if (touch && hiddenValue) e.preventDefault();
  reveal(el, touch ? 'tap' : 'click');
  touch = false;
});

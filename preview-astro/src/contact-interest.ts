type Channel = 'phone' | 'email';
type Interaction = 'movement' | 'tap' | 'click';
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

const triggerSelector = 'a[data-contact-trigger]';
const directSelector = 'a[data-contact-direct]';
const nativeSelector = 'a[href^="tel:" i],a[href^="mailto:" i]';

function linkAt(event: Event, selector: string) {
  return event.target instanceof Element ? event.target.closest<HTMLAnchorElement>(selector) : null;
}

function reveal(trigger: HTMLAnchorElement, interaction: Interaction, focus: boolean) {
  const link = trigger.nextElementSibling;
  if (!(link instanceof HTMLAnchorElement) || !link.hasAttribute('data-contact-link')) return;
  trackContact(link.dataset.contactLink === 'phone' ? 'phone' : 'email', interaction);
  link.hidden = false;
  trigger.hidden = true;
  if (focus) link.focus({ preventScroll: true });
}

function activate(trigger: HTMLAnchorElement, action: Interaction) {
  // In the folded rail the phone icon is a direct call action.
  if (trigger.classList.contains('side-phone') && document.body.classList.contains('folded')
    && matchMedia('(min-width: 981px)').matches) {
    trackContact('phone', action);
    const link = trigger.nextElementSibling;
    if (link instanceof HTMLAnchorElement) link.click();
    return;
  }
  reveal(trigger, action, true);
}

// Only a disclosure clicked in this document can be replayed on startup.
// A bookmark or shared URL must not register contact interest on arrival.
const fragment = document.querySelector<HTMLAnchorElement>('a[data-contact-link]:target');
if (fragment) {
  const trigger = fragment.previousElementSibling;
  if (trigger instanceof HTMLAnchorElement && trigger.hasAttribute('data-contact-trigger')) {
    if (trigger.hasAttribute('data-contact-activated')) reveal(trigger, 'click', true);
    else history.replaceState(history.state, '', location.pathname + location.search);
  }
}

// A quick pass across a card, simply resting the pointer, scrolling and Tab
// navigation are not contact intent. Count a mouse gesture inside the label.
let pointer: { trigger: HTMLAnchorElement; x: number; y: number; entered: number; distance: number } | null = null;
document.addEventListener('pointermove', e => {
  const trigger = linkAt(e, triggerSelector);
  if (!trigger || e.pointerType !== 'mouse' || !(e.target instanceof Element && e.target.closest('.contact-mask'))) {
    pointer = null;
    return;
  }
  if (!pointer || pointer.trigger !== trigger) {
    pointer = { trigger, x: e.clientX, y: e.clientY, entered: e.timeStamp, distance: 0 };
    return;
  }
  pointer.distance += Math.hypot(e.clientX - pointer.x, e.clientY - pointer.y);
  pointer.x = e.clientX;
  pointer.y = e.clientY;
  if (e.timeStamp - pointer.entered >= 350 && pointer.distance >= 10) {
    pointer = null;
    reveal(trigger, 'movement', trigger.matches(':focus'));
  }
}, { passive: true });
document.addEventListener('pointerout', e => {
  if (pointer && !(e.relatedTarget instanceof Element && e.relatedTarget.closest('.contact-mask')?.closest(triggerSelector) === pointer.trigger)) pointer = null;
}, { passive: true });

let lastPointer = '';
document.addEventListener('pointerdown', e => { lastPointer = e.pointerType; }, { passive: true });
document.addEventListener('keydown', e => {
  lastPointer = '';
  const trigger = linkAt(e, triggerSelector);
  if (trigger && e.key === ' ') {
    e.preventDefault();
    if (!e.repeat) activate(trigger, 'click');
  }
});
document.addEventListener('click', e => {
  const action = lastPointer === 'touch' ? 'tap' : 'click';
  lastPointer = '';
  const trigger = linkAt(e, triggerSelector);
  if (trigger) {
    e.preventDefault();
    activate(trigger, action);
    return;
  }
  const direct = linkAt(e, directSelector);
  if (direct) {
    const href = direct.dataset.contactDirect!;
    if (!/^(?:tel|mailto):/i.test(href)) return;
    trackContact(/^tel:/i.test(href) ? 'phone' : 'email', action);
    // Let the browser handle the user's activation natively. Restore the safe
    // hover destination once default navigation has consumed the actual URI.
    direct.href = href;
    setTimeout(() => direct.setAttribute('href', '#contact'), 0);
    return;
  }
  const native = linkAt(e, nativeSelector);
  if (native) trackContact(native.protocol === 'tel:' ? 'phone' : 'email', action);
}, { capture: true });

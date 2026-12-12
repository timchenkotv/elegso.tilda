type Channel = 'phone' | 'email';
type Interaction = 'tap' | 'click';
declare global {
  interface Window { elegsoTrackContactInterest?: (channel: Channel, action: Interaction, department?: string) => boolean }
}

const sent = new Set<string>();
const pending = new Map<string, { channel: Channel; action: Interaction; department?: string }>();

function flush() {
  for (const [key, { channel, action, department }] of pending) {
    if (!window.elegsoTrackContactInterest?.(channel, action, department)) continue;
    pending.delete(key);
    sent.add(key);
    window.dispatchEvent(new CustomEvent('elegso:contact-interest', { detail: { contact_type: channel, interaction: action } }));
  }
}
export function trackContact(channel: Channel, action: Interaction, link?: HTMLAnchorElement) {
  const department = link?.closest<HTMLElement>('[data-contact-department]')?.dataset.contactDepartment;
  const key = department && link?.id ? link.id : channel;
  if (sent.has(key)) return;
  if (!pending.has(key)) pending.set(key, { channel, action, department });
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

function reveal(trigger: HTMLAnchorElement, interaction: Interaction) {
  const link = trigger.nextElementSibling;
  if (!(link instanceof HTMLAnchorElement) || !link.hasAttribute('data-contact-link')) return;
  trackContact(link.dataset.contactLink === 'phone' ? 'phone' : 'email', interaction, link);
  link.hidden = false;
  trigger.hidden = true;
  link.focus({ preventScroll: true });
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
  reveal(trigger, action);
}

// Only a disclosure clicked in this document can be replayed on startup.
// A bookmark or shared URL must not register contact interest on arrival.
const fragment = document.querySelector<HTMLAnchorElement>('a[data-contact-link]:target');
if (fragment) {
  const trigger = fragment.previousElementSibling;
  if (trigger instanceof HTMLAnchorElement && trigger.hasAttribute('data-contact-trigger')) {
    if (trigger.hasAttribute('data-contact-activated')) reveal(trigger, 'click');
    else history.replaceState(history.state, '', location.pathname + location.search);
  }
}

let lastPointer = '';
document.addEventListener('pointerdown', e => { lastPointer = e.pointerType; }, { passive: true });
document.addEventListener('keydown', e => {
  if (!e.isTrusted) return;
  lastPointer = '';
  const trigger = linkAt(e, triggerSelector);
  if (trigger && e.key === ' ') {
    e.preventDefault();
    if (!e.repeat) activate(trigger, 'click');
  }
});
document.addEventListener('click', e => {
  if (!e.isTrusted) return;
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
  if (native) trackContact(native.protocol === 'tel:' ? 'phone' : 'email', action, native);
}, { capture: true });

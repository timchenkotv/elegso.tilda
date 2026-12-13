const pixelsPerSecond = 18;

function enableShowcase(section: HTMLElement) {
  const controls = section.querySelector<HTMLElement>('.showcase-controls')!;
  const viewport = section.querySelector<HTMLElement>('.showcase-window')!;
  const track = section.querySelector<HTMLElement>('.showcase-track')!;
  if (!controls || !viewport || !track || !track.animate) return;

  const cards = Array.from(track.querySelectorAll<HTMLAnchorElement>('.case-card'));
  if (cards.length < 2) return;
  const pause = controls.querySelector<HTMLButtonElement>('[data-pause]')!;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let paused = reduced.matches;
  let visible = !('IntersectionObserver' in window);
  let hovering = false;
  let motion: Animation;
  let period = 0;
  let stride = 0;
  let copyCount = 0;
  let stepFrame = 0;
  let resumeTimer = 0;
  let suppressClick = false;
  let pointer: { id: number; x: number; y: number; offset: number; dragging: boolean } | undefined;

  function syncPlayback() {
    if (!motion) return;
    const play = visible && !document.hidden && !paused && !hovering && !pointer &&
      !stepFrame && !resumeTimer && !viewport.contains(document.activeElement);
    if (play && motion.playState !== 'running') motion.play();
    if (!play && motion.playState !== 'paused') motion.pause();
  }

  function updateButton() {
    pause.toggleAttribute('data-paused', paused);
    pause.title = paused ? 'Включить прокрутку' : 'Приостановить прокрутку';
    pause.setAttribute('aria-label', pause.title);
  }

  function offset() {
    return period ? (Number(motion.currentTime) * pixelsPerSecond / 1000) % period : 0;
  }

  function seek(x: number) {
    motion.currentTime = ((x % period + period) % period) * 1000 / pixelsPerSecond;
  }

  function stopStep() {
    cancelAnimationFrame(stepFrame);
    stepFrame = 0;
  }

  function holdToRead() {
    clearTimeout(resumeTimer);
    resumeTimer = window.setTimeout(() => { resumeTimer = 0; syncPlayback(); }, 3500);
    syncPlayback();
  }

  function layout() {
    const nextStride = cards[1].getBoundingClientRect().left - cards[0].getBoundingClientRect().left;
    if (!nextStride || !viewport.clientWidth) return;
    const needed = Math.ceil(viewport.getBoundingClientRect().width / nextStride);
    if (nextStride === stride && needed === copyCount) return;
    const phase = period ? offset() / period : 0;
    stopStep();
    motion?.cancel();
    track.querySelectorAll('[data-copy]').forEach(copy => copy.remove());
    // Only the visible tail is needed beyond the last original to bridge the loop.
    for (let i = 0; i < needed; i++) {
      const copy = cards[i % cards.length].cloneNode(true) as HTMLAnchorElement;
      copy.setAttribute('data-copy', '');
      copy.setAttribute('aria-hidden', 'true');
      copy.tabIndex = -1;
      track.append(copy);
    }
    stride = nextStride;
    copyCount = needed;
    period = stride * cards.length;
    motion = track.animate([{ transform: 'translateX(0)' }, { transform: `translateX(-${period}px)` }],
      { duration: period * 1000 / pixelsPerSecond, iterations: Infinity, easing: 'linear' });
    seek(phase * period);
    viewport.setAttribute('data-loop', '');
    controls.hidden = false;
    syncPlayback();
  }

  function step(direction: number) {
    if (!period) return;
    stopStep();
    holdToRead();
    const start = offset();
    const target = (direction > 0 ? Math.floor(start / stride + .01) + 1 : Math.ceil(start / stride - .01) - 1) * stride;
    if (reduced.matches) { seek(target); return; }
    const began = performance.now();
    function frame(now: number) {
      const progress = Math.min(1, (now - began) / 260);
      seek(start + (target - start) * (1 - (1 - progress) ** 3));
      stepFrame = progress < 1 ? requestAnimationFrame(frame) : 0;
    }
    stepFrame = requestAnimationFrame(frame);
  }

  controls.querySelector('[data-previous]')!.addEventListener('click', () => step(-1));
  controls.querySelector('[data-next]')!.addEventListener('click', () => step(1));
  pause.addEventListener('click', () => {
    paused = !paused;
    stopStep();
    clearTimeout(resumeTimer);
    resumeTimer = 0;
    updateButton();
    syncPlayback();
  });
  reduced.addEventListener('change', () => { stopStep(); paused = reduced.matches; updateButton(); syncPlayback(); });
  viewport.addEventListener('pointerenter', event => { hovering = event.pointerType === 'mouse'; syncPlayback(); });
  viewport.addEventListener('pointerleave', () => { hovering = false; syncPlayback(); });
  viewport.addEventListener('pointerdown', event => {
    if (!period || !event.isPrimary || event.button !== 0 || pointer) return;
    stopStep();
    suppressClick = false;
    pointer = { id: event.pointerId, x: event.clientX, y: event.clientY, offset: offset(), dragging: false };
    syncPlayback();
  });
  window.addEventListener('pointermove', event => {
    if (pointer?.id !== event.pointerId) return;
    const dx = pointer.x - event.clientX;
    if (!pointer.dragging) {
      if (Math.abs(dx) < 6) return;
      if (event.pointerType !== 'mouse' && Math.abs(event.clientY - pointer.y) > Math.abs(dx)) return;
      pointer.dragging = true;
      viewport.setPointerCapture(event.pointerId);
      viewport.setAttribute('data-dragging', '');
    }
    event.preventDefault();
    seek(pointer.offset + dx);
  }, { passive: false });

  function release() {
    if (!pointer) return;
    const { id, dragging } = pointer;
    pointer = undefined;
    if (viewport.hasPointerCapture(id)) viewport.releasePointerCapture(id);
    viewport.removeAttribute('data-dragging');
    if (dragging) {
      suppressClick = true;
      if (document.activeElement instanceof HTMLElement && viewport.contains(document.activeElement)) document.activeElement.blur();
      holdToRead();
    }
    syncPlayback();
  }
  function releasePointer(event: PointerEvent) { if (pointer?.id === event.pointerId) release(); }
  window.addEventListener('pointerup', releasePointer);
  window.addEventListener('pointercancel', releasePointer);
  viewport.addEventListener('lostpointercapture', event => {
    // Touch capture transfers from the tapped card to the viewport when a drag starts.
    if (event.target === viewport) releasePointer(event);
  });
  window.addEventListener('blur', release);
  viewport.addEventListener('click', event => {
    if (suppressClick && event.detail) { event.preventDefault(); event.stopPropagation(); }
    suppressClick = false;
  }, true);
  viewport.addEventListener('wheel', event => {
    if (event.ctrlKey || !period) return;
    const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : (event.shiftKey ? event.deltaY : 0);
    if (!delta) return;
    event.preventDefault();
    stopStep();
    holdToRead();
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewport.clientWidth : 1;
    seek(offset() + delta * unit);
  }, { passive: false });
  viewport.addEventListener('focusin', event => {
    syncPlayback();
    const i = cards.indexOf(event.target as HTMLAnchorElement);
    if (i < 0 || pointer || !period) return;
    stopStep();
    const card = cards[i].getBoundingClientRect();
    const bounds = viewport.getBoundingClientRect();
    if (card.left < bounds.left - 1 || card.right > bounds.right + 1) seek(i * stride);
  });
  viewport.addEventListener('focusout', () => queueMicrotask(syncPlayback));
  viewport.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey || !['ArrowLeft','ArrowRight'].includes(event.key)) return;
    const i = cards.indexOf(event.target as HTMLAnchorElement);
    if (i < 0) return;
    event.preventDefault();
    cards[(i + (event.key === 'ArrowRight' ? 1 : -1) + cards.length) % cards.length].focus({ preventScroll: true });
  });

  document.addEventListener('visibilitychange', syncPlayback);
  if ('IntersectionObserver' in window) new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    syncPlayback();
  }).observe(viewport);
  if (typeof ResizeObserver === 'function') new ResizeObserver(layout).observe(viewport);
  else window.addEventListener('resize', layout);
  updateButton();
  layout();
}

document.querySelectorAll<HTMLElement>('.case-showcase').forEach(enableShowcase);

import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const script = readFileSync(new URL('../www/assets/redesign/case-carousel.js', import.meta.url), 'utf8');

function carousel(reducedMotion) {
  let now = 0, nextFrame;
  const element = () => Object.assign(new EventTarget(), {
    setAttribute() {}, removeAttribute() {}, querySelectorAll() { return []; }
  });
  const document = Object.assign(element(), {
    readyState: 'loading',
    createDocumentFragment: () => ({appendChild() {}})
  });
  const window = Object.assign(element(), {
    performance: {now: () => now},
    matchMedia: () => Object.assign(element(), {matches: reducedMotion}),
    getComputedStyle: () => ({columnGap: '10px'}),
    requestAnimationFrame: fn => { nextFrame = fn; return 1; }
  });
  const module = {exports: {}};
  vm.runInNewContext(script, {document, window, module});
  const root = Object.assign(element(), {getAttribute: () => null});
  const viewport = Object.assign(element(), {clientWidth: 600, scrollLeft: 0});
  const track = Object.assign(element(), {insertBefore() {}, appendChild() {}});
  const shell = {viewport, track, prev: element(), next: element(), pause: element(), status: element()};
  let clones = 0;
  const cards = Array.from({length: 50}, () => ({
    getBoundingClientRect: () => ({width: 290}),
    cloneNode: () => { clones++; return element(); }
  }));
  const controller = module.exports.initMotion(root, shell, cards);
  controller.pause();
  return {controller, viewport, clones, advance(ms) { now += ms; nextFrame(now); }};
}

test('arrows travel smoothly across both seams using only viewport-sized buffers', () => {
  const {controller, viewport, clones, advance} = carousel(false);
  const {origin, period} = controller.state();
  assert.equal(clones, 8);
  for (const direction of [-1, -1, -1, 1, 1, 1]) {
    const initial = viewport.scrollLeft;
    if (direction < 0) controller.previous();
    else controller.next();
    assert.equal(viewport.scrollLeft, initial);
    advance(100);
    const distance = () => ((viewport.scrollLeft - initial) * direction % period + period) % period;
    assert.ok(distance() > 0 && distance() < 300);
    advance(220);
    assert.equal(distance(), 300);
  }
  assert.equal((viewport.scrollLeft - origin) % period, 0);
});

test('arrows respect reduced motion immediately', () => {
  const {controller, viewport} = carousel(true);
  const initial = viewport.scrollLeft;
  controller.previous();
  assert.equal(viewport.scrollLeft, initial - 300);
  controller.next();
  assert.equal(viewport.scrollLeft, initial);
});

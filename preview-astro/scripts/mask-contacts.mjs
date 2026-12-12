import { parse } from 'parse5';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const contact = /[\w.%+-]+@[\p{L}\d-]+(?:\.[\p{L}\d-]+)*\.[\p{L}]{2,}|(?:\+7|(?<![\p{L}\d])8)(?:[\s().–—‑-]*\d){10}(?!\d)/giu;
const skip = new Set(['head', 'script', 'style', 'svg', 'template', 'noscript', 'textarea', 'input', 'option', 'code', 'pre']);
const labels = { phone: 'Показать номер', email: 'Показать почту' };
const escape = value => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const attr = (node, name) => node.attrs?.find(a => a.name === name)?.value;
const textOf = node => node.value ?? (skip.has(node.tagName) ? '' : (node.childNodes ?? []).map(textOf).join(''));

function mask(kind, value) {
  let prefix = '', suffix = '', dots = '••••';
  if (kind === 'email') {
    const domain = value.match(/@([\p{L}\d-]+(?:\.[\p{L}\d-]+)*\.[\p{L}]{2,})$/iu);
    if (domain) {
      dots += '@';
      suffix = escape(domain[1]);
    }
  } else {
    const number = value.replace(/\D/g, '').match(/^[78](\d{3})\d{7}$/);
    if (number) {
      prefix = '+7 (' + number[1] + ') ';
      dots = '•••-••-••';
    }
  }
  // Only these fixed placeholders are softened. The real characters are in the hidden link.
  const masked = '<span class="contact-mask-dots">' + dots + '</span>';
  return '<span class="contact-mask">' + prefix + masked + suffix + '</span>';
}

// Change only contact markup. Keep the original link (including its CMS wording
// and exact destination) available for native dialing, mail, and keyboard use.
export function maskContacts(source) {
  const tree = parse(source, { sourceCodeLocationInfo: true });
  const edits = [];
  let sequence = 0;
  function maskLinkedText(node, start, end, kind, value) {
    const chunks = [];
    let count = 0;
    function collect(n) {
      if (n.nodeName === '#text') {
        const matches = [...n.value.matchAll(contact)];
        if (matches.length) {
          count += matches.length;
          const value = replaceValues(n.value, matches, match => mask(kind, match));
          chunks.push([n.sourceCodeLocation.startOffset, n.sourceCodeLocation.endOffset, value]);
        }
      } else if (!skip.has(n.tagName)) n.childNodes?.forEach(collect);
    }
    collect(node);
    // A number or address split by inline markup still needs a complete mask.
    return count && count === [...textOf(node).matchAll(contact)].length ? splice(source, chunks, start, end) : mask(kind, value);
  }
  function pair(kind, href, attrs, visible, original) {
    const anchor = 'contact-reveal-' + ++sequence;
    const style = attrs.filter(a => a.name === 'class' || a.name === 'style' || a.name.startsWith('data-astro-'))
      .map(a => ' ' + a.name + '="' + escape(a.value) + '"').join('');
    const bookmark = attrs.find(a => a.name === 'id');
    const id = bookmark ? ' id="' + escape(bookmark.value) + '"' : '';
    const other = attrs.filter(a => !['href', 'id', 'hidden'].includes(a.name))
      .map(a => ' ' + a.name + '="' + escape(a.value) + '"').join('');
    return '<a' + style + id + ' href="#' + anchor + '" data-contact-trigger="' + kind + '" aria-controls="' + anchor + '" aria-label="' + labels[kind] + '" title="' + labels[kind] + '">' + visible + '</a>'
      + '<a' + other + ' id="' + anchor + '" href="' + escape(href) + '" data-contact-link="' + kind + '" hidden>' + original + '</a>';
  }
  function visit(node) {
    if (skip.has(node.tagName) || attr(node, 'contenteditable') === 'true'
      || ['data-contact-trigger', 'data-contact-link', 'data-contact-direct'].some(name => attr(node, name) !== undefined)) return;
    const href = attr(node, 'href');
    const loc = node.sourceCodeLocation;
    if (node.tagName === 'a' && href && loc?.endTag) {
      const direct = /^(tel|mailto):/i.test(href);
      const label = textOf(node);
      const literal = label.match(contact)?.[0];
      if (literal || (direct && (label.includes('@') || /\d(?:\D*\d){6}/.test(label)))) {
        const kind = direct ? (/^tel:/i.test(href) ? 'phone' : 'email') : (literal.includes('@') ? 'email' : 'phone');
        const original = source.slice(loc.startTag.endOffset, loc.endTag.startOffset);
        const destination = href.replace(/^(?:tel|mailto):/i, '').split(/[?#;]/, 1)[0];
        const visible = maskLinkedText(node, loc.startTag.endOffset, loc.endTag.startOffset, kind, literal ?? destination);
        edits.push([loc.startOffset, loc.endOffset, pair(kind, href, node.attrs, visible, original)]);
      } else if (direct) {
        // Keep the dial/mail URI out of the status bar until activation.
        const at = loc.attrs.href;
        const changes = [[at.startOffset, at.endOffset, 'href="#contact" data-contact-direct="' + escape(href) + '"']];
        for (const name of ['title', 'aria-label']) {
          const value = attr(node, name);
          if (value?.match(contact)) {
            const pos = loc.attrs[name];
            const label = /^tel:/i.test(href) ? 'Позвонить' : 'Написать';
            changes.push([pos.startOffset, pos.endOffset, name + '="' + label + '"']);
          }
        }
        edits.push(...changes.sort((a, b) => a[0] - b[0]));
      }
      return;
    }
    if (node.nodeName === '#text' && loc) {
      const text = node.value;
      if (!/[+@8]/.test(text)) return;
      // Ordinary prose in CMS editions can contain a contact with no link.
      const matches = [...text.matchAll(contact)];
      if (!matches.length) return;
      const result = replaceValues(text, matches, value => {
        const kind = value.includes('@') ? 'email' : 'phone';
        const dest = kind === 'email' ? 'mailto:' + value : 'tel:' + value.replace(/^8/, '+7').replace(/[^\d+]/g, '');
        return pair(kind, dest, [], mask(kind, value), escape(value));
      });
      edits.push([loc.startOffset, loc.endOffset, result]);
      return;
    }
    node.childNodes?.forEach(visit);
  }
  visit(tree);
  return splice(source, edits, 0, source.length);
}

function replaceValues(text, matches, replacement) {
  let result = '', start = 0;
  for (const match of matches) {
    result += escape(text.slice(start, match.index)) + replacement(match[0]);
    start = match.index + match[0].length;
  }
  return result + escape(text.slice(start));
}

function splice(source, edits, start, end) {
  let result = '';
  for (const [from, to, replacement] of edits) {
    result += source.slice(start, from) + replacement;
    start = to;
  }
  return result + source.slice(start, end);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = new URL('../dist/', import.meta.url);
  for (const name of await readdir(root, { recursive: true })) {
    if (!name.endsWith('.html')) continue;
    const file = new URL(name, root);
    await writeFile(file, maskContacts(await readFile(file, 'utf8')));
  }
}

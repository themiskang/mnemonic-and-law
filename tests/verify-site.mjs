/**
 * [INPUT]: 站点入口、界面源码、法规分卷与 AGENTS.md 文件清单。
 * [OUTPUT]: 在 Node 中执行站点源码，逐组判定数据、交互、样式与文档契约。
 * [POS]: 静态站点的离线回归入口。DOM 桩提供测试所需的浏览器接口。
 * [PROTOCOL]: Update this header on change, then check AGENTS.md
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import vm from 'node:vm';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const html = read('index.html');
const studyFile = 'ui/study.js';
const lawsFile = 'laws/laws-app.js';
const navigationFile = 'ui/navigation.js';
const indexHash = 'ba72d446b0faa6e9dae8da597a243598f43ee67ade112bd9135486bcb6cb9732';
const subjectCounts = [154, 95, 109, 59, 176, 96, 88, 70];
const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };
const decode = text => text.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (entity, name) => {
  if (name[0] !== '#') return entities[name] ?? entity;
  return String.fromCodePoint(name[1].toLowerCase() === 'x' ? parseInt(name.slice(2), 16) : Number(name.slice(1)));
});
const escapeHtml = text => text.replace(/[&<>"']/g, char =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const voidTags = new Set('AREA BASE BR COL EMBED HR IMG INPUT LINK META PARAM SOURCE TRACK WBR'.split(' '));

/* 只实现站点用到的标签、选择器与事件。没有布局和浏览器默认动作。 */
class Events {
  listeners = new Map();
  addEventListener(type, listener) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(listener);
  }
  emit(type, fields = {}, bubble = true) {
    const event = {
      type, target: this, button: 0, defaultPrevented: false,
      preventDefault() { this.defaultPrevented = true; },
      stopPropagation() { this.stopped = true; },
      ...fields
    };
    const pending = [];
    for (let node = this; node; node = bubble && !event.stopped ? node.parentElement : null) {
      event.currentTarget = node;
      const handlers = [node['on' + type], ...(node.listeners.get(type) || [])].filter(Boolean);
      for (const handler of handlers) pending.push(handler.call(node, event));
    }
    return Promise.all(pending).then(() => event);
  }
}

function matchesSimple(element, selector) {
  if (element.tagName === '#TEXT') return false;
  if (selector === ':focus') return element.ownerDocument.activeElement === element;
  const negative = selector.match(/:not\(([^()]*)\)/);
  if (negative) {
    if (negative[1].split(',').some(part => matchesSimple(element, part.trim()))) return false;
    selector = selector.replace(negative[0], '');
  }
  const tokens = /\[([\w-]+)(?:=["']?([^"'\]]+)["']?)?\]|([.#]?)([\w-]+)/g;
  const parts = [...selector.matchAll(tokens)];
  assert.equal(parts.map(([token]) => token).join(''), selector, 'DOM 桩遇到未知选择器');
  return parts.every(([, attribute, value, prefix, name]) => {
    if (attribute) return element.hasAttribute(attribute) && (value === undefined || element.getAttribute(attribute) === value);
    if (prefix === '#') return element.id === name;
    if (prefix === '.') return element.classList.contains(name);
    return element.tagName === name.toUpperCase();
  });
}

const selectorCache = new Map();
function compileSelector(selector) {
  if (!selectorCache.has(selector)) {
    const branches = selector.match(/(?:\[[^\]]*\]|\([^()]*\)|[^,])+/g).map(branch => branch.trim().split(/\s+/));
    selectorCache.set(selector, element => branches.some(parts => {
      if (!matchesSimple(element, parts.at(-1))) return false;
      let ancestor = element.parentElement;
      for (const part of parts.slice(0, -1).reverse()) {
        while (ancestor && !matchesSimple(ancestor, part)) ancestor = ancestor.parentElement;
        if (!ancestor) return false;
        ancestor = ancestor.parentElement;
      }
      return true;
    }));
  }
  return selectorCache.get(selector);
}

class Element extends Events {
  #children = [];
  #markup;
  #attributes;
  dataset = Object.create(null);
  style = { setProperty(name, value) { this[name] = value; } };
  parentElement = null;
  get parentNode() { return this.parentElement; }
  value = '';
  constructor(tag, document, attrs = [], text = '') {
    super();
    this.tagName = tag.toUpperCase();
    this.ownerDocument = document;
    this.#attributes = new Map();
    this.nodeValue = text;
    for (const [name, value] of attrs) this.setAttribute(name, value);
  }
  get id() { return this.getAttribute('id') || ''; }
  set id(value) { this.setAttribute('id', value); }
  get hash() { return this.getAttribute('href') || ''; }
  get className() { return this.getAttribute('class') || ''; }
  set className(value) { this.setAttribute('class', value); }
  get hidden() { return this.hasAttribute('hidden'); }
  set hidden(value) { this.toggleAttribute('hidden', value); }
  get open() { return this.hasAttribute('open'); }
  set open(value) { this.toggleAttribute('open', value); }
  get classList() {
    const names = new Set(this.className.split(/\s+/).filter(Boolean));
    return {
      contains: name => names.has(name),
      add: name => { names.add(name); this.className = [...names].join(' '); },
      remove: name => { names.delete(name); this.className = [...names].join(' '); },
      toggle: (name, enabled = !names.has(name)) => {
        if (enabled) names.add(name);
        else names.delete(name);
        this.className = [...names].join(' ');
        return enabled;
      }
    };
  }
  getAttribute(name) { return this.#attributes.get(name) ?? null; }
  hasAttribute(name) { return this.#attributes.has(name); }
  setAttribute(name, value) {
    this.#attributes.set(name, String(value));
    if (name.startsWith('data-')) {
      const key = name.slice(5).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
      this.dataset[key] = String(value);
    }
  }
  removeAttribute(name) { this.#attributes.delete(name); }
  toggleAttribute(name, on = !this.hasAttribute(name)) {
    if (on) this.setAttribute(name, '');
    else this.removeAttribute(name);
    return !!on;
  }
  get children() {
    const markup = this.#markup;
    this.#markup = undefined;
    if (markup) parseHtml(this, markup);
    return this.#children;
  }
  get firstElementChild() { return this.children.find(node => node.tagName !== '#TEXT') || null; }
  get innerHTML() { return this.sourceMarkup; }
  set innerHTML(markup) {
    this.replaceChildren();
    this.sourceMarkup = this.#markup = markup;
    this.htmlWrites = (this.htmlWrites || 0) + 1;
  }
  get textContent() {
    if (this.tagName === '#TEXT') return this.nodeValue;
    return this.children.map(node => node.textContent).join('');
  }
  set textContent(text) { this.replaceChildren(String(text)); }
  appendChild(node) {
    this.append(node);
    if (this.tagName === 'HEAD' && node.tagName === 'SCRIPT') this.ownerDocument.loadScript(node);
    return node;
  }
  append(...nodes) {
    for (const value of nodes) {
      const node = typeof value === 'string' ? this.ownerDocument.createTextNode(value) : value;
      const children = this.children;
      node.parentElement = this;
      children.push(node);
    }
  }
  replaceChildren(...nodes) {
    this.sourceMarkup = this.#markup = undefined;
    for (const child of this.#children) child.parentElement = null;
    this.#children = [];
    this.append(...nodes);
  }
  replaceWith(value) {
    const siblings = this.parentElement.children;
    const node = typeof value === 'string' ? this.ownerDocument.createTextNode(value) : value;
    const replacements = node.tagName === '#FRAGMENT' ? node.children : [node];
    for (const replacement of replacements) replacement.parentElement = this.parentElement;
    siblings.splice(siblings.indexOf(this), 1, ...replacements);
    this.parentElement = null;
  }
  remove() { if (this.parentElement) this.replaceWith(this.ownerDocument.createDocumentFragment()); }
  descendants() {
    const walk = function* (node) {
      for (const child of node.children) {
        yield child;
        if (child.tagName !== 'TEMPLATE') yield* walk(child);
      }
    };
    return walk(this);
  }
  matches(selector) { return compileSelector(selector)(this); }
  querySelectorAll(selector) { return [...this.descendants()].filter(compileSelector(selector)); }
  querySelector(selector) {
    const matches = compileSelector(selector);
    for (const node of this.descendants()) if (matches(node)) return node;
    return null;
  }
  closest(selector) {
    const matches = compileSelector(selector);
    for (let node = this; node; node = node.parentElement) if (matches(node)) return node;
    return null;
  }
  contains(other) {
    for (let node = other; node; node = node.parentElement) if (node === this) return true;
    return false;
  }
  get content() {
    if (this.tagName === 'META') return this.getAttribute('content');
    const fragment = this.ownerDocument.createDocumentFragment();
    fragment.append(...this.children.map(child => child.cloneNode(true)));
    return fragment;
  }
  set content(value) { this.setAttribute('content', value); }
  cloneNode(deep) {
    const clone = new Element(this.tagName, this.ownerDocument, this.#attributes, this.nodeValue);
    if (deep) clone.append(...this.children.map(child => child.cloneNode(true)));
    return clone;
  }
  focus() { this.ownerDocument.activeElement = this; }
  blur() { this.ownerDocument.activeElement = this.ownerDocument.body; }
  click() { if (!this.disabled) return this.emit('click'); }
  showModal() { this.open = true; }
  close() { this.open = false; return this.emit('close', {}, false); }
  scrollIntoView() { this.ownerDocument.scrolls.push(this.id); }
}

function parseHtml(root, source) {
  const stack = [root];
  // 脚本正文是原始文本。标签属性中的尖括号允许出现在引号内。
  const tags = /<!--[\s\S]*?-->|<!doctype[^>]*>|<script\b[^>]*>[\s\S]*?<\/script\s*>|<\/?[\w-]+(?:[^"'<>]|"[^"]*"|'[^']*')*>|[^<]+|</gi;
  for (const [token] of source.matchAll(tags)) {
    const parent = stack.at(-1);
    if (token.startsWith('<!')) continue;
    if (token.startsWith('</')) {
      const name = token.slice(2, -1).trim().toUpperCase();
      assert.equal(stack.pop().tagName, name, 'HTML 闭合标签 ' + name);
      continue;
    }
    const opening = token.match(/^<([\w-]+)((?:[^"'<>]|"[^"]*"|'[^']*')*)>/);
    if (!opening) {
      parent.append(decode(token));
      continue;
    }
    const [, name, attributes] = opening;
    const attrPattern = /([\w:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
    const attrs = [...attributes.matchAll(attrPattern)].map(([, key, double, single, plain]) =>
      [key, decode(double ?? single ?? plain ?? '')]);
    const element = new Element(name, root.ownerDocument, attrs);
    element.checked = element.hasAttribute('checked');
    parent.append(element);
    if (name === 'script') {
      const code = token.slice(opening[0].length, token.lastIndexOf('</script'));
      if (code) element.append(code);
    } else if (!voidTags.has(element.tagName)) stack.push(element);
  }
  assert.equal(stack.length, 1, 'HTML 标签未闭合');
}

const tick = () => new Promise(resolve => setImmediate(resolve));
const script = (file, source = read(file)) => new vm.Script(source, { filename: file });
function openSite(hash = '', initialStorage = {}) {
  const document = new Element('#document', null);
  document.ownerDocument = document;
  document.createElement = name => new Element(name, document);
  document.createTextNode = text => new Element('#text', document, [], text);
  document.createDocumentFragment = () => document.createElement('#fragment');
  document.createTreeWalker = root => {
    const texts = [...root.descendants()].filter(node => node.tagName === '#TEXT');
    return { nextNode() { return (this.currentNode = texts.shift()); } };
  };
  parseHtml(document, html);
  document.documentElement = document.querySelector('html');
  document.body = document.querySelector('body');
  document.head = document.querySelector('head');
  document.activeElement = document.body;
  document.readyState = 'complete';
  const ids = new Map(document.querySelectorAll('[id]').map(node => [node.id, node]));
  document.getElementById = id => {
    if (ids.has(id)) return ids.get(id);
    for (const node of ids.get('laws-right').descendants()) if (node.id === id) return node;
    return null;
  };
  const byId = id => document.getElementById(id);
  const scripts = [], errors = [], scrolls = document.scrolls = [];
  const storage = new Map(Object.entries(initialStorage));
  const timers = new Map();
  let nextTimer = 0;
  let now = 0;
  let currentHash = hash;
  const localStorage = { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, String(value)) };
  const matchMedia = () => Object.assign(new Events(), { matches: false });
  const window = Object.assign(new Events(), { matchMedia, scrollTo: () => scrolls.push('window:top') });
  const location = {
    get hash() { return currentHash; },
    set hash(value) {
      if (currentHash === value) return;
      currentHash = value;
      queueMicrotask(() => window.emit('hashchange'));
    }
  };
  const context = vm.createContext({
    window, document, location, localStorage, Element, matchMedia,
    MutationObserver: class { observe() {} },
    NodeFilter: { SHOW_TEXT: 4 },
    console: { ...console, error: (...args) => errors.push(args.map(String).join(' ')) },
    setTimeout(fn, delay) { timers.set(++nextTimer, { fn, time: now + delay }); return nextTimer; },
    clearTimeout(id) { timers.delete(id); }
  });
  const run = (file, source) => script(file, source).runInContext(context);
  document.loadScript = node => {
    scripts.push(node.src);
    queueMicrotask(() => {
      run(node.src);
    node.onload({ type: 'load' });
    });
  };
  async function advance(ms) {
    const end = now + ms;
    while (true) {
      const next = [...timers].sort((a, b) => a[1].time - b[1].time)[0];
      if (!next || next[1].time > end) break;
      timers.delete(next[0]);
      now = next[1].time;
      next[1].fn();
      await tick();
    }
    now = end;
  }
  return { window, document, byId, location, scripts, errors, scrolls, run, advance,
    async route(value) { location.hash = value; await tick(); } };
}

/* IIFE 私有状态仅在 VM 副本中公开。脚本的初始化与事件入口照常执行。 */
function inspect(site, file, exports) {
  const source = read(file);
  assert.match(source, /\}\)\(\);\s*$/);
  site.run(file, source.replace(/\}\)\(\);\s*$/, 'window.test = { ' + exports + ' };})();'));
  return site.window.test;
}

function verifyMarkup(site) {
  const { document, byId } = site;
  const lines = html.split(/(?<=\n)/);
  assert.equal(createHash('sha256').update(lines[45]).digest('hex'), indexHash);
  const cards = document.querySelectorAll('.kou');
  assert.equal(cards.length, 847);
  assert.deepEqual(subjectCounts.map((_, i) => cards.filter(card => card.dataset.sid === String(i + 1)).length), subjectCounts);
  const ids = document.querySelectorAll('[id]').map(node => node.id);
  assert.equal(new Set(ids).size, ids.length, '站点 ID 重复');
  assert(cards.every(card => card.id));
  const targets = byId('chapters').querySelectorAll('.toc-groups a').map(link => link.hash.slice(1));
  assert.deepEqual([targets.length, new Set(targets).size], [100, 100]);
  assert(targets.every(id => byId(id)?.closest('.reading-list')));
  const chrome = document.createDocumentFragment();
  parseHtml(chrome, lines.slice(0, 45).concat(lines.slice(46, 165)).join(''));
  for (const button of chrome.querySelectorAll('button')) {
    assert.equal(button.getAttribute('type'), 'button', button.id || button.textContent);
    if (!/[\p{L}\p{N}]/u.test(button.textContent)) {
      assert(button.getAttribute('aria-label')?.trim(), '符号按钮缺少名称 ' + button.id);
    }
  }
  const head = document.head;
  const meta = head.querySelector('meta[name="color-scheme"]');
  const earlyScript = head.querySelector('script');
  const firstLink = head.querySelector('link');
  assert(meta && earlyScript && firstLink);
  assert(head.children.indexOf(meta) < head.children.indexOf(firstLink));
  assert(head.children.indexOf(earlyScript) < head.children.indexOf(firstLink));
  assert.equal(meta.getAttribute('content'), 'light dark');
  site.run('index.html 防 FOUC', earlyScript.textContent);
  assert.deepEqual([document.documentElement.dataset.theme, meta.content], ['dark', 'dark']);
  const backtop = byId('backtop');
  assert(backtop && !byId('view-koujue').contains(backtop));
  const dialogs = chrome.querySelectorAll('dialog');
  assert.deepEqual(dialogs.map(dialog => dialog.id).sort(), ['export-mask', 'help-mask', 'note-mask', 'quiz-mask', 'stats-mask']);
  for (const dialog of dialogs) {
    assert.equal(dialog.getAttribute('closedby'), 'any', dialog.id);
    assert(dialog.getAttribute('aria-label')?.trim(), dialog.id);
    for (const name of ['role', 'aria-modal', 'hidden']) assert(!dialog.hasAttribute(name), dialog.id + ' ' + name);
  }
}

const exactIds = law => new Set([
  ...(law.articles || []).map(article => article.id),
  ...(law.sections || []).map(section => section.id),
  ...(law.blocks || []).map((block, index) => block.id || 'p' + (index + 1))
]);
function legacyToc(law, target = '') {
  if (target.startsWith('#^')) return target.slice(2);
  if (!target.startsWith('#')) return undefined;
  const key = target.split('#').at(-1).replace(/\s+/g, '');
  return law.anchors?.[key] || key;
}
function articleNumber(text) {
  if (/^\d+$/.test(text)) return Number(text);
  const digits = '零一二三四五六七八九';
  let total = 0;
  let digit = 0;
  for (const char of text) {
    const place = { 十: 10, 百: 100, 千: 1000, 万: 10000 }[char];
    if (place) {
      total += (digit || 1) * place;
      digit = 0;
    } else digit = digits.indexOf(char);
  }
  return total + digit;
}

const openLaws = () => {
  const site = openSite('#/laws');
  site.run('laws/laws-manifest.js');
  const api = inspect(site, lawsFile, 'state, loadDir, register, renderText, highlight, resolveTarget, tocAnchor, renderLaw');
  return { ...site, ...api };
};
async function verifyLawRoutes(site, manifest) {
  const first = manifest[0].fid;
  const routes = [
    ['#/laws/民法典', '民法典'], ['#/laws/~1', first], ['#/laws/1', first], ['#/LAWS/~1', first],
    ['#/laws/%E6%B0%91%E6%B3%95%E5%85%B8', '民法典'], ['#/laws/100%', '']
  ];
  for (const [hash, expected] of routes) {
    await site.route(hash);
    assert.equal(site.state.curFid, expected, hash);
    assert(site.document.body.classList.contains('laws-mode'), hash);
  }
  assert.match(site.byId('laws-right').textContent, /未找到法规/);
  await site.route('#/foo/laws');
  assert(!site.document.body.classList.contains('laws-mode'));
}

function verifyRecoveredLinks(site, manifest) {
  const { state, byId } = site;
  const byPath = new Map(manifest.map(item => [item.path, item.fid]));
  const recovered = { local: 0, cross: 0, toc: 0, noToc: 0, empty: 0 };
  const mid = byId('laws-mid');
  const right = byId('laws-right');
  for (const { fid, dir } of manifest) {
    const law = state.lawData[fid];
    const ids = exactIds(law);
    const texts = [
      ...(law.articles || []).flatMap(article => article.paras),
      ...(law.blocks || []).filter(block => block.kind !== 'heading').map(block => block.text)
    ];
    for (const text of texts) for (const [, target] of text.matchAll(/\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g)) {
      const link = target.match(/^(.*?)#\^([\w-]+)$/);
      if (!link) continue;
      const [, path, anchor] = link;
      const destination = path ? byPath.get(path.replace(/^法律法规\//, '')) : fid;
      const articles = state.lawData[destination]?.articles || [];
      if (articles.some(article => article.id === anchor)) continue;
      const suffix = anchor.match(/(\d+)(?:-(\d+))?$/);
      if (!suffix) continue;
      const expected = articles.find(article => {
        const number = article.num.match(/^第(.+)条(?:之(.+))?$/);
        return number && articleNumber(number[1]) === +suffix[1] &&
          articleNumber(number[2] || '0') === +(suffix[2] || 0);
      });
      if (!expected) continue;
      const resolved = site.resolveTarget(target, fid);
      assert.equal(resolved?.fid, destination, target);
      assert.equal(resolved?.anchor, expected.id, target);
      assert(site.renderText('[[' + target + ']]', fid).includes('data-anchor="' + escapeHtml(expected.id) + '"'), target);
      recovered[path ? 'cross' : 'local']++;
    }
    site.renderLaw(fid);
    if (!law.toc?.length && !law.sections?.length) {
      assert(mid.hidden, fid);
      recovered.noToc++;
    }
    if (!law.articles?.length && !law.blocks?.length) {
      assert.equal(dir, '行政法', fid);
      assert(mid.hidden, fid);
      assert.match(right.textContent, /该法规当前仅收录目录与元信息，正文条文暂未导入。/);
      recovered.empty++;
      continue;
    }
    const renderedToc = mid.innerHTML;
    const renderedBody = right.innerHTML;
    const anchors = [...renderedToc.matchAll(/data-anchor="([^"]+)"/g)].map(([, id]) => decode(id));
    for (const id of anchors) {
      assert(ids.has(id), fid + '/' + id);
      assert(renderedBody.includes('id="' + escapeHtml('l-' + fid + '-' + id) + '"'), fid + '/' + id);
    }
    function checkToc(node) {
      const old = legacyToc(law, node.target);
      const hit = site.tocAnchor(node.target, fid, node.label);
      if (ids.has(old)) assert.equal(hit, old, fid + '/' + node.label);
      if (hit && !ids.has(old)) {
        assert(renderedToc.includes('data-anchor="' + escapeHtml(hit) + '">' + escapeHtml(node.label) + '</a>'), fid + '/' + node.label);
        recovered.toc++;
      }
      (node.children || []).forEach(checkToc);
    }
    (law.toc || []).forEach(checkToc);
  }
  assert.deepEqual(recovered, { local: 162, cross: 110, toc: 397, noToc: 127, empty: 12 });
  return recovered;
}

async function verifyLaws() {
  const site = openLaws();
  const { state, byId, scripts } = site;
  const { order, groups } = state.manifest;
  const manifest = order.flatMap(dir => groups[dir].map(law => ({ ...law, dir })));
  assert.equal(new Set(order).size, 15);
  assert.equal(manifest.length, 370);
  assert.equal(byId('laws-left').querySelectorAll('.laws-li.lazy').length, 370);
  for (const dir of order) {
    assert(!state.allLoaded);
    await site.loadDir(dir);
    const volumePaths = new Set(site.window['LAWS_' + dir].laws.map(law => law.path));
    for (const { fid, path } of groups[dir]) {
      assert(volumePaths.has(path), dir + '/' + fid);
      assert.equal(state.lawData[fid]?.path, path, fid);
      assert.equal(state.manifestDirOf[fid], dir, fid);
    }
  }
  assert.deepEqual(scripts, Array.from(order, dir => 'laws/laws-' + dir + '.js'));
  assert.equal(state.allLoaded, true);
  assert.equal(Object.keys(state.lawData).length, 370);
  assert.equal(byId('laws-left').querySelectorAll('.laws-li.lazy').length, 0);
  const entryKey = row => JSON.stringify([row.fid, row.id]);
  const keys = new Set(state.entries.map(entryKey));
  site.run('laws/laws-all.js');
  assert.deepEqual(Object.keys(site.window.LAWS_ALL.dirs).sort(), [...order].sort());
  for (const [dir, data] of Object.entries(site.window.LAWS_ALL.dirs)) site.register(dir, data);
  assert.equal(state.entries.length, keys.size);
  assert.equal(new Set(state.entries.map(entryKey)).size, keys.size);
  assert.equal(state.entries.filter(row => row.text.includes('[[')).length, 0);
  assert.equal(site.renderText('TSH>50μU/L <img onerror=alert(1)>', '刑法'), 'TSH&gt;50μU/L &lt;img onerror=alert(1)&gt;');
  assert.equal(site.highlight('A&B >50', 'amp'), 'A&amp;B &gt;50');
  assert.equal(site.highlight('A&B >50', '>50'), 'A&amp;B <mark>&gt;50</mark>');
  const recovered = verifyRecoveredLinks(site, manifest);
  await verifyLawRoutes(site, manifest);
  const right = byId('laws-right');
  const beforeRender = right.htmlWrites;
  await site.route('#/laws/民法典');
  const firstTwo = state.lawData['民法典'].articles.slice(0, 2);
  for (const article of firstTwo) {
    const anchorId = 'l-民法典-' + article.id;
    const node = byId(anchorId);
    await site.route('#/laws/民法典/' + encodeURIComponent(article.id));
    assert.equal(byId(anchorId), node);
    assert(node.classList.contains('flash'));
    assert.equal(site.scrolls.at(-1), anchorId);
  }
  assert.equal(right.htmlWrites - beforeRender, 1, '同法规的 renderLaw 只写入一次正文');
  const cold = openLaws();
  const input = cold.byId('laws-q');
  const query = '正当防卫 不法侵害';
  input.value = query;
  await input.emit('compositionstart');
  await input.emit('input', { isComposing: true });
  await cold.advance(250);
  assert.deepEqual(cold.scripts, []);
  assert.equal(cold.state.q, '');
  await input.emit('compositionend');
  await cold.advance(250);
  assert.deepEqual(cold.scripts, ['laws/laws-all.js']);
  assert.equal(cold.state.allLoaded, true);
  assert.deepEqual(new Set(cold.state.entries.map(entryKey)), keys);
  assert.equal(cold.state.entries.length, keys.size);
  const matches = state.entries.filter(row => query.split(' ').every(term => row.text.includes(term)));
  assert(state.entries.some(row => row.text.includes('正当防卫') && !row.text.includes('不法侵害')));
  const results = cold.byId('laws-right');
  assert.equal(results.querySelector('.laws-res-head').textContent, '匹配 ' + matches.length + ' 条');
  const links = results.querySelectorAll('.laws-res');
  assert(links.length > 0);
  assert.equal(links.length, matches.length);
  for (const [i, row] of matches.entries()) {
    const ordinal = manifest.findIndex(item => item.fid === row.fid) + 1;
    assert.equal(links[i].hash, '#/laws/~' + ordinal + '/' + encodeURIComponent(row.id));
  }
  assert.deepEqual([...site.errors, ...cold.errors], [], '法规库 console.error');
  return { manifest: manifest.length, volumes: order.length, entries: keys.size, ...recovered, andMatches: matches.length };
}

async function verifyStudy(site) {
  const { byId, document, scrolls } = site;
  const { cards, quiz, records, font } = inspect(site, studyFile,
    'cards, quiz: () => quizCur, records: () => ({ done, notes }), font: () => fontSize');
  site.run(navigationFile);
  site.run('确定抽背顺序', 'Math.random = () => 0;');
  const sourced = cards.filter(card => card.srcEl);
  assert.equal(sourced.length, 554);
  for (const card of sourced) {
    const clone = card.jueEl.cloneNode(true);
    clone.querySelector('.src').remove();
    assert.equal(card.jueText, clone.textContent.trim(), card.uid);
  }
  assert.equal(font(), 14);
  assert.equal(document.documentElement.style['--fz'], '14px');
  const search = byId('search');
  for (const symbol of ['✓', '☆', '📝']) {
    search.value = symbol;
    await search.emit('input');
    await site.advance(120);
    assert.equal(document.querySelectorAll('.kou:not(.hide)').length, 0, symbol);
  }
  await byId('btn-clear').click();
  const subject = document.querySelector('.subject-tile[data-sid="1"]');
  const chip = id => byId('quiz-range').querySelector('[data-q="' + id + '"]');
  await subject.click();
  await byId('btn-quiz').click();
  assert(byId('quiz-mask').open);
  assert.equal(chip('1').getAttribute('aria-pressed'), 'true');
  const card = quiz();
  assert.equal(card.sid, '1');
  assert.equal(byId('quiz-jue').textContent, card.jueText);
  assert.equal(byId('quiz-src').textContent, '出处：' + card.srcText);
  document.activeElement.blur();
  for (const [key, code] of [[' ', 'Space'], ['Enter', 'Enter'], ['ArrowRight', 'ArrowRight']]) {
    assert.equal(document.activeElement, document.body);
    const previous = quiz();
    assert((await document.body.emit('keydown', { key, code })).defaultPrevented);
    if (code === 'Space') {
      assert(!byId('quiz-yi').hidden);
      assert.equal(quiz(), previous);
    } else {
      assert.notEqual(quiz(), previous);
      assert(byId('quiz-yi').hidden);
    }
  }
  await chip('2').click();
  assert.equal(quiz().sid, '2');
  assert(quiz().el.classList.contains('hide'));
  assert.equal(subject.getAttribute('aria-pressed'), 'true');
  await byId('quiz-close').click();
  await card.noteBtnEl.click();
  assert(byId('note-mask').open);
  const note = '第一行\n第二行 <文字>';
  byId('note-input').value = note;
  await byId('note-save').click();
  assert.equal(records().notes[card.uid], note);
  assert.equal(card.noteSlotEl.textContent, note);
  await card.noteBtnEl.click();
  assert.equal(byId('note-input').value, note);
  await byId('note-clear').click();
  assert(!byId('note-mask').open);
  assert.equal(card.noteSlotEl.textContent, '');
  await byId('btn-export').click();
  const input = byId('export-file');
  const status = byId('export-mask').querySelector('[role="status"]');
  async function upload(data) {
    input.files = [{ text: async () => data }];
    await input.emit('change');
  }
  for (const malformed of ['{', 'null', '{"done":[]}', '{"notes":1}']) {
    await upload(malformed);
    assert.match(status.textContent, /导入失败/);
  }
  const all = Object.fromEntries(cards.map(entry => [entry.uid, true]));
  await upload('{"__proto__":{"card06Polluted":true},"done":{"__proto__":true,"constructor":true,"unknown":true,' +
    JSON.stringify(all).slice(1) + ',"notes":{"constructor":{"prototype":{"card06Polluted":true}}}}');
  assert.match(status.textContent, /导入成功/);
  assert.equal(site.run('检查 VM 原型', 'Object.prototype.card06Polluted'), undefined);
  assert.deepEqual(Object.keys(records().done).sort(), Object.keys(all).sort());
  assert.deepEqual(Object.keys(records().notes), []);
  assert.equal(byId('stat-done').textContent, '847');
  assert.equal(byId('progress-bar').style.width, '100.0%');
  scrolls.length = 0;
  await site.route('#/LAWS/民法典/第一条');
  assert(byId('view-koujue').hidden);
  assert.equal(scrolls.includes('window:top'), false);
  await Promise.all([byId('open-stats').click(), byId('mobile-backup').click()]);
  assert.equal(site.location.hash, '#/koujue');
  assert(byId('export-mask').open);
  assert(!byId('stats-mask').open);
  assert.deepEqual(site.errors, [], '口诀页 console.error');
  return { sourceBadges: sourced.length, symbolHits: [0, 0, 0], font: font(), mastered: 847, percent: 100 };
}

/* 引号和注释内的大括号不参与配对。 */
function cssRules(file) {
  const source = read(file).replace(/\/\*[\s\S]*?\*\//g, '');
  const blocks = [], rules = [];
  let start = 0;
  for (const token of source.matchAll(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[{}]/g)) {
    if (token[0] === '{') {
      blocks.push({ selector: source.slice(start, token.index).trim(), parents: [...blocks] });
      start = token.index + 1;
    } else if (token[0] === '}') {
      const rule = blocks.pop();
      assert(rule?.selector, file + ' CSS 括号不匹配');
      const body = source.slice(start, token.index).trim();
      assert(body || rules.at(-1)?.parents.includes(rule), file + ' 空规则 ' + rule.selector);
      if (body) {
        rule.body = body;
        rule.values = Object.fromEntries([...body.matchAll(/([\w-]+)\s*:\s*([^;]+)\s*(?:;|$)/g)]
          .map(([, key, value]) => [key, value.trim()]));
        assert(Object.keys(rule.values).length, file + ' 无声明 ' + rule.selector);
        rules.push(rule);
      }
      start = token.index + 1;
    }
  }
  assert(!blocks.length && !source.slice(start).trim() && rules.length, file + ' CSS 结构');
  assert.doesNotMatch(source, /#2f6fed\b/i, file);
  return rules;
}
function rgb(hex) {
  assert.match(hex, /^#(?:[\da-f]{3}|[\da-f]{6})$/i);
  const value = hex.slice(1);
  return (value.length === 3 ? [...value].map(char => char.repeat(2)) : value.match(/../g)).map(channel => parseInt(channel, 16) / 255);
}
function aa(label, foreground, background) {
  const luminance = color => (Array.isArray(color) ? color : rgb(color))
    .map(channel => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4)
    .reduce((sum, channel, i) => sum + channel * [0.2126, 0.7152, 0.0722][i], 0);
  const [dark, light] = [luminance(foreground), luminance(background)].sort((a, b) => a - b);
  assert((light + 0.05) / (dark + 0.05) >= 4.5, label + ' 对比度低于 4.5:1');
}
function verifyCss(document) {
  const [reader, studio, icons] = ['reader', 'studio', 'icons'].map(name => cssRules('ui/' + name + '.css'));
  const dark = 'html[data-theme="dark"]';
  const declarations = (rules, selector) => Object.assign({}, ...rules
    .filter(rule => rule.selector.split(',').map(value => value.trim()).includes(selector)).map(rule => rule.values));
  const print = studio.filter(rule => rule.parents.some(parent => parent.selector === '@media print'));
  const reset = declarations(print, dark);
  const expected = { '--bg': '#fff', '--panel': '#fff', '--card': '#fff', '--panel2': '#f6f7f8', '--ink': '#111',
    '--sub': '#444', '--line': '#ccc', '--brand': '#193b32', '--brand-ink': '#193b32', '--wash': '#f0f4f1',
    '--star-ink': '#80500d', '--warn-ink': '#b81d62', '--shadow': 'none', 'color-scheme': 'light' };
  for (const [name, value] of Object.entries(expected)) assert.equal(reset[name], value, name);
  for (const selector of ['.subject', '.kou', '.laws-art']) assert.match(declarations(print, selector)['content-visibility'], /^visible\s*!important$/);
  assert.deepEqual([...reader, ...studio, ...icons].filter(rule => /^auto\b/.test(rule.values['content-visibility']))
    .map(rule => rule.selector.replace(/\s+/g, ' ')), [
    '.lookup:not(:has(#search:not(:placeholder-shown),.tb-btn.active,#reset-subject:not([hidden]))) + .reading-list .subject:nth-child(n+2)',
    '.laws-right .laws-art:nth-of-type(n+15)'
  ]);
  const pair = (rules, selector) => {
    const { color, background } = declarations(rules, selector);
    aa(selector, color, background);
  };
  for (const selector of ['.kou-jue mark', '.kou-yi mark', '.laws-p mark', '.laws-res p mark', '.laws-modal-p mark',
    '.laws-badge.idx', '.laws-badge.sh', '.laws-badge.ft']) {
    pair([...reader, ...studio], selector);
    pair(studio, dark + ' ' + selector);
  }
  for (const selector of ['.kou.done .mark', '.kou.starred .star']) pair(reader, selector);
  const base = studio.filter(rule => !rule.parents.length);
  const light = declarations(base, ':root');
  const darkTokens = { ...light, ...declarations(base, dark) };
  for (const [selector, foreground, background] of [
    ['.export-body .exp-warn', 'color', 'var(--panel)'], ['.stat-card.note b', 'color', 'var(--panel2)'],
    ['.quiz-opts input', 'accent-color', 'var(--panel)'], ['.kou.has-note .note-btn', 'color']
  ]) {
    const values = declarations(reader, selector);
    for (const tokens of [light, darkTokens]) {
      const color = value => tokens[value?.match(/^var\((--[\w-]+)\)$/)?.[1]] ?? value;
      aa(selector, color(values[foreground]), color(background ?? values.background));
    }
  }
  assert.match(studio.find(rule => rule.selector === '.src')?.body,
    /color:\s*var\(--brand-ink\).*;\s*color:\s*color-mix\(in srgb,\s*var\(--accent\) 55%,\s*var\(--ink\)\)/s);
  const sourceDark = declarations(studio, '[data-theme="dark"] .src');
  assert.equal(sourceDark.color, 'var(--brand-ink)');
  assert.equal(sourceDark.background, 'var(--wash)');
  aa('深色出处', darkTokens['--brand-ink'], darkTokens['--wash']);
  for (const subject of document.querySelectorAll('.subject')) {
    const [, accent, soft] = subject.getAttribute('style').match(/--accent:(#[\da-f]+);--soft:(#[\da-f]+)/i);
    const ink = rgb(light['--ink']);
    aa(subject.id, rgb(accent).map((channel, i) => channel * 0.55 + ink[i] * 0.45), soft);
    aa(subject.id + ' 出处降级', light['--brand-ink'], soft);
  }
  const obsolete = 'wrap cover cover-inner cover-badge cover-sub cover-stats cover-note toolbar tb-inner tb-filters tb-actions share-note share-tips share-meta nav-ico laws-welcome-box sidebar';
  for (const name of obsolete.split(' ')) assert.doesNotMatch(read('ui/reader.css'), new RegExp('\\.' + name + '(?![\\w-])'));
  assert.doesNotMatch(read('ui/reader.css'), /\b(?:900|768)px\b/);
  assert.doesNotMatch(read('ui/icons.css'), /speak\s*:\s*never\b/i);
}
function verifyDocs() {
  const entries = dir => readdirSync(new URL('../' + dir, import.meta.url)).filter(name => !['.DS_Store', '.git', '.worktreeinclude', 'orca.yaml'].includes(name));
  for (const dir of ['', 'ui/', 'laws/']) {
    const doc = read(dir + 'AGENTS.md');
    const documented = [...doc.matchAll(/^- ([\w.\u4e00-\u9fff-]+)\/? /gm)].map(([, name]) => name);
    if (!dir) documented.push('AGENTS.md');
    else assert.match(doc.trimEnd(), /\[PROTOCOL\]: Update this header on change, then check AGENTS\.md$/);
    assert.deepEqual(documented.sort(), entries(dir).sort(), dir + 'AGENTS.md');
  }
  assert(read('AGENTS.md').includes('node tests/verify-site.mjs'));
  assert.deepEqual(entries('tests/'), ['verify-site.mjs']);
}
for (const file of [studyFile, navigationFile, lawsFile]) script(file);
for (const file of [studyFile, 'tests/verify-site.mjs']) {
  assert(read(file).replace(/\n$/, '').split('\n').length <= 800, file + ' 超过 800 行');
}
const site = openSite('', { 'koujue-font': 'corrupted', 'koujue-theme': 'dark' });
verifyMarkup(site);
verifyCss(site.document);
verifyDocs();
console.log('通过语法、行数、口诀数据、可访问性、防 FOUC、CSS 与文档同构');
console.log('通过法规库行为契约', JSON.stringify(await verifyLaws()));
console.log('通过口诀页与导航行为契约', JSON.stringify(await verifyStudy(site)));

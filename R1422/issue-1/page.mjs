// DOM adapter for the R1422 page fragments, not an HTML engine. No room or
// card logic lives here. Look up actual rendered controls, never create them
// on demand. Replacing innerHTML detaches the old nodes and their handlers.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createContext, Script } from 'node:vm'

const web = new URL('../local/local-only-R538/候选只读副本/web/', import.meta.url)
const asset = name => readFileSync(new URL(name, web), 'utf8')
const voidTag = /^(?:meta|link|input|br|hr|img|source|path|area|wbr)$/

class Element extends EventTarget {
  children = []
  attrs = {}
  dataset = {}
  textContent = ''
  disabled = false
  value = ''
  constructor(tag) { super(); this.tag = tag }
  get firstElementChild() { return this.children[0] ?? null }
  get firstChild() { return this.firstElementChild }
  get isConnected() { return this.tag === 'document' || !!this.parent?.isConnected }
  get elements() { return Object.fromEntries(this.querySelectorAll('[name]').map(e => [e.attrs.name, e])) }
  get classList() {
    const names = new Set((this.className || '').split(/\s+/))
    const toggle = (key, on) => {
      if (on) names.add(key)
      else names.delete(key)
      this.className = [...names].join(' ')
    }
    return { add: key => toggle(key, true), remove: key => toggle(key, false), toggle }
  }
  setAttribute(k, v) {
    this.attrs[k] = v
    if (k === 'id' || k === 'value') this[k] = v
    if (k === 'class') this.className = v
    if (k === 'disabled' || k === 'hidden') this[k] = true
    if (k.startsWith('data-')) this.dataset[k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = v
  }
  getAttribute(k) { return this.attrs[k] ?? null }
  removeAttribute(k) { delete this.attrs[k] }
  showModal() { this.open = true }
  close() { this.open = false }
  reset() { for (const field of Object.values(this.elements)) field.value = field.attrs.value ?? '' }
  insertBefore(node, sibling) {
    node.parent = this
    this.children.splice(sibling ? this.children.indexOf(sibling) : this.children.length, 0, node)
  }
  appendChild(node) { this.insertBefore(node, null) }
  set innerHTML(html) {
    for (const child of this.children) child.parent = null
    this.children = []
    this.textContent = ''
    this.insertAdjacentHTML('beforeend', html)
  }
  insertAdjacentHTML(where, html) {
    assert.equal(where, 'beforeend')
    const stack = [this]
    for (const [fragment, end, tag, attrs] of html.matchAll(/<(\/?)([\w-]+)\b([^>]*)>|[^<]+/g)) {
      if (!tag) { stack.at(-1).textContent += fragment; continue }
      if (end) {
        const i = stack.findLastIndex(n => n.tag === tag)
        if (i > 0) stack.length = i
        continue
      }
      const node = new Element(tag)
      for (const [, k, v] of attrs.matchAll(/([\w-]+)(?:="([^"]*)")?/g)) node.setAttribute(k, v ?? '')
      stack.at(-1).appendChild(node)
      if (!voidTag.test(tag) && !attrs.endsWith('/')) stack.push(node)
    }
  }
  *descendants() { for (const node of this.children) { yield node; yield* node.descendants() } }
  querySelectorAll(selector) {
    return selector.split(' ').reduce((parents, token) => {
      const [, key, attr] = /^([.#]?[\w-]+)?(?:\[([\w-]+)\])?$/.exec(token) ?? []
      assert.ok(key || attr, 'unsupported selector: ' + token)
      return parents.flatMap(p => [...p.descendants()].filter(n =>
        (!attr || Object.hasOwn(n.attrs, attr)) &&
        (!key || (key.startsWith('#') ? n.id === key.slice(1)
          : key.startsWith('.') ? n.className?.split(/\s+/).includes(key.slice(1)) : n.tag === key))))
    }, [this])
  }
  querySelector(s) { return this.querySelectorAll(s)[0] ?? null }
  getElementById(id) { return this.querySelector('#' + id) }
  createElement(tag) { return new Element(tag) }

  // Run the page's own IDL handler as an EventTarget listener. Await its
  // promise so a new render cannot race the next assertion.
  async fire(type) {
    assert.ok(this.isConnected)
    if (this.disabled) return false
    const handler = this['on' + type]
    assert.equal(typeof handler, 'function', 'unbound ' + type + ' on ' + (this.id ?? this.tag))
    let done
    this.addEventListener(type, e => {
      try { done = handler.call(this, e) } catch (error) { done = Promise.reject(error) }
    }, { once: true })
    this.dispatchEvent(new Event(type, { cancelable: true }))
    await done
    return true
  }
}

export async function openPage(fetch, randomUUID) {
  const document = new Element('document')
  document.innerHTML = asset('index.html')
  document.head = document.querySelector('head')
  document.body = document.querySelector('body')
  const context = createContext({
    document, fetch, crypto: { randomUUID }, AbortController, setTimeout, clearTimeout,
    getComputedStyle: () => ({ backgroundColor: 'white' }),
    Date: class extends Date {
      constructor(...args) { super(...(args.length ? args : [Date.now()])) }
      static now() { return Date.now() }
    },
    FormData: class {
      constructor(form) { return Object.entries(form.elements).map(([k, field]) => [k, field.value]) }
    }
  })
  for (const name of ['software-connection.js', 'product-login.js']) {
    new Script(asset(name), { filename: name }).runInContext(context)
  }
  await new Promise(resolve => setImmediate(resolve))
  const byId = id => document.getElementById(id)
  assert.equal(byId('connection-submit').disabled, false, 'synthetic product readiness')
  const form = byId('connection-form')
  form.elements.staffNo.value = 'fixture'
  form.elements.password.value = 'synthetic-only'
  await form.fire('submit')
  assert.equal(byId('connected-work').hidden, false, byId('connection-login-status').textContent)
  return { document, byId, scene: () => new Script('发卡?.场景').runInContext(context) }
}

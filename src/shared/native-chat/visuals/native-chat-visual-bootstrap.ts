export type NativeChatVisualBootstrapConfig = {
  channel: string
  size: string
  link: string
  theme: string
  ping: string
  pong: string
  scroll: string
  image: string
  imageMaxLength: number
  imageSubtypes: readonly string[]
  imageOrigins: readonly string[]
}

/** Shell script embedded in each visual document; plain ES5 so it runs before author code. */
export function nativeChatVisualBootstrapScript(config: NativeChatVisualBootstrapConfig): string {
  const constants = JSON.stringify(config)
  // Plain ES5 so it runs before, and independent of, anything the visual loads.
  return `(function () {
'use strict'
var C = ${constants}
var host = window.parent
function send(message) {
  message.channel = C.channel
  try { host.postMessage(message, '*') } catch (_) {}
}
// Containment: a visual is a document, never a browsing context. The host also refuses navigation.
if (window.navigation && typeof window.navigation.addEventListener === 'function') {
  window.navigation.addEventListener('navigate', function (event) {
    if (!event.hashChange && event.cancelable) event.preventDefault()
  })
}
// Keep open configurable for visual declarations; the iframe sandbox blocks popups.
try { window.open = function () { return null } } catch (_) {}
function hasControl(value) {
  for (var i = 0; i < value.length; i++) {
    var code = value.charCodeAt(i)
    if (code < 32 || code === 127) return true
  }
  return false
}
function isSafeImageSrc(value) {
  if (typeof value !== 'string') return false
  var src = value.trim()
  if (!src || src.length > C.imageMaxLength || hasControl(src)) return false
  if (/^data:/i.test(src)) {
    var match = /^data:image\\/([a-z0-9.+-]+)((?:;[a-z0-9=+._-]+)*),(.+)$/i.exec(src)
    if (!match) return false
    var type = match[1].toLowerCase()
    var allowed = false
    for (var i = 0; i < C.imageSubtypes.length; i++) {
      if (C.imageSubtypes[i] === type) allowed = true
    }
    return allowed && match[3].length > 0
  }
  try {
    var url = new URL(src)
    if (url.protocol !== 'https:') return false
    for (var j = 0; j < C.imageOrigins.length; j++) {
      if (C.imageOrigins[j] === url.origin) return true
    }
    return false
  } catch (_) { return false }
}
document.addEventListener('click', function (event) {
  var node = event.target
  while (node && node.nodeType !== 1) node = node.parentNode
  if (!node || !node.closest) return
  var image = node.closest('img')
  if (image && event.isTrusted) {
    var source = image.currentSrc || image.getAttribute('src') || ''
    if (isSafeImageSrc(source)) {
      event.preventDefault()
      send({ type: C.image, src: source.trim() })
      return
    }
  }
  var anchor = node.closest('a[href]')
  if (!anchor) return
  var href = anchor.getAttribute('href') || ''
  if (href.charAt(0) === '#') return
  event.preventDefault()
  if (!event.isTrusted) return
  var url
  try { url = new URL(href, document.baseURI) } catch (_) { return }
  if (url.protocol === 'http:' || url.protocol === 'https:') send({ type: C.link, url: url.href })
}, true)
document.addEventListener('submit', function (event) { event.preventDefault() }, true)
// Only the host window may restyle the visual, or ask whether this document still runs the shell.
var themeStyle = document.getElementById('tavro-visual-theme')
window.addEventListener('message', function (event) {
  var data = event.data
  if (event.source !== host || !data || data.channel !== C.channel) return
  if (data.type === C.ping) return send({ type: C.pong, id: data.id })
  if (data.type !== C.theme || typeof data.css !== 'string' || !themeStyle) return
  themeStyle.textContent = data.css
  document.documentElement.classList.toggle('dark', data.colorScheme === 'dark')
})
// The host pairs uncancelled input with actual transcript movement; only the browser knows
// whether a visual's nested scroller takes it. Wait for handlers that cancel chart gestures.
window.addEventListener('wheel', function (event) {
  if (event.ctrlKey || !event.deltaY) return
  setTimeout(function () {
    if (!event.defaultPrevented) send({ type: C.scroll, input: 'wheel', deltaY: event.deltaY })
  }, 0)
}, { capture: true, passive: true })
window.addEventListener('touchmove', function () { send({ type: C.scroll, input: 'touch' }) }, { capture: true, passive: true })
// Height: report the document's own height whenever layout changes; the host fits the frame.
var reported = -1
var pending = false
function measure() {
  pending = false
  var height = document.documentElement.getBoundingClientRect().height
  var body = document.body
  // A page pinned to the frame (html/body height 100%) overflows its body instead of growing it;
  // add only what overflows, so a padded full-height body does not grow the frame by itself.
  if (body && body.scrollHeight > body.clientHeight) height += body.scrollHeight - body.clientHeight
  height = Math.ceil(height)
  if (height !== reported && height > 0) {
    reported = height
    send({ type: C.size, height: height })
  }
}
function schedule() {
  if (pending) return
  pending = true
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(measure)
  else setTimeout(measure, 16)
}
if (typeof ResizeObserver === 'function') {
  var observer = new ResizeObserver(schedule)
  observer.observe(document.documentElement)
  document.addEventListener('DOMContentLoaded', function () { if (document.body) observer.observe(document.body) })
}
// Content that overflows a fixed-size body changes no observed box, so watch the content too.
if (typeof MutationObserver === 'function') {
  document.addEventListener('DOMContentLoaded', function () {
    if (document.body) new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true })
  })
}
document.addEventListener('DOMContentLoaded', schedule)
window.addEventListener('load', schedule)
if (document.fonts && document.fonts.ready) document.fonts.ready.then(schedule)
})()`
}

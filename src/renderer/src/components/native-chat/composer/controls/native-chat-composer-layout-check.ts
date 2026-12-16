const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

export async function assertComposerLayout(
  frame: HTMLElement,
  options: { narrow: boolean; openTranslation: boolean }
): Promise<void> {
  const { narrow, openTranslation } = options
  const card = frame.querySelector<HTMLElement>('[data-native-chat-dock-pinned]')!
  const gutter = frame.querySelector<HTMLElement>('.native-chat-composer-gutter')!
  const footer = frame.querySelector<HTMLElement>('[data-composer-workspace-footer]')!
  const cardBox = card.getBoundingClientRect()
  const footerBox = footer.getBoundingClientRect()
  const gutterBox = gutter.getBoundingClientRect()
  const footerStyle = getComputedStyle(footer)
  const footerPaddingTop = Number.parseFloat(footerStyle.paddingTop)
  const footerPaddingBottom = Number.parseFloat(footerStyle.paddingBottom)
  const topGap = footerBox.top - cardBox.bottom
  const bottomGap = gutterBox.bottom - footerBox.bottom
  if (Math.abs(topGap - 4) > 0.6) {
    throw new Error(`Expected a 4px gap above the metrics row, got ${topGap}px`)
  }
  if (footerBox.height < 22 - 0.6 || footerBox.height > 24 + 0.6) {
    throw new Error(`Expected a compact 22-24px metrics row, got ${footerBox.height}px`)
  }
  if (footerPaddingTop > 0.6 || footerPaddingBottom > 0.6) {
    throw new Error(
      `Expected the compact metrics row to carry no vertical padding, got ${footerPaddingTop}/${footerPaddingBottom}px`
    )
  }
  if (footerStyle.overflowY === 'hidden' || footerStyle.overflowY === 'clip') {
    throw new Error('The metrics row must not clip its vertical overflow')
  }
  if (Math.abs(bottomGap - 4) > 0.6) {
    throw new Error(`Expected a 4px gap below the metrics row, got ${bottomGap}px`)
  }
  if (footerBox.bottom > gutterBox.bottom + 0.6 || footerBox.bottom > window.innerHeight + 0.6) {
    throw new Error('The metrics row bottom must stay inside the composer gutter and viewport')
  }
  for (const child of footer.querySelectorAll<HTMLElement>('span, button')) {
    if (!child.textContent?.trim()) {
      continue
    }
    const box = child.getBoundingClientRect()
    if (box.height > 0 && box.height > footerBox.height + 0.6) {
      throw new Error(
        `Metrics control "${child.textContent.trim()}" is taller than the compact row`
      )
    }
  }
  for (const label of footer.querySelectorAll<HTMLElement>('span, button')) {
    const text = label.textContent?.trim()
    if (!text) {
      continue
    }
    const box = label.getBoundingClientRect()
    if (box.height === 0) {
      continue
    }
    if (box.top < footerBox.top - 0.6 || box.bottom > footerBox.bottom + 0.6) {
      throw new Error(`Metrics text "${text}" must stay fully inside the footer row`)
    }
    if (
      label.scrollHeight > label.clientHeight + 1 &&
      label.className.includes('overflow-x-clip')
    ) {
      throw new Error(`Metrics text "${text}" must not clip vertically`)
    }
  }
  const attach = frame.querySelector<HTMLElement>('[data-composer-control="attach"]')!
  const permissions = frame.querySelector<HTMLElement>('[data-composer-control="permissions"]')!
  const translation = frame.querySelector<HTMLElement>('[data-composer-control="translation"]')!
  const modelControl = frame.querySelector<HTMLElement>('[data-composer-control="model"]')!
  const dictation = frame.querySelector<HTMLElement>('[data-composer-control="dictation"]')!
  const leading = attach.parentElement!
  if (leading !== permissions.parentElement || leading !== translation.parentElement) {
    throw new Error('Permissions and translation must sit beside + in the leading toolbar group')
  }
  if (attach.nextElementSibling !== permissions || permissions.nextElementSibling !== translation) {
    throw new Error('The leading group order must be +, permissions, translation')
  }
  if (leading.contains(modelControl)) {
    throw new Error('The model selector must not be in the leading toolbar group')
  }
  const trailing = modelControl.parentElement!
  if (trailing !== dictation.parentElement) {
    throw new Error('The model selector and dictation must share the trailing toolbar group')
  }
  const trailingControls = [
    ...trailing.querySelectorAll<HTMLElement>(':scope > [data-composer-control]')
  ].map((node) => node.dataset.composerControl)
  if (trailingControls[0] !== 'model' || trailingControls.includes('permissions')) {
    throw new Error(
      `Expected the model selector first on the right, got ${trailingControls.join(', ')}`
    )
  }
  const model = modelControl.querySelector<HTMLElement>('button')!
  const modelBox = model.getBoundingClientRect()
  if (Math.abs(modelBox.height - 30) > 0.6) {
    throw new Error('Expected a 30px model trigger')
  }
  const modelBody = modelControl.querySelector<HTMLElement>('[data-model-trigger-body]')!
  const modelName = modelControl.querySelector<HTMLElement>('[data-model-trigger-name]')!
  const modelEffort = modelControl.querySelector<HTMLElement>('[data-model-trigger-effort]')!
  const modelChevron = modelControl.querySelector<HTMLElement>('[data-model-trigger-chevron]')!
  const bodyBox = modelBody.getBoundingClientRect()
  if (modelBody.scrollHeight > modelBody.clientHeight + 1) {
    throw new Error('The model label line must not clip vertically')
  }
  const centerY = (box: DOMRect): number => box.top + box.height / 2
  for (const [label, node] of [
    ['model name', modelName],
    ['model effort', modelEffort],
    ['model chevron', modelChevron]
  ] as const) {
    const box = node.getBoundingClientRect()
    if (box.top < modelBox.top - 0.6 || box.bottom > modelBox.bottom + 0.6) {
      throw new Error(`The ${label} must stay fully inside the model trigger`)
    }
    if (box.top < bodyBox.top - 0.6 || box.bottom > bodyBox.bottom + 0.6) {
      throw new Error(`The ${label} must not be clipped by the model label row`)
    }
    if (Math.abs(centerY(box) - centerY(modelBox)) > 1.5) {
      throw new Error(`The ${label} must be vertically centered in the model trigger`)
    }
  }
  for (const node of [modelName, modelEffort]) {
    if (node.scrollHeight > node.clientHeight + 1) {
      throw new Error('The model label text must not clip vertically')
    }
  }
  if (!modelName.textContent?.trim() || !modelEffort.textContent?.trim()) {
    throw new Error('The model trigger must show both model name and effort')
  }
  const send = frame.querySelector<HTMLElement>('[data-composer-action-state="send"]')!
  const sendBox = send.getBoundingClientRect()
  if (Math.abs(sendBox.width - 30) > 0.6 || Math.abs(sendBox.height - 30) > 0.6) {
    throw new Error(`Expected a 30px send button, got ${sendBox.width}x${sendBox.height}`)
  }
  const permission = permissions.querySelector<HTMLElement>('button')!
  const permissionBox = permission.getBoundingClientRect()
  if (Math.abs(permissionBox.width - 30) > 0.6 || Math.abs(permissionBox.height - 30) > 0.6) {
    throw new Error(
      `Expected a 30x30 pure-icon permission button, got ${permissionBox.width}x${permissionBox.height}`
    )
  }
  if (permission.textContent?.trim() !== '' || permission.querySelectorAll('svg').length !== 1) {
    throw new Error('The permission control must be a pure icon with no text or chevron')
  }
  const permissionStyle = getComputedStyle(permission)
  if (
    permissionStyle.backgroundColor !== 'rgba(0, 0, 0, 0)' &&
    permissionStyle.backgroundColor !== 'transparent'
  ) {
    throw new Error('The permission control must not carry a resting background fill')
  }
  if (permissionStyle.borderTopWidth !== '0px') {
    throw new Error('The permission control must not carry a border')
  }
  permission.dispatchEvent(
    new PointerEvent('pointerdown', {
      bubbles: true,
      cancelable: true,
      button: 0,
      pointerType: 'mouse'
    })
  )
  await wait(120)
  const menuItems = document.querySelectorAll<HTMLElement>(
    '[data-slot="dropdown-menu-content"] [role="menuitemradio"]'
  )
  if (menuItems.length < 4) {
    throw new Error('Clicking the permission icon must open the permission mode menu')
  }
  document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  await wait(120)
  if (document.activeElement instanceof HTMLElement) {
    document.activeElement.blur()
  }
  const mic = frame.querySelector<HTMLElement>('[data-composer-control="dictation"] button')!
  if (Math.abs(mic.getBoundingClientRect().height - 30) > 0.6) {
    throw new Error('Expected a 30px dictation button')
  }
  const contextRing = frame.querySelector<HTMLElement>('[data-native-chat-context-usage]')
  if (!contextRing?.hasAttribute('data-native-chat-context-usage-compact')) {
    throw new Error('The context ring must render inside the metrics row')
  }
  if (!footer.contains(contextRing)) {
    throw new Error('The context ring must stay in the footer, not the toolbar')
  }
  const translationButton = translation.querySelector<HTMLButtonElement>('button')!
  const closedWidth = translationButton.getBoundingClientRect().width
  if (Math.abs(closedWidth - 30) > 0.6) {
    throw new Error(`Expected a 30px closed translation button, got ${closedWidth}px`)
  }
  const closedColor = getComputedStyle(translationButton).color
  if (openTranslation) {
    translationButton.click()
    await wait(260)
    if (translationButton.getAttribute('aria-pressed') !== 'true') {
      throw new Error('Clicking translation must switch it on')
    }
    if (translationButton.textContent !== '') {
      throw new Error('The open translation button must stay a pure icon with no text')
    }
    const openWidth = translationButton.getBoundingClientRect().width
    if (Math.abs(openWidth - closedWidth) > 0.6) {
      throw new Error(
        `The translation button width must stay fixed, got ${closedWidth}px then ${openWidth}px`
      )
    }
    if (openWidth > 30.6) {
      throw new Error(`Expected a 30px open translation button, got ${openWidth}px`)
    }
    if (getComputedStyle(translationButton).color === closedColor) {
      throw new Error('The open translation icon must shift to the high-contrast foreground')
    }
    if (translationButton.querySelector('svg')?.getAttribute('stroke-width') !== '1.95') {
      throw new Error('The open translation icon must use the heavier stroke')
    }
  }
  const host = frame.querySelector<HTMLElement>('[data-composer-field]')!
  if (host.scrollWidth > host.clientWidth + 1) {
    throw new Error('The composer must not overflow horizontally')
  }
  if (footer.scrollWidth > footer.clientWidth + 1) {
    throw new Error('The metrics row must not overflow horizontally')
  }
  const cardRect = card.getBoundingClientRect()
  for (const selector of [
    '[data-composer-action-state="send"]',
    '[data-composer-control="attach"] button',
    '[data-composer-control="model"] button',
    '[data-composer-control="permissions"] button',
    '[data-composer-control="translation"] button'
  ]) {
    const box = host.querySelector<HTMLElement>(selector)?.getBoundingClientRect()
    if (box && (box.left < cardRect.left - 1 || box.right > cardRect.right + 1)) {
      throw new Error(`${selector} must stay inside the composer card`)
    }
  }
  if (narrow && !host.querySelector('[data-compact="true"]')) {
    throw new Error('The narrow composer must use compact toolbar mode')
  }
}

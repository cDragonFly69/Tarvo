import type { WebFrameMain } from 'electron'
import {
  CODE_CONVERSATION_CONTAINER_ID,
  CODE_CONVERSATION_SLOT_CHANNEL
} from '../../shared/code-workbench/code-conversation-slot'
import { observeCodeWorkbenchFrame } from './code-workbench-observer-lifecycle'

/** Read geometry in the owned frame; the host retains all chat state and privileged APIs. */
export async function observeCodeConversationSlot(
  frame: WebFrameMain,
  sessionId: string,
  parentOrigin: string
): Promise<void> {
  await observeCodeWorkbenchFrame(
    frame,
    sessionId,
    parentOrigin,
    CODE_CONVERSATION_SLOT_CHANNEL,
    `
    const containerId = ${JSON.stringify(CODE_CONVERSATION_CONTAINER_ID)};
    let previous = '';
    let pending = 0;
    let body = null;
    let resizing = false;
    const publish = () => {
      cancelAnimationFrame(pending);
      pending = 0;
      if (!enabled) return;
      resizing = Boolean(document.querySelector('.monaco-sash.active'));
      const container = document.getElementById(containerId);
      const next = container?.querySelector('.pane-body');
      if (next !== body) {
        resize.disconnect();
        body = next;
        if (body) resize.observe(body);
      }
      const bounds = body?.getBoundingClientRect();
      let slot = null;
      if (bounds?.width > 0 && bounds.height > 0 && body.checkVisibility()) {
        const blocked = [...document.querySelectorAll('.quick-input-widget, .context-view, .monaco-dialog-modal-block, .notifications-center')]
          .some(element => element.checkVisibility() && element.getBoundingClientRect().width > 0);
        slot = { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height, visible: !blocked, resizing };
      }
      const content = JSON.stringify(slot);
      if (content === previous) return;
      previous = content;
      parent.postMessage({ channel, sessionId, slot }, targetOrigin);
    };
    const schedule = () => { if (enabled && !pending) pending = requestAnimationFrame(publish); };
    const endResize = () => {
      if (document.querySelector('.monaco-sash.active')) {
        dispatchEvent(new MouseEvent('mouseup', { bubbles: true, view: window }));
      }
    };
    const receive = event => {
      if (event.source === parent && event.origin === parentOrigin &&
          event.data?.channel === channel && event.data?.sessionId === sessionId &&
          event.data?.action === 'endResize') endResize();
    };
    const recoverReleasedMouse = event => { if (event.buttons === 0) endResize(); };
    const resize = new ResizeObserver(schedule);
    // Release the host overlay before the next mouse move can cross out of this frame.
    const mutations = new MutationObserver(() => {
      if (resizing !== Boolean(document.querySelector('.monaco-sash.active'))) publish();
      else schedule();
    });
    return {
      start() {
        previous = '';
        mutations.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class', 'aria-hidden'] });
        addEventListener('resize', schedule);
        addEventListener('message', receive);
        addEventListener('blur', endResize);
        addEventListener('pointercancel', endResize);
        addEventListener('mousemove', recoverReleasedMouse);
        publish();
      },
      stop() {
        endResize();
        cancelAnimationFrame(pending);
        pending = 0;
        mutations.disconnect();
        resize.disconnect();
        body = null;
        resizing = false;
        removeEventListener('resize', schedule);
        removeEventListener('message', receive);
        removeEventListener('blur', endResize);
        removeEventListener('pointercancel', endResize);
        removeEventListener('mousemove', recoverReleasedMouse);
        parent.postMessage({ channel, sessionId, slot: null }, targetOrigin);
      }
    };
  `
  )
}

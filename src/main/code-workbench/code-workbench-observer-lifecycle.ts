import type { WebFrameMain } from 'electron'

/** Host visibility does not change an iframe's document.visibilityState. */
export async function observeCodeWorkbenchFrame(
  frame: WebFrameMain,
  sessionId: string,
  parentOrigin: string,
  channel: string,
  source: string
): Promise<void> {
  await frame.executeJavaScript(`(() => {
    const channel = ${JSON.stringify(channel)};
    const sessionId = ${JSON.stringify(sessionId)};
    const parentOrigin = ${JSON.stringify(parentOrigin)};
    const targetOrigin = ${JSON.stringify(parentOrigin === 'null' ? '*' : parentOrigin)};
    let enabled = false;
    const observer = (() => { ${source} })();
    const receiveVisibility = event => {
      if (event.source !== parent || event.origin !== parentOrigin ||
          event.data?.channel !== channel || event.data?.sessionId !== sessionId ||
          event.data?.action !== 'setVisible' || typeof event.data.visible !== 'boolean') return;
      if (enabled === event.data.visible) return;
      enabled = event.data.visible;
      if (enabled) observer.start();
      else observer.stop();
    };
    addEventListener('message', receiveVisibility);
    parent.postMessage({ channel, sessionId, action: 'observerReady' }, targetOrigin);
    addEventListener('pagehide', () => {
      enabled = false;
      observer.stop();
      removeEventListener('message', receiveVisibility);
    }, { once: true });
  })()`)
}

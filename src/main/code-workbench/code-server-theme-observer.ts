import type { WebFrameMain } from 'electron'
import {
  CODE_WORKBENCH_THEME_CHANNEL,
  CODE_WORKBENCH_THEME_COLORS
} from '../../shared/code-workbench/code-workbench-theme'
import { observeCodeWorkbenchFrame } from './code-workbench-observer-lifecycle'

/** Runs only in the authenticated, owned Code iframe; no preload or host capabilities cross it. */
export async function observeCodeWorkbenchTheme(
  frame: WebFrameMain,
  sessionId: string,
  parentOrigin: string
): Promise<void> {
  await observeCodeWorkbenchFrame(
    frame,
    sessionId,
    parentOrigin,
    CODE_WORKBENCH_THEME_CHANNEL,
    `
    const colors = ${JSON.stringify(CODE_WORKBENCH_THEME_COLORS)};
    let previous = '';
    let workbench = null;
    const publish = () => {
      if (!enabled || !workbench) return;
      const style = getComputedStyle(workbench);
      const tokens = Object.fromEntries(Object.entries(colors).flatMap(([key, source]) => {
        const value = style.getPropertyValue(source).trim();
        return value ? [[key, value]] : [];
      }));
      if (!tokens['--background'] || !tokens['--foreground']) return;
      const base = workbench.classList.contains('vs') || workbench.classList.contains('hc-light')
        ? 'light' : 'dark';
      const theme = { base, tokens };
      const content = JSON.stringify(theme);
      if (content === previous) return;
      previous = content;
      parent.postMessage({ channel, sessionId, theme }, targetOrigin);
    };
    const themeObserver = new MutationObserver(publish);
    const attach = () => {
      workbench = document.querySelector('.monaco-workbench');
      if (!workbench) return;
      mountObserver.disconnect();
      themeObserver.observe(document.head, { childList: true, subtree: true, characterData: true });
      themeObserver.observe(workbench, { attributes: true, attributeFilter: ['class', 'style'] });
      publish();
    };
    const mountObserver = new MutationObserver(attach);
    return {
      start() {
        previous = '';
        mountObserver.observe(document.body, { childList: true, subtree: true });
        attach();
      },
      stop() {
        mountObserver.disconnect();
        themeObserver.disconnect();
        workbench = null;
      }
    };
  `
  )
}

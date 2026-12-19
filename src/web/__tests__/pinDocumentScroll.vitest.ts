import { afterEach, describe, expect, it } from 'vitest';
import type { EditorView } from '@tiptap/pm/view';
import { pinDocumentScroll } from '../pinDocumentScroll';

/**
 * jsdom lays nothing out: the document's scroll offset is a plain field here,
 * and the editor sits in a container styled as TenTap's page styles #root > div.
 */
const setup = (containerClass = '') => {
  const container = document.createElement('div');
  container.style.overflowY = 'auto';
  if (containerClass) container.className = containerClass;
  const dom = document.createElement('div');
  dom.className = 'ProseMirror';
  container.appendChild(dom);
  document.body.appendChild(container);
  const root = document.documentElement;
  let top = 0;
  Object.defineProperty(root, 'scrollTop', {
    configurable: true,
    get: () => top,
    set: (value: number) => {
      top = value;
    },
  });
  const view = { dom, isDestroyed: false } as unknown as EditorView;
  const stop = pinDocumentScroll(view);
  const scrollDocument = (to: number) => {
    top = to;
    window.dispatchEvent(new Event('scroll'));
  };
  return { container, root, stop, scrollDocument, top: () => top };
};

describe('pinDocumentScroll (InfiniKan fork)', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    delete (document.documentElement as any).scrollTop;
  });

  it('puts the document back at the top when it scrolls: the text scrolls in its container', () => {
    const t = setup();
    t.scrollDocument(180);
    expect(t.top()).toBe(0);
    t.stop();
  });

  it('stops when asked', () => {
    const t = setup();
    t.stop();
    t.scrollDocument(180);
    expect(t.top()).toBe(180);
  });

  it('leaves dynamic height alone (a clamped WebView scrolls the document)', () => {
    const t = setup('dynamic-height');
    t.scrollDocument(120);
    expect(t.top()).toBe(120);
    t.stop();
  });
});

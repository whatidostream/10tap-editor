import type { EditorView } from '@tiptap/pm/view';
import { findScroller } from './scrollHold';

/**
 * Keeps the page itself from scrolling while the editor scrolls in its own
 * container (`#root > div`, `overflow: auto`).
 *
 * The page should never move: the text scrolls inside the container. But a
 * scroll into view while the document is briefly taller than the WebView (a
 * diagram library measuring off-screen, the caret revealed over a keyboard)
 * or a host that lets the WebView scroll (`scrollEnabled`) can leave the
 * document scrolled. A drag then scrolls only the container, which is at its
 * top already, and the top of the text can't be scrolled back to: the editor
 * "won't go any further up". So the document is put back at the top whenever
 * it scrolls.
 *
 * Not in dynamic-height mode, where the container grows with the text and a
 * clamped WebView scrolls the document itself.
 */
export function pinDocumentScroll(view: EditorView): () => void {
  const dom = view.dom as HTMLElement;
  const doc = dom.ownerDocument;
  const win = doc.defaultView;
  if (!win) return () => {};
  const root = (doc.scrollingElement ||
    doc.documentElement) as HTMLElement | null;

  const onScroll = () => {
    if (view.isDestroyed || !root) return;
    const scroller = findScroller(dom);
    if (!scroller || scroller === root) return;
    if (scroller.classList.contains('dynamic-height')) return;
    if (root.scrollTop !== 0) root.scrollTop = 0;
    if (root.scrollLeft !== 0) root.scrollLeft = 0;
  };
  win.addEventListener('scroll', onScroll, { passive: true });
  onScroll();
  return () => win.removeEventListener('scroll', onScroll);
}

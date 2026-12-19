// The page's DOM and window (the page half runs in the editor web view; the lib has no dom types).
declare const document: any;
declare const window: any;

import { Extension } from '@tiptap/core';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import BridgeExtension from './base';
import {
  createMermaidCodeBlock,
  MERMAID_CODE_BLOCK_CSS,
  type MermaidCodeBlockOptions,
} from './mermaidCodeBlock';

/**
 * InfiniKan fork: a ```mermaid code block drawn as its diagram in Rich text, its
 * source a tap away (Edit / Done), as on web and desktop. mermaidCodeBlock.ts is
 * a copy of InfiniKan's apps/shared/src/editor/mermaidCodeBlock.ts (its unit test
 * mermaid-rich-text checks the copy is in step). The block stays TipTap's own
 * codeBlock, so the markdown is saved exactly as written.
 *
 * Mermaid is big, so the page asks for it only when it has a diagram to draw: it
 * posts { type: 'ik-need-mermaid' } once; the app answers by running Mermaid
 * (its content runtime's offline copy, initialised with the shared settings)
 * with injectJavaScript, then calls window.__ikMermaidReady(). Until then a
 * diagram waits, drawn the moment Mermaid arrives.
 *
 * Translated words: MermaidBridge.configureExtension({ labels: { edit, done, error } }).
 */

const DEFAULT_LABELS: MermaidCodeBlockOptions['labels'] = {
  edit: 'Edit diagram',
  done: 'Done',
  error: "This diagram can't be drawn. Its source is below.",
};

// Blocks waiting for Mermaid, answered when the app's script has run.
const mermaidWaiters: Array<(mermaid: any) => void> = [];
let asked = false;

const loadMermaid = (): Promise<any> =>
  new Promise((resolve) => {
    if (typeof window === 'undefined') return;
    if (window.mermaid) {
      resolve(window.mermaid);
      return;
    }
    mermaidWaiters.push(resolve);
    if (!asked && window.ReactNativeWebView) {
      asked = true;
      window.ReactNativeWebView.postMessage(
        JSON.stringify({ type: 'ik-need-mermaid' })
      );
    }
  });

const build = (
  labels?: Partial<MermaidCodeBlockOptions['labels']>,
  dom?: any
) =>
  createMermaidCodeBlock(
    {
      Extension,
      Plugin,
      PluginKey,
      TextSelection,
      dom: dom || { createElement: () => null },
      loadMermaid,
    },
    { labels: { ...DEFAULT_LABELS, ...(labels || {}) } }
  );

export const MermaidBridge = new BridgeExtension<{}, {}, any>({
  tiptapExtension: build(),
  // On a phone there is no hover: the Edit / Done button always shows. A wide
  // diagram scrolls sideways; never up and down (overflow-x alone makes the
  // other axis auto too: the drawing became a vertical scroller of its own,
  // which took a vertical swipe on the chart from the editor's scroll).
  extendCSS: `${MERMAID_CODE_BLOCK_CSS}
.ik-mermaid-block__bar button { opacity: 1; font-size: 13px; padding: 3px 10px; }
.ik-mermaid-block__drawing { overflow-x: auto; overflow-y: hidden; }
`,
});

// On the page: the block view with the app's words and the page's document.
(MermaidBridge as any).configureTiptapExtensionsOnRunTime = (config: any) => {
  if (typeof window !== 'undefined') {
    window.__ikMermaidReady = () => {
      const mermaid = window.mermaid;
      if (mermaid)
        mermaidWaiters.splice(0).forEach((resolve) => resolve(mermaid));
    };
  }
  return [
    build(
      config && config.labels,
      typeof document !== 'undefined' ? document : undefined
    ),
  ];
};

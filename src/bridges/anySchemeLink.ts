import {
  combineTransactionSteps,
  getChangedRanges,
  type Editor,
} from '@tiptap/core';
import { isHistoryTransaction } from '@tiptap/pm/history';
import type { MarkType, Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, type Transaction } from '@tiptap/pm/state';

/**
 * InfiniKan fork: links to any app (`bear://…`, `obsidian://…`, `things:///…`).
 *
 * TipTap's Link only keeps links whose scheme linkify knows or that are listed
 * in `protocols`, and its `isAllowedUri` option is a function, which cannot
 * cross the bridge into the WebView. `LinkBridge.configureExtension` therefore
 * takes data instead:
 *
 *   LinkBridge.configureExtension({ allowAnyScheme: true,
 *     blockedSchemes: ['javascript', 'data', 'vbscript', 'file'] })
 *
 * which allows every scheme but the blocked ones (relative links and in-app
 * `<guid>` / `<guid>.<ext>` references have none and are kept), and links
 * `scheme://…` words that linkify does not recognise when they are typed
 * (on the space after them), pasted, or pasted over a selection. Off by
 * default: without `allowAnyScheme` the Link extension behaves as in 1.1.
 */
export type AnySchemeLinkOptions = {
  /** Allow (and autolink) any scheme except `blockedSchemes`. */
  allowAnyScheme: boolean;
  /** Schemes never allowed when `allowAnyScheme` is on (lower case, no colon). */
  blockedSchemes: string[];
};

export const DEFAULT_BLOCKED_SCHEMES = [
  'javascript',
  'data',
  'vbscript',
  'file',
];

/** Characters browsers ignore inside a scheme (`java\tscript:`), as TipTap strips them. */
// eslint-disable-next-line no-control-regex
const IGNORED = /[\x00-\x20\s]/g;
const SCHEME = /^([a-z][a-z0-9+.-]*):/i;

/** The lower-case scheme of `url`, or null for one without (relative, `<guid>`). */
export function schemeOf(url: string | null | undefined): string | null {
  const match = SCHEME.exec(String(url ?? '').replace(IGNORED, ''));
  return match ? match[1]!.toLowerCase() : null;
}

/** An `isAllowedUri` that lets everything through but the blocked schemes. */
export function anySchemeAllowed(
  blockedSchemes: readonly string[] = DEFAULT_BLOCKED_SCHEMES
): (url: string) => boolean {
  const blocked = new Set(blockedSchemes.map((s) => String(s).toLowerCase()));
  return (url) => {
    const scheme = schemeOf(url);
    return scheme === null || !blocked.has(scheme);
  };
}

/** A `scheme://…` word, as InfiniKan's APP_LINK_IN_TEXT_SOURCE. */
const APP_LINK = /[a-z][a-z0-9+.-]*:\/\/[^\s<>"'`]+/gi;
/** Sentence punctuation after a link, left out of it. */
const TRAILING = /[.,;:!?'")\]}]+$/;

type PluginOptions = {
  type: MarkType;
  isAllowed: (url: string) => boolean;
  shouldAutoLink: (url: string) => boolean;
};

/** `[from, to)` ranges of the app links in a textblock, trailing punctuation dropped. */
const appLinksIn = (block: PMNode, blockPos: number) => {
  const links: { from: number; to: number; href: string }[] = [];
  const text = block.textBetween(0, block.content.size, undefined, ' ');
  for (const match of text.matchAll(APP_LINK)) {
    const href = match[0].replace(TRAILING, '');
    if (!href.includes('://') || /:\/\/$/.test(href)) continue;
    const from = blockPos + 1 + match.index!;
    links.push({ from, to: from + href.length, href });
  }
  return links;
};

const canLink = (
  doc: PMNode,
  { from, to, href }: { from: number; to: number; href: string },
  { type, isAllowed, shouldAutoLink }: PluginOptions
) => {
  if (!isAllowed(href) || !shouldAutoLink(href)) return false;
  if (doc.rangeHasMark(from, to, type)) return false;
  // Not across code: TipTap's autolink skips code marks and code blocks too.
  let code = false;
  doc.nodesBetween(from, to, (node) => {
    if (node.type.spec.code || node.marks.some((m) => m.type.spec.code)) {
      code = true;
    }
  });
  return !code;
};

/**
 * Links typed and pasted app links. Typing links the word when a space (or a
 * new paragraph) follows it, like TipTap's autolink; a paste links every app
 * link it brought in.
 */
export function anySchemeAutolink(options: PluginOptions): Plugin {
  return new Plugin({
    key: new PluginKey('anySchemeAutolink'),
    appendTransaction: (transactions, oldState, newState) => {
      const docChanged =
        transactions.some((tr) => tr.docChanged) &&
        !oldState.doc.eq(newState.doc);
      if (
        !docChanged ||
        transactions.some((tr) => tr.getMeta('preventAutolink')) ||
        transactions.some(isHistoryTransaction)
      ) {
        return null;
      }
      const pasted = transactions.some(
        (tr: Transaction) => tr.getMeta('uiEvent') === 'paste'
      );
      const transform = combineTransactionSteps(oldState.doc, [
        ...transactions,
      ]);
      const { tr } = newState;
      const done = new Set<number>();

      getChangedRanges(transform).forEach(({ newRange }) => {
        const from = Math.max(0, newRange.from - 1);
        const to = Math.min(newState.doc.content.size, newRange.to + 1);
        newState.doc.nodesBetween(from, to, (node, pos) => {
          if (!node.isTextblock) return true;
          if (node.type.spec.code) return false;
          const end = pos + node.nodeSize - 1;
          appLinksIn(node, pos).forEach((link) => {
            if (done.has(link.from)) return;
            if (pasted) {
              if (link.to < newRange.from || link.from > newRange.to) return;
            } else {
              // Typed: the change ends with the space after the link (past
              // any punctuation), or with a new paragraph after it, as
              // TipTap's autolink looks only at the last word typed.
              const rest = newState.doc.textBetween(
                link.to,
                end,
                undefined,
                ' '
              );
              const space = /^[.,;:!?'")\]}]*\s/.exec(rest);
              if (space) {
                const at = link.to + space[0].length - 1;
                if (at < newRange.from || at !== newRange.to - 1) return;
              } else if (
                !/^[.,;:!?'")\]}]*$/.test(rest) ||
                newRange.to <= end ||
                newRange.from > end
              ) {
                return;
              }
            }
            if (!canLink(newState.doc, link, options)) return;
            done.add(link.from);
            tr.addMark(
              link.from,
              link.to,
              options.type.create({ href: link.href })
            );
          });
          return false;
        });
      });

      return tr.steps.length ? tr : null;
    },
  });
}

/** Pasting an app link over a selection links the selection, as TipTap does for web links. */
export function anySchemePasteLink(
  editor: Editor,
  options: PluginOptions
): Plugin {
  return new Plugin({
    key: new PluginKey('anySchemePasteLink'),
    props: {
      handlePaste: (view, _event, slice) => {
        if (view.state.selection.empty) return false;
        let text = '';
        slice.content.forEach((node) => {
          text += node.textContent;
        });
        text = text.trim();
        APP_LINK.lastIndex = 0;
        const match = text.match(new RegExp(`^${APP_LINK.source}$`, 'i'));
        if (!match || !options.isAllowed(text) || !options.shouldAutoLink(text))
          return false;
        return editor.commands.setMark(options.type, { href: text });
      },
    },
  });
}

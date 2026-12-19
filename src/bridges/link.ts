import type { Editor } from '@tiptap/core';
import Link, { type LinkOptions } from '@tiptap/extension-link';
import BridgeExtension from './base';
import { normalizeHref } from './normalizeHref';
import {
  anySchemeAllowed,
  anySchemeAutolink,
  anySchemePasteLink,
  DEFAULT_BLOCKED_SCHEMES,
  type AnySchemeLinkOptions,
} from './anySchemeLink';

type LinkEditorState = {
  isLinkActive: boolean;
  canSetLink: boolean;
  activeLink: string | undefined;
};

type LinkEditorInstance = {
  setLink: (link: string | null) => void;
};

declare module '../types/EditorBridge' {
  interface BridgeState extends LinkEditorState {}
  interface EditorBridge extends LinkEditorInstance {}
}

export enum LinkEditorActionType {
  SetLink = 'set-link',
}

type LinkMessage = {
  type: LinkEditorActionType.SetLink;
  payload: null | string;
};

/** Link option holding a `defaultProtocol` set with `configureExtension`. */
const CONFIGURED_PROTOCOL = 'tentapConfiguredProtocol';

/**
 * TipTap's Link defaults `defaultProtocol` to 'http', which autolinks keep
 * using as in 1.0, while typed links default to https. The merged options
 * cannot tell a configured 'http' from that default, so `configure` also
 * records an explicit protocol under its own key.
 */
const linkExtension = Link.extend<LinkOptions & AnySchemeLinkOptions>({
  addOptions() {
    return {
      ...(this.parent?.() as LinkOptions),
      allowAnyScheme: false,
      blockedSchemes: DEFAULT_BLOCKED_SCHEMES,
    };
  },
  addProseMirrorPlugins() {
    const plugins = this.parent?.() ?? [];
    if (!this.options.allowAnyScheme) return plugins;
    const options = {
      type: this.type,
      isAllowed: (url: string) =>
        this.options.isAllowedUri(url, {
          defaultValidate: anySchemeAllowed(this.options.blockedSchemes),
          protocols: this.options.protocols,
          defaultProtocol: this.options.defaultProtocol,
        }),
      shouldAutoLink: (url: string) => this.options.shouldAutoLink(url),
    };
    return [
      ...plugins,
      ...(this.options.autolink ? [anySchemeAutolink(options)] : []),
      ...(this.options.linkOnPaste
        ? [anySchemePasteLink(this.editor, options)]
        : []),
    ];
  },
}).configure({ openOnClick: false, autolink: true });
const configureLink = linkExtension.configure.bind(linkExtension);
/**
 * `allowAnyScheme` (data, so it crosses the bridge) stands for an
 * `isAllowedUri` that refuses only `blockedSchemes`: see anySchemeLink.ts.
 */
linkExtension.configure = (options = {}) => {
  const extra: Record<string, unknown> = {};
  if (typeof options.defaultProtocol === 'string') {
    extra[CONFIGURED_PROTOCOL] = options.defaultProtocol;
  }
  if (options.allowAnyScheme === true && !options.isAllowedUri) {
    extra.isAllowedUri = anySchemeAllowed(
      Array.isArray(options.blockedSchemes)
        ? options.blockedSchemes
        : DEFAULT_BLOCKED_SCHEMES
    );
  }
  return configureLink(Object.assign(extra, options));
};

/** The `defaultProtocol` configured with `LinkBridge.configureExtension`. */
const configuredProtocolOf = (editor: Editor): string | undefined => {
  const link = editor.extensionManager.extensions.find(
    (extension) => extension.name === Link.name
  );
  const configured: unknown = link?.options[CONFIGURED_PROTOCOL];
  return typeof configured === 'string' ? configured : undefined;
};

export const LinkBridge = new BridgeExtension<
  LinkEditorState,
  LinkEditorInstance,
  LinkMessage
>({
  tiptapExtension: linkExtension,
  onBridgeMessage: (editor, { type, payload }) => {
    // null means the user cancelled.
    if (type !== LinkEditorActionType.SetLink || payload === null) {
      return false;
    }

    const href = normalizeHref(payload, configuredProtocolOf(editor));
    const chain = editor.chain().focus().extendMarkRange('link');
    (href === '' ? chain.unsetLink() : chain.setLink({ href }))
      .setTextSelection(editor.state.selection.from)
      .run();
    return false;
  },
  extendEditorInstance: (sendBridgeMessage) => ({
    setLink: (link) =>
      sendBridgeMessage({
        type: LinkEditorActionType.SetLink,
        payload: link,
      }),
  }),
  extendEditorState: (editor) => ({
    canSetLink: !editor.state.selection.empty,
    isLinkActive: editor.isActive('link'),
    activeLink: editor.getAttributes('link').href,
  }),
});

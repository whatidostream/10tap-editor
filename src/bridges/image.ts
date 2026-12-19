import type { CommandProps } from '@tiptap/core';
import Image from '@tiptap/extension-image';
import { TextSelection } from '@tiptap/pm/state';
import BridgeExtension from './base';

type ImageEditorState = {};

type ImageEditorInstance = {
  setImage: (src: string) => void;
};

declare module '../types/EditorBridge' {
  interface BridgeState extends ImageEditorState {}
  interface EditorBridge extends ImageEditorInstance {}
}

export enum ImageEditorActionType {
  SetImage = 'set-image',
}

type ImageMessage = {
  type: ImageEditorActionType.SetImage;
  payload: string;
};

/**
 * Puts the caret right after the image the previous step inserted. A block
 * image that would end the document (or be followed by another non-text
 * block) gets an empty paragraph after it, in the same transaction, so the
 * next keystroke types below the image instead of replacing it (#273).
 */
const placeCaretAfterInsertedImage = ({ tr, dispatch }: CommandProps) => {
  const lastStep = tr.mapping.maps[tr.mapping.maps.length - 1];
  let end: number | undefined;
  lastStep?.forEach((_from, _to, _newFrom, newTo) => (end = newTo));
  if (end === undefined) return false;

  const $end = tr.doc.resolve(end);
  if ($end.nodeBefore?.type.name !== Image.name) return false;
  if (!dispatch) return true;

  if ($end.parent.inlineContent) {
    tr.setSelection(TextSelection.create(tr.doc, end));
    return true;
  }
  if (!$end.nodeAfter?.isTextblock) {
    const paragraph = tr.doc.type.schema.nodes.paragraph?.create();
    if (!paragraph) return false;
    tr.insert(end, paragraph);
  }
  tr.setSelection(TextSelection.create(tr.doc, end + 1));
  return true;
};

/**
 * TipTap's resize handles (`resize: { enabled: true }`) start on touchstart and
 * follow touchmove, but end, and commit the new size, only on mouseup, which a
 * touch never sends (its touchstart is preventDefault-ed): on a phone the
 * picture snapped back. A touch ending while a picture is being resized
 * sends that mouseup. Installed once per page, by the first resizable picture
 * drawn (inside the editor page: its own document).
 */
const touchEndsResize = new WeakSet<Document>();
const endResizeOnTouchEnd = (doc: Document | undefined) => {
  if (!doc || touchEndsResize.has(doc)) return;
  touchEndsResize.add(doc);
  const end = () => {
    if (doc.querySelector("[data-resize-state='true']")) {
      doc.dispatchEvent(
        new (doc.defaultView ?? globalThis).MouseEvent('mouseup')
      );
    }
  };
  doc.addEventListener('touchend', end);
  doc.addEventListener('touchcancel', end);
};

const imageExtension = Image.extend({
  addNodeView() {
    const nodeView = this.parent?.() ?? null;
    if (!nodeView) return null;
    const render: typeof nodeView = (props) => {
      endResizeOnTouchEnd(props.view?.dom.ownerDocument);
      return nodeView(props);
    };
    return render;
  },
}).configure({
  allowBase64: true,
});

export const ImageBridge = new BridgeExtension<
  ImageEditorState,
  ImageEditorInstance,
  ImageMessage
>({
  tiptapExtension: imageExtension,
  onBridgeMessage: (editor, message) => {
    if (message.type === ImageEditorActionType.SetImage) {
      editor
        .chain()
        .focus()
        .setImage({ src: message.payload })
        .command(placeCaretAfterInsertedImage)
        .run();
    }

    return false;
  },
  extendEditorInstance: (sendBridgeMessage) => ({
    setImage: (src: string) =>
      sendBridgeMessage({
        type: ImageEditorActionType.SetImage,
        payload: src,
      }),
  }),
  extendEditorState: () => ({}),
  // The separator rule keeps user `img` styles off ProseMirror's hidden
  // cursor helper after inline images (#291). The `[data-resize-*]` rules
  // style TipTap's resize handles (`configureExtension({ resize: { enabled:
  // true } })`, plain data, so it crosses the bridge): shown on a selected
  // picture or while it is being resized, big enough for a finger, and
  // `touch-action: none` so dragging one resizes instead of scrolling.
  extendCSS: `
  img {
    height: auto;
    max-width: 100%;
  }

  img.ProseMirror-selectednode {
    outline: 3px solid #68cef8;
  }

  [data-resize-container].ProseMirror-selectednode img {
    outline: 3px solid #68cef8;
  }

  [data-resize-container][data-node='image'],
  [data-resize-container][data-node='image'] [data-resize-wrapper] {
    max-width: 100%;
  }

  [data-resize-handle] {
    display: none;
    z-index: 2;
    box-sizing: border-box;
    touch-action: none;
  }

  .ProseMirror-selectednode [data-resize-handle],
  [data-resize-state='true'] [data-resize-handle] {
    display: block;
  }

  [data-resize-handle='top-left'],
  [data-resize-handle='top-right'],
  [data-resize-handle='bottom-left'],
  [data-resize-handle='bottom-right'] {
    width: 24px;
    height: 24px;
    border-radius: 50%;
    background: #68cef8;
    border: 2px solid #ffffff;
    box-shadow: 0 0 2px rgba(0, 0, 0, 0.5);
  }

  [data-resize-handle='top-left'] { transform: translate(-40%, -40%); }
  [data-resize-handle='top-right'] { transform: translate(40%, -40%); }
  [data-resize-handle='bottom-left'] { transform: translate(-40%, 40%); }
  [data-resize-handle='bottom-right'] { transform: translate(40%, 40%); }

  [data-resize-handle='top'],
  [data-resize-handle='bottom'] {
    height: 10px;
  }

  [data-resize-handle='left'],
  [data-resize-handle='right'] {
    width: 10px;
  }

  img.ProseMirror-separator {
    padding: 0 !important;
    margin: 0 !important;
    border: none !important;
    border-radius: 0 !important;
    outline: none !important;
    box-shadow: none !important;
    background: none !important;
  }
  `,
});

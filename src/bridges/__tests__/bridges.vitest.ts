import { Editor, type AnyExtension } from '@tiptap/core';
import { NodeSelection, TextSelection } from '@tiptap/pm/state';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  FIXTURE_MESSAGE_ID,
  getWireFixture,
  wireFixtures,
} from '../../__fixtures__/wire';
import type BridgeExtension from '../base';
import { CoreBridge, CoreEditorActionType } from '../core';
import { blueBackgroundPlugin } from '../HighlightSelection';
import { ImageBridge } from '../image';
import { LinkBridge } from '../link';
import { PlaceholderBridge } from '../placeholder';
import { TenTapStartKit } from '../StarterKit';

type Message = { type: string; payload?: unknown };

const editors: Editor[] = [];

/** The bridges' extensions, shared dependencies (textStyle, listItem) once. */
const extensionsOf = (bridges: BridgeExtension[]): AnyExtension[] => {
  const byName = new Map<string, AnyExtension>();
  bridges
    .flatMap((bridge) =>
      bridge.configureTiptapExtensionsOnRunTime(
        bridge.config,
        bridge.extendConfig
      )
    )
    .forEach((extension) => {
      if (extension && !byName.has(extension.name)) {
        byName.set(extension.name, extension);
      }
    });
  return [...byName.values()];
};

/** A tiptap editor wired to `bridges` the way the web runtime does it. */
const createEditor = (
  content: string,
  {
    bridges = TenTapStartKit,
    extensions = extensionsOf(bridges),
    ...options
  }: {
    bridges?: BridgeExtension[];
    extensions?: AnyExtension[];
  } & Partial<Editor['options']> = {}
) => {
  const element = document.createElement('div');
  document.body.appendChild(element);
  const editor = new Editor({ element, extensions, content, ...options });
  editors.push(editor);

  const replies: Message[] = [];
  const dispatch = (message: Message) =>
    bridges.forEach((bridge) =>
      bridge.onBridgeMessage?.(editor, message, (reply) => replies.push(reply))
    );
  const state = () =>
    Object.assign(
      {},
      ...bridges.map((bridge) => bridge.extendEditorState?.(editor))
    ) as Record<string, unknown>;
  return { editor, dispatch, replies, state };
};

afterEach(() => {
  editors.splice(0).forEach((editor) => {
    editor.view.dom.parentElement?.remove();
    editor.destroy();
  });
});

describe('web halves of the bridges', () => {
  const commands = wireFixtures.filter(
    (fixture) =>
      fixture.direction === 'native-to-web' &&
      fixture.kind === 'message' &&
      fixture.enum !== undefined
  );

  it.each(commands.map((fixture) => [fixture.id, fixture] as const))(
    'handles %s',
    (_id, fixture) => {
      const { dispatch, replies, state } = createEditor(
        '<ul><li><p>Hello</p></li><li><p>World</p></li></ul>'
      );

      expect(() => dispatch(fixture.message)).not.toThrow();
      expect(() => state()).not.toThrow();
      if (fixture.rpc) {
        expect(replies).toHaveLength(1);
        expect(replies[0]!.payload).toMatchObject({
          messageId: FIXTURE_MESSAGE_ID,
        });
      } else {
        expect(replies).toEqual([]);
      }
    }
  );

  it('answers RPCs with the reply types of the fixtures', () => {
    const { dispatch, replies } = createEditor('<p>Hello</p>');

    dispatch(getWireFixture('core.get-html').message);
    dispatch(getWireFixture('core.get-text').message);
    dispatch(getWireFixture('core.get-json').message);
    dispatch(getWireFixture('core.get-selected-text.range').message);

    expect(replies).toEqual([
      getWireFixture('core.send-html-back').message,
      getWireFixture('core.send-text-back').message,
      getWireFixture('core.send-json-back').message,
      getWireFixture('core.send-selected-text-back').message,
    ]);
  });
});

describe('CoreBridge (web)', () => {
  it('collapses whitespace by default and keeps it with parseOptions (#327)', () => {
    const { editor, dispatch } = createEditor('<p></p>');
    const html = '<p>a  b   c</p>';

    dispatch({ type: 'set-content', payload: { content: html } });
    expect(editor.getHTML()).toBe('<p>a b c</p>');

    dispatch({
      type: 'set-content',
      payload: { content: html, parseOptions: { preserveWhitespace: 'full' } },
    });
    expect(editor.getText()).toBe('a  b   c');
  });

  it('applies the editor parseOptions to later setContent calls', () => {
    const { editor, dispatch } = createEditor('<p></p>', {
      parseOptions: { preserveWhitespace: 'full' },
    });

    dispatch({ type: 'set-content', payload: { content: '<p>a  b</p>' } });

    expect(editor.getText()).toBe('a  b');
  });

  it.each([
    [
      '<span>Text with   multiple   spaces</span>',
      'Text with   multiple   spaces',
    ],
    ['Hello <span>world</span>', 'Hello world'],
  ])(
    'parses inline-only HTML %s with preserveWhitespace full',
    (html, text) => {
      const perCall = createEditor('<p></p>');
      perCall.dispatch({
        type: 'set-content',
        payload: {
          content: html,
          parseOptions: { preserveWhitespace: 'full' },
        },
      });
      const editorLevel = createEditor('<p></p>', {
        parseOptions: { preserveWhitespace: 'full' },
      });
      editorLevel.dispatch({ type: 'set-content', payload: { content: html } });

      for (const { editor } of [perCall, editorLevel]) {
        expect(editor.getHTML()).toBe(`<p>${text}</p>`);
      }
    }
  );

  it('emits an update unless emitUpdate is false', () => {
    const { editor, dispatch } = createEditor('<p>a</p>');
    const onUpdate = vi.fn();
    editor.on('update', onUpdate);

    dispatch({ type: 'set-content', payload: { content: '<p>b</p>' } });
    dispatch({
      type: 'set-content',
      payload: { content: '<p>c</p>', emitUpdate: false },
    });

    expect(onUpdate).toHaveBeenCalledTimes(1);
    expect(editor.getHTML()).toBe('<p>c</p>');
  });

  it('inserts content at the cursor, replacing the selection (#62)', () => {
    const { editor, dispatch } = createEditor('<p>Hello world</p>');
    editor.commands.setTextSelection({ from: 7, to: 12 });

    dispatch({
      type: 'insert-content',
      payload: { content: '<strong>there</strong>' },
    });
    dispatch({ type: 'insert-content', payload: { content: '!' } });

    expect(editor.getHTML()).toBe('<p>Hello <strong>there!</strong></p>');
  });

  describe('get-selected-text (#338)', () => {
    const selectedText = (
      content: string,
      payload: object,
      selection?: { from: number; to: number }
    ) => {
      const { editor, dispatch, replies } = createEditor(content);
      if (selection) editor.commands.setTextSelection(selection);
      dispatch({
        type: CoreEditorActionType.GetSelectedText,
        payload: { ...payload, messageId: 'id' },
      });
      return replies[0];
    };

    it('reads the live selection', () => {
      expect(
        selectedText('<p>Hello world</p>', {}, { from: 7, to: 12 })
      ).toEqual({
        type: 'send-selected-text-back',
        payload: { content: 'world', messageId: 'id' },
      });
    });

    it('joins blocks with a newline', () => {
      const reply = selectedText('<p>Hello</p><p>world</p>', {
        range: { from: 1, to: 13 },
      });
      expect(reply?.payload).toMatchObject({ content: 'Hello\nworld' });
    });

    it('separates list items with a single newline', () => {
      const reply = selectedText(
        '<ul><li><p>alpha</p></li><li><p>beta</p></li></ul>',
        {
          range: { from: 3, to: 16 },
        }
      );
      expect(reply?.payload).toMatchObject({ content: 'alpha\nbeta' });
    });

    it('separates nested lists and blockquotes with a single newline', () => {
      const content =
        '<ul><li><p>alpha</p><ul><li><p>beta</p></li></ul></li></ul>' +
        '<blockquote><p>gamma</p></blockquote>';
      const { editor } = createEditor(content);
      const reply = selectedText(content, {
        range: { from: 0, to: editor.state.doc.content.size },
      });
      expect(reply?.payload).toMatchObject({ content: 'alpha\nbeta\ngamma' });
    });

    it('renders hard breaks as newlines, as getText does', () => {
      const reply = selectedText('<p>Hello<br>world</p>', {
        range: { from: 1, to: 12 },
      });
      expect(reply?.payload).toMatchObject({ content: 'Hello\nworld' });
    });

    it('clamps and orders the range', () => {
      const reply = selectedText('<p>Hello</p>', {
        range: { from: 500, to: -3 },
      });
      expect(reply?.payload).toMatchObject({ content: 'Hello' });
    });

    it('is empty for a collapsed selection', () => {
      expect(selectedText('<p>Hello</p>', {})?.payload).toMatchObject({
        content: '',
      });
    });
  });

  it('keeps other editorProps when updating the scroll threshold', () => {
    const handleScrollToSelection = vi.fn(() => false);
    const { editor, dispatch } = createEditor('<p>a</p>', {
      editorProps: { handleScrollToSelection },
    });

    dispatch(getWireFixture('core.update-scroll-threshold-and-margin').message);

    expect(editor.options.editorProps).toMatchObject({
      handleScrollToSelection,
      scrollThreshold: { top: 0, bottom: 44, right: 0, left: 0 },
      scrollMargin: { top: 0, bottom: 44, right: 0, left: 0 },
    });
  });

  it('scrolls the selection into view again when the focused threshold changes', () => {
    const { editor, dispatch } = createEditor('<p>a</p>');
    const viewDispatch = vi.spyOn(editor.view, 'dispatch');
    const scrolled = () =>
      viewDispatch.mock.calls.filter(([tr]) => tr.scrolledIntoView).length;
    const message = getWireFixture(
      'core.update-scroll-threshold-and-margin'
    ).message;

    dispatch(message);
    expect(scrolled()).toBe(0);

    vi.spyOn(editor.view, 'hasFocus').mockReturnValue(true);
    dispatch(message);
    expect(scrolled()).toBe(1);
  });

  it('reports focus from the document focus events', () => {
    const { editor, state } = createEditor('<p>a</p>');

    expect(state().isFocused).toBe(false);
    editor.view.dom.dispatchEvent(new FocusEvent('focus'));
    expect(state().isFocused).toBe(true);
    editor.view.dom.dispatchEvent(new FocusEvent('blur'));
    expect(state().isFocused).toBe(false);
  });

  it('reports the core state', () => {
    const { editor, state } = createEditor('<p>a</p>', {
      bridges: [CoreBridge],
    });
    editor.setEditable(false);

    expect(state()).toEqual({
      isFocused: false,
      isReady: true,
      selection: { from: 1, to: 1 },
      // InfiniKan fork: the selected text rides in the core state.
      selectedText: '',
      editable: false,
      empty: false,
    });
  });
});

describe('LinkBridge (web)', () => {
  const setLink = (
    payload: string | null,
    bridges: BridgeExtension[] = TenTapStartKit
  ) => {
    const { editor, dispatch } = createEditor('<p>Hello</p>', { bridges });
    editor.commands.setTextSelection({ from: 1, to: 6 });
    dispatch({ type: 'set-link', payload });
    return editor.getHTML();
  };

  it('adds https to links typed without a protocol (#255)', () => {
    expect(setLink('www.google.com')).toContain(
      'href="https://www.google.com"'
    );
  });

  it('keeps links that have a protocol', () => {
    expect(setLink('mailto:a@b.co')).toContain('href="mailto:a@b.co"');
  });

  it.each(['ftp', 'http'])(
    'uses a configured defaultProtocol %s',
    (protocol) => {
      const bridges = TenTapStartKit.map((bridge) =>
        bridge === LinkBridge
          ? LinkBridge.configureExtension({
              openOnClick: false,
              autolink: true,
              defaultProtocol: protocol,
            })
          : bridge
      );
      expect(setLink('example.com', bridges)).toContain(
        `href="${protocol}://example.com"`
      );
    }
  );

  it('removes the link for an empty value and ignores null', () => {
    const { editor, dispatch } = createEditor(
      '<p><a href="https://a.b">Hello</a></p>'
    );
    editor.commands.setTextSelection(3);

    dispatch({ type: 'set-link', payload: null });
    expect(editor.getHTML()).toContain('href="https://a.b"');
    dispatch({ type: 'set-link', payload: '  ' });
    expect(editor.getHTML()).toBe('<p>Hello</p>');
  });
});

describe('LinkBridge allowAnyScheme (InfiniKan fork)', () => {
  const anyScheme = (config: Record<string, unknown> = {}) =>
    TenTapStartKit.map((bridge) =>
      bridge === LinkBridge
        ? LinkBridge.configureExtension({ allowAnyScheme: true, ...config })
        : bridge
    );
  const type = (editor: Editor, text: string) => {
    for (const ch of text) {
      editor.view.dispatch(editor.state.tr.insertText(ch));
    }
  };
  const BEAR = 'bear://x-callback-url/open-note?id=1';
  /** jsdom has no ClipboardEvent, which EditorView.pasteText builds. */
  const paste = (editor: Editor, text: string) => {
    const g = globalThis as { ClipboardEvent?: unknown };
    g.ClipboardEvent ??= class extends Event {
      clipboardData = null;
    };
    editor.view.pasteText(text);
  };
  const GUID = '0b5f2c1e-1234-4abc-9def-0123456789ab';

  it('is off by default: unknown schemes are dropped and not autolinked', () => {
    const { editor } = createEditor(`<p><a href="${BEAR}">n</a></p>`);
    expect(editor.getHTML()).not.toContain('bear://');
    editor.commands.setContent('<p></p>');
    editor.commands.focus('end');
    type(editor, `${BEAR} `);
    expect(editor.getHTML()).not.toContain('<a');
  });

  it('keeps any scheme read from content, but never blocked ones', () => {
    const { editor } = createEditor(
      `<p><a href="${BEAR}">a</a> <a href="javascript:alert(1)">b</a> ` +
        `<a href="java\tscript:alert(1)">c</a> <a href="${GUID}.pdf">d</a> ` +
        `<a href="${GUID}">e</a></p>`,
      { bridges: anyScheme() }
    );
    const html = editor.getHTML();
    expect(html).toContain(`href="${BEAR}"`);
    expect(html).not.toContain('javascript');
    expect(html).not.toContain('script:');
    expect(html).toContain(`href="${GUID}.pdf"`);
    expect(html).toContain(`href="${GUID}"`);
  });

  it('autolinks a typed unknown scheme on the space after it', () => {
    const { editor } = createEditor('<p></p>', { bridges: anyScheme() });
    editor.commands.focus('end');
    type(editor, `see ${BEAR}`);
    expect(editor.getHTML()).not.toContain('<a');
    type(editor, '. ');
    expect(editor.getHTML()).toContain(`href="${BEAR}"`);
    expect(editor.getHTML()).toContain('</a>. ');
  });

  it('does not autolink a typed blocked scheme', () => {
    const { editor } = createEditor('<p></p>', { bridges: anyScheme() });
    editor.commands.focus('end');
    type(editor, 'javascript://alert(1) data://x file:///etc/passwd ');
    expect(editor.getHTML()).not.toContain('<a');
  });

  it('honours a configured blockedSchemes list', () => {
    const { editor } = createEditor('<p></p>', {
      bridges: anyScheme({ blockedSchemes: ['bear'] }),
    });
    editor.commands.focus('end');
    type(editor, `${BEAR} things:///show `);
    expect(editor.getHTML()).not.toContain('href="bear:');
    expect(editor.getHTML()).toContain('href="things:///show"');
  });

  it('links pasted app links, and a pasted app link over a selection', () => {
    const { editor } = createEditor('<p>Hello</p>', { bridges: anyScheme() });
    editor.commands.focus('end');
    paste(editor, ` ${BEAR} and javascript://x`);
    expect(editor.getHTML()).toContain(`href="${BEAR}"`);
    expect(editor.getHTML()).not.toContain('href="javascript');

    editor.commands.setTextSelection({ from: 1, to: 6 });
    paste(editor, 'obsidian://open?vault=v');
    expect(editor.getHTML()).toContain(
      'href="obsidian://open?vault=v">Hello</a>'
    );
  });

  it('sets typed links of any scheme, and refuses blocked ones', () => {
    const { editor, dispatch } = createEditor('<p>Hello</p>', {
      bridges: anyScheme(),
    });
    editor.commands.setTextSelection({ from: 1, to: 6 });
    dispatch({ type: 'set-link', payload: BEAR });
    expect(editor.getHTML()).toContain(`href="${BEAR}"`);
    editor.commands.setTextSelection({ from: 1, to: 6 });
    dispatch({ type: 'set-link', payload: GUID });
    expect(editor.getHTML()).toContain(`href="${GUID}"`);
    editor.commands.unsetAllMarks();
    editor.commands.setContent('<p>Hello</p>');
    editor.commands.setTextSelection({ from: 1, to: 6 });
    dispatch({ type: 'set-link', payload: 'javascript:alert(1)' });
    expect(editor.getHTML()).not.toContain('javascript');
  });

  it('still links web addresses through linkify', () => {
    const { editor } = createEditor('<p></p>', { bridges: anyScheme() });
    editor.commands.focus('end');
    type(editor, 'https://example.com ');
    expect(editor.getHTML()).toContain('href="https://example.com"');
  });
});

describe('ImageBridge resize (InfiniKan fork)', () => {
  const resizable = TenTapStartKit.map((bridge) =>
    bridge === ImageBridge
      ? ImageBridge.configureExtension({
          allowBase64: true,
          inline: true,
          resize: {
            enabled: true,
            directions: [
              'top-left',
              'top-right',
              'bottom-left',
              'bottom-right',
            ],
            minWidth: 40,
            minHeight: 20,
            alwaysPreserveAspectRatio: true,
          },
        })
      : bridge
  );

  it('draws corner handles and keeps a width through the round trip', () => {
    const { editor } = createEditor(
      '<p>Look <img src="a.png" alt="A" width="120"> here</p>',
      { bridges: resizable }
    );
    const container = editor.view.dom.querySelector('[data-resize-container]');
    expect(container).not.toBeNull();
    expect(
      Array.from(container!.querySelectorAll('[data-resize-handle]')).map(
        (h) => (h as HTMLElement).dataset.resizeHandle
      )
    ).toEqual(['top-left', 'top-right', 'bottom-left', 'bottom-right']);
    expect(editor.getHTML()).toContain('width="120"');

    // What the handle's drag commits.
    editor.commands.setNodeSelection(6);
    editor.commands.updateAttributes('image', { width: 200, height: 100 });
    expect(editor.getHTML()).toContain('width="200"');
    expect(editor.state.doc.firstChild!.child(1).attrs.width).toBe(200);
  });

  it('ends a resize, and commits the size, when the touch ends', () => {
    const { editor } = createEditor(
      '<p>Look <img src="a.png" alt="A" width="120"> here</p>',
      { bridges: resizable }
    );
    const img = editor.view.dom.querySelector(
      'img[src="a.png"]'
    ) as HTMLElement;
    // jsdom lays nothing out: the drawn size is the style the drag sets.
    Object.defineProperty(img, 'offsetWidth', {
      get: () => parseFloat(img.style.width) || 120,
    });
    Object.defineProperty(img, 'offsetHeight', {
      get: () => parseFloat(img.style.height) || 90,
    });
    const handle = editor.view.dom.querySelector(
      '[data-resize-handle="bottom-right"]'
    )!;
    const touch = (type: string, x: number, y: number, target: EventTarget) => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      const touches = type === 'touchend' ? [] : [{ clientX: x, clientY: y }];
      Object.defineProperty(event, 'touches', { value: touches });
      target.dispatchEvent(event);
    };
    touch('touchstart', 200, 200, handle);
    touch('touchmove', 140, 155, document);
    expect(img.style.width).toBe('60px');
    touch('touchend', 140, 155, document);
    expect(editor.getHTML()).toContain('width="60"');
    const container = editor.view.dom.querySelector(
      '[data-resize-container]'
    ) as HTMLElement;
    expect(container.dataset.resizeState).toBe('false');
  });

  it('styles the handles: hidden until the picture is selected', () => {
    expect(ImageBridge.extendCSS).toContain('[data-resize-handle]');
    expect(ImageBridge.extendCSS).toContain('touch-action: none');
  });
});

describe('ImageBridge (web)', () => {
  const setImage = (content: string, position: number) => {
    const { editor, dispatch } = createEditor(content);
    editor.commands.setTextSelection(position);
    dispatch(getWireFixture('image.set').message);
    return editor;
  };
  const src = 'https://10play.dev/logo.png';

  it('adds a paragraph after an image that ends the document (#273)', () => {
    const editor = setImage('<p>Hello</p><p></p>', 8);

    expect(editor.getHTML()).toBe(`<p>Hello</p><img src="${src}"><p></p>`);
    const { selection } = editor.state;
    expect(selection).toBeInstanceOf(TextSelection);
    expect(selection.$from.parent.type.name).toBe('paragraph');
    expect(selection.$from.nodeBefore).toBeNull();

    editor.commands.insertContent('typed');
    expect(editor.getHTML()).toBe(`<p>Hello</p><img src="${src}"><p>typed</p>`);
  });

  it('reuses the paragraph that already follows the image', () => {
    const editor = setImage('<p>Hello</p><p>World</p>', 6);

    expect(editor.getHTML()).toBe(`<p>Hello</p><img src="${src}"><p>World</p>`);
    expect(editor.state.selection.$from.parent.textContent).toBe('World');
    expect(editor.state.selection).not.toBeInstanceOf(NodeSelection);
  });

  it('adds no paragraph for inline images', () => {
    const inline = TenTapStartKit.map((bridge) =>
      bridge === ImageBridge
        ? ImageBridge.configureExtension({ inline: true })
        : bridge
    );
    const { editor, dispatch } = createEditor('<p>Hello</p>', {
      bridges: inline,
    });
    editor.commands.setTextSelection(6);
    dispatch(getWireFixture('image.set').message);

    expect(editor.getHTML()).toBe(`<p>Hello<img src="${src}"></p>`);
    expect(editor.state.selection.from).toBe(7);
  });

  it('resets user image styles on the ProseMirror separator (#291)', () => {
    expect(ImageBridge.extendCSS).toMatch(
      /img\.ProseMirror-separator\s*{[^}]*padding: 0 !important/
    );
    expect(ImageBridge.extendCSS).toContain('img.ProseMirror-selectednode {');
    expect(ImageBridge.extendCSS).not.toContain('img &');
  });
});

describe('PlaceholderBridge (web)', () => {
  it('redraws with the new placeholder', () => {
    const { editor, dispatch } = createEditor('');
    const placeholder = () =>
      editor.view.dom
        .querySelector('[data-placeholder]')
        ?.getAttribute('data-placeholder');

    dispatch(getWireFixture('placeholder.set').message);
    expect(placeholder()).toBe('Write it\'s "here"');
    dispatch({ type: 'set-placeholder', payload: 'Other' });
    expect(placeholder()).toBe('Other');
    expect(editor.can().undo()).toBe(false);
  });

  it('starts from a configured placeholder and can still change it', () => {
    const bridges = TenTapStartKit.map((bridge) =>
      bridge === PlaceholderBridge
        ? PlaceholderBridge.configureExtension({ placeholder: 'Configured' })
        : bridge
    );
    const { editor, dispatch } = createEditor('', { bridges });
    const placeholder = () =>
      editor.view.dom
        .querySelector('[data-placeholder]')
        ?.getAttribute('data-placeholder');

    expect(placeholder()).toBe('Configured');
    dispatch({ type: 'set-placeholder', payload: 'Changed' });
    expect(placeholder()).toBe('Changed');
  });
});

describe('blueBackgroundPlugin', () => {
  it('decorates the selection', () => {
    const { editor } = createEditor('<p>Hello</p>', {
      extensions: [...extensionsOf(TenTapStartKit), blueBackgroundPlugin],
    });

    editor.commands.setTextSelection({ from: 1, to: 3 });
    expect(
      editor.view.dom.querySelector('.highlight-background')?.textContent
    ).toBe('He');
    editor.commands.setTextSelection(2);
    expect(editor.view.dom.querySelector('.highlight-background')).toBeNull();
  });
});

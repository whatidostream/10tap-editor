// @ts-nocheck: COPY of InfiniKan apps/shared/src/editor/mermaidCodeBlock.ts (the fork builds alone; InfiniKan's tsconfig, not this one's noUncheckedIndexedAccess, checks it); keep in step:
// the InfiniKan unit test mermaid-rich-text compares the two.
/* eslint-disable */
/**
 * Mermaid in the RICH-TEXT editors (plans/editor-item-links-diagrams-images.md, I4):
 * a ```mermaid code block is shown as its diagram, drawn as the Preview draws it
 * (the app's Mermaid loader, shared mermaidInit, contentDom's cache), with its
 * source a click away.
 *
 * The block stays TipTap's own `codeBlock` node (language `mermaid`): this only
 * gives it a different VIEW, through a ProseMirror plugin's nodeViews, so the
 * markdown converters see nothing new and the fence is saved exactly as written.
 * Other code blocks keep the default view (the plugin returns none for them).
 *
 *   ┌──────────────────────── [Edit] ┐   Edit (or a click on the diagram, or the
 *   │        (the diagram)            │   caret arriving in the block) shows the
 *   └─────────────────────────────────┘   source under it, editable as any code
 *   ```mermaid … ```  (hidden)            block; the diagram follows the typing.
 *                                         Done (or a click on the diagram again)
 *                                         hides it and puts the caret after.
 *
 * A diagram Mermaid can't read shows its source, open, under a short note.
 *
 * Shared code imports nothing (not even other shared files): the app passes
 * TipTap's Extension and ProseMirror's Plugin, PluginKey and TextSelection, its
 * document and its Mermaid loader, and may pass contentDom's mermaidSvg so the
 * drawing comes from the Preview's cache. The phone's rich text is the TenTap
 * fork's page, which builds alone: it keeps a COPY of this file
 * (10tap-editor/src/bridges/mermaidCodeBlock.ts; unit mermaid-rich-text checks
 * it is in step).
 */

/* eslint-disable @typescript-eslint/no-explicit-any */

export interface MermaidCodeBlockDeps {
  /** TipTap's Extension (@tiptap/core or @tiptap/react). */
  Extension: any;
  /** ProseMirror's Plugin, PluginKey and TextSelection (@tiptap/pm/state). */
  Plugin: any;
  PluginKey: any;
  TextSelection: any;
  /** The page's document. */
  dom: { createElement(tag: string): any };
  /** The app's lazy Mermaid loader (the one the Preview uses). */
  loadMermaid: () => Promise<any>;
  /**
   * One diagram's SVG, rejecting on a diagram Mermaid can't read: contentDom's
   * mermaidSvg, so the Preview's cache is shared. Without it the block draws
   * with `loadMermaid` and a cache of its own.
   */
  renderSvg?: (text: string) => Promise<string>;
}

export interface MermaidCodeBlockOptions {
  labels: {
    /** The button that shows the source. */
    edit: string;
    /** The button that hides it again. */
    done: string;
    /** Said over the source of a diagram Mermaid can't draw. */
    error: string;
  };
  /** How long typing rests before the diagram is drawn again (ms). */
  redrawMs?: number;
}

/** The node view's marks, for tests and styles. */
export const MERMAID_BLOCK_ATTR = 'data-ik-mermaid-block';

export const MERMAID_CODE_BLOCK_CSS = `
.ik-mermaid-block { position: relative; margin: .5em 0; border-radius: 6px; }
.ik-mermaid-block__bar { position: absolute; top: 4px; right: 4px; z-index: 1; display: flex; gap: 4px; }
.ik-mermaid-block__bar[hidden], .ik-mermaid-block__bar button[hidden] { display: none; }
.ik-mermaid-block__bar button { display: inline-block; height: auto; min-height: 0; line-height: 1.4; font: inherit; font-size: .8em; margin: 0; padding: 1px 8px; border-radius: 4px; border: 1px solid rgba(127,127,127,.5); background: rgba(255,255,255,.9); color: #333; cursor: pointer; opacity: 0; transition: opacity .15s; }
.ik-mermaid-block:hover .ik-mermaid-block__bar button, .ik-mermaid-block--editing .ik-mermaid-block__bar button, .ik-mermaid-block__bar button:focus { opacity: 1; }
.ik-mermaid-block__drawing { background: #fff; text-align: center; padding: 12px; border-radius: 6px; cursor: pointer; min-height: 2em; }
.ik-mermaid-block__drawing svg { max-width: 100%; height: auto; }
.ik-mermaid-block__drawing[data-ik-mermaid="error"] { cursor: default; text-align: left; font-size: .85em; color: #b42318; background: rgba(248,81,73,.08); padding: 6px 10px; min-height: 0; }
.ik-mermaid-block__source { margin-top: 4px; }
.ik-mermaid-block__source[hidden] { display: none; }
`;

/** True for a code block holding a Mermaid diagram. */
export function isMermaidCodeBlock(node: any): boolean {
  return !!node && node.type && node.type.name === 'codeBlock' && String(node.attrs && node.attrs.language || '').toLowerCase() === 'mermaid';
}

const views = new WeakMap<any, MermaidBlockView>();

const ownSvgs = new Map<string, string>(); // diagram text → svg, without renderSvg
let ownSeq = 0;

function drawSvg(text: string, deps: MermaidCodeBlockDeps): Promise<string> {
  if (deps.renderSvg) return deps.renderSvg(text);
  const hit = ownSvgs.get(text);
  if (hit) return Promise.resolve(hit);
  return deps.loadMermaid().then((mermaid: any) => {
    ownSeq += 1;
    return mermaid.render(`ik-mermaid-block-${ownSeq}`, text);
  }).then((out: any) => {
    const svg = String(out && out.svg || '');
    ownSvgs.set(text, svg);
    return svg;
  });
}

class MermaidBlockView {
  dom: any;
  contentDOM: any;
  private node: any;
  private readonly view: any;
  private readonly getPos: () => number | undefined;
  private readonly deps: MermaidCodeBlockDeps;
  private readonly options: MermaidCodeBlockOptions;
  private readonly drawing: any;
  private readonly source: any;
  private readonly button: any;
  private editing = false;
  private drawn: string | null = null;
  private failed = false;
  private timer: any = null;

  constructor(node: any, view: any, getPos: () => number | undefined, deps: MermaidCodeBlockDeps, options: MermaidCodeBlockOptions) {
    this.node = node;
    this.view = view;
    this.getPos = getPos;
    this.deps = deps;
    this.options = options;
    const d = deps.dom;

    this.dom = d.createElement('div');
    this.dom.className = 'ik-mermaid-block';
    this.dom.setAttribute(MERMAID_BLOCK_ATTR, '');

    const bar = d.createElement('div');
    bar.className = 'ik-mermaid-block__bar';
    bar.setAttribute('contenteditable', 'false');
    this.button = d.createElement('button');
    this.button.type = 'button';
    this.button.setAttribute('data-ik-mermaid-toggle', '');
    this.button.addEventListener('mousedown', (e: any) => e.preventDefault());
    this.button.addEventListener('click', (e: any) => {
      e.preventDefault();
      if (this.editing) this.close(true);
      else this.open(true);
    });
    bar.appendChild(this.button);
    if (!view.editable) bar.hidden = true;

    this.drawing = d.createElement('div');
    this.drawing.className = 'ik-mermaid-block__drawing';
    this.drawing.setAttribute('contenteditable', 'false');
    // A tap (click) on the drawing shows the source, and hides it again: on a phone the
    // Done button may be scrolled out of sight with the top of a tall diagram.
    this.drawing.addEventListener('mousedown', (e: any) => {
      if (!this.view.editable || this.failed) return;
      e.preventDefault();
      if (this.editing) this.close(true);
      else this.open(true);
    });

    this.source = d.createElement('pre');
    this.source.className = 'ik-mermaid-block__source';
    const code = d.createElement('code');
    code.className = 'language-mermaid';
    this.source.appendChild(code);
    this.contentDOM = code;

    this.dom.appendChild(bar);
    this.dom.appendChild(this.drawing);
    this.dom.appendChild(this.source);
    views.set(this.dom, this);
    this.show(false);
    this.draw(node.textContent);
  }

  /** Show the source (and, asked by a click, put the caret at its start). */
  open(focus: boolean): void {
    this.show(true);
    if (!focus) return;
    const pos = this.getPos();
    if (typeof pos !== 'number') return;
    const { state } = this.view;
    this.view.dispatch(state.tr.setSelection(this.deps.TextSelection.create(state.doc, pos + 1)));
    this.view.focus();
  }

  /** Hide the source; with `moveOut`, the caret goes after the block. */
  close(moveOut: boolean): void {
    if (this.failed) return; // a diagram that can't be drawn keeps its source showing
    this.show(false);
    if (!moveOut) return;
    const pos = this.getPos();
    if (typeof pos !== 'number') return;
    const { state } = this.view;
    const after = Math.min(pos + this.node.nodeSize, state.doc.content.size);
    this.view.dispatch(state.tr.setSelection(this.deps.TextSelection.near(state.doc.resolve(after))));
    this.view.focus();
  }

  private show(editing: boolean): void {
    this.editing = editing || this.failed;
    this.source.hidden = !this.editing;
    this.dom.classList.toggle('ik-mermaid-block--editing', this.editing);
    this.button.textContent = this.editing ? this.options.labels.done : this.options.labels.edit;
    this.button.hidden = this.failed;
  }

  private draw(text: string): void {
    if (text === this.drawn) return;
    this.drawn = text;
    this.drawing.setAttribute('data-ik-mermaid', 'pending');
    drawSvg(text, this.deps).then((svg) => {
      if (this.drawn !== text) return;
      this.drawing.innerHTML = svg;
      this.drawing.setAttribute('data-ik-mermaid', 'done');
      if (this.failed) {
        this.failed = false;
        this.show(this.editing);
      }
    }, () => {
      if (this.drawn !== text) return;
      this.drawing.textContent = this.options.labels.error;
      this.drawing.setAttribute('data-ik-mermaid', 'error');
      this.failed = true;
      this.show(true);
    });
  }

  update(node: any): boolean {
    if (!isMermaidCodeBlock(node)) return false;
    this.node = node;
    if (this.timer) clearTimeout(this.timer);
    const text = node.textContent;
    this.timer = setTimeout(() => { this.timer = null; this.draw(text); }, this.options.redrawMs ?? 400);
    return true;
  }

  /** The source box is the editor's; the bar and the drawing are the view's own. */
  stopEvent(e: any): boolean {
    return !this.contentDOM.contains(e.target);
  }

  ignoreMutation(m: any): boolean {
    if (m.type === 'selection') return false;
    return !this.contentDOM.contains(m.target);
  }

  destroy(): void {
    if (this.timer) clearTimeout(this.timer);
    views.delete(this.dom);
  }
}

/**
 * The extension: add it to a rich-text editor beside StarterKit (whose
 * codeBlock it draws). Opens a block's source when the caret arrives in it.
 */
export function createMermaidCodeBlock(deps: MermaidCodeBlockDeps, options: MermaidCodeBlockOptions): any {
  const key = new deps.PluginKey('ikMermaidCodeBlock');
  return deps.Extension.create({
    name: 'ikMermaidCodeBlock',
    addProseMirrorPlugins() {
      return [new deps.Plugin({
        key,
        props: {
          nodeViews: {
            codeBlock: (node: any, view: any, getPos: any) => (isMermaidCodeBlock(node) ? new MermaidBlockView(node, view, getPos, deps, options) : null),
          },
        },
        view: () => ({
          update: (view: any, prev: any) => {
            if (prev && prev.selection && prev.selection.eq(view.state.selection) && prev.doc.eq(view.state.doc)) return;
            const $from = view.state.selection.$from;
            if (!isMermaidCodeBlock($from.parent) || $from.depth < 1) return;
            const blockView = views.get(view.nodeDOM($from.before()));
            if (blockView) blockView.open(false);
          },
        }),
      })];
    },
  });
}

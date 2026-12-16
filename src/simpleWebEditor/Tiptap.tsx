import React from 'react';
import { EditorContent } from '@tiptap/react';
import { useTenTap } from '../web/useTenTap';
import { boot } from '../web/runtime';
import { TenTapStartKit } from '../bridges/StarterKit';
import { SectionBridge } from '../bridges/section';

// InfiniKan: the section bridge (Writing view outline) rides along with the
// starter kit; useTenTap loads only the bridges the native side whitelisted.
const bridges = [...TenTapStartKit, SectionBridge];

export default function Tiptap() {
  const editor = useTenTap({ bridges });
  const { dynamicHeight } = boot().requireConfig();

  return (
    <EditorContent
      editor={editor}
      className={dynamicHeight ? 'tentap-root dynamic-height' : 'tentap-root'}
    />
  );
}

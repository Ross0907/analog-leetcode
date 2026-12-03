"use client";

import { useEffect, useRef } from 'react';
import { EditorState } from '@codemirror/state';
import { EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter, drawSelection } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { StreamLanguage, syntaxHighlighting, HighlightStyle, bracketMatching } from '@codemirror/language';
import { verilog } from '@codemirror/legacy-modes/mode/verilog';
import { tags } from '@lezer/highlight';

const dataTypes = new Set([
  'bit', 'byte', 'chandle', 'enum', 'event', 'int', 'integer', 'logic', 'longint', 'real', 'realtime', 'reg',
  'shortint', 'shortreal', 'string', 'struct', 'time', 'union', 'uwire', 'void', 'wire',
]);

const hdlLanguage = StreamLanguage.define<unknown>({
  ...verilog,
  token(stream, state) {
    const style = verilog.token(stream, state);
    const token = stream.current();
    if (style === 'meta') {
      if (token.startsWith('$')) return 'variableName.standard';
      // Let the Verilog mode read a comment that starts immediately after an operator.
      const commentStart = token.search(/\/[/*]/);
      if (commentStart > 0) stream.backUp(token.length - commentStart);
      return 'operator';
    }
    if (style === 'def') {
      if (token.startsWith('`')) return 'macroName';
      return token === '#' ? 'operator' : 'number';
    }
    if (style === 'keyword' && dataTypes.has(token)) return 'type';
    if (style !== null) return style;

    if (token === "'" && stream.match(/^[01xz](?![\w$])/i)) return 'number';
    if (token === '\\' && stream.match(/^\S+/)) return 'variable';
    if (/^[<>@]$/.test(token)) return 'operator';
    if (/^[,;:.']$/.test(token)) return 'punctuation';
    return null;
  },
});

const hdlHighlightStyle = HighlightStyle.define([
  { tag: tags.keyword, class: 'hdl-token-keyword' },
  { tag: tags.typeName, class: 'hdl-token-type' },
  { tag: tags.operator, class: 'hdl-token-operator' },
  { tag: tags.punctuation, class: 'hdl-token-punctuation' },
  { tag: tags.bracket, class: 'hdl-token-bracket' },
  { tag: tags.macroName, class: 'hdl-token-directive' },
  { tag: tags.standard(tags.variableName), class: 'hdl-token-system' },
  { tag: tags.number, class: 'hdl-token-literal' },
  { tag: tags.string, class: 'hdl-token-string' },
  { tag: tags.comment, class: 'hdl-token-comment' },
]);

const editorTheme = EditorView.theme({
  '&': { color: 'var(--text)', backgroundColor: 'var(--surface)', height: '100%', fontSize: '14px' },
  '.cm-scroller': { fontFamily: 'var(--font-geist-mono), monospace', overflow: 'auto', lineHeight: '1.55' },
  '.cm-content': { padding: '12px 0', minHeight: '100%', caretColor: 'var(--text)' },
  '.cm-gutters': { backgroundColor: 'var(--surface)', color: 'var(--text-muted)', borderRight: '1px solid var(--line)' },
  '.cm-lineNumbers .cm-gutterElement': { padding: '0 9px 0 8px', minWidth: '34px' },
  '.cm-line': { padding: '0 18px 0 10px' },
  '.cm-activeLine, .cm-activeLineGutter': { backgroundColor: 'light-dark(#4780c117, #94b9f020)' },
  '.cm-activeLineGutter': { color: 'var(--text)' },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--text)' },
  '&.cm-focused': { outline: 'none' },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground': {
    backgroundColor: 'light-dark(#dce8fa, #32455d)',
  },
  '&.cm-focused .cm-matchingBracket': { backgroundColor: 'light-dark(#cbe7df, #244a40)', outline: '1px solid light-dark(#27726a, #65bfad)' },
  '&.cm-focused .cm-nonmatchingBracket': { backgroundColor: 'light-dark(#f9dfe1, #552c31)', outline: '1px solid light-dark(#a43642, #ee8e97)' },
  '.hdl-token-keyword': { color: 'light-dark(#6b2390, #dfa5ff)' },
  '.hdl-token-type': { color: 'light-dark(#00635e, #8de3ce)' },
  '.hdl-token-operator': { color: 'light-dark(#16568d, #9edaff)' },
  '.hdl-token-punctuation, .hdl-token-bracket': { color: 'light-dark(#414e61, #becfe4)' },
  '.hdl-token-directive': { color: 'light-dark(#854415, #f8c680)' },
  '.hdl-token-system': { color: 'light-dark(#804583, #f2afd8)' },
  '.hdl-token-literal': { color: 'light-dark(#365f24, #b5de8e)' },
  '.hdl-token-string': { color: 'light-dark(#8e3c10, #f2bb9f)' },
  '.hdl-token-comment': { color: 'light-dark(#4f5a6d, #afbbca)', fontStyle: 'italic' },
});

export function HdlCodeEditor({ value, onChange, label, reveal, readOnly=false }: { value: string; onChange: (value: string) => void; label: string; reveal?: { line: number; revision: number }; readOnly?: boolean }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<EditorView | null>(null);
  const callbackRef = useRef(onChange);
  const initialRef = useRef(value);
  useEffect(() => { callbackRef.current = onChange; }, [onChange]);
  useEffect(() => {
    if (!containerRef.current) return;
    const state = EditorState.create({ doc: initialRef.current, extensions: [
      lineNumbers(), history(), drawSelection(), highlightActiveLine(), highlightActiveLineGutter(), bracketMatching(),
      keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
      hdlLanguage, editorTheme, syntaxHighlighting(hdlHighlightStyle),
      EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly),
      EditorView.cspNonce.of(document.querySelector<HTMLScriptElement>('script[nonce]')?.nonce ?? ''),
      EditorView.contentAttributes.of({ 'aria-label': label, 'aria-multiline': 'true', 'aria-readonly': String(readOnly), 'role': 'textbox', spellcheck: 'false' }),
      EditorView.updateListener.of(update => { if (update.docChanged) callbackRef.current(update.state.doc.toString()); }),
    ] });
    const view = new EditorView({ state, parent: containerRef.current });
    editorRef.current = view;
    return () => { view.destroy(); editorRef.current = null; };
  }, [label,readOnly]);
  useEffect(() => {
    const view = editorRef.current;
    if (view && view.state.doc.toString() !== value) view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: value } });
  }, [value]);
  useEffect(() => {
    const view=editorRef.current;
    if(view && reveal){const line=view.state.doc.line(Math.max(1,Math.min(view.state.doc.lines,reveal.line)));view.dispatch({selection:{anchor:line.from},effects:EditorView.scrollIntoView(line.from,{y:'center'})});view.focus();}
  },[reveal]);
  return <div ref={containerRef} style={{ height: '100%', minWidth: 0 }} />;
}

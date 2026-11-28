import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { json, jsonParseLinter } from "@codemirror/lang-json";
import { bracketMatching, HighlightStyle, indentOnInput, syntaxHighlighting } from "@codemirror/language";
import { linter, lintGutter } from "@codemirror/lint";
import { Annotation, Compartment, EditorState, Transaction } from "@codemirror/state";
import { EditorView, highlightActiveLine, keymap, lineNumbers } from "@codemirror/view";
import { tags } from "@lezer/highlight";
import { useLayoutEffect, useRef } from "react";

const external = Annotation.define<boolean>();
const highlighting = syntaxHighlighting(HighlightStyle.define([
  { tag: tags.propertyName, color: "var(--json-key)" },
  { tag: tags.string, color: "var(--json-string)" },
  { tag: [tags.number, tags.bool, tags.null], color: "var(--json-value)" },
]));

export default function JsonEditor({ value, disabled, onChange }: {
  value: string;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const editor = useRef<EditorView>();
  const editable = useRef(new Compartment());
  const props = useRef({ value, disabled, onChange });
  props.current = { value, disabled, onChange };

  useLayoutEffect(() => {
    const parent = container.current;
    if (!parent) return;
    const initial = props.current;
    const view = new EditorView({
      parent,
      state: EditorState.create({
        doc: initial.value,
        extensions: [
          json(), lineNumbers(), highlightActiveLine(), bracketMatching(), indentOnInput(),
          history(), keymap.of([...defaultKeymap, ...historyKeymap]),
          highlighting, lintGutter(), linter(jsonParseLinter()),
          EditorView.lineWrapping,
          EditorView.contentAttributes.of({
            "aria-label": "Configuration JSON",
            spellcheck: "false",
          }),
          editable.current.of(EditorState.readOnly.of(initial.disabled)),
          EditorView.updateListener.of(update => {
            if (update.docChanged && !update.transactions.some(transaction => transaction.annotation(external))) {
              const text = update.state.doc.toString();
              props.current.onChange(props.current.value.includes("\r\n") ? text.replaceAll("\n", "\r\n") : text);
            }
          }),
        ],
      }),
    });
    editor.current = view;
    return () => {
      view.destroy();
      editor.current = undefined;
    };
  }, []);

  useLayoutEffect(() => {
    const view = editor.current;
    if (view && value.replace(/\r\n?/gu, "\n") !== view.state.doc.toString()) {
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: value },
        annotations: [external.of(true), Transaction.addToHistory.of(false)],
      });
    }
  }, [value]);

  useLayoutEffect(() => {
    editor.current?.dispatch({ effects: editable.current.reconfigure(EditorState.readOnly.of(disabled)) });
  }, [disabled]);

  return <div id="raw-config" ref={container} />;
}

import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { json, jsonParseLinter } from "@codemirror/lang-json";
import { bracketMatching, HighlightStyle, indentOnInput, syntaxHighlighting, syntaxTree } from "@codemirror/language";
import { linter, lintGutter } from "@codemirror/lint";
import { Annotation, Compartment, EditorState, Transaction } from "@codemirror/state";
import { EditorView, highlightActiveLine, keymap, lineNumbers } from "@codemirror/view";
import { tags } from "@lezer/highlight";
import { validateConfig } from "@oliverflint/dataverse-dev-proxy/validation";
import { useLayoutEffect, useRef } from "react";

const external = Annotation.define<boolean>();
const highlighting = syntaxHighlighting(HighlightStyle.define([
  { tag: tags.propertyName, color: "var(--json-key)" },
  { tag: tags.string, color: "var(--json-string)" },
  { tag: [tags.number, tags.bool, tags.null], color: "var(--json-value)" },
]));

// A JSON syntax node, typed without adding a dependency on @lezer/common.
type JsonNode = ReturnType<typeof syntaxTree>["topNode"];

function nodeText(state: EditorState, node: JsonNode): string {
  return state.doc.sliceString(node.from, node.to);
}

function propertyName(state: EditorState, property: JsonNode): string | undefined {
  const name = property.firstChild;
  if (!name || name.name !== "PropertyName") return undefined;
  const raw = nodeText(state, name);
  return raw.length >= 2 && raw.startsWith('"') && raw.endsWith('"') ? raw.slice(1, -1) : raw;
}

function findProperty(state: EditorState, object: JsonNode, name: string): JsonNode | undefined {
  for (let child = object.firstChild; child; child = child.nextSibling) {
    if (child.name === "Property" && propertyName(state, child) === name) return child;
  }
  return undefined;
}

function propertyValue(property: JsonNode): JsonNode | undefined {
  return property.lastChild ?? undefined;
}

function arrayElement(array: JsonNode, index: number): JsonNode | undefined {
  let position = 0;
  for (let child = array.firstChild; child; child = child.nextSibling) {
    if (child.name === "[" || child.name === "]" || child.name === ",") continue;
    if (position === index) return child;
    position += 1;
  }
  return undefined;
}

/**
 * Locates the offending property for a shared-validation message. Handles
 * `webResources[i].field` and top-level field names, plus duplicate-name
 * reports, and falls back to the document start when the text cannot be found.
 */
function locateError(state: EditorState, message: string): { from: number; to: number } {
  const fallback = { from: 0, to: Math.min(state.doc.length, 1) };
  try {
    const root = syntaxTree(state).topNode;
    const object = root.getChild("Object") ?? (root.firstChild?.name === "Object" ? root.firstChild : undefined);
    if (!object) return fallback;
    const nameRange = (property: JsonNode) => {
      const name = property.firstChild;
      return name ? { from: name.from, to: name.to } : { from: property.from, to: property.to };
    };
    const webResourcesArray = () => {
      const property = findProperty(state, object, "webResources");
      return property ? propertyValue(property) : undefined;
    };

    const mapping = /^webResources\[(\d+)\]\.([A-Za-z]+)/u.exec(message);
    if (mapping) {
      const array = webResourcesArray();
      const element = array ? arrayElement(array, Number(mapping[1])) : undefined;
      const field = element ? findProperty(state, element, mapping[2]) : undefined;
      if (field) return nameRange(field);
    }

    const duplicate = /^Duplicate web resource mapping:\s*(.+)$/u.exec(message);
    if (duplicate) {
      const array = webResourcesArray();
      if (array) {
        for (let child = array.firstChild; child; child = child.nextSibling) {
          if (child.name !== "Object") continue;
          const nameProperty = findProperty(state, child, "name");
          const value = nameProperty ? propertyValue(nameProperty) : undefined;
          if (value && nodeText(state, value).replace(/^"|"$/gu, "") === duplicate[1]) return nameRange(nameProperty!);
        }
      }
    }

    if (message.startsWith("Profile names")) {
      const property = findProperty(state, object, "profile");
      if (property) return nameRange(property);
    }

    for (const field of ["environment", "startUrl", "browser", "webResources", "profile"]) {
      if (message.startsWith(field)) {
        const property = findProperty(state, object, field);
        if (property) return nameRange(property);
      }
    }
  } catch {
    // Fall through to the document start.
  }
  return fallback;
}

// Reports shared-configuration failures (not just JSON syntax) at the property
// they concern. It coexists with jsonParseLinter and stays quiet on invalid JSON.
const semanticLinter = linter(view => {
  let value: unknown;
  try {
    value = JSON.parse(view.state.doc.toString().replace(/^\uFEFF/u, ""));
  } catch {
    return [];
  }
  try {
    validateConfig(value);
    return [];
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error);
    const range = locateError(view.state, text);
    return [{ from: range.from, to: range.to, severity: "error", message: text }];
  }
});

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
          highlighting, lintGutter(), linter(jsonParseLinter()), semanticLinter,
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

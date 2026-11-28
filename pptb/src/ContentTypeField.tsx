import { useState } from "react";

const presets = [
  ["HTML", "text/html"],
  ["CSS", "text/css"],
  ["JavaScript", "application/javascript"],
  ["XML / RESX", "application/xml"],
  ["PNG", "image/png"],
  ["JPEG", "image/jpeg"],
  ["GIF", "image/gif"],
  ["Silverlight (XAP)", "application/x-silverlight-app"],
  ["XSL", "application/xslt+xml"],
  ["ICO", "image/x-icon"],
  ["SVG", "image/svg+xml"],
] as const;

export default function ContentTypeField({ value, onChange }: {
  value: string;
  onChange: (value: string) => void;
}) {
  const [editingCustom, setEditingCustom] = useState(false);
  const essence = value.split(";", 1)[0].trim().toLowerCase();
  const known = presets.find(([, mime]) => mime === essence);
  const custom = editingCustom || (value !== "" && !known);

  return <div>
    <select aria-label="Content type" value={custom ? "custom" : known?.[1] ?? ""} onChange={event => {
      const selected = event.target.value;
      setEditingCustom(selected === "custom");
      if (selected !== "custom") onChange(selected);
    }}>
      <option value="">Auto</option>
      {presets.map(([label, mime]) => <option key={mime} value={mime}>{label}</option>)}
      <option value="custom">Custom MIME type…</option>
    </select>
    {custom && <input aria-label="Custom MIME type" placeholder="application/json" value={value}
      onChange={event => onChange(event.target.value)} />}
  </div>;
}

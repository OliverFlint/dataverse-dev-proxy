import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig(({ mode }) => ({
  base: "./",
  plugins: [react(), {
    name: "pptb-classic-script",
    apply: "build",
    transformIndexHtml: {
      order: "post",
      handler(html) {
        // PPTB loads the generated HTML in an iframe. Run the IIFE after the mount node.
        const scripts: string[] = [];
        const body = html.replace(/<script\b[^>]*\bsrc="[^"]+"[^>]*><\/script>/gu, script => {
          scripts.push(script.replace(/\s+(?:type="module"|crossorigin)(?=\s|>)/gu, ""));
          return "";
        });
        return body.replace(/(<link\b[^>]*?)\s+crossorigin(?=\s|>)/gu, "$1")
          .replace("</body>", scripts.join("\n") + "\n</body>");
      },
    },
  }],
  build: {
    cssCodeSplit: false,
    sourcemap: mode === "development",
    rollupOptions: {
      output: { format: "iife", inlineDynamicImports: true },
    },
  },
}));

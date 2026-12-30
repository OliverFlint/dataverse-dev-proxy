import { validResourceName } from "./validation.js";

export function resourceName(url: URL, origin: string): string | undefined {
  if (url.origin !== origin) return;
  const match = /^\/(?:%7b[^/]+%7d\/)?WebResources\/(.+)$/i.exec(url.pathname);
  if (!match) return;

  try {
    const name = match[1].split("/").map(segment => {
      const decoded = decodeURIComponent(segment);
      if (decoded.includes("/")) throw new Error("Encoded path separator");
      return decoded;
    }).join("/");
    if (validResourceName(name)) return name;
  } catch {
    // Malformed URL escapes are left to the server.
  }
}

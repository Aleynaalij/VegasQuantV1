import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** Bundled with the export routes through next.config outputFileTracingIncludes. */
export const EXPORT_FONT_DIR = join(process.cwd(), "src", "assets", "fonts");
export const EXPORT_FONT_FAMILY = "DM Sans 9pt";

let configured = false;

/**
 * Vercel functions ship no system fonts, so librsvg inside sharp drew every
 * glyph as a box. Point fontconfig at the repo's own TTFs before the first
 * render. Fontconfig reads FONTCONFIG_FILE on its first lookup, so this must
 * run before sharp rasterizes any text in the process.
 */
export function ensureExportFonts(dir = EXPORT_FONT_DIR) {
  if (configured) return process.env.FONTCONFIG_FILE;
  const root = join(tmpdir(), "vq-export-fonts");
  mkdirSync(join(root, "cache"), { recursive: true });
  const file = join(root, "fonts.conf");
  const xml = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  writeFileSync(
    file,
    `<?xml version="1.0"?>\n<!DOCTYPE fontconfig SYSTEM "fonts.dtd">\n<fontconfig><dir>${xml(dir)}</dir><cachedir>${xml(join(root, "cache"))}</cachedir></fontconfig>\n`,
  );
  process.env.FONTCONFIG_FILE = file;
  configured = true;
  return file;
}

// Saves shared images where the iPhone can see them too: iCloud Drive > ミエール.
// Set MIERU_IMAGE_DIR to use another folder.
import fs from "node:fs/promises";
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const ICLOUD = path.join(os.homedir(), "Library/Mobile Documents/com~apple~CloudDocs");

/** The folder to save into, or null when this computer has no iCloud Drive. */
export function imageDir() {
  if (process.env.MIERU_IMAGE_DIR) return process.env.MIERU_IMAGE_DIR;
  return existsSync(ICLOUD) ? path.join(ICLOUD, "ミエール") : null;
}

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Writes a PNG without ever overwriting an existing file. Returns the file name used. */
export async function saveImage(base64, name, dir = imageDir()) {
  const data = Buffer.from(String(base64 ?? ""), "base64");
  if (!dir || !data.subarray(0, 8).equals(PNG)) throw Object.assign(new Error("bad_images"), { code: "bad_images" });
  // The name comes from the page: keep it inside the folder and never hidden.
  const base = String(name ?? "").replace(/\.png$/i, "").replace(/[\\/:*?"<>|\p{C}]/gu, " ").trim().replace(/^\.+/, "").slice(0, 80) || "mieru";
  await fs.mkdir(dir, { recursive: true });
  for (let n = 1; ; n++) {
    const file = `${base}${n > 1 ? `_${n}` : ""}.png`;
    try {
      await fs.writeFile(path.join(dir, file), data, { flag: "wx" });
      return file;
    } catch (err) {
      if (err.code !== "EEXIST") throw err;
    }
  }
}

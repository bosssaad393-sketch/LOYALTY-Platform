// A file is replaced whole or not at all: after a power cut there is the old one or the new one, never half of one.

import { renameSync, writeFileSync } from "node:fs";

export function saveFile(path, data) {
  writeFileSync(path + ".tmp", data, { flush: true });
  renameSync(path + ".tmp", path);
}

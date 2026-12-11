import { apiSend } from "@/lib/api";
import { parseBytes } from "@/lib/files/open";
import { checkFile } from "@/lib/files/sniff";
import type { ParsedFile } from "@/lib/files/types";
import { refreshStatus } from "@/lib/status";

/** Opens a file in the browser: checked, counted (name, kind and size only), then read locally. */
export async function openLocalFile(file: File): Promise<{ ok: true; file: ParsedFile } | { ok: false; error: string }> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const check = checkFile(file.name, bytes);
  if (!check.ok) return check;
  const counted = await apiSend("POST", "/files/open", { kind: check.kind, size: bytes.length });
  void refreshStatus();
  if (!counted.ok) return { ok: false, error: counted.error };
  return parseBytes(file.name, bytes);
}

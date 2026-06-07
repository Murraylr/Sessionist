/**
 * Thin wrappers over clipboard + file download so UI components depend on an
 * injectable seam (spy-able in tests) rather than calling browser globals that
 * are awkward to mock (navigator.clipboard, URL.createObjectURL).
 */

/** Copy text to the clipboard. Resolves false if the API is unavailable. */
export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** Trigger a browser download of `text` as `filename`. */
export function downloadText(filename: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

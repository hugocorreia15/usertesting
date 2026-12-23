/**
 * What draws a PDF is fetched on the click. That fails without a connection, and
 * in a tab that was open while a new version of the site went live, where trying
 * again does not help and a reload does.
 */
class ExportNotLoaded extends Error {}

export async function loadExport<T>(load: () => Promise<T>): Promise<T> {
  try {
    return await load();
  } catch {
    throw new ExportNotLoaded();
  }
}

export function exportFailure(error: unknown, otherwise: string): string {
  return error instanceof ExportNotLoaded
    ? "Could not load the export. Check your connection, reload the page and try again."
    : otherwise;
}

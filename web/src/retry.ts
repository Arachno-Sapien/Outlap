// Tries a download again, because phones lose their connection for a moment.

/** Something that wouldn't download, however often it was tried. */
export class DownloadError extends Error {
  constructor(cause: unknown) {
    super("A download failed.", { cause });
    this.name = "DownloadError";
  }
}

/** How long to wait before each new try, ms. */
const WAITS = [500, 1500];

export async function retry<T>(
  download: () => Promise<T>,
  waits: readonly number[] = WAITS,
): Promise<T> {
  for (const wait of waits) {
    try {
      return await download();
    } catch (error) {
      console.warn("A download failed. Trying again.", error);
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
  }
  try {
    return await download();
  } catch (error) {
    throw new DownloadError(error);
  }
}

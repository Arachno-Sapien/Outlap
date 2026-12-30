// Links that carry a set-up, its colours and a track inside the address.
//
// There is no server behind them. All of it is in the part after the #, which
// browsers don't send to anybody. The player's name is never put in.
import { isLook, type Look } from "./look.ts";
import { isOwnTrack, type OwnTrack, toTrack } from "./own-tracks.ts";
import type { CarSpec } from "./spec.ts";
import { STOCK_CARS } from "./stock-cars.ts";

export interface Shared {
  spec: CarSpec;
  look: Look;
  /**
   * The id of the one of the game's cars that it was made for. Older links don't
   * say, and neither do links from a player's own car.
   */
  car?: string | undefined;
  /** The player's own track, or the id of one that comes with the game. */
  track?: OwnTrack | string;
}

/** The 1 is the version, in case what is inside has to change. */
const START = "#take=1.";
/** Longer ones get cut short by some chat apps. */
const LONGEST_LINK = 8_000;
/** Far more than any link holds, unpacked. */
const MOST_BYTES = 500_000;

export const isLink = (hash: string) => hash.startsWith("#take=");

async function pass(
  bytes: Uint8Array<ArrayBuffer>,
  through: CompressionStream | DecompressionStream,
): Promise<Uint8Array<ArrayBuffer>> {
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  const reader = new Blob([bytes]).stream().pipeThrough(through).getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    // A short link can be made to unpack into something enormous.
    if (size > MOST_BYTES) throw new Error("too much in this link");
    chunks.push(value);
  }
  return new Uint8Array(await new Blob(chunks).arrayBuffer());
}

/** Undefined if it would be too long to send. */
export async function toLink(
  { spec, look, car, track }: Shared,
  page: string,
): Promise<string | undefined> {
  const text = new TextEncoder().encode(
    JSON.stringify({ spec, look, car, track }),
  );
  const packed = await pass(text, new CompressionStream("deflate-raw"));
  const letters = btoa(String.fromCharCode(...packed))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
  const link = `${page}${START}${letters}`;
  return link.length <= LONGEST_LINK ? link : undefined;
}

/** What a link holds. Undefined if it is broken or makes no sense. */
export async function fromLink(
  hash: string,
  isValid: (spec: unknown) => boolean,
): Promise<Shared | undefined> {
  if (!hash.startsWith(START)) return undefined;
  try {
    const letters = hash
      .slice(START.length)
      .replaceAll("-", "+")
      .replaceAll("_", "/");
    const packed = Uint8Array.from(atob(letters), (c) => c.charCodeAt(0));
    const text = await pass(packed, new DecompressionStream("deflate-raw"));
    const { spec, look, car, track } = JSON.parse(
      new TextDecoder().decode(text),
    );
    if (!isValid(spec) || !isLook(look)) return undefined;
    const isOurs = STOCK_CARS.some(({ id }) => id === car);
    if (car !== undefined && !isOurs) return undefined;
    // Only tracks that can be driven are ever put in a link.
    const isTrack =
      typeof track === "string" || (isOwnTrack(track) && toTrack(track));
    if (track !== undefined && !isTrack) return undefined;
    return { spec, look, ...(isOurs && { car }), track };
  } catch {
    return undefined;
  }
}

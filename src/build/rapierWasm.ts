/**
 * Rapier's engine out of its text (M6.7b). The compat build of Rapier (`@dimforge/rapier3d-deterministic-compat`)
 * carries its WebAssembly as base64 inside its JavaScript, so the page and the bot worker each download it, a third
 * larger than the wasm itself. `vite.config.ts` uses this to take those exact bytes out into one `.wasm` file and give
 * wasm-bindgen its address instead: the engine is the same byte for byte. Pure: no browser and no Node.
 */

/**
 * The decoder's call holding the engine, as the pinned build has it: `<name>.toByteArray("AGFzbQ…").buffer`, the
 * `.buffer` taken with it so the address replaces the whole. `AGFzbQ` is wasm's mark `\0asm` in base64.
 */
const EMBEDDED = /[\w$]+\.toByteArray\("(AGFzbQ[A-Za-z0-9+/]*={0,2})"\)(?:\.buffer)?/g;

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** Decodes standard base64 (with `=` padding). Throws on anything else. */
export function decodeBase64(text: string): Uint8Array {
  if (text.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(text)) throw new Error('not base64');
  const padding = text.endsWith('==') ? 2 : text.endsWith('=') ? 1 : 0;
  const bytes = new Uint8Array((text.length / 4) * 3 - padding);
  let at = 0;
  for (let i = 0; i < text.length; i += 4) {
    const value =
      (ALPHABET.indexOf(text[i]!) << 18) |
      (ALPHABET.indexOf(text[i + 1]!) << 12) |
      ((text[i + 2] === '=' ? 0 : ALPHABET.indexOf(text[i + 2]!)) << 6) |
      (text[i + 3] === '=' ? 0 : ALPHABET.indexOf(text[i + 3]!));
    for (const shift of [16, 8, 0]) if (at < bytes.length) bytes[at++] = (value >> shift) & 0xff;
  }
  return bytes;
}

/** Whether bytes start with WebAssembly's mark, `\0asm`. */
export function isWasm(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && bytes[0] === 0 && bytes[1] === 0x61 && bytes[2] === 0x73 && bytes[3] === 0x6d;
}

/** The engine taken out of the compat module: its bytes, and the module with an address in their place. */
export interface EmbeddedWasm {
  wasm: Uint8Array;
  /** The module's code with `address`, a JavaScript expression for the `.wasm` file's URL, where the decoder's call was. */
  withAddress(address: string): string;
}

/** Finds the one embedded engine in Rapier's compat module. Throws unless there is exactly one, and it is wasm. */
export function takeEmbeddedWasm(code: string): EmbeddedWasm {
  const found = [...code.matchAll(EMBEDDED)];
  if (found.length !== 1) throw new Error(`Rapier's embedded WebAssembly: expected one, found ${found.length}`);
  const match = found[0]!;
  const wasm = decodeBase64(match[1]!);
  if (!isWasm(wasm)) throw new Error("Rapier's embedded blob is not WebAssembly");
  const start = match.index;
  const end = start + match[0].length;
  return { wasm, withAddress: (address) => code.slice(0, start) + address + code.slice(end) };
}

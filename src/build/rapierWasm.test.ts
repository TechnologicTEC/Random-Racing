import { describe, expect, it } from 'vitest';
import { decodeBase64, isWasm, takeEmbeddedWasm } from './rapierWasm';

/** Base64 of a tiny wasm module's first bytes: `\0asm`, then version 1. */
const WASM = 'AGFzbQEAAAA=';
/** A made-up module shaped like Rapier's compat build, which hands wasm-bindgen its engine decoded from base64. */
const moduleWith = (...blobs: string[]): string =>
  `function GC(){return DC(this,void 0,void 0,(function*(){${blobs.map((blob) => `yield EI({module_or_path:oC.toByteArray("${blob}")})`).join(';')}}))}export{GC as init};`;

describe('decodeBase64', () => {
  it('decodes base64 with and without padding', () => {
    expect([...decodeBase64('AGFzbQEAAAA=')]).toEqual([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0]);
    expect([...decodeBase64('TWFu')]).toEqual([77, 97, 110]);
    expect([...decodeBase64('TWE=')]).toEqual([77, 97]);
    expect([...decodeBase64('TQ==')]).toEqual([77]);
    expect([...decodeBase64('+/8=')]).toEqual([0xfb, 0xff]);
  });

  it('refuses what is not base64', () => {
    expect(() => decodeBase64('AG$z')).toThrow(/base64/);
    expect(() => decodeBase64('AGF')).toThrow(/base64/);
  });
});

describe('isWasm', () => {
  it('is true only for bytes starting with the wasm mark', () => {
    expect(isWasm(decodeBase64(WASM))).toBe(true);
    expect(isWasm(new Uint8Array([0, 0x61, 0x73]))).toBe(false);
    expect(isWasm(decodeBase64('TWFu'))).toBe(false);
  });
});

describe('takeEmbeddedWasm', () => {
  it("finds the one engine in the module, decoded, and puts an address in the base64's place", () => {
    const taken = takeEmbeddedWasm(moduleWith(WASM));
    expect([...taken.wasm]).toEqual([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0]);
    const code = taken.withAddress('"/assets/rapier3d-0123abcd.wasm"');
    expect(code).toBe('function GC(){return DC(this,void 0,void 0,(function*(){yield EI({module_or_path:"/assets/rapier3d-0123abcd.wasm"})}))}export{GC as init};');
    expect(code).not.toContain('AGFzbQ');
  });

  it("takes the `.buffer` the pinned build reads off the decoded bytes too, so wasm-bindgen gets the address itself", () => {
    const code = moduleWith(WASM).replace('")})', '").buffer})');
    expect(code).toContain('toByteArray("AGFzbQEAAAA=").buffer})');
    expect(takeEmbeddedWasm(code).withAddress('"x.wasm"')).toContain('yield EI({module_or_path:"x.wasm"})');
  });

  it('finds it whatever the minifier named the decoder', () => {
    const code = moduleWith(WASM).replace('oC.toByteArray', '$q1.toByteArray');
    expect(takeEmbeddedWasm(code).withAddress('"x.wasm"')).toContain('module_or_path:"x.wasm"');
  });

  it('refuses a module with no engine in it, or more than one', () => {
    expect(() => takeEmbeddedWasm('export const x = 1;')).toThrow(/found 0/);
    expect(() => takeEmbeddedWasm(moduleWith(WASM, WASM))).toThrow(/found 2/);
  });

  it('refuses a damaged blob', () => {
    // The blob is found by its start, the wasm mark in base64, so a damaged one shows as bad base64 (here a length that is not a multiple of 4).
    expect(() => takeEmbeddedWasm(moduleWith('AGFzbQEAAA'))).toThrow(/base64/);
  });
});

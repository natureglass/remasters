// Loads core.wasm and exposes the emulator as a plain object.
const ERR = 8; // WASI "bad file": the core never needs a real file system

export const BUTTONS = { up: 1, down: 2, left: 4, right: 8, b: 0x10, c: 0x20, a: 0x40, start: 0x80, z: 0x100, y: 0x200, x: 0x400, mode: 0x800 };
export const STATE_SIZE = 0xfd000;

export async function createCore(wasm) {
  const wasi = {
    fd_close: () => ERR, fd_fdstat_get: () => ERR, fd_fdstat_set_flags: () => ERR,
    fd_prestat_get: () => ERR, fd_prestat_dir_name: () => ERR, fd_read: () => ERR,
    fd_seek: () => ERR, fd_write: () => ERR, path_open: () => ERR,
    proc_exit: code => { throw new Error('The emulator stopped (' + code + ')'); },
  };
  const { instance } = await WebAssembly.instantiate(wasm, { wasi_snapshot_preview1: wasi });
  const x = instance.exports;
  x._initialize();
  const mem = () => new Uint8Array(x.memory.buffer);
  const layout = {};
  ['base', 'size', 'lines', 'slots', 'obj', 'sat', 'screen', 'hash', 'vram', 'cram'].forEach((n, i) => { layout[n] = x.rm_cap(i); });

  return {
    layout,
    start(rom, rate = 48000, region = 0) {
      const p = x.rm_rom_buffer(rom.length);
      mem().set(rom, p);
      const hz = x.rm_start(rate, region);
      if (!hz) throw new Error('The emulator could not read this ROM');
      return hz;
    },
    frame(p1 = 0, p2 = 0, skip = 0) { return x.rm_frame(p1, p2, skip); },
    // interleaved stereo samples produced by the last frame
    audio(n) { return new Int16Array(x.memory.buffer, x.rm_audio(), n * 2).slice(); },
    // copies the capture into `into` (or a new buffer)
    capture(into) {
      const buf = into && into.byteLength === layout.size ? into : new ArrayBuffer(layout.size);
      new Uint8Array(buf).set(new Uint8Array(x.memory.buffer, layout.base, layout.size));
      return buf;
    },
    setCapture(on) { x.rm_capture(on ? 1 : 0); },
    mute(mask) { x.rm_mute(mask); },
    reset() { x.rm_reset(); },
    save() { const n = x.rm_state_save(); return mem().slice(x.rm_state_buffer(), x.rm_state_buffer() + n); },
    load(state) { mem().set(state, x.rm_state_buffer()); return x.rm_state_load(); },
    // 64 KB work RAM in the console's byte order
    ram() {
      const r = mem().slice(x.rm_ram(), x.rm_ram() + 0x10000);
      for (let i = 0; i < r.length; i += 2) { const t = r[i]; r[i] = r[i + 1]; r[i + 1] = t; }
      return r;
    },
    sram() { const p = x.rm_sram(); return p ? mem().slice(p, p + 0x10000) : null; },
    setSram(data) { const p = x.rm_sram(); if (p) mem().set(data, p); },
  };
}

/* Remasters host: the small interface between the web page and the emulator. */
#include "shared.h"
#include "capture.h"

#define EXPORT(n) __attribute__((export_name(#n), visibility("default"))) n

t_config config;
unsigned int remasters_mute = 0;

static uint8 *rom_buf; static int rom_len;
static uint16 pads[2];
static int16 audio[4096 * 2];
static uint8 state_buf[STATE_SIZE];

unsigned long crc32(unsigned long crc, const unsigned char *p, unsigned int n)
{
  int k;
  crc = ~crc;
  while (n--) { crc ^= *p++; for (k = 0; k < 8; k++) crc = (crc >> 1) ^ (0xEDB88320u & -(crc & 1)); }
  return ~crc;
}

void error(char *fmt, ...) { (void)fmt; }
void osd_input_update(void)
{
  int i;
  for (i = 0; i < MAX_DEVICES; i++) input.pad[i] = 0;
  input.pad[0] = pads[0];
  input.pad[4] = pads[1];
}

int load_archive(char *filename, unsigned char *buffer, int maxsize, char *extension)
{
  int n = rom_len;
  if (!filename || strcmp(filename, "rom.md")) return 0;
  if (n > maxsize) n = maxsize;
  memcpy(buffer, rom_buf, n);
  if (extension) { memcpy(extension, ".md", 3); extension[3] = 0; }
  return n;
}

static void defaults(void)
{
  int i;
  memset(&config, 0, sizeof(config));
  config.psg_preamp = 150; config.fm_preamp = 100;
  config.cdda_volume = config.pcm_volume = 100;
  config.hq_fm = config.hq_psg = 1;
  config.filter = 1; config.lp_range = 0x9999;
  config.low_freq = 880; config.high_freq = 5000;
  config.lg = config.mg = config.hg = 100;
  config.ym2612 = YM2612_DISCRETE; config.ym2413 = 2;
  config.addr_error = 1; config.cd_latency = 1;
  config.enhanced_vscroll_limit = 8;
  input.system[0] = SYSTEM_GAMEPAD;
  input.system[1] = SYSTEM_GAMEPAD;
  for (i = 0; i < MAX_INPUTS; i++) config.input[i].padtype = DEVICE_PAD2B | DEVICE_PAD3B | DEVICE_PAD6B;
}

uint8 *EXPORT(rm_rom_buffer)(int len) { free(rom_buf); rom_buf = malloc(len + 4); rom_len = len; return rom_buf; }

/* region: 0 auto, 1 USA, 2 Europe, 3 Japan */
int EXPORT(rm_start)(int rate, int region)
{
  defaults();
  config.region_detect = region;
  memset(&bitmap, 0, sizeof(bitmap));
  bitmap.width = 320; bitmap.height = 240; bitmap.pitch = 320 * 4;
  bitmap.data = (uint8 *)cap.screen;
  bitmap.viewport.changed = 3;
  if (!load_rom("rom.md")) return 0;
  audio_init(rate, 0);
  system_init();
  memset(sram.sram, 0xff, 0x10000);
  system_reset();
  return vdp_pal ? 50 : 60;
}
void EXPORT(rm_reset)(void) { system_reset(); }
void EXPORT(rm_soft_reset)(void) { gen_reset(0); }

int EXPORT(rm_frame)(int p1, int p2, int skip)
{
  pads[0] = p1; pads[1] = p2;
  cap.h.frame++; /* counts skipped frames too, animations depend on it */
  system_frame_gen(skip);
  return audio_update(audio);
}
int16 *EXPORT(rm_audio)(void) { return audio; }
void EXPORT(rm_mute)(unsigned int mask) { remasters_mute = mask; }
void EXPORT(rm_capture)(int on) { capture_enabled = on; }

uint8 *EXPORT(rm_state_buffer)(void) { return state_buf; }
int EXPORT(rm_state_save)(void) { return state_save(state_buf); }
int EXPORT(rm_state_load)(void) { return state_load(state_buf); }
uint8 *EXPORT(rm_ram)(void) { return work_ram; }
uint8 *EXPORT(rm_sram)(void) { return sram.on ? sram.sram : 0; }

int EXPORT(rm_cap)(int what)
{
  switch (what)
  {
    case 0: return (int)&cap;
    case 1: return sizeof(cap);
    case 2: return offsetof(capture_t, lines);
    case 3: return offsetof(capture_t, slots);
    case 4: return offsetof(capture_t, obj);
    case 5: return offsetof(capture_t, sat);
    case 6: return offsetof(capture_t, screen);
    case 7: return offsetof(capture_t, hash);
    case 8: return offsetof(capture_t, vram);
    case 9: return offsetof(capture_t, cram);
  }
  return 0;
}

/* tag used by the compiler's setjmp support */
__asm__(
  "  .tagtype __c_longjmp i32\n"
  "  .section .text.__c_longjmp,\"\",@\n"
  "  .globl __c_longjmp\n"
  "__c_longjmp:\n");

/* Remasters: the emulator's debug hook, used to log which parts of a game have been used. */
#ifndef _CPUHOOK_H_
#define _CPUHOOK_H_
typedef enum { HOOK_M68K_E = 1, HOOK_M68K_R = 2, HOOK_M68K_W = 4, HOOK_VRAM_R = 8, HOOK_VRAM_W = 16, HOOK_CRAM_R = 32, HOOK_CRAM_W = 64, HOOK_VSRAM_R = 128, HOOK_VSRAM_W = 256 } hook_type_t;
extern void (*cpu_hook)(hook_type_t type, int width, unsigned int address, unsigned int value);
/* what the video chip or the sound processor reads from the cartridge */
extern unsigned char *rom_log;
#define ROM_LOG(address, n, flag) do { if (rom_log && (address) < 0x400000) { unsigned int a_ = (address) >> 1, e_ = a_ + (n); for (; a_ < e_ && a_ < 0x200000; a_++) rom_log[a_] |= (flag); } } while (0)
#endif

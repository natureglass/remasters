#ifndef REMASTERS_CAPTURE_H
#define REMASTERS_CAPTURE_H
#include "types.h"

#define CAP_MAGIC   0x31504143 /* CAP1 */
#define CAP_LINES   240
#define CAP_SLOTS   42
#define CAP_SNAPS   4
#define CAP_A 0
#define CAP_B 1
#define CAP_W 2

#define CAP_UNSUPPORTED 1 /* interlaced or 8-bit mode: show the original picture */
#define CAP_OVERFLOW    2 /* tile memory changed too often during the frame */
#define CAP_PACKED      4 /* the last copy also holds later changes, to tiles that no line had used */

#define CAP_ON        1
#define CAP_STE       2
#define CAP_LEFTBLANK 4

typedef struct {
  uint32 magic, frame, flags, nsnap, ncram;
  uint32 w, h, cols, rows, max_sprites;
  uint32 ntab, ntbb, ntwb, satb;
  uint32 pad[2];
} cap_head_t;

typedef struct {
  uint16 flags, snap, cram, nobj;
  uint16 ashift, bshift, a0, a1, w0, w1;
  uint16 maskorder;
  uint16 blank0, blank1; /* pixels blanked by a mid-line display switch */
  uint16 scroll[3]; /* how far planes A and B are scrolled: across | low 6 bits of down << 10, twice, then the high bits of down, and bit 15 when columns scroll by themselves */
} cap_line_t;

typedef struct {
  cap_head_t h;
  cap_line_t lines[CAP_LINES];
  uint32 slots[CAP_LINES][3][CAP_SLOTS]; /* attr | row<<16 | cell<<20 */
  uint32 obj[CAP_LINES][20][2];
  uint8  sat[0x400];
  uint32 screen[CAP_LINES * 320];
  uint32 hash[CAP_SNAPS][0x800][2];
  uint8  vram[CAP_SNAPS][0x10000];
  uint32 cram[CAP_LINES][64];
} capture_t;

extern capture_t cap;
extern int capture_enabled;
#endif

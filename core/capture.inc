/* Remasters capture layer.
 *
 * Included at the end of vdp_render.c so that it can read the renderer's
 * private state. For every line it stores what the VDP used: tile slots for
 * planes A, B and the window, the sprites that were really drawn, the palette
 * and the tile memory. The web page redraws the picture from this alone.
 */
#include "../capture.h"

capture_t cap;
int capture_enabled = 1;
static uint32 tile_hash[0x800][2];
static uint8 used[0x800];  /* rows of each tile that were drawn since the last copy of the tile memory */
static uint8 stale[0x800]; /* rows that changed after that, which the last copy still has as they were */

static void use_row(int tile, int row)
{
  tile &= 0x7ff; row = 1 << (row & 7);
  used[tile] |= row;
  if (stale[tile] & row) cap.h.flags |= CAP_OVERFLOW;
}

static void hash_tile(int name)
{
  const uint32 *p = (const uint32 *)&vram[name << 5];
  uint32 a = 0x811c9dc5, b = 0x9e3779b9;
  uint32 any = 0;
  int i;
  for (i = 0; i < 8; i++)
  {
    uint32 v = p[i];
    any |= v;
    a = (a ^ v) * 0x01000193; a ^= a >> 15;
    b = (b + v) * 0x85ebca6b; b ^= b >> 13; b *= 0xc2b2ae35;
  }
  tile_hash[name][0] = any ? a : 0;
  tile_hash[name][1] = any ? b : 0;
}

void capture_frame_start(void)
{
  cap.h.magic = CAP_MAGIC;
  cap.h.nsnap = 0;
  cap.h.ncram = 0;
  cap.h.flags = 0;
}

static void capture_plane(int line, int plane, uint32 xscroll, int start, int end, int vs, uint32 base)
{
  uint32 *out = cap.slots[line][plane];
  uint32 col_mask = playfield_col_mask, row_mask = playfield_row_mask;
  uint32 shift = xscroll & 0x0F;
  uint32 index = col_mask + start + 1 - ((xscroll >> 4) & col_mask);
  uint32 sh = plane == CAP_A ? 0 : 16;
  uint32 *vst = (uint32 *)&vsram[0];
  int column;

  for (column = start - 1; column < end; column++)
  {
    uint32 ys, v, cell, pair, i;
    if (column < start)
    {
      if (!shift) continue;
      if (vs) ys = (reg[12] & 1) ? (vst[19] & (vst[19] >> 16)) : 0;
      else ys = vst[0] >> sh;
      /* window bug: the partial column next to a left window repeats the next one */
      i = (start && plane == CAP_A) ? index : index - 1;
    }
    else
    {
      ys = (vs ? vst[column] : vst[0]) >> sh;
      i = index + (column - start);
    }
    v = (line + ys) & row_mask;
    cell = (((v >> 3) << playfield_shift) & 0x1FC0) >> 1;
    i &= col_mask;
    pair = *(uint32 *)&vram[(uint16)(base + (cell << 1) + (i << 2))];
    out[(column + 1) * 2]     = (pair & 0xffff) | ((v & 7) << 16) | ((cell + i * 2) << 20);
    out[(column + 1) * 2 + 1] = (pair >> 16)    | ((v & 7) << 16) | ((cell + i * 2 + 1) << 20);
    use_row(pair, pair & 0x1000 ? ~v : v); use_row(pair >> 16, pair & 0x10000000 ? ~v : v);
  }
}

/* colours at normal intensity, backdrop in entry 0. Called again when the
   emulator repaints a line after a late colour change. */
static void capture_palette(int line)
{
  uint32 *src = (uint32 *)&pixel[0x40];
  int n = cap.h.ncram;
  if (!capture_enabled || line < 0 || line >= CAP_LINES || line >= (int)cap.h.h) return;
  if (!n || memcmp(cap.cram[n - 1], src, 256))
  {
    if (n == CAP_LINES) { cap.h.flags |= CAP_OVERFLOW; return; }
    memcpy(cap.cram[n], src, 256);
    cap.h.ncram = ++n;
  }
  cap.lines[line].cram = n - 1;
}

static void capture_blank(int line, int offset, int width)
{
  if (!capture_enabled || line < 0 || line >= (int)cap.h.h || line >= CAP_LINES) return;
  cap.lines[line].blank0 = offset;
  cap.lines[line].blank1 = offset + width;
}

static void capture_line(int line)
{
  cap_line_t *L;
  int i, w, a, wide, snap;

  /* lines are sometimes repainted while nothing is captured. The renderer then
     clears its list of changed tiles, so they have to be hashed here too. */
  if (!capture_enabled || line < 0 || line >= CAP_LINES)
  {
    if (reg[1] & 0x40) for (i = 0; i < bg_list_index; i++) hash_tile(bg_name_list[i]);
    return;
  }
  L = &cap.lines[line];
  memset(L, 0, sizeof(*L));

  if (line == 0)
  {
    capture_frame_start();
    cap.h.w = bitmap.viewport.w;
    cap.h.h = bitmap.viewport.h;
    cap.h.ntab = ntab; cap.h.ntbb = ntbb; cap.h.ntwb = ntwb; cap.h.satb = satb;
    cap.h.cols = (playfield_col_mask + 1) * 2;
    cap.h.rows = (playfield_row_mask + 1) >> 3;
    cap.h.max_sprites = max_sprite_pixels >> 2;
    memcpy(cap.sat, sat, sizeof(cap.sat));
  }
  if (!(reg[1] & 0x04) || im2_flag) cap.h.flags |= CAP_UNSUPPORTED;
  if (bitmap.viewport.w != cap.h.w) cap.h.flags |= CAP_UNSUPPORTED;

  capture_palette(line);

  if (!(reg[1] & 0x40)) return;

  /* tile memory: a new copy only when something changed since the last line */
  if (bg_list_index || !cap.h.nsnap)
  {
    for (i = 0; i < bg_list_index; i++) hash_tile(bg_name_list[i]);
    if (cap.h.nsnap < CAP_SNAPS)
    {
      memcpy(cap.vram[cap.h.nsnap], vram, 0x10000);
      memcpy(cap.hash[cap.h.nsnap], tile_hash, sizeof(tile_hash));
      cap.h.nsnap++;
      memset(used, 0, sizeof(used)); memset(stale, 0, sizeof(stale));
    }
    /* No room for another copy. Games load graphics for the next screen, or move stars, while this one is drawn.
       The last copy takes every row that no line has used yet. The others stay as they were drawn. */
    else for (i = 0; i < bg_list_index; i++)
    {
      int t = bg_name_list[i], y;
      uint32 *to = (uint32 *)&cap.vram[CAP_SNAPS - 1][t << 5], *from = (uint32 *)&vram[t << 5];
      cap.h.flags |= CAP_PACKED;
      for (y = 0; y < 8; y++)
      {
        int row = 1 << y;
        stale[t] &= ~row;
        if (to[y] == from[y]) continue;
        if (used[t] & row) stale[t] |= row; else to[y] = from[y];
      }
      if (!used[t]) memcpy(cap.hash[CAP_SNAPS - 1][t], tile_hash[t], sizeof(tile_hash[t]));
    }
  }
  snap = cap.h.nsnap - 1;

  L->flags = CAP_ON | ((reg[12] & 8) ? CAP_STE : 0) | ((reg[0] & 0x20) ? CAP_LEFTBLANK : 0);
  L->snap = snap;

  /* planes */
  {
    uint32 xs = *(uint32 *)&vram[hscb + ((line & hscroll_mask) << 2)];
    int vs = (reg[11] & 4) != 0;
    int wv = (reg[18] >> 7) & 1;
    wide = bitmap.viewport.w >> 4;
    if (wv == (line >= ((reg[18] & 0x1F) << 3))) { a = 0; w = 1; }
    else { a = clip[0].enable; w = clip[1].enable; }
    memset(cap.slots[line], 0, sizeof(cap.slots[line]));
    if (a)
    {
      capture_plane(line, CAP_A, xs & 0xffff, clip[0].left, clip[0].right, vs, ntab);
      L->ashift = xs & 0x0F;
      L->a0 = clip[0].left << 4; L->a1 = clip[0].right << 4;
    }
    if (w)
    {
      int s0 = a ? clip[1].left : 0, s1 = a ? clip[1].right : wide;
      uint32 row = (line >> 3) << (6 + (reg[12] & 1));
      uint16 *nt = (uint16 *)&vram[ntwb | row];
      for (i = s0 * 2; i < s1 * 2; i++) use_row(nt[i], nt[i] & 0x1000 ? ~line : line);
      for (i = s0 * 2; i < s1 * 2; i++)
        cap.slots[line][CAP_W][i + 2] = nt[i] | ((line & 7) << 16) | (((row >> 1) + i) << 20);
      L->w0 = s0 << 4; L->w1 = s1 << 4;
    }
    capture_plane(line, CAP_B, xs >> 16, 0, wide, vs, ntbb);
    L->bshift = (xs >> 16) & 0x0F;
    {
      uint32 v = *(uint32 *)&vsram[0], va = v & 0x7ff, vb = (v >> 16) & 0x7ff;
      L->scroll[0] = (xs & 0x3ff) | ((va & 0x3f) << 10);
      L->scroll[1] = ((xs >> 16) & 0x3ff) | ((vb & 0x3f) << 10);
      L->scroll[2] = (va >> 6) | ((vb >> 6) << 5) | (vs ? 0x8000 : 0);
    }
  }

  /* sprites, with the per-line limits and masking already applied */
  {
    object_info_t *o = obj_info[line & 1];
    int count = object_count[line & 1];
    int px = 0, masked = 0, ovr = spr_ovr, n = 0, max = max_sprite_pixels;
    while (count--)
    {
      int width = 8 + ((o->size & 0x0C) << 1);
      int vis;
      if (o->xpos) ovr = 1; else if (ovr) masked = 1;
      px += width;
      vis = masked ? 0 : width;
      if (px > max) vis -= px - max;
      if (vis < 0) vis = 0;
      if (masked && !L->maskorder) L->maskorder = o->order + 1;
      cap.obj[line][n][0] = o->attr | (o->xpos << 16);
      cap.obj[line][n][1] = o->ypos | (o->size << 8) | (o->order << 16) | ((vis >> 3) << 24);
      n++;
      {
        int h = (o->size & 3) + 1, y = o->ypos & 31;
        if (o->attr & 0x1000) y = h * 8 - 1 - y;
        for (i = 0; i <= ((o->size >> 2) & 3); i++) use_row(o->attr + i * h + (y >> 3), y);
      }
      if (px >= max) break;
      o++;
    }
    L->nobj = n;
  }
}

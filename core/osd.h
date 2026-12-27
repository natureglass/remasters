#ifndef _OSD_H_
#define _OSD_H_
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <stdarg.h>
#include <time.h>
#include "types.h"

#define MAX_INPUTS 8
typedef struct { uint8 padtype; } t_input_config;
typedef struct {
  uint8 hq_fm, filter, hq_psg, ym2612, ym2413, ym3438, opll, cd_latency;
  int16 psg_preamp, fm_preamp, cdda_volume, pcm_volume;
  uint32 lp_range;
  int16 low_freq, high_freq, lg, mg, hg;
  uint8 mono, system, region_detect, vdp_mode, master_clock, force_dtack, addr_error;
  uint8 bios, lock_on, add_on, hot_swap, invert_mouse, gun_cursor[2];
  uint8 overscan, gg_extra, ntsc, lcd, render, enhanced_vscroll, enhanced_vscroll_limit;
  t_input_config input[MAX_INPUTS];
} t_config;
extern t_config config;

unsigned long crc32(unsigned long crc, const unsigned char *buf, unsigned int len);
void osd_input_update(void);
int load_archive(char *filename, unsigned char *buffer, int maxsize, char *extension);
void error(char *fmt, ...);

#define GG_ROM     ""
#define AR_ROM     ""
#define SK_ROM     ""
#define SK_UPMEM   ""
#define CD_BIOS_US ""
#define CD_BIOS_EU ""
#define CD_BIOS_JP ""
#define MD_BIOS    ""
#define MS_BIOS_US ""
#define MS_BIOS_EU ""
#define MS_BIOS_JP ""
#define GG_BIOS    ""
#endif

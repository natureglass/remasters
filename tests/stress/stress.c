/* Stress ROM: random planes, window, sprites, shadow/highlight, line and column scroll, mid-frame writes. */
typedef unsigned char u8; typedef unsigned short u16; typedef unsigned long u32;
#define DATA (*(volatile u16*)0xC00000)
#define CTRL (*(volatile u16*)0xC00004)
#define CTRL32 (*(volatile u32*)0xC00004)
extern void _start(void);
void hint(void); void rte_only(void);
#define V (void*)rte_only
__attribute__((section(".vec"), used)) void* const vec[64]={(void*)0xFFFE00,(void*)_start,V,V,V,V,V,V,V,V,V,V,V,V,V,V,V,V,V,V,V,V,V,V,V,V,V,V,(void*)hint,V,V,V,V,V,V,V,V,V,V,V,V,V,V,V,V,V,V,V,V,V,V,V,V,V,V,V,V,V,V,V,V,V,V,V};
__attribute__((section(".hdr"), used)) const char hdr[256]="SEGA MEGA DRIVE (C)REM 2026.DEC STRESS";
static u32 seed; static u16 mode;
static u16 rnd(void){ u32 x=seed; x^=x<<13; x^=x>>17; x^=x<<5; seed=x; return x>>8; }
static u16 mod(u16 v,u16 m){ while(v>=m) v-=m; return v; }
static void reg(u8 r,u8 v){ CTRL=0x8000|(r<<8)|v; }
static void vaddr(u16 a,u32 c){ CTRL32=((u32)(a&0x3fff)<<16)|(a>>14)|c; }
#define VRAMW 0x40000000UL
#define CRAMW 0xC0000000UL
#define VSRAMW 0x40000010UL
__asm__(".globl rte_only\nrte_only: rte\n");
__attribute__((interrupt_handler)) void hint(void){
  u16 r=rnd();
  if(mode&1){ vaddr((r&31)<<1,CRAMW); DATA=rnd()&0xEEE; }
  if(mode&2){ vaddr((r>>5&1)<<1,VSRAMW); DATA=rnd()&0x3ff; }
  if(mode&4){ reg(0x12,r); }
  if(mode&8){ vaddr(0x9000+(r&0x7fe),VRAMW); DATA=rnd(); }
}
void main_(void){
  u16 i,f; seed=0x1234567; 
  if(*(volatile u8*)0xA10001&0xF) *(volatile u32*)0xA14000=0x53454741;
  reg(0,4); reg(1,0x14);
  for(f=0;;f++){
    static const u8 sizes[5]={0,1,0x10,0x11,3}, hs[3]={0,2,3}; u16 r=rnd(); u16 w40=r&1;
    __asm__ volatile("move #0x2700,%sr"); reg(1,0x14);
    reg(2,0x30); reg(4,6); reg(3,0x28); reg(5,0x54); reg(13,0x2E); reg(15,2);
    reg(7,rnd()&63); reg(16,sizes[mod(r>>1&7,5)]); reg(17,rnd()&0x9f); reg(18,rnd()&0x9f);
    { reg(11,hs[mod(r>>4&3,3)]|((r>>6&1)<<2)); }
    reg(12,(w40?0x81:0)|((r>>7&1)<<3)); mode=r>>8&15; reg(10,3+(rnd()&31));
    reg(0,4|((r>>12&1)?0x20:0)|0x10);
    if((f&15)==0){ vaddr(0,VRAMW); for(i=0;i<0x4000;i++){ u16 v=rnd(); DATA=(i&0x30)?v&rnd():0; } }
    vaddr(0xA000,VRAMW); for(i=0;i<0x3000;i++) if((f&3)==0||(i&15)==0) DATA=rnd(); else DATA=i;
    vaddr(0,CRAMW); for(i=0;i<64;i++) DATA=rnd()&0xEEE;
    vaddr(0,VSRAMW); for(i=0;i<40;i++) DATA=rnd()&0x3ff;
    vaddr(0xBC00,VRAMW); for(i=0;i<512;i++) DATA=rnd()&0x3ff;
    vaddr(0xA800,VRAMW); for(i=0;i<80;i++){ DATA=(rnd()&255)+100; DATA=((rnd()&15)<<8)|mod(i+1,w40?80:64); DATA=rnd(); { u16 q=rnd(); DATA=(q&31)==0?0:mod(rnd()&511,460); } }
    reg(1,0x54); while(CTRL&8); while(!(CTRL&8)); __asm__ volatile("move #0x2300,%sr");
    for(i=0;i<3;i++){ while(CTRL&8); while(!(CTRL&8)); }
  }
}
__asm__(".globl _start\n_start: move #0x2700,%sr\n jbsr main_\n");

#!/bin/sh
# Builds app/core.wasm. Needs only: pip install ziglang==0.17.1 (or zig on the path)
set -e
cd "$(dirname "$0")"
ZIG="${ZIG:-python3 -m ziglang}"
G=genplus
SRC="host.c $(ls $G/*.c $G/m68k/*.c $G/z80/*.c $G/sound/*.c $G/cart_hw/*.c $G/cart_hw/svp/*.c $G/input_hw/*.c $G/cd_hw/*.c $G/ntsc/*.c)"
INC="-I. -I$G -I$G/m68k -I$G/z80 -I$G/sound -I$G/sound/minimp3 -I$G/cart_hw -I$G/cart_hw/svp -I$G/input_hw -I$G/cd_hw -I$G/ntsc"
$ZIG cc -target wasm32-wasi -mexec-model=reactor -O3 -fno-strict-aliasing -fno-sanitize=all -w \
  -DLSB_FIRST -DBYTE_ORDER=LITTLE_ENDIAN -DUSE_32BPP_RENDERING -DMAXROMSIZE=33554432 -DHOOK_CPU -DM68K_OVERCLOCK_SHIFT=16 -DHAVE_YM3438_CORE -DHAVE_OPLL_CORE \
  -mllvm -wasm-enable-sjlj -mexception-handling -include stddef.h $INC $SRC -lm -lsetjmp -s \
  -Wl,--initial-memory=100663296 -Wl,-z,stack-size=1048576 \
  -o ../app/core.wasm
ls -l ../app/core.wasm

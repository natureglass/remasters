#!/bin/sh
# Needs gcc-m68k-linux-gnu
cd "$(dirname "$0")" && m68k-linux-gnu-gcc -m68000 -Os -ffreestanding -fno-builtin -nostdlib -static -fno-pic -Wl,--build-id=none -T link.ld stress.c -o /tmp/stress.elf && m68k-linux-gnu-objcopy -O binary -j .text /tmp/stress.elf stress.bin && ls -l stress.bin

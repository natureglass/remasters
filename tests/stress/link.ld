SECTIONS { . = 0; .text : { *(.vec) *(.hdr) *(.text*) *(.rodata*) } .bss 0xFF0000 (NOLOAD) : { *(.bss*) *(.data*) } /DISCARD/ : { *(.note*) *(.comment*) *(.eh_frame*) } }

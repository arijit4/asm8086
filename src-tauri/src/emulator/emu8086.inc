; asm8086's own version of the helpers that programs get from
; INCLUDE 'emu8086.inc'. Same names and same registers, written here.
; `??TEXT x` is understood by the macro expander: it types out a string
; (or one character) with INT 10h, and needs AH = 0Eh.

PUTC MACRO char
    PUSH AX
    MOV AL, char
    MOV AH, 0Eh
    INT 10h
    POP AX
ENDM

GOTOXY MACRO col, row
    PUSH AX
    PUSH BX
    PUSH DX
    MOV AH, 02h
    MOV DH, row
    MOV DL, col
    MOV BH, 0
    INT 10h
    POP DX
    POP BX
    POP AX
ENDM

PRINT MACRO sdat
    PUSH AX
    MOV AH, 0Eh
    ??TEXT sdat
    POP AX
ENDM

PRINTN MACRO sdat
    PUSH AX
    MOV AH, 0Eh
    ??TEXT sdat
    MOV AL, 13
    INT 10h
    MOV AL, 10
    INT 10h
    POP AX
ENDM

; The console's cursor is not something a program can switch off.
CURSOROFF MACRO
    NOP
ENDM

CURSORON MACRO
    NOP
ENDM

; Rubs out the character before the cursor. Changes AX.
??ERASE MACRO
    MOV AH, 0Eh
    MOV AL, 8
    INT 10h
    MOV AL, ' '
    INT 10h
    MOV AL, 8
    INT 10h
ENDM

; Nothing to define: CALL PTHIS and its DB lines are rewritten where they are.
DEFINE_PTHIS MACRO
ENDM

; Prints the zero-terminated string at DS:SI.
DEFINE_PRINT_STRING MACRO
    LOCAL next, done
PRINT_STRING PROC
    PUSH AX
    PUSH SI
next:
    MOV AL, [SI]
    CMP AL, 0
    JE done
    MOV AH, 0Eh
    INT 10h
    INC SI
    JMP next
done:
    POP SI
    POP AX
    RET
PRINT_STRING ENDP
ENDM

; Reads a line into DS:DI, a buffer of DX bytes, and ends it with a zero.
DEFINE_GET_STRING MACRO
    LOCAL wait, store, room, done
GET_STRING PROC
    PUSH AX
    PUSH CX
    PUSH DI
    MOV CX, 0
wait:
    MOV AH, 0
    INT 16h
    CMP AL, 13
    JE done
    CMP AL, 8
    JNE store
    CMP CX, 0
    JE wait
    DEC DI
    DEC CX
    ??ERASE
    JMP wait
store:
    INC CX
    CMP CX, DX
    JB room
    DEC CX
    JMP wait
room:
    MOV [DI], AL
    INC DI
    MOV AH, 0Eh
    INT 10h
    JMP wait
done:
    MOV BYTE PTR [DI], 0
    POP DI
    POP CX
    POP AX
    RET
GET_STRING ENDP
ENDM

DEFINE_CLEAR_SCREEN MACRO
CLEAR_SCREEN PROC
    PUSH AX
    MOV AX, 0003h
    INT 10h
    POP AX
    RET
CLEAR_SCREEN ENDP
ENDM

; Reads a whole number, possibly negative, into CX.
; BX counts the digits typed and SI remembers a minus sign.
DEFINE_SCAN_NUM MACRO
    LOCAL wait, not_back, no_digit, not_minus, done, finish
SCAN_NUM PROC
    PUSH AX
    PUSH BX
    PUSH DX
    PUSH SI
    MOV CX, 0
    MOV BX, 0
    MOV SI, 0
wait:
    MOV AH, 0
    INT 16h
    CMP AL, 13
    JE done
    CMP AL, 8
    JNE not_back
    CMP BX, 0
    JE no_digit
    DEC BX
    MOV AX, CX
    MOV DX, 0
    PUSH BX
    MOV BX, 10
    DIV BX
    POP BX
    MOV CX, AX
    ??ERASE
    JMP wait
no_digit:
    CMP SI, 0
    JE wait
    MOV SI, 0
    ??ERASE
    JMP wait
not_back:
    CMP AL, '-'
    JNE not_minus
    MOV DX, BX
    OR DX, SI
    JNZ wait
    MOV SI, 1
    MOV AH, 0Eh
    INT 10h
    JMP wait
not_minus:
    CMP AL, '0'
    JB wait
    CMP AL, '9'
    JA wait
    SUB AL, '0'
    MOV AH, 0
    PUSH AX
    MOV AX, CX
    MOV DX, 10
    MUL DX
    TEST DX, DX
    POP DX
    JNZ wait            ; too big for 16 bits: ignore the digit
    ADD AX, DX
    JC wait
    MOV CX, AX
    INC BX
    MOV AL, DL
    ADD AL, '0'
    MOV AH, 0Eh
    INT 10h
    JMP wait
done:
    CMP SI, 0
    JE finish
    NEG CX
finish:
    POP SI
    POP DX
    POP BX
    POP AX
    RET
SCAN_NUM ENDP
ENDM

; Prints AX as an unsigned number.
DEFINE_PRINT_NUM_UNS MACRO
    LOCAL split, show
PRINT_NUM_UNS PROC
    PUSH AX
    PUSH BX
    PUSH CX
    PUSH DX
    MOV BX, 10
    MOV CX, 0
split:
    MOV DX, 0
    DIV BX
    PUSH DX
    INC CX
    CMP AX, 0
    JNE split
show:
    POP AX
    ADD AL, '0'
    MOV AH, 0Eh
    INT 10h
    LOOP show
    POP DX
    POP CX
    POP BX
    POP AX
    RET
PRINT_NUM_UNS ENDP
ENDM

; Prints AX as a signed number. Needs DEFINE_PRINT_NUM_UNS too.
DEFINE_PRINT_NUM MACRO
    LOCAL positive
PRINT_NUM PROC
    PUSH AX
    CMP AX, 0
    JGE positive
    PUTC '-'
    NEG AX
positive:
    CALL PRINT_NUM_UNS
    POP AX
    RET
PRINT_NUM ENDP
ENDM

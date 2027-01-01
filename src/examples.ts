export interface Example {
  id: string;
  title: string;
  tag: string;
  code: string;
  /** a file the program includes, opened beside it */
  include?: { name: string; code: string };
}

/** A submenu of the Examples menu. */
export interface ExampleGroup {
  title: string;
  examples: Example[];
}

export const EXAMPLE_GROUPS: ExampleGroup[] = [
  {
    title: "Basics",
    examples: [
      {
        id: "ex0",
        title: "Hello!",
        tag: "Get started with asm8086",
        code: `; Click "Run" (or Ctrl+Enter, Cmd+Enter on a Mac) to execute the program.
; Try a faster speed in the CPU window to see it fly.

.model small
.stack 100h

.data
    row01   db '    ██████  ██████  ██      ██  ██████  ██████  ██████  ██████', 13, 10, '$'
    row02   db '    ██░░██░ ██░░░░░ ████  ████░ ██░░██░ ██░░██░ ██░░██░ ██░░░░░', 13, 10, '$'
    row03   db '    ██████░ ██████  ██░░██ ░██░ ██████░ ██░ ██░ ██████░ ██████', 13, 10, '$'
    row04   db '    ██░░██░  ░░░██░ ██░  ░░ ██░ ██░░██░ ██░ ██░ ██░░██░ ██░░██░', 13, 10, '$'
    row05   db '    ██░ ██░ ██████░ ██░     ██░ ██████░ ██████░ ██████░ ██████░', 13, 10, '$'
    row06   db '     ░░  ░░  ░░░░░░  ░░      ░░  ░░░░░░  ░░░░░░  ░░░░░░  ░░░░░░', 13, 10, '$'
    row07   db '    ╔═════════════════════════════════════════════════════════╗', 13, 10, '$'
    row08   db '    ║          w r i t e   -   r u n   -   d e b u g          ║', 13, 10, '$'
    row09   db '    ╚═════════════════════════════════════════════════════════╝', 13, 10, 10, '$'
    loading db '    Booting  $'
    ready   db '  100%', 13, 10, 10, '    Ready. Press any key to begin...$'
    bye     db 13, 10, 10, '    Happy coding!', 13, 10, '$'

.code
main proc
    mov ax, @data
    mov ds, ax

    mov ax, 3 ; clear the screen
    int 10h

    mov ah, 9 ; the logo, a row at a time
    lea dx, row01
    int 21h
    lea dx, row02
    int 21h
    lea dx, row03
    int 21h
    lea dx, row04
    int 21h
    lea dx, row05
    int 21h
    lea dx, row06
    int 21h
    lea dx, row07
    int 21h
    lea dx, row08
    int 21h
    lea dx, row09
    int 21h

    lea dx, loading
    int 21h
    mov cx, 24  ; a progress bar, block by block
    mov ah, 2
    mov dl, 219 ; the solid block in DOS's character set
bar:
    int 21h
    loop bar

    lea dx, ready
    mov ah, 9
    int 21h
    mov ah, 0 ; wait for a key
    int 16h

    lea dx, bye
    mov ah, 9
    int 21h

    mov ah, 4ch ; back to DOS
    int 21h
main endp
end main
`,
      },
      {
        id: "ex1",
        title: "Hello, World",
        tag: "Print a message with INT 21h",
        code: `; Prints a message. DOS function 9 prints from DS:DX
; up to the first $ sign.

.model small
.stack 100h

.data
    message db 'Hello, World!$'

.code
main proc
    mov ax, @data
    mov ds, ax

    lea dx, message ; where the text starts
    mov ah, 9       ; print a string
    int 21h

    mov ah, 4ch ; back to DOS
    int 21h
main endp
end main
`,
      },
      {
        id: "ex2",
        title: "Characters and lines",
        tag: "Print one character at a time",
        code: `; Prints single characters with DOS function 2.
; 13 returns to the left edge and 10 moves down a line.

.model small
.stack 100h

.code
main proc
    mov ah, 2 ; print the character in DL
    mov dl, 'A'
    int 21h

    mov dl, 13 ; carriage return
    int 21h
    mov dl, 10 ; line feed
    int 21h

    mov dl, 'A'
    add dl, 1 ; letters are numbers: 'A' + 1 is 'B'
    int 21h

    mov ah, 4ch ; back to DOS
    int 21h
main endp
end main
`,
      },
      {
        id: "ex3",
        title: "Read a key",
        tag: "Wait for a key and show it",
        code: `; Waits for a key, then repeats it on the next line.

.model small
.stack 100h

.data
    ask    db 'Press any key: $'
    answer db 13, 10, 'You pressed: $'

.code
main proc
    mov ax, @data
    mov ds, ax

    lea dx, ask
    mov ah, 9
    int 21h

    mov ah, 1  ; read a key into AL, showing it
    int 21h
    mov bl, al ; keep it: the next calls change AL

    lea dx, answer
    mov ah, 9
    int 21h

    mov dl, bl
    mov ah, 2
    int 21h

    mov ah, 4ch ; back to DOS
    int 21h
main endp
end main
`,
      },
      {
        id: "ex4",
        title: "Read your name",
        tag: "Read a whole line of text",
        code: `; Reads a line with DOS function 0Ah. The buffer holds
; the room it has, the length typed, then the text.

.model small
.stack 100h

.data
    ask    db 'What is your name? $'
    greet  db 13, 10, 'Nice to meet you, $'
    buffer db 30, ?, 31 dup(?)

.code
main proc
    mov ax, @data
    mov ds, ax

    lea dx, ask
    mov ah, 9
    int 21h

    lea dx, buffer
    mov ah, 0ah ; read a line, ending with Enter
    int 21h

    mov bl, buffer[1] ; how many characters were typed
    mov bh, 0
    mov buffer[bx+2], '$'

    lea dx, greet
    mov ah, 9
    int 21h
    lea dx, buffer+2 ; the text starts at the third byte
    int 21h

    mov ah, 4ch ; back to DOS
    int 21h
main endp
end main
`,
      },
      {
        id: "ex5",
        title: "Variables and addresses",
        tag: "DB, DW and ways to reach memory",
        code: `; Step through this with the Memory window open and
; "Show variables" on.

.model small
.stack 100h

.data
    small db 7
    large dw 0ABCDh
    list  db 10, 20, 30, 40

.code
main proc
    mov ax, @data
    mov ds, ax

    mov al, small ; a byte goes in half a register
    mov bx, large ; a word fills a whole one

    lea si, list    ; SI = where the list starts
    mov cl, [si]    ; first item
    mov ch, [si+1]  ; second item
    mov dl, list[2] ; third item

    mov small, 99 ; write back to memory
    mov word ptr [si], 1234h

    mov ah, 4ch ; back to DOS
    int 21h
main endp
end main
`,
      },
    ],
  },
  {
    title: "Arithmetic",
    examples: [
      {
        id: "ex6",
        title: "Add and subtract",
        tag: "Watch the flags change",
        code: `; Step through and watch the flags: CF shows a carry,
; ZF a zero result and SF a negative one.

.model small
.stack 100h

.code
main proc
    mov al, 200
    add al, 100 ; too big for a byte: CF = 1

    mov al, 5
    sub al, 5 ; ZF = 1

    mov al, 3
    sub al, 4 ; goes below zero: CF = 1, SF = 1

    mov al, 127
    add al, 1 ; signed overflow: OF = 1

    mov ax, 1000
    inc ax
    neg ax ; AX = -1001

    mov ah, 4ch ; back to DOS
    int 21h
main endp
end main
`,
      },
      {
        id: "ex7",
        title: "Multiply and divide",
        tag: "Where MUL and DIV put results",
        code: `; Byte operations use AX; word operations use DX:AX.
; The ALU window shows each one.

.model small
.stack 100h

.code
main proc
    mov al, 12
    mov bl, 11
    mul bl ; AX = 132

    mov ax, 100
    mov bl, 7
    div bl ; AL = 14, AH = 2 left over

    mov ax, 1000
    mov bx, 500
    mul bx ; DX:AX = 500,000

    mov bx, 3000
    div bx ; AX = 166, DX = 2000

    mov ah, 4ch ; back to DOS
    int 21h
main endp
end main
`,
      },
      {
        id: "ex8",
        title: "Print a number",
        tag: "Turn a value into digits",
        code: `; DOS prints characters, not numbers. Dividing by 10
; peels off the digits, and the stack reverses them.

.model small
.stack 100h

.code
main proc
    mov ax, 1234
    call print_number

    mov ah, 4ch ; back to DOS
    int 21h
main endp

; Prints AX as an unsigned decimal number.
print_number proc
    push ax
    push bx
    push cx
    push dx
    mov bx, 10
    xor cx, cx ; how many digits
next_digit:
    xor dx, dx
    div bx     ; DX = last digit
    push dx
    inc cx
    test ax, ax
    jnz next_digit
write_digit:
    pop dx     ; digits come back first to last
    add dl, '0'
    mov ah, 2
    int 21h
    loop write_digit
    pop dx
    pop cx
    pop bx
    pop ax
    ret
print_number endp
end main
`,
      },
      {
        id: "ex9",
        title: "Add two digits",
        tag: "Calculate with typed input",
        code: `; Reads two digits and prints their sum.

.model small
.stack 100h

.data
    first  db 'First digit: $'
    second db 13, 10, 'Second digit: $'
    result db 13, 10, 'Sum: $'

.code
main proc
    mov ax, @data
    mov ds, ax

    lea dx, first
    mov ah, 9
    int 21h
    mov ah, 1
    int 21h
    sub al, '0' ; character to number
    mov bl, al

    lea dx, second
    mov ah, 9
    int 21h
    mov ah, 1
    int 21h
    sub al, '0'
    add bl, al

    lea dx, result
    mov ah, 9
    int 21h
    mov al, bl
    mov ah, 0
    call print_number

    mov ah, 4ch ; back to DOS
    int 21h
main endp

; Prints AX as an unsigned decimal number.
print_number proc
    push ax
    push bx
    push cx
    push dx
    mov bx, 10
    xor cx, cx ; how many digits
next_digit:
    xor dx, dx
    div bx     ; DX = last digit
    push dx
    inc cx
    test ax, ax
    jnz next_digit
write_digit:
    pop dx     ; digits come back first to last
    add dl, '0'
    mov ah, 2
    int 21h
    loop write_digit
    pop dx
    pop cx
    pop bx
    pop ax
    ret
print_number endp
end main
`,
      },
    ],
  },
  {
    title: "Decisions and loops",
    examples: [
      {
        id: "ex10",
        title: "Larger of two numbers",
        tag: "CMP and conditional jumps",
        code: `; Compares two numbers and prints the larger one.
; Try changing them.

.model small
.stack 100h

.data
    first  dw 42
    second dw 57

.code
main proc
    mov ax, @data
    mov ds, ax

    mov ax, first
    cmp ax, second ; sets the flags, keeps AX
    jge print      ; first is at least as large
    mov ax, second

print:
    call print_number

    mov ah, 4ch ; back to DOS
    int 21h
main endp

; Prints AX as an unsigned decimal number.
print_number proc
    push ax
    push bx
    push cx
    push dx
    mov bx, 10
    xor cx, cx ; how many digits
next_digit:
    xor dx, dx
    div bx     ; DX = last digit
    push dx
    inc cx
    test ax, ax
    jnz next_digit
write_digit:
    pop dx     ; digits come back first to last
    add dl, '0'
    mov ah, 2
    int 21h
    loop write_digit
    pop dx
    pop cx
    pop bx
    pop ax
    ret
print_number endp
end main
`,
      },
      {
        id: "ex11",
        title: "Count down",
        tag: "Repeat with LOOP",
        code: `; LOOP takes one from CX and jumps back until it is 0.

.model small
.stack 100h

.code
main proc
    mov cx, 9
next:
    mov dl, cl
    add dl, '0'
    mov ah, 2
    int 21h
    mov dl, ' '
    int 21h
    loop next

    mov ah, 4ch ; back to DOS
    int 21h
main endp
end main
`,
      },
      {
        id: "ex12",
        title: "Multiplication table",
        tag: "A loop with arithmetic inside",
        code: `; Prints the table of 7.

.model small
.stack 100h

.data
    times  db ' x $'
    equals db ' = $'

.code
main proc
    mov ax, @data
    mov ds, ax

    mov cx, 10
    mov bx, 1 ; what 7 is multiplied by
row:
    mov ax, 7
    call print_number
    lea dx, times
    mov ah, 9
    int 21h
    mov ax, bx
    call print_number
    lea dx, equals
    mov ah, 9
    int 21h
    mov ax, 7
    mul bx
    call print_number
    call new_line
    inc bx
    loop row

    mov ah, 4ch ; back to DOS
    int 21h
main endp

; Prints AX as an unsigned decimal number.
print_number proc
    push ax
    push bx
    push cx
    push dx
    mov bx, 10
    xor cx, cx ; how many digits
next_digit:
    xor dx, dx
    div bx     ; DX = last digit
    push dx
    inc cx
    test ax, ax
    jnz next_digit
write_digit:
    pop dx     ; digits come back first to last
    add dl, '0'
    mov ah, 2
    int 21h
    loop write_digit
    pop dx
    pop cx
    pop bx
    pop ax
    ret
print_number endp

; Moves to the start of the next line.
new_line proc
    push ax
    push dx
    mov ah, 2
    mov dl, 13
    int 21h
    mov dl, 10
    int 21h
    pop dx
    pop ax
    ret
new_line endp
end main
`,
      },
      {
        id: "ex13",
        title: "Menu",
        tag: "Choose an action with a key",
        code: `; Shows a menu until you press 3.

.model small
.stack 100h

.data
    menu  db 13, 10, '1) Greet  2) Say goodbye  3) Quit: $'
    hi    db 13, 10, 'Hello there!$'
    later db 13, 10, 'See you later!$'

.code
main proc
    mov ax, @data
    mov ds, ax

again:
    lea dx, menu
    mov ah, 9
    int 21h
    mov ah, 1
    int 21h

    cmp al, '1'
    je hello
    cmp al, '2'
    je bye
    cmp al, '3'
    je done
    jmp again ; anything else: ask again

hello:
    lea dx, hi
    jmp say
bye:
    lea dx, later
say:
    mov ah, 9
    int 21h
    jmp again

done:

    mov ah, 4ch ; back to DOS
    int 21h
main endp
end main
`,
      },
      {
        id: "ex14",
        title: "Endless loop",
        tag: "Practise Pause and Reset",
        code: `; Counts forever. Press Pause (Ctrl+Space, Cmd+. on a Mac) to look
; around, or Reset to start over.

.model small
.stack 100h

.code
main proc
    xor ax, ax
forever:
    inc ax
    jmp forever

    mov ah, 4ch ; back to DOS
    int 21h
main endp
end main
`,
      },
    ],
  },
  {
    title: "Arrays and strings",
    examples: [
      {
        id: "ex15",
        title: "Sum an array",
        tag: "Walk through a list with SI",
        code: `; Adds up a list of numbers. $ - marks counts
; the bytes in the list.

.model small
.stack 100h

.data
    marks db 72, 85, 90, 64, 88
    count equ $ - marks

.code
main proc
    mov ax, @data
    mov ds, ax

    lea si, marks
    mov cx, count
    xor ax, ax ; the running total
    xor bx, bx
add_one:
    mov bl, [si]
    add ax, bx
    inc si
    loop add_one

    call print_number

    mov ah, 4ch ; back to DOS
    int 21h
main endp

; Prints AX as an unsigned decimal number.
print_number proc
    push ax
    push bx
    push cx
    push dx
    mov bx, 10
    xor cx, cx ; how many digits
next_digit:
    xor dx, dx
    div bx     ; DX = last digit
    push dx
    inc cx
    test ax, ax
    jnz next_digit
write_digit:
    pop dx     ; digits come back first to last
    add dl, '0'
    mov ah, 2
    int 21h
    loop write_digit
    pop dx
    pop cx
    pop bx
    pop ax
    ret
print_number endp
end main
`,
      },
      {
        id: "ex16",
        title: "Largest in an array",
        tag: "Keep the best value so far",
        code: `; Finds the largest number in a list.

.model small
.stack 100h

.data
    values db 15, 82, 7, 143, 56, 99

.code
main proc
    mov ax, @data
    mov ds, ax

    lea si, values
    mov cx, 6
    mov al, [si] ; best so far
look:
    cmp al, [si]
    jae keep     ; unsigned compare
    mov al, [si]
keep:
    inc si
    loop look

    mov ah, 0
    call print_number

    mov ah, 4ch ; back to DOS
    int 21h
main endp

; Prints AX as an unsigned decimal number.
print_number proc
    push ax
    push bx
    push cx
    push dx
    mov bx, 10
    xor cx, cx ; how many digits
next_digit:
    xor dx, dx
    div bx     ; DX = last digit
    push dx
    inc cx
    test ax, ax
    jnz next_digit
write_digit:
    pop dx     ; digits come back first to last
    add dl, '0'
    mov ah, 2
    int 21h
    loop write_digit
    pop dx
    pop cx
    pop bx
    pop ax
    ret
print_number endp
end main
`,
      },
      {
        id: "ex17",
        title: "Bubble sort",
        tag: "Sort a list in place",
        code: `; Sorts the list by swapping neighbours. Open Memory
; and step to watch the values move.

.model small
.stack 100h

.data
    items db 64, 25, 12, 90, 3, 41

.code
main proc
    mov ax, @data
    mov ds, ax

    mov cx, 5       ; passes: one less than the items
pass:
    push cx
    lea si, items
compare:
    mov al, [si]
    cmp al, [si+1]
    jbe in_order
    xchg al, [si+1] ; swap the pair
    mov [si], al
in_order:
    inc si
    loop compare
    pop cx
    loop pass

    lea si, items
    mov cx, 6
show:
    mov al, [si]
    mov ah, 0
    call print_number
    mov dl, ' '
    mov ah, 2
    int 21h
    inc si
    loop show

    mov ah, 4ch ; back to DOS
    int 21h
main endp

; Prints AX as an unsigned decimal number.
print_number proc
    push ax
    push bx
    push cx
    push dx
    mov bx, 10
    xor cx, cx ; how many digits
next_digit:
    xor dx, dx
    div bx     ; DX = last digit
    push dx
    inc cx
    test ax, ax
    jnz next_digit
write_digit:
    pop dx     ; digits come back first to last
    add dl, '0'
    mov ah, 2
    int 21h
    loop write_digit
    pop dx
    pop cx
    pop bx
    pop ax
    ret
print_number endp
end main
`,
      },
      {
        id: "ex18",
        title: "Reverse a string",
        tag: "Push characters, pop them back",
        code: `; The stack gives things back in reverse order.

.model small
.stack 100h

.data
    word1 db 'assembly'
    length equ $ - word1

.code
main proc
    mov ax, @data
    mov ds, ax

    lea si, word1
    mov cx, length
    xor ax, ax
store:
    mov al, [si]
    push ax
    inc si
    loop store

    mov cx, length
show:
    pop dx
    mov ah, 2
    int 21h
    loop show

    mov ah, 4ch ; back to DOS
    int 21h
main endp
end main
`,
      },
      {
        id: "ex19",
        title: "Uppercase a sentence",
        tag: "Change letters one by one",
        code: `; Small letters are 32 above capitals in ASCII.

.model small
.stack 100h

.data
    text db 'the quick brown fox!$'

.code
main proc
    mov ax, @data
    mov ds, ax

    lea si, text
next:
    mov al, [si]
    cmp al, '$'
    je finished
    cmp al, 'a'
    jb skip
    cmp al, 'z'
    ja skip
    sub al, 32 ; to a capital
    mov [si], al
skip:
    inc si
    jmp next

finished:
    lea dx, text
    mov ah, 9
    int 21h

    mov ah, 4ch ; back to DOS
    int 21h
main endp
end main
`,
      },
      {
        id: "ex20",
        title: "String instructions",
        tag: "REP MOVSB and CMPSB",
        code: `; Copies a string and checks the copy. These use
; DS:SI as the source and ES:DI as the target.

.model small
.stack 100h

.data
    source db 'copy me'
    length equ $ - source
    copy   db length dup(?)
    same   db 'The copy matches.$'
    wrong  db 'Something differs.$'

.code
main proc
    mov ax, @data
    mov ds, ax

    mov es, ax ; ES = data too
    cld        ; move forwards

    lea si, source
    lea di, copy
    mov cx, length
    rep movsb ; copy CX bytes

    lea si, source
    lea di, copy
    mov cx, length
    repe cmpsb ; compare while equal
    jne differ

    lea dx, same
    jmp report
differ:
    lea dx, wrong
report:
    mov ah, 9
    int 21h

    mov ah, 4ch ; back to DOS
    int 21h
main endp
end main
`,
      },
    ],
  },
  {
    title: "Stack and procedures",
    examples: [
      {
        id: "ex21",
        title: "PUSH and POP",
        tag: "Last in, first out",
        code: `; Open the Stack window and step through this.

.model small
.stack 100h

.code
main proc
    mov ax, 1111h
    mov bx, 2222h

    push ax
    push bx ; BX is now on top

    pop ax ; AX = 2222h
    pop bx ; BX = 1111h: swapped

    pushf ; flags can be saved too
    popf

    mov ah, 4ch ; back to DOS
    int 21h
main endp
end main
`,
      },
      {
        id: "ex22",
        title: "Procedures",
        tag: "CALL and RET",
        code: `; A procedure is code you can use again. CALL saves
; where to return on the stack.

.model small
.stack 100h

.code
main proc
    mov ax, 5
    call double
    call double
    call print_number ; 20

    mov ah, 4ch ; back to DOS
    int 21h
main endp

; Doubles AX.
double proc
    add ax, ax
    ret
double endp

; Prints AX as an unsigned decimal number.
print_number proc
    push ax
    push bx
    push cx
    push dx
    mov bx, 10
    xor cx, cx ; how many digits
next_digit:
    xor dx, dx
    div bx     ; DX = last digit
    push dx
    inc cx
    test ax, ax
    jnz next_digit
write_digit:
    pop dx     ; digits come back first to last
    add dl, '0'
    mov ah, 2
    int 21h
    loop write_digit
    pop dx
    pop cx
    pop bx
    pop ax
    ret
print_number endp
end main
`,
      },
      {
        id: "ex23",
        title: "Factorial",
        tag: "A procedure that calls itself",
        code: `; Works out 6! by recursion. Watch the Stack window
; grow and shrink.

.model small
.stack 100h

.code
main proc
    mov bx, 6
    call factorial ; AX = 720
    call print_number

    mov ah, 4ch ; back to DOS
    int 21h
main endp

; AX = BX!
factorial proc
    cmp bx, 1
    jbe one
    push bx
    dec bx
    call factorial ; AX = (BX - 1)!
    pop bx
    mul bx
    ret
one:
    mov ax, 1
    ret
factorial endp

; Prints AX as an unsigned decimal number.
print_number proc
    push ax
    push bx
    push cx
    push dx
    mov bx, 10
    xor cx, cx ; how many digits
next_digit:
    xor dx, dx
    div bx     ; DX = last digit
    push dx
    inc cx
    test ax, ax
    jnz next_digit
write_digit:
    pop dx     ; digits come back first to last
    add dl, '0'
    mov ah, 2
    int 21h
    loop write_digit
    pop dx
    pop cx
    pop bx
    pop ax
    ret
print_number endp
end main
`,
      },
      {
        id: "ex24",
        title: "Macros",
        tag: "Name a block of code and reuse it",
        code: `; A macro is copied in wherever it is used.

.model small
.stack 100h

print macro message
    lea dx, message
    mov ah, 9
    int 21h
endm

repeat_char macro letter, times
    local again
    mov cx, times
    mov dl, letter
    mov ah, 2
again:
    int 21h
    loop again
endm

.data
    greeting db 'Macros$'
    ending   db 13, 10, 'Done.$'

.code
main proc
    mov ax, @data
    mov ds, ax

    print greeting
    repeat_char '=', 12
    print ending

    mov ah, 4ch ; back to DOS
    int 21h
main endp
end main
`,
      },
    ],
  },
  {
    title: "Bits and logic",
    examples: [
      {
        id: "ex25",
        title: "Show in binary",
        tag: "Shift bits into the carry flag",
        code: `; Prints BX bit by bit, highest first.

.model small
.stack 100h

.code
main proc
    mov bx, 0A5C3h
    mov cx, 16
bit:
    mov dl, '0'
    shl bx, 1 ; the top bit moves into CF
    jnc print
    mov dl, '1'
print:
    mov ah, 2
    int 21h
    loop bit

    mov ah, 4ch ; back to DOS
    int 21h
main endp
end main
`,
      },
      {
        id: "ex26",
        title: "Masks",
        tag: "AND, OR, XOR and TEST",
        code: `; A mask picks which bits to change. Use BIN in the
; CPU window.

.model small
.stack 100h

.code
main proc
    mov al, 10110101b
    and al, 00001111b ; keep the low four
    or al, 10000000b  ; set the top bit
    xor al, 11111111b ; flip every bit
    not al            ; and flip them back
    test al, 1        ; is it odd? ZF tells
    xor al, al        ; a short way to get 0

    mov ah, 4ch ; back to DOS
    int 21h
main endp
end main
`,
      },
      {
        id: "ex27",
        title: "Even or odd",
        tag: "Test the lowest bit",
        code: `; Reads a digit and says whether it is even.

.model small
.stack 100h

.data
    ask       db 'Type a digit: $'
    even_text db 13, 10, 'It is even.$'
    odd_text  db 13, 10, 'It is odd.$'

.code
main proc
    mov ax, @data
    mov ds, ax

    lea dx, ask
    mov ah, 9
    int 21h
    mov ah, 1
    int 21h

    lea dx, even_text
    test al, 1 ; the digit codes share its parity
    jz report
    lea dx, odd_text
report:
    mov ah, 9
    int 21h

    mov ah, 4ch ; back to DOS
    int 21h
main endp
end main
`,
      },
    ],
  },
  {
    title: "Screen and system",
    examples: [
      {
        id: "ex28",
        title: "Place text on screen",
        tag: "Move the cursor with INT 10h",
        code: `; Clears the screen and writes at chosen places.

.model small
.stack 100h

.data
    title1 db 'asm8086$'
    title2 db 'at row 4, column 14$'

.code
main proc
    mov ax, @data
    mov ds, ax

    mov ah, 0 ; set video mode: clears the screen
    mov al, 3
    int 10h

    mov dh, 2  ; row
    mov dl, 10 ; column
    mov ah, 2  ; move the cursor
    mov bh, 0
    int 10h
    lea dx, title1
    mov ah, 9
    int 21h

    mov dh, 4
    mov dl, 14
    mov ah, 2
    int 10h
    lea dx, title2
    mov ah, 9
    int 21h

    mov ah, 4ch ; back to DOS
    int 21h
main endp
end main
`,
      },
      {
        id: "ex29",
        title: "Time and date",
        tag: "Ask DOS what time it is",
        code: `; DOS function 2Ah gives the date and 2Ch the time.

.model small
.stack 100h

.code
main proc
    mov ah, 2ah ; CX = year, DH = month, DL = day
    int 21h
    mov bx, dx

    mov al, bl
    mov ah, 0
    call print_number
    mov dl, '/'
    mov ah, 2
    int 21h
    mov al, bh
    mov ah, 0
    call print_number
    mov dl, '/'
    mov ah, 2
    int 21h
    mov ax, cx
    call print_number
    call new_line

    mov ah, 2ch ; CH = hour, CL = minute
    int 21h
    mov al, ch
    mov ah, 0
    call print_number
    mov dl, ':'
    mov ah, 2
    int 21h
    cmp cl, 10
    jae minutes
    mov dl, '0' ; 9:5 reads better as 9:05
    int 21h
minutes:
    mov al, cl
    mov ah, 0
    call print_number

    mov ah, 4ch ; back to DOS
    int 21h
main endp

; Prints AX as an unsigned decimal number.
print_number proc
    push ax
    push bx
    push cx
    push dx
    mov bx, 10
    xor cx, cx ; how many digits
next_digit:
    xor dx, dx
    div bx     ; DX = last digit
    push dx
    inc cx
    test ax, ax
    jnz next_digit
write_digit:
    pop dx     ; digits come back first to last
    add dl, '0'
    mov ah, 2
    int 21h
    loop write_digit
    pop dx
    pop cx
    pop bx
    pop ax
    ret
print_number endp

; Moves to the start of the next line.
new_line proc
    push ax
    push dx
    mov ah, 2
    mov dl, 13
    int 21h
    mov dl, 10
    int 21h
    pop dx
    pop ax
    ret
new_line endp
end main
`,
      },
      {
        id: "ex30",
        title: "COM program",
        tag: "One segment, starting at 100h",
        code: `; A .com program needs no segments: code and data
; share one, and it starts at offset 100h.

org 100h

mov dx, offset message
mov ah, 9
int 21h
ret

message db 'Hello from a .com program!$'
`,
      },
    ],
  },
  {
    title: "Include files",
    examples: [
      {
        id: "ex31",
        title: "Print with the library",
        tag: "PRINT, PUTC and GOTOXY",
        code: `; The built-in library prints without DS:DX or $ signs.
; asm8086.inc and emu8086.inc are the same library.

include 'asm8086.inc'

org 100h

PRINTN 'PRINTN ends the line.'
PRINT 'PRINT does not, '
PRINT 'so this follows. '
PUTC '!' ; one character

GOTOXY 10, 4 ; column 10, row 4
PRINT 'Placed with GOTOXY'

ret
`,
      },
      {
        id: "ex32",
        title: "Read and print numbers",
        tag: "SCAN_NUM and PRINT_NUM",
        code: `; SCAN_NUM reads a number into CX and PRINT_NUM prints
; AX. Each helper needs its DEFINE_ line before END.

include 'asm8086.inc'

org 100h

PRINT 'First number: '
CALL SCAN_NUM
MOV BX, CX
PRINTN ''

PRINT 'Second number: '
CALL SCAN_NUM
PRINTN ''

PRINT 'Sum: '
MOV AX, BX
ADD AX, CX
CALL PRINT_NUM ; may be negative

ret

DEFINE_SCAN_NUM
DEFINE_PRINT_NUM
DEFINE_PRINT_NUM_UNS ; PRINT_NUM uses this one
END
`,
      },
      {
        id: "ex33",
        title: "Strings with the library",
        tag: "GET_STRING and PRINT_STRING",
        code: `; Strings here end with 0. PRINT_STRING prints from
; DS:SI and GET_STRING reads into DS:DI.

include 'asm8086.inc'

.model small
.stack 100h

.data
    name db 20 dup(?)

.code
main proc
    mov ax, @data
    mov ds, ax

    CALL CLEAR_SCREEN
    CALL PTHIS ; prints the DB below it
    db 'What is your name? ', 0

    lea di, name
    mov dx, 20 ; room in the buffer
    CALL GET_STRING

    PRINTN ''
    PRINT 'Hello, '
    lea si, name
    CALL PRINT_STRING

    mov ah, 4ch
    int 21h
main endp

    DEFINE_CLEAR_SCREEN
    DEFINE_PTHIS
    DEFINE_GET_STRING
    DEFINE_PRINT_STRING
end main
`,
      },
      {
        id: "ex34",
        title: "Your own include file",
        tag: "Share macros from a .inc",
        code: `; Uses the macros in greetings.inc, opened beside this.
; It runs as it is. To keep them, save both files in
; the same folder, the first one as greetings.inc.

include 'greetings.inc'

org 100h

GREET 'Ada'
GREET 'Alan'
LINE '=', 16

ret
`,
        include: {
          name: "greetings.inc",
          code: `; Macros to share between programs. No END here.

include 'asm8086.inc'

GREET MACRO who
    PRINT 'Hello, '
    PRINTN who
ENDM

LINE MACRO letter, times
    LOCAL again
    MOV CX, times
again:
    PUTC letter
    LOOP again
ENDM
`,
        },
      },
    ],
  },
  {
    title: "Segments",
    examples: [
      {
        id: "ex35",
        title: "Three segments",
        tag: "SEGMENT, ENDS and ASSUME",
        code: `; The full segment syntax: you name each segment and
; close it with ENDS. END start says where to begin.

data segment
    msg db 'Hello from three segments!$'
data ends

stack segment
    dw 128 dup(0)
stack ends

code segment
    assume cs:code, ds:data, ss:stack

start:
    mov ax, data ; a segment's name is its address
    mov ds, ax

    lea dx, msg
    mov ah, 9
    int 21h

    mov ah, 4ch
    int 21h
code ends

end start
`,
      },
      {
        id: "ex36",
        title: "Far main procedure",
        tag: "PUSH DS, then RET to DOS",
        code: `; The textbook layout. MAIN is a far procedure, and
; DS and 0 pushed first let its RET lead back to DOS.

stseg segment stack
    db 64 dup(?)
stseg ends

dtseg segment
    num1 db 25
    num2 db 17
    msg  db 'Sum = $'
dtseg ends

cdseg segment
    assume cs:cdseg, ds:dtseg, ss:stseg

    main proc far
        push ds
        mov ax, 0
        push ax

        mov ax, dtseg
        mov ds, ax

        mov dx, offset msg
        mov ah, 9
        int 21h

        mov al, num1
        add al, num2
        call show ; prints AL as two digits
        ret
    main endp

    show proc near
        aam ; AH = tens, AL = ones
        add ax, 3030h
        mov bx, ax
        mov ah, 2
        mov dl, bh
        int 21h
        mov dl, bl
        int 21h
        ret
    show endp
cdseg ends

end main
`,
      },
      {
        id: "ex37",
        title: "Extra segment copy",
        tag: "ASSUME ES and REP MOVSB",
        code: `; Copies a string from DS into the extra segment.
; MOVSB reads at DS:SI and writes at ES:DI.

data segment
    source db 'Copied into the extra segment!'
    count equ $ - source
data ends

extra segment
    target db count dup(?), '$'
extra ends

code segment
    assume cs:code, ds:data, es:extra

start:
    mov ax, data
    mov ds, ax
    mov ax, extra
    mov es, ax

    lea si, source
    lea di, target
    mov cx, count
    cld
    rep movsb

    push es ; print from the copy
    pop ds
    assume ds:extra
    lea dx, target
    mov ah, 9
    int 21h

    mov ah, 4ch
    int 21h
code ends

end start
`,
      },
      {
        id: "ex38",
        title: "COM in full syntax",
        tag: "One segment and ORG 100h",
        code: `; A .com program in full syntax: one segment holds
; the code and the variables, and starts at 100h.

code segment
    assume cs:code, ds:code
    org 100h

start:
    jmp begin ; step over the data

    msg db 'One segment, full syntax!$'

begin:
    mov dx, offset msg
    mov ah, 9
    int 21h
    ret
code ends

end start
`,
      },
    ],
  },
];

export const EXAMPLES: Example[] = EXAMPLE_GROUPS.flatMap((group) => group.examples);

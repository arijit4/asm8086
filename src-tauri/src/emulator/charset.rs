//! Code page 437, the character set of the IBM PC and DOS.
//!
//! The emulated machine works in bytes; source files and the screen are Unicode.

/// Glyphs DOS shows for bytes 0-31.
const LOW: &str = concat!(
    "\u{0000}☺☻♥♦♣♠•◘○◙♂♀♪♫☼",
    "►◄↕‼¶§▬↨↑↓→←∟↔▲▼",
);

/// Characters for bytes 128-255.
const HIGH: &str = concat!(
    "ÇüéâäàåçêëèïîìÄÅ",
    "ÉæÆôöòûùÿÖÜ¢£¥₧ƒ",
    "áíóúñÑªº¿⌐¬½¼¡«»",
    "░▒▓│┤╡╢╖╕╣║╗╝╜╛┐",
    "└┴┬├─┼╞╟╚╔╩╦╠═╬╧",
    "╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀",
    "αßΓπΣσµτΦΘΩδ∞φε∩",
    "≡±≥≤⌠⌡÷≈°∙·√ⁿ²■\u{00a0}",
);

/// The character a byte is displayed as.
pub fn glyph(byte: u8) -> char {
    let found = match byte {
        0 => Some(' '),
        1..=31 => LOW.chars().nth(usize::from(byte)),
        127 => Some('⌂'),
        128.. => HIGH.chars().nth(usize::from(byte - 128)),
        _ => Some(char::from(byte)),
    };
    found.unwrap_or(' ')
}

/// The byte for a character, or `None` if the code page doesn't have it.
pub fn encode(ch: char) -> Option<u8> {
    if ch.is_ascii() {
        return Some(ch as u8);
    }
    if let Some(index) = HIGH.chars().position(|c| c == ch) {
        return u8::try_from(index + 128).ok();
    }
    if ch == '⌂' {
        return Some(127);
    }
    LOW.chars()
        .position(|c| c == ch)
        .and_then(|index| u8::try_from(index).ok())
}

/// Reads a legacy DOS text file. ASCII and control bytes are kept as they are.
pub fn decode_text(bytes: &[u8]) -> String {
    bytes
        .iter()
        .map(|&b| if b < 128 { char::from(b) } else { glyph(b) })
        .collect()
}

/// The reverse of [`decode_text`]; `None` if some character has no byte.
pub fn encode_text(text: &str) -> Option<Vec<u8>> {
    text.chars()
        .map(|c| {
            if c.is_ascii() {
                Some(c as u8)
            } else {
                encode(c).filter(|&b| b >= 128)
            }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_byte_survives_a_round_trip() {
        let all: Vec<u8> = (0..=255).collect();
        assert_eq!(encode_text(&decode_text(&all)), Some(all));
        for byte in 1..=255u8 {
            assert_eq!(encode(glyph(byte)), Some(byte), "byte {byte}");
        }
    }

    #[test]
    fn maps_common_extended_characters() {
        assert_eq!(encode('é'), Some(0x82));
        assert_eq!(encode('█'), Some(0xDB));
        assert_eq!(encode('═'), Some(0xCD));
        assert_eq!(encode('€'), None);
    }
}

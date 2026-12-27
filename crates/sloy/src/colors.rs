//! sRGB colors in [light, dark] order. No palette lookup at runtime.
//! Use with `Theme::color_pair`. See docs/THEMING.md for the sources.
/// iOS system colors from the Human Interface Guidelines.
pub mod hig {
    pub const BLUE: [u32; 2] = [0x0088ff, 0x0091ff];
    pub const INDIGO: [u32; 2] = [0x6155f5, 0x6d7cff];
    pub const PURPLE: [u32; 2] = [0xcb30e0, 0xdb34f2];
    pub const PINK: [u32; 2] = [0xff2d55, 0xff375f];
    pub const RED: [u32; 2] = [0xff383c, 0xff4245];
    pub const ORANGE: [u32; 2] = [0xff8d28, 0xff9230];
    pub const YELLOW: [u32; 2] = [0xffcc00, 0xffd600];
    pub const GREEN: [u32; 2] = [0x34c759, 0x30d158];
    pub const MINT: [u32; 2] = [0x00c8b3, 0x00dac3];
    pub const TEAL: [u32; 2] = [0x00c3d0, 0x00d2e0];
    pub const CYAN: [u32; 2] = [0x00c0e8, 0x3cd3fe];
    pub const BROWN: [u32; 2] = [0xac7f5e, 0xb78a66];
    pub const GRAY: [u32; 2] = [0x8e8e93, 0x8e8e93];
    pub const GRAY2: [u32; 2] = [0xaeaeb2, 0x636366];
    pub const GRAY3: [u32; 2] = [0xc7c7cc, 0x48484a];
    pub const GRAY4: [u32; 2] = [0xd1d1d6, 0x3a3a3c];
    pub const GRAY5: [u32; 2] = [0xe5e5ea, 0x2c2c2e];
    pub const GRAY6: [u32; 2] = [0xf2f2f7, 0x1c1c1e];
}

/// Baseline Material 3 roles.
pub mod material3 {
    pub const PRIMARY: [u32; 2] = [0x6750a4, 0xd0bcff];
    pub const SECONDARY: [u32; 2] = [0x625b71, 0xccc2dc];
    pub const TERTIARY: [u32; 2] = [0x7d5260, 0xefb8c8];
    pub const ERROR: [u32; 2] = [0xb3261e, 0xf2b8b5];
    pub const PRIMARY_CONTAINER: [u32; 2] = [0xeaddff, 0x4f378b];
    pub const SECONDARY_CONTAINER: [u32; 2] = [0xe8def8, 0x4a4458];
    pub const TERTIARY_CONTAINER: [u32; 2] = [0xffd8e4, 0x633b48];
    pub const ERROR_CONTAINER: [u32; 2] = [0xf9dedc, 0x8c1d18];
    pub const SURFACE: [u32; 2] = [0xfef7ff, 0x141218];
    pub const SURFACE_CONTAINER: [u32; 2] = [0xf3edf7, 0x211f26];
    pub const OUTLINE: [u32; 2] = [0x79747e, 0x938f99];
    pub const OUTLINE_VARIANT: [u32; 2] = [0xcac4d0, 0x49454f];
}

/// Relative luminance of an sRGB color, in the range 0..=1.
pub fn luminance(rgb: u32) -> f64 {
    let linear = |value: u32| {
        let c = f64::from(value & 255) / 255.0;
        if c <= 0.04045 {
            c / 12.92
        } else {
            ((c + 0.055) / 1.055).powf(2.4)
        }
    };
    0.2126 * linear(rgb >> 16) + 0.7152 * linear(rgb >> 8) + 0.0722 * linear(rgb)
}

/// Choose black or white, whichever gives higher contrast.
pub fn contrasting_ink(rgb: u32) -> u32 {
    let l = luminance(rgb) + 0.05;
    if l / 0.05 >= 1.05 / l { 0 } else { 0xffffff }
}

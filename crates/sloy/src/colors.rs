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

/// Material 3 Design Kit roles in light, dark order.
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
    pub const ON_PRIMARY: [u32; 2] = [0xffffff, 0x381e72];
    pub const INVERSE_PRIMARY: [u32; 2] = [0xd0bcff, 0x6750a4];
    pub const ON_PRIMARY_CONTAINER: [u32; 2] = [0x4f378a, 0xeaddff];
    pub const ON_SECONDARY_CONTAINER: [u32; 2] = [0x4a4459, 0xe8def8];
    pub const ON_SECONDARY: [u32; 2] = [0xffffff, 0x332d41];
    pub const ON_ERROR_CONTAINER: [u32; 2] = [0x852221, 0xf9dedc];
    pub const SURFACE_CONTAINER_LOW: [u32; 2] = [0xf7f2fa, 0x1d1b20];
    pub const SURFACE_CONTAINER_HIGH: [u32; 2] = [0xece6f0, 0x2b2930];
    pub const ON_TERTIARY_CONTAINER: [u32; 2] = [0x633b48, 0xffd8e4];
    pub const ON_SURFACE: [u32; 2] = [0x1d1b20, 0xe6e0e9];
    pub const INVERSE_SURFACE: [u32; 2] = [0x322f35, 0xe6e0e9];
    pub const SURFACE_VARIANT: [u32; 2] = [0xe7e0ec, 0x49454f];
    pub const ON_SURFACE_VARIANT: [u32; 2] = [0x49454f, 0xcac4d0];
    pub const INVERSE_ON_SURFACE: [u32; 2] = [0xf5eff7, 0x322f35];
    pub const SURFACE_CONTAINER_LOWEST: [u32; 2] = [0xffffff, 0x0f0d13];
    pub const SURFACE_CONTAINER_HIGHEST: [u32; 2] = [0xe6e0e9, 0x36343b];
    pub const ON_ERROR: [u32; 2] = [0xffffff, 0x601410];
    pub const ON_TERTIARY: [u32; 2] = [0xffffff, 0x492532];
    pub const SCRIM: [u32; 2] = [0x000000, 0x000000];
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

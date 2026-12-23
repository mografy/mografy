//! Output mixing, glow, dither and grain: the loops of `packages/runtime/src/post.ts`, step for step.
//!
//! Every value is rounded where the JavaScript rounds it (sums and images are f32, arithmetic is f64), so both give the
//! same bytes; `tests/post-wasm.test.ts` holds them to that. Change both together.
//!
//! No allocator: `post.ts` lays the buffers out in this module's memory from `__heap_base` and passes their addresses.
//! The tables come from JavaScript too, so `pow` is the engine's own.
#![no_std]

use core::slice::{from_raw_parts, from_raw_parts_mut};

#[panic_handler]
fn panic(_: &core::panic::PanicInfo) -> ! {
    core::arch::wasm32::unreachable()
}

extern "C" {
    static __heap_base: u8;
}

/// The first address `post.ts` may use.
#[no_mangle]
pub extern "C" fn heap() -> usize {
    core::ptr::addr_of!(__heap_base) as usize
}

const LUT_SIZE: f64 = 4096.0;

#[inline(always)]
fn unit(v: f64) -> f64 {
    v.max(0.0).min(1.0)
}

/// JavaScript's Math.round for values that are not negative.
#[inline(always)]
fn round(v: f64) -> i32 {
    // Truncation is floor here. v - floor(v) is exact, unlike v + 0.5.
    let whole = unsafe { v.to_int_unchecked::<i32>() };
    whole + (v - whole as f64 >= 0.5) as i32
}

#[inline(always)]
fn encode(v: f64, lut: &[f32; 4097]) -> f64 {
    // `unit` keeps the index within 0..=4096.
    unsafe { *lut.get_unchecked(round(unit(v) * LUT_SIZE) as usize) as f64 }
}

/// Adds one RGBA picture to the RGB sums. `table`: 256 values, one for each byte.
#[no_mangle]
pub unsafe extern "C" fn add(sum: *mut f32, rgba: *const u8, pixels: usize, table: *const f64) {
    let (sum, rgba) = (from_raw_parts_mut(sum, pixels * 3), from_raw_parts(rgba, pixels * 4));
    let table = &*(table as *const [f64; 256]);
    for (s, p) in sum.chunks_exact_mut(3).zip(rgba.chunks_exact(4)) {
        s[0] = (s[0] as f64 + table[p[0] as usize]) as f32;
        s[1] = (s[1] as f64 + table[p[1] as usize]) as f32;
        s[2] = (s[2] as f64 + table[p[2] as usize]) as f32;
    }
}

/// Adds samples the graphics card summed (`FrameAccumulator.addMixed`): the low bytes of 16-bit numbers as RGBA rows,
/// then as many rows of their high bytes.
#[no_mangle]
pub unsafe extern "C" fn add_mixed(sum: *mut f32, data: *const u8, pixels: usize, unit: f64) {
    let sum = from_raw_parts_mut(sum, pixels * 3);
    let (low, high) = (from_raw_parts(data, pixels * 4), from_raw_parts(data.add(pixels * 4), pixels * 4));
    for ((s, l), h) in sum.chunks_exact_mut(3).zip(low.chunks_exact(4)).zip(high.chunks_exact(4)) {
        for c in 0..3 {
            s[c] = (s[c] as f64 + (l[c] as u32 | (h[c] as u32) << 8) as f64 / unit) as f32;
        }
    }
}

/// One pass of a box blur over 3 channels, clamped edges.
fn box_blur(src: &mut [f32], tmp: &mut [f32], w: usize, h: usize, r: usize) {
    let size = (2 * r + 1) as f64;
    for (row, out) in src.chunks_exact(w * 3).zip(tmp.chunks_exact_mut(w * 3)) {
        for c in 0..3 {
            let at = |x: usize| row[x * 3 + c] as f64;
            let mut acc = 0.0;
            for i in 0..=2 * r {
                acc += at(i.saturating_sub(r).min(w - 1));
            }
            for x in 0..w {
                out[x * 3 + c] = (acc / size) as f32;
                acc += at((x + r + 1).min(w - 1)) - at(x.saturating_sub(r));
            }
        }
    }
    for x in 0..w * 3 {
        let at = |y: usize| tmp[y * w * 3 + x] as f64;
        let mut acc = 0.0;
        for i in 0..=2 * r {
            acc += at(i.saturating_sub(r).min(h - 1));
        }
        for y in 0..h {
            src[y * w * 3 + x] = (acc / size) as f32;
            acc += at((y + r + 1).min(h - 1)) - at(y.saturating_sub(r));
        }
    }
}

/// Glow, added to `image`. `scratch`: three quarter-size RGB buffers, one after another.
#[no_mangle]
pub unsafe extern "C" fn glow(image: *mut f32, scratch: *mut f32, w: usize, h: usize, strength: f64, linear: bool, lut: *const f32) {
    const F: usize = 4;
    let (qw, qh) = (w.div_ceil(F), h.div_ceil(F));
    let n = qw * qh * 3;
    let image = from_raw_parts_mut(image, w * h * 3);
    let (bright, rest) = from_raw_parts_mut(scratch, n * 3).split_at_mut(n);
    let (halo, tmp) = rest.split_at_mut(n);
    let lut = &*(lut as *const [f32; 4097]);
    for qy in 0..qh {
        for qx in 0..qw {
            let (mut sum, mut count) = ([0.0f64; 3], 0.0);
            for y in qy * F..h.min(qy * F + F) {
                for x in qx * F..w.min(qx * F + F) {
                    let i = (y * w + x) * 3;
                    let p = [image[i] as f64, image[i + 1] as f64, image[i + 2] as f64];
                    let peak = p[0].max(p[1]).max(p[2]);
                    let weight = (((if linear { encode(peak, lut) } else { peak }) - 0.5) / 0.5).max(0.0);
                    for c in 0..3 {
                        sum[c] += p[c] * weight;
                    }
                    count += 1.0;
                }
            }
            let o = (qy * qw + qx) * 3;
            for c in 0..3 {
                bright[o + c] = (sum[c] / count) as f32;
            }
        }
    }
    halo.copy_from_slice(bright);
    let radius = |share: f64| (round(qh as f64 * share) as usize).max(1);
    let (core, wide) = (radius(0.006), radius(0.025));
    for _ in 0..3 {
        box_blur(bright, tmp, qw, qh, core);
        box_blur(halo, tmp, qw, qh, wide);
    }
    for (b, h) in bright.iter_mut().zip(halo.iter()) {
        *b = (*b as f64 * 2.0 + *h as f64) as f32;
    }
    let place = |v: usize, len: usize| {
        let f = ((v as f64 + 0.5) / F as f64 - 0.5).max(0.0).min((len - 1) as f64);
        let low = f as usize;
        (low, (low + 1).min(len - 1), f - low as f64)
    };
    for y in 0..h {
        let (y0, y1, ty) = place(y, qh);
        let (upper, lower) = (&bright[y0 * qw * 3..][..qw * 3], &bright[y1 * qw * 3..][..qw * 3]);
        for (x, px) in image[y * w * 3..][..w * 3].chunks_exact_mut(3).enumerate() {
            let (x0, x1, tx) = place(x, qw);
            for c in 0..3 {
                let mix = |row: &[f32]| row[x0 * 3 + c] as f64 * (1.0 - tx) + row[x1 * 3 + c] as f64 * tx;
                px[c] = (px[c] as f64 + strength * (mix(upper) * (1.0 - ty) + mix(lower) * ty)) as f32;
            }
        }
    }
}

/// `grainNoise` of post.ts.
#[inline(always)]
fn noise(x: u32, y: u32, frame: u32, seed: u32) -> f64 {
    let mut h = seed ^ x.wrapping_mul(0x27d4eb2d) ^ y.wrapping_mul(0x165667b1) ^ frame.wrapping_add(1).wrapping_mul(0x9e3779b1);
    h = (h ^ (h >> 15)).wrapping_mul(0x2c1b3c6d);
    h = (h ^ (h >> 12)).wrapping_mul(0x297a2d39);
    h ^= h >> 15;
    h as f64 / 4294967296.0
}

/// The mean of the sums, before glow.
#[no_mangle]
pub unsafe extern "C" fn mean(sum: *const f32, image: *mut f32, values: usize, count: f64) {
    for (i, s) in from_raw_parts_mut(image, values).iter_mut().zip(from_raw_parts(sum, values)) {
        *i = (*s as f64 / count) as f32;
    }
}

/// Encode, dither and grain: RGB floats to RGBA bytes. `bayer`: the 8 x 8 matrix, or null without dither.
#[no_mangle]
pub unsafe extern "C" fn finish(image: *const f32, out: *mut u8, w: usize, h: usize, linear: bool, lut: *const f32, bayer: *const f32, amount: f64, seed: u32, frame: u32) {
    let (image, out) = (from_raw_parts(image, w * h * 3), from_raw_parts_mut(out, w * h * 4));
    let lut = &*(lut as *const [f32; 4097]);
    for (y, (row, rgba)) in image.chunks_exact(w * 3).zip(out.chunks_exact_mut(w * 4)).enumerate() {
        let mut dither = [0.0f64; 8];
        if !bayer.is_null() {
            for (x, d) in dither.iter_mut().enumerate() {
                *d = *bayer.add((y & 7) * 8 + x) as f64;
            }
        }
        for (x, (p, o)) in row.chunks_exact(3).zip(rgba.chunks_exact_mut(4)).enumerate() {
            let grain = if amount != 0.0 { (noise(x as u32, y as u32, frame, seed) - 0.5) * amount } else { 0.0 };
            let n = grain + dither[x & 7];
            for c in 0..3 {
                let v = p[c] as f64;
                o[c] = round(unit(if linear { encode(v, lut) } else { v } + n) * 255.0) as u8;
            }
            o[3] = 255;
        }
    }
}

//! How much of one tiny grey frame stood in another: the search loop (`from`) of `packages/core/src/continuity.ts`, step
//! for step.
//!
//! The sums are whole numbers and everything after them is f64 in the JavaScript's order, so both give the same numbers;
//! `tests/join-wasm.test.ts` holds them to that. Change both together.
//!
//! No allocator: `join-core.ts` lays the frames out in this module's memory from `__heap_base`.
#![no_std]

use core::arch::wasm32::*;

#[panic_handler]
fn panic(_: &core::panic::PanicInfo) -> ! {
    unreachable()
}

extern "C" {
    static __heap_base: u8;
}

/// The first address `join-core.ts` may use.
#[no_mangle]
pub extern "C" fn heap() -> usize {
    core::ptr::addr_of!(__heap_base) as usize
}

const B: usize = 8;
const S: usize = 22;
const T: usize = 16;
const N: f64 = (B * B) as f64;

#[inline(always)]
fn total(v: v128) -> i32 {
    i32x4_extract_lane::<0>(v) + i32x4_extract_lane::<1>(v) + i32x4_extract_lane::<2>(v) + i32x4_extract_lane::<3>(v)
}

/// Eight pixels as 16-bit numbers.
#[inline(always)]
unsafe fn row(p: *const u8) -> v128 {
    i16x8_load_extend_u8x8(p)
}

/// `a`, `b`: the earlier and the later frame, `w` × `h` bytes. `d`: the detail of `b`. Writes share, x and y to `out`.
#[no_mangle]
pub unsafe extern "C" fn carried(a: *const u8, b: *const u8, d: *const f32, w: usize, h: usize, out: *mut f64) {
    let ones = i16x8_splat(1);
    let (mut all, mut got, mut gx, mut gy) = (0f64, 0f64, 0f64, 0f64);
    for y in (0..(h + 1).saturating_sub(B)).step_by(B) {
        for x in (0..(w + 1).saturating_sub(B)).step_by(B) {
            let mut weight = 0f64;
            for j in y..y + B {
                for i in x..x + B {
                    weight += *d.add(j * w + i) as f64;
                }
            }
            if weight < 60.0 {
                continue;
            }
            let mut block = [ones; B];
            let (mut sum, mut squares) = (i16x8_splat(0), i32x4_splat(0));
            for (j, q) in block.iter_mut().enumerate() {
                *q = row(b.add((y + j) * w + x));
                sum = i16x8_add(sum, *q);
                squares = i32x4_add(squares, i32x4_dot_i16x8(*q, *q));
            }
            let mq = total(i32x4_dot_i16x8(sum, ones)) as f64 / N;
            let nq = f64_sqrt((total(squares) as f64 - mq * mq * N).max(1e-3));
            let (mut best, mut bx, mut by) = (0f64, 0f64, 0f64);
            for v in y.saturating_sub(T)..=(h - B).min(y + T) {
                for u in x.saturating_sub(S)..=(w - B).min(x + S) {
                    let (mut sum, mut squares, mut cross) = (i16x8_splat(0), i32x4_splat(0), i32x4_splat(0));
                    for (j, q) in block.iter().enumerate() {
                        let s = row(a.add((v + j) * w + u));
                        sum = i16x8_add(sum, s);
                        squares = i32x4_add(squares, i32x4_dot_i16x8(s, s));
                        cross = i32x4_add(cross, i32x4_dot_i16x8(s, *q));
                    }
                    let m = total(i32x4_dot_i16x8(sum, ones)) as f64 / N;
                    let ns = f64_sqrt((total(squares) as f64 - m * m * N).max(1e-3));
                    if ns < nq * 0.45 {
                        continue;
                    }
                    let away = (u.abs_diff(x) + v.abs_diff(y)) as f64;
                    let r = (total(cross) as f64 - m * mq * N) / (ns * nq) - away * 0.0005;
                    if r > best {
                        best = r;
                        bx = x as f64 - u as f64;
                        by = y as f64 - v as f64;
                    }
                }
            }
            let k = ((best - 0.6) / 0.3).max(0.0).min(1.0) * weight;
            all += weight;
            got += k;
            gx += k * bx;
            gy += k * by;
        }
    }
    *out = if all != 0.0 { got / all } else { 1.0 };
    *out.add(1) = if got != 0.0 { gx / got } else { 0.0 };
    *out.add(2) = if got != 0.0 { gy / got } else { 0.0 };
}

#[inline(always)]
fn f64_sqrt(v: f64) -> f64 {
    f64x2_extract_lane::<0>(f64x2_sqrt(f64x2_splat(v)))
}

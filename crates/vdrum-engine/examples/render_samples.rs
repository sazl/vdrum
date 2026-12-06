// SPDX-License-Identifier: GPL-3.0-only
//! Renders the audio examples of the landing page with the engine itself (the init kit, no edits):
//! `cargo run --release -p vdrum-engine --example render_samples -- <out dir>`.
//!
//! * `<voice>.wav`: one note of each of the seven voices, velocity 127, until the voice is silent
//!   (at most 3 s).
//! * `groove.wav`: a two-bar pattern at 120 bpm played twice on all seven voices (notes sent at
//!   16th-note positions; VDrum has no sequencer, this example is the sequencer).
//!
//! * `samples.json`: duration and a 120-point peak outline of each file, and the groove's pattern
//!   and step length, for the page's waveforms and step grid.
//!
//! The files in site/public/audio were rendered from the v0.1.0 engine (commit d42a424); the page's
//! captions name that version, so update them when re-rendering from a changed engine.
//!
//! Output: the main output (DAC 1), 16 bit stereo at 44100 Hz, sample values unchanged.

use std::io::Write;
use vdrum_engine::defaults::{new_engine, DEFAULT_TRACK_NOTES};
use vdrum_engine::engine::{Engine, LxrEngine, ENGINE_RATE, TICK_FRAMES};
use vdrum_engine::fp::IeeeGuard;

const NAMES: [&str; 7] = ["drum1", "drum2", "drum3", "snare", "cymbal", "closed-hihat", "open-hihat"];

fn write_wav(path: &std::path::Path, samples: &[i16]) {
    let data_len = (samples.len() * 2) as u32;
    let mut f = std::io::BufWriter::new(std::fs::File::create(path).expect("create wav"));
    let mut h = Vec::with_capacity(44);
    h.extend_from_slice(b"RIFF");
    h.extend_from_slice(&(36 + data_len).to_le_bytes());
    h.extend_from_slice(b"WAVEfmt ");
    h.extend_from_slice(&16u32.to_le_bytes());
    h.extend_from_slice(&1u16.to_le_bytes()); // PCM
    h.extend_from_slice(&2u16.to_le_bytes()); // stereo
    h.extend_from_slice(&ENGINE_RATE.to_le_bytes());
    h.extend_from_slice(&(ENGINE_RATE * 4).to_le_bytes());
    h.extend_from_slice(&4u16.to_le_bytes());
    h.extend_from_slice(&16u16.to_le_bytes());
    h.extend_from_slice(b"data");
    h.extend_from_slice(&data_len.to_le_bytes());
    f.write_all(&h).unwrap();
    for s in samples {
        f.write_all(&s.to_le_bytes()).unwrap();
    }
}

/// Peak of |sample| (both channels) in `n` equal slices, 0..=1, rounded to 3 decimals.
fn peaks(pcm: &[i16], n: usize) -> Vec<f64> {
    let frames = pcm.len() / 2;
    (0..n)
        .map(|i| {
            let (a, b) = (i * frames / n, ((i + 1) * frames / n).max(i * frames / n + 1).min(frames));
            let p = pcm[a * 2..b * 2].iter().map(|s| s.unsigned_abs()).max().unwrap_or(0);
            (p as f64 / 32768.0 * 1000.0).round() / 1000.0
        })
        .collect()
}

fn note_on(e: &mut LxrEngine, note: u8, vel: u8) {
    for b in [0x90, note, vel] {
        e.midi_byte(b);
    }
}

fn main() {
    let out = std::path::PathBuf::from(std::env::args().nth(1).unwrap_or_else(|| "samples".into()));
    std::fs::create_dir_all(&out).unwrap();
    let _ieee = IeeeGuard::new();
    let ticks_per_s = ENGINE_RATE as usize / TICK_FRAMES;

    let mut json = String::from("{\n \"rate\": 44100,\n \"voices\": [\n");
    for (v, name) in NAMES.iter().enumerate() {
        let mut e = new_engine();
        for _ in 0..8 {
            e.tick(); // settle
        }
        note_on(&mut *e, DEFAULT_TRACK_NOTES[v], 127);
        let mut pcm = Vec::new();
        let mut quiet = 0;
        for i in 0..3 * ticks_per_s {
            let b = e.tick();
            let peak = b.dac1.iter().map(|s| s.unsigned_abs()).max().unwrap();
            quiet = if peak < 8 { quiet + 1 } else { 0 };
            pcm.extend_from_slice(&b.dac1);
            if i > ticks_per_s / 10 && quiet > ticks_per_s / 20 {
                break;
            }
        }
        write_wav(&out.join(format!("{name}.wav")), &pcm);
        json += &format!(
            "  {{\"id\": \"{name}\", \"file\": \"{name}.wav\", \"note\": {}, \"seconds\": {:.3}, \"peaks\": {:?}}}{}\n",
            DEFAULT_TRACK_NOTES[v],
            pcm.len() as f64 / 2.0 / ENGINE_RATE as f64,
            peaks(&pcm, 120),
            if v < 6 { "," } else { "" }
        );
        println!("{name}.wav {:.2} s", pcm.len() as f64 / 2.0 / ENGINE_RATE as f64);
    }

    // Groove: 16 steps per bar, two bars, x2. Rows: Drum 1..3, Snare, Cymbal, CH, OH.
    let rows: [&str; 7] = [
        "x.....x...x.....x.....x..x.....x",
        "..............x...............x.",
        "...........x.................x..",
        "....x.......x.......x.......x...",
        "x...............................",
        "x.x.x.x.x.xx..x.x.x.x.x.x.x...x.",
        "...........................x....",
    ];
    let mut e = new_engine();
    let step_frames = ENGINE_RATE as f64 * 60.0 / 120.0 / 4.0;
    let steps = 32 * 2;
    let total_ticks = ((steps as f64 * step_frames) as usize + ENGINE_RATE as usize * 2) / TICK_FRAMES;
    let mut pcm = Vec::new();
    let mut next = 0;
    for t in 0..total_ticks {
        while next < steps && (next as f64 * step_frames) as usize <= t * TICK_FRAMES {
            let s = next % 32;
            for (v, row) in rows.iter().enumerate() {
                // the cymbal only on the first downbeat (it rings for about 3 s)
                if row.as_bytes()[s] == b'x' && !(v == 4 && next >= 32) {
                    let accent = if s % 4 == 0 { 100 } else { 72 };
                    note_on(&mut *e, DEFAULT_TRACK_NOTES[v], accent);
                }
            }
            next += 1;
        }
        pcm.extend_from_slice(&e.tick().dac1);
    }
    write_wav(&out.join("groove.wav"), &pcm);
    json += &format!(
        " ],\n \"groove\": {{\"file\": \"groove.wav\", \"bpm\": 120, \"step_seconds\": {}, \"steps\": {steps}, \"cymbal_first_pass_only\": true, \"seconds\": {:.3}, \"rows\": {:?}, \"peaks\": {:?}}}\n}}\n",
        step_frames / ENGINE_RATE as f64,
        pcm.len() as f64 / 2.0 / ENGINE_RATE as f64,
        rows,
        peaks(&pcm, 240)
    );
    std::fs::write(out.join("samples.json"), json).unwrap();
    println!("groove.wav {:.2} s", pcm.len() as f64 / 2.0 / ENGINE_RATE as f64);
}

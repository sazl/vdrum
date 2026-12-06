// Lists the downloads of the release in /downloads/release.json (written by site/build.sh).
(() => {
  "use strict";

  const RELEASES = "https://github.com/sazl/vdrum/releases";

  const PLATFORMS = [
    { key: "macos", label: "macOS", sub: "universal" },
    { key: "windows", label: "Windows", sub: "x86_64" },
    { key: "linux", label: "Linux", sub: "x86_64" },
    { key: "all", label: "All platforms", sub: "one VST3 bundle" },
  ];
  const FORMATS = {
    vst3: { label: "VST3", order: 1 },
    clap: { label: "CLAP", order: 2 },
    au: { label: "AU", order: 3 },
    standalone: { label: "Standalone", order: 4 },
    other: { label: "Other", order: 9 },
  };
  const WHAT = {
    "macos/standalone": "VDrum.app, runs without a host",
    "macos/au": "Audio Unit v2 for Logic, GarageBand and other AU hosts",
    "windows/standalone": "VDrum.exe, runs without a host",
    "linux/standalone": "VDrum binary, runs without a host (JACK or ALSA)",
    "all/vst3": "Linux, Windows and macOS binaries in one VDrum.vst3",
  };

  function detectOs() {
    const p = (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || "";
    const ua = navigator.userAgent || "";
    const s = (p + " " + ua).toLowerCase();
    if (/iphone|ipad|android/.test(s)) return null;
    if (/mac/.test(s)) return "macos";
    if (/win/.test(s)) return "windows";
    if (/linux|x11/.test(s)) return "linux";
    return null;
  }

  function mib(bytes) {
    return (bytes / 1048576).toFixed(1) + " MB";
  }

  function el(tag, attrs, ...children) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null) continue;
      if (k === "class") e.className = v;
      else e.setAttribute(k, v);
    }
    for (const c of children) if (c != null) e.append(c);
    return e;
  }

  function dateText(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    return isNaN(d) ? "" : d.toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" });
  }

  function showNone(line, groups) {
    line.textContent = "";
    line.append("No release has been published yet. Builds will appear here, and on ",
      el("a", { href: RELEASES }, "GitHub"), ", when the first version is tagged.");
    groups.replaceChildren();
  }

  async function main() {
    const line = document.getElementById("release-line");
    const groups = document.getElementById("release-groups");
    const primary = document.getElementById("primary-download");
    const primaryNote = document.getElementById("primary-note");
    let rel;
    try {
      const r = await fetch("/downloads/release.json", { cache: "no-cache" });
      if (!r.ok) throw new Error(r.status);
      rel = await r.json();
    } catch (e) {
      line.textContent = "";
      line.append("The file list could not be loaded. All files are on the ", el("a", { href: RELEASES }, "GitHub releases page"), ".");
      return;
    }
    if (!rel.tag || !rel.files || rel.files.length === 0) {
      showNone(line, groups);
      return;
    }

    const os = detectOs();
    const date = dateText(rel.published_at);
    line.textContent = "";
    line.append(el("strong", null, "VDrum " + rel.tag), rel.prerelease ? ", pre-release" : "", date ? ", released " + date : "", ".");

    const order = PLATFORMS.slice();
    if (os) order.sort((a, b) => (b.key === os) - (a.key === os));

    const frag = document.createDocumentFragment();
    for (const p of order) {
      const files = rel.files
        .filter((f) => f.platform === p.key)
        .sort((a, b) => (FORMATS[a.format] || FORMATS.other).order - (FORMATS[b.format] || FORMATS.other).order);
      if (files.length === 0) continue;
      const list = el("ul");
      for (const f of files) {
        const fmt = (FORMATS[f.format] || FORMATS.other).label;
        const what = WHAT[p.key + "/" + f.format];
        list.append(el("li", null,
          el("a", { href: f.url, download: "", title: f.sha256 ? "SHA-256 " + f.sha256 : null },
            el("span", { class: "fmt" }, fmt),
            el("span", { class: "size" }, mib(f.size)),
            what ? el("span", { class: "what" }, what) : null)));
      }
      frag.append(el("section", { class: "group" + (p.key === os ? " is-yours" : ""), "aria-label": p.label },
        el("h3", null, p.label, el("small", null, p.sub)), list));
    }
    groups.replaceChildren(frag);

    const foot = el("p", { class: "release-foot" },
      "Checksums: ", el("a", { href: rel.sha256sums_url }, "SHA256SUMS.txt"),
      ". Release notes and older versions: ", el("a", { href: rel.release_url || RELEASES }, "GitHub"), ".");
    groups.after(foot);

    if (os) {
      const label = PLATFORMS.find((p) => p.key === os).label;
      primary.textContent = "Download for " + label;
    }
    primaryNote.textContent = rel.tag + ". CLAP, VST3, AU and standalone for macOS, Windows and Linux. Free, GPL-3.0.";
  }

  // ---- Audio: voice samples and the groove, rendered by the engine (site/public/audio, render_samples.rs).
  let ctx = null;
  const buffers = new Map();
  let groovePlayback = null; // { src, start, raf }

  function audioCtx() {
    if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === "suspended") ctx.resume();
    return ctx;
  }

  async function buffer(file) {
    if (!buffers.has(file)) {
      buffers.set(file, fetch("/audio/" + file)
        .then((r) => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); })
        .then((b) => new Promise((res, rej) => audioCtx().decodeAudioData(b, res, rej))));
    }
    return buffers.get(file);
  }

  async function play(file) {
    const c = audioCtx();
    const src = c.createBufferSource();
    src.buffer = await buffer(file);
    src.connect(c.destination);
    src.start();
    return src;
  }

  function drawPeaks(canvas, peaks) {
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const g = canvas.getContext("2d");
    g.scale(dpr, dpr);
    const n = peaks.length, bw = w / n, mid = h / 2;
    g.fillStyle = canvas.dataset.lit ? "#7fb0e8" : "#4f7fb6";
    for (let i = 0; i < n; i++) {
      const a = Math.max(0.5, Math.sqrt(peaks[i]) * mid * 0.95);
      g.fillRect(i * bw, mid - a, Math.max(1, bw - 1), a * 2);
    }
  }

  function setupVoices(data) {
    const items = document.querySelectorAll("#voice-list li[data-voice]");
    const byKey = new Map();
    const canvases = [];
    items.forEach((li) => {
      const v = data.voices.find((x) => x.id === li.dataset.voice);
      if (!v) return;
      const title = li.querySelector("h3"), desc = li.querySelector("p"), key = li.querySelector(".key");
      const btn = el("button", { class: "voice", type: "button", "aria-label": "Play " + title.textContent + " (" + v.seconds.toFixed(2) + " s)" });
      const icon = el("span", { class: "play", "aria-hidden": "true" });
      icon.innerHTML = '<svg viewBox="0 0 16 16"><path d="M4 2.5v11l9-5.5z"/></svg>';
      desc.className = "desc";
      const canvas = el("canvas", { "aria-hidden": "true" });
      btn.append(icon, title, desc, canvas, key);
      li.replaceChildren(btn);
      li.classList.add("ready");
      canvases.push([canvas, v.peaks]);
      const trigger = async () => {
        btn.classList.add("playing");
        canvas.dataset.lit = "1"; drawPeaks(canvas, v.peaks);
        try {
          const src = await play(v.file);
          src.onended = () => { btn.classList.remove("playing"); delete canvas.dataset.lit; drawPeaks(canvas, v.peaks); };
        } catch (e) { btn.classList.remove("playing"); }
      };
      btn.addEventListener("click", trigger);
      byKey.set(key.textContent.trim(), trigger);
    });
    const redraw = () => canvases.forEach(([c, p]) => drawPeaks(c, p));
    redraw();
    window.addEventListener("resize", redraw);
    document.addEventListener("keydown", (ev) => {
      if (ev.repeat || ev.metaKey || ev.ctrlKey || ev.altKey) return;
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement && document.activeElement.tagName)) return;
      const t = byKey.get(ev.key);
      if (t) t();
    });
  }

  const ROW_NAMES = ["Drum 1", "Drum 2", "Drum 3", "Snare", "Cymbal", "Closed hi-hat", "Open hi-hat"];

  function setupGroove(data) {
    const g = data.groove;
    const grid = document.getElementById("groove-grid");
    const btn = document.getElementById("groove-play");
    const rows = g.rows.map((pattern, r) => {
      const steps = el("div", { class: "steps" });
      const cells = [...pattern].map((c) => {
        const cell = el("span", { class: "cell" + (c === "x" ? " on" : "") });
        steps.append(cell);
        return cell;
      });
      const row = el("div", { class: "row", style: "display:contents" }, el("span", { class: "label" }, ROW_NAMES[r]), steps);
      grid.append(row);
      return { row, cells, pattern };
    });
    const len = g.rows[0].length;
    let lastStep = -1;

    function show(step) { // step: absolute step index, or -1 for none
      if (step === lastStep) return;
      lastStep = step;
      const s = step < 0 ? -1 : step % len;
      for (const [r, x] of rows.entries()) {
        x.cells.forEach((c, i) => c.classList.toggle("now", i === s));
        const hit = s >= 0 && x.pattern[s] === "x" && !(r === 4 && g.cymbal_first_pass_only && step >= len);
        x.row.querySelector(".label").style.color = hit ? "#fff" : "";
      }
    }

    function stop() {
      if (!groovePlayback) return;
      try { groovePlayback.src.stop(); } catch (e) { /* already stopped */ }
      cancelAnimationFrame(groovePlayback.raf);
      groovePlayback = null;
      btn.setAttribute("aria-pressed", "false");
      btn.querySelector("span").textContent = "Play a groove";
      show(-1);
    }

    btn.addEventListener("click", async () => {
      if (groovePlayback) { stop(); return; }
      btn.setAttribute("aria-pressed", "true");
      btn.querySelector("span").textContent = "Stop";
      try {
        const c = audioCtx();
        const src = c.createBufferSource();
        src.buffer = await buffer(g.file);
        src.connect(c.destination);
        const start = c.currentTime + 0.05;
        src.start(start);
        groovePlayback = { src, start, raf: 0 };
        src.onended = stop;
        const tick = () => {
          if (!groovePlayback) return;
          const t = c.currentTime - start - (c.outputLatency || c.baseLatency || 0);
          const step = Math.floor(t / g.step_seconds);
          show(t >= 0 && step < g.steps ? step : -1);
          groovePlayback.raf = requestAnimationFrame(tick);
        };
        tick();
      } catch (e) {
        stop();
      }
    });
  }

  async function setupAudio() {
    try {
      const r = await fetch("/audio/samples.json");
      if (!r.ok) throw new Error(r.status);
      const data = await r.json();
      setupGroove(data);
      setupVoices(data);
    } catch (e) {
      document.getElementById("groove-play").hidden = true;
    }
  }

  main();
  setupAudio();
})();

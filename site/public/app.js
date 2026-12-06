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

  main();
})();

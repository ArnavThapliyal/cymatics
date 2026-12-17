# cymatics

Turn any song (`.mp3` / `.wav`) into a clean, aligned sequence of **Chladni plate patterns**: the
sand figures that form on a vibrating plate. Each plate stands for one musical moment.

<h2 align="center">
  <a href="https://arnavthapliyal.github.io/cymatics/">▶ Open the web app: arnavthapliyal.github.io/cymatics</a>
</h2>

<p align="center">
  <a href="https://arnavthapliyal.github.io/cymatics/"><img alt="Open the web app" src="https://img.shields.io/badge/Try_it_now-in_your_browser-E8D9B0?style=for-the-badge&labelColor=111111"></a>
</p>

<p align="center">Free, nothing to install, and your audio never leaves your computer.</p>

Each plate is the nodal set of the 2D standing-wave equation:

```
a·cos(nπx)·cos(mπy) + b·cos(mπx)·cos(nπy) = 0
```

`(m, n, a, b)` come from the audio: the dominant pitch sets `m`, the spectral centroid (brightness) sets `n`,
and the bass-versus-treble balance sets the mix `a, b`. The full algorithm is in
[`spec/algorithm.md`](spec/algorithm.md). It is implemented twice, and both versions give the same plates:

| | `/web` | `/cli` |
|---|---|---|
| Runs | in your browser, 100% local, no uploads | Python, every CPU core |
| Install | none: open the page (GitHub Pages ready) | `uv sync` |
| Output | preview, sheet PNG/SVG, ZIP of frames | `frame_001.png/.svg`, `sheet.png/.svg`, `frames.json` |

## Demo

How it works, in 45 seconds: choose a song, pick a style, set the space between plates, choose how many plates and the layout, then download.

<p align="center">
  <a href="docs/demo.mp4"><img src="docs/demo.gif" alt="Walkthrough: choosing an audio file, switching styles, adjusting the space between plates, choosing the number of plates, grid layout, and downloading" width="900"></a>
</p>

<p align="center"><a href="docs/demo.mp4">Watch the full-quality video (MP4)</a> · <a href="https://arnavthapliyal.github.io/cymatics/">Try it yourself</a></p>

## Features

- **Auto mode** (default): finds onsets and spectral changes; a sensitivity control and a dedup threshold stop
  repeated sections from producing identical plates.
- **Count mode**: an exact number of plates (8–60 in the UI), spread evenly across the track.
- **Presets**: *Classic Sand* (warm fine grain), *Obsidian Ink* (crisp dark lines for light backgrounds),
  *Neon Resonance* (cyan glow). You can change the color, grain/density and line thickness.
- **Transparent exports**: no background, text, timestamps or borders in the artwork.
- **Vector SVG** (marching squares, optional grain filter) and **high-res PNG** with particle grain.
- **Strict layout**: plates one after another in a strip (default), or a grid with N columns (1 column = vertical).
  The space between plates is adjustable (0 = touching). Every plate sits in an identical `cell × cell`
  square at `(padding + col·(cell+gap), padding + row·(cell+gap))` and is never cropped.

## Web app

No build step. Serve the folder and open it:

```sh
python3 -m http.server -d web 8000   # then open http://localhost:8000
```

Live at https://arnavthapliyal.github.io/cymatics/, served from the `gh-pages` branch (the contents of `web/`).
To redeploy after changing `web/`:

```sh
git push origin "$(git subtree split --prefix web main)":gh-pages --force
```

The audio is decoded in your browser and never leaves your machine.

## CLI

Needs Python ≥ 3.11 and [uv](https://docs.astral.sh/uv/).

```sh
cd cli
uv sync
uv run cymatics song.mp3                                   # auto mode, plates in one row, PNG + SVG
uv run cymatics song.mp3 --mode count --count 24 --layout grid --cols 6 --gap 0 --preset neon_resonance
uv run cymatics song.wav --preset obsidian_ink --thickness 3 --grain 0 --format svg --out out/
uv run cymatics --help
```

Main options: `--mode auto|count`, `--count`, `--sensitivity`, `--dedup`, `--preset`, `--color`, `--grain`,
`--thickness`, `--glow`, `--layout strip|grid`, `--cols`, `--cell`, `--gap`, `--padding`,
`--format png|svg|both`, `--out`, `--workers`.

## Development

```sh
cd cli && uv run pytest -q          # Python tests
node --test web/tests/*.mjs            # web tests (Node ≥ 18)
python3 spec/golden/make_golden.py  # regenerate the golden test tones
```

## Credits

Created by **[Your Name](https://github.com/your-handle)**. <!-- CREATOR CREDIT: replace -->

## License

[AGPL-3.0](LICENSE). If you run a modified version as a network service, you must offer its source code to
its users. Bundled third-party code: [JSZip](https://stuk.github.io/jszip/) (MIT).

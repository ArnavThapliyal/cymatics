# cymatics

Turn any song (`.mp3` / `.wav`) into a clean, aligned sequence of **Chladni plate patterns**: the
sand figures that form on a vibrating plate. Each plate stands for one musical moment.

**Try it in your browser:** https://arnavthapliyal.github.io/cymatics/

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

<!-- DEMO VIDEO: replace with your video embed / link -->
> _Demo video coming soon._

## Features

- **Auto mode** (default): finds onsets and spectral changes; a sensitivity control and a dedup threshold stop
  repeated sections from producing identical plates.
- **Count mode**: an exact number of plates (8–60 in the UI), spread evenly across the track.
- **Presets**: *Classic Sand* (warm fine grain), *Obsidian Ink* (crisp dark lines for light backgrounds),
  *Neon Resonance* (cyan glow). You can change the color, grain/density and line thickness.
- **Transparent exports**: no background, text, timestamps or borders in the artwork.
- **Vector SVG** (marching squares, optional grain filter) and **high-res PNG** with particle grain.
- **Strict layout**: a horizontal strip or a grid with N columns. Every plate sits in an identical `cell × cell`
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
uv run cymatics song.mp3                                   # auto mode, grid of 6 columns, PNG + SVG
uv run cymatics song.mp3 --mode count --count 24 --layout strip --preset neon_resonance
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

# cymatics — algorithm specification (single source of truth)

Both implementations (`cli/` Python, `web/` JavaScript) MUST follow this document exactly. Where this
document fixes a constant, formula or rounding rule, both sides use it verbatim, so the same audio gives
the same plate list `(t, m, n, a, b)` in both. Only grain particle placement (RNG) may differ.

All angles in radians. `log` = natural log. `round` = round half away from zero
(Python: `math.floor(x + 0.5)` for x ≥ 0; JS: `Math.round` for x ≥ 0 — all rounded values here are ≥ 0
except `a, b`, which use `round2` below).
`round2(v) = sign(v) * floor(|v| * 100 + 0.5) / 100` (2-decimal rounding, half away from zero).

---------------------------------------------------------------------------------------------------
## 1. Audio
1. Decode the file, mix to mono by averaging channels.
2. Resample to `SR = 22050` Hz (Python: `librosa.load(path, sr=22050, mono=True)`;
   Web: `decodeAudioData` on an `OfflineAudioContext` whose rate is 22050 (the browser resamples while
   decoding); if the decoded buffer's rate is not 22050, render it through
   `OfflineAudioContext(1, ceil(duration*22050), 22050)`. Channel averaging is done manually.)
3. Peak-normalise: `y = y / max(|y|)` if `max(|y|) > 1e-9`, else leave as is (silence).
4. `duration = len(y) / SR`.

## 2. STFT (power spectrogram)
- `N_FFT = 2048`, `HOP = 512`, periodic Hann window `w[i] = 0.5 - 0.5*cos(2*pi*i/N_FFT)`, i = 0..N_FFT-1.
- Centered frames: frame `k` covers samples `[k*HOP - N_FFT/2, k*HOP + N_FFT/2)`; samples outside
  `[0, len(y))` are 0 (zero padding, not reflection).
- Number of frames `K = floor(len(y) / HOP) + 1`. Frame time `t_k = k * HOP / SR`.
- Power `P[k][j] = |FFT(w * frame_k)[j]|^2` for bins `j = 0 .. N_FFT/2` (1025 bins).
  Bin frequency `f_j = j * SR / N_FFT`.

## 3. Bands
`BAND_EDGES = [30, 60, 120, 250, 500, 1000, 2000, 4000, 8000]` Hz → 8 bands.
Band `b` energy for a power spectrum `p`: `E_b = sum p[j]` for bins with `EDGE[b] <= f_j < EDGE[b+1]`.
Groups: `bass = E_0+E_1+E_2` (30–250 Hz), `mid = E_3+E_4+E_5` (250–2000), `treble = E_6+E_7` (2000–8000).

## 4. Onset envelope (spectral flux)
1. `L[k][j] = log(1 + 100 * sqrt(P[k][j]))` (log-compressed magnitude).
2. `flux[0] = 0`; `flux[k] = sum_j max(0, L[k][j] - L[k-1][j])` for k ≥ 1.
3. If `max(flux) > 0`: `flux = flux / max(flux)`.
4. Smooth with a centered moving average of width 3 (edges: average over the frames that exist):
   `env[k] = mean(flux[max(0,k-1) .. min(K-1,k+1)])`.

## 5. Slicing → list of moments (seconds)

### Mode B — manual count (`--mode count --count N`, N clamped to 1..200; UI offers 8..60)
`t_i = (i + 0.5) * duration / N`, i = 0..N-1. No deduplication.

### Mode A — auto (default, `--mode auto`)
Parameters: `sensitivity s ∈ [0,1]` (default 0.5, higher = more plates), `dedup d ∈ [0,1]`
(default 0.02, higher = more aggressive merging), `min_gap` seconds (default 0.4), `max_plates` (default 60).
1. `W = max(1, round(0.10 * SR / HOP))` (= 4 frames).
   `delta = 0.02 + 0.30 * (1 - s)`.
2. Candidate frame `k` (1 ≤ k ≤ K-2) is a peak iff
   `env[k] == max(env[k-W .. k+W])` (window clamped to [0, K-1]) AND
   `env[k] >= mean(env[k-3W .. k+3W]) + delta` (window clamped).
   Strength of the candidate = `env[k]`.
   Opening candidate: always add frame `k_open` with strength 0 before step 3, so the first section gets a
   plate (a real onset within `min_gap` of it replaces it, being stronger). `k_open` = the first frame with
   `sum_j P[k][j] >= 1e-6` (skips leading silence); 0 if there is none.
3. Min-gap: walk candidates in time order; keep one if its time is ≥ `min_gap` after the last kept one;
   if it is closer and stronger than the last kept, it replaces it (ties keep the earlier).
4. For each remaining candidate compute its plate params (§6) and its feature vector (§6.1).
   Dedup: walk in time order; drop the candidate if
   (a) its `(m, n, a, b)` equals any already-kept plate's, or
   (b) cosine distance `1 - cos_sim(feature, kept_feature) < d` for ANY already-kept plate.
5. If more than `max_plates` remain: keep the `max_plates` strongest (ties → earlier), then restore time order.
6. Fallback: if step 2 found no real onset peaks (only the opening candidate exists: silence, drone,
   steady tone), use Mode B with N = 8 instead (no dedup).

## 6. Mapping a moment → plate params `(m, n, a, b)`
Analysis spectrum at time `t`: `k0 = round(t * SR / HOP)` clamped to [0, K-1].
- Mode B (count): centered window, `p[j] = mean(P[k][j] for k in max(0,k0-2) .. min(K-1,k0+2))`.
- Mode A (auto): the window starts AFTER the onset (frames up to k0+1 straddle the change):
  `p[j] = mean(P[k][j] for k in min(K-1,k0+2) .. min(K-1,k0+6))` (a frame reaches ±2 hops,
  so k0+2 is the first frame clear of the change).

Noise filtering: `ps = moving average of p over bins, centered width 5` (edges: average over existing bins).

Silence rule: if `sum(p) < 1e-6` → `(m, n, a, b) = (1, 2, 1.00, -1.00)` (feature = zero vector).

1. **m — dominant peak.** Search bins with `40 <= f_j <= 2000` Hz for `jmax = argmax ps[j]`
   (ties → lowest j). Parabolic refinement on `ln(ps + 1e-12)` using neighbours jmax±1
   (skip if a neighbour is out of the search range or the denominator is 0):
   `delta = 0.5 * (l[-1] - l[+1]) / (l[-1] - 2 l[0] + l[+1])`, `f0 = (jmax + delta) * SR / N_FFT`.
   Clamp `f0` to [40, 2000]. `m = 1 + round(9 * log(f0/40) / log(2000/40))` → m ∈ 1..10.
2. **n — spectral centroid.** `c = sum(f_j * ps[j]) / sum(ps[j])` over bins with `30 <= f_j < 8000`.
   If the denominator is 0, `c = 100`. Clamp to [100, 6000]. `n = 2 + round(10 * log(c/100) / log(6000/100))` → n ∈ 2..12.
   If `n == m`: `n = n + 1`, and if that exceeds 12, `n = m - 1`.
3. **a, b — bass vs treble balance.** `bass`, `treble` per §3 computed on `p` (not `ps`).
   Power ratios in music are heavily bass-skewed, so work in the log domain, centred on a typical mix:
   `L = log((bass + 1e-12) / (treble + 1e-12))`, `r = tanh((L - 3) / 3)` ∈ (-1, 1).
   `s = +1 if r >= 0 else -1`, `q = 1 - 0.65 * |r|` ∈ [0.35, 1].
   `a = 1.00`, `b = round2(s * q)`.
   (Never 0, so no plate degenerates to a plain `cos·cos` grid; balanced spectra give the classic
   `a = ±b` figures, extreme spectra give softer, wavier ones; the sign flips between bass- and
   treble-heavy moments.)

### 6.1 Feature vector (dedup only)
`v_b = log(1 + E_b / (sum_b E_b + 1e-12) * 1000)` for the 8 bands of `p` (not `ps`).
`cos_sim(u, v) = u·v / (|u| |v|)`; if both norms are 0 it is 1 (two silent moments are the same),
if exactly one norm is 0 it is 0 (silence never matches sound).

## 7. Field
For a cell rendered at resolution `R` (pixels), pixel centre coordinates
`x_i = (i + 0.5) / R`, `y_j = (j + 0.5) / R`, i, j = 0..R-1 (x = column, y = row, origin top-left).
```
f(x, y) = [ a*cos(n*pi*x)*cos(m*pi*y) + b*cos(m*pi*x)*cos(n*pi*y) ] / (|a| + |b|)
```
Gradient (per unit coordinate):
```
fx = [ -a*n*pi*sin(n*pi*x)*cos(m*pi*y) - b*m*pi*sin(m*pi*x)*cos(n*pi*y) ] / (|a|+|b|)
fy = [ -a*m*pi*cos(n*pi*x)*sin(m*pi*y) - b*n*pi*cos(m*pi*x)*sin(n*pi*y) ] / (|a|+|b|)
```
Distance to the nodal line in pixels (first-order): `dist = |f| / max(sqrt(fx^2 + fy^2) / R, 1e-6)`.

## 8. Style
`Style = { color: '#RRGGBB', grain: 0..1, thickness: px, glow: px }`.
Thickness and glow are given in pixels **at a 512 px cell** and scale linearly: `T = thickness * cell/512`,
`G = glow * cell/512`.

| preset id        | name            | color     | grain | thickness | glow |
|------------------|-----------------|-----------|-------|-----------|------|
| `classic_sand`   | Classic Sand    | `#E8D9B0` | 0.70  | 1.5       | 0    |
| `obsidian_ink`   | Obsidian Ink    | `#111111` | 0.00  | 2.5       | 0    |
| `neon_resonance` | Neon Resonance  | `#00F0FF` | 0.15  | 2.0       | 6    |

The customizer overrides `color`, `grain`, `thickness` (and `glow` in the CLI).
Valid ranges: `color` = `#RRGGBB`, `0 <= grain <= 1`, `0.25 <= thickness <= 20`, `0 <= glow <= 40`;
out-of-range values are an error (CLI exits 2 with a message; the web UI sliders cannot produce them).

## 9. Raster frame (PNG / canvas), size `cell × cell`, RGBA
Background: fully transparent (alpha 0). Never draw anything else (no text, borders, backgrounds).
1. Line alpha: `A_line = clamp(T/2 + 0.5 - dist, 0, 1) * (1 - 0.6 * grain)`.
2. Grain (only if `grain > 0`): `count = round(grain * cell * cell * 0.12)` particles.
   Weight per pixel `w = exp(-(dist / sigma)^2)` with `sigma = 1.5*T + 3`.
   Draw candidates uniformly over pixels and accept with probability `w` until `count` are accepted
   (or `40 * count` candidates were drawn). Each accepted particle adds alpha `u ∈ [0.35, 1.0)` (uniform)
   to its pixel: `A_grain = min(1, sum)`. RNG seeded with the frame index (1-based); PRNG may differ per
   implementation (Python: `numpy.random.default_rng(seed)`; JS: mulberry32(seed)).
3. `A = max(A_line, A_grain)`. Pixel = `(color.rgb, round(255 * A))`.
4. Glow (only if `G > 0`): `A_glow = 0.8 * gaussian_blur(A, sigma = G/2)` computed on the float alpha
   `A` (before quantising), and set to 0 where `A_glow < 0.02` (no faint haze across the plate).
   Composite UNDER the frame: `A_out = A + A_glow * (1 - A)`, same colour. The glow is clipped to the cell.

## 10. Vector frame (SVG)
1. Sample `f` at `S × S` grid points (`--svg-res`, default 256), point `(i, j)` at
   `x = i/(S-1), y = j/(S-1)` (grid includes the edges).
2. Marching squares at level 0 (Python: `skimage.measure.find_contours(F, 0)` with `F[j][i]`;
   JS: own implementation with linear interpolation, saddle cells resolved by the centre value).
3. Scale points by `cell / (S-1)`, format with 2 decimals, one `<path d="M x,y L x,y ...">` per contour
   (append `Z` if the contour is closed). Attributes on a wrapping `<g>`:
   `fill="none" stroke="#RRGGBB" stroke-width="T" stroke-linecap="round" stroke-linejoin="round"`.
4. Grain filter (only if `grain > 0`), in `<defs>`, applied to the `<g>` via `filter="url(#grain)"`:
   `<feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed="{frame index}" result="noise"/>`
   `<feDisplacementMap in="SourceGraphic" in2="noise" scale="{round2(grain * T * 3)}" xChannelSelector="R" yChannelSelector="G"/>`
5. Glow (only if `G > 0`): filter `glow` = `feGaussianBlur stdDeviation=G/2` merged under SourceGraphic
   (if grain also on, the glow filter's input is the grain result; use one combined filter `fx`).
   Every filter uses `filterUnits="userSpaceOnUse" x="0" y="0" width="{cell}" height="{cell}"` (the cell:
   same clipping as the PNG). In a sheet, filter ids get the frame index as a suffix (`fx-3`, `grain-3`)
   so each frame keeps its own seed.
6. Root: `<svg xmlns="http://www.w3.org/2000/svg" width="{cell}" height="{cell}" viewBox="0 0 {cell} {cell}">`.
   No `<rect>`, no `<text>`, no background.

## 11. Layout (sheet)
Inputs: plate count `N`, `layout ∈ {strip, grid}` (default strip: plates one after another), `cols` (grid only, default 6), `cell` (default 512),
`gap` (default 32), `padding` (default 64).
- strip: `C = N`, `Rw = 1`. grid: `C = min(cols, N)`, `Rw = ceil(N / cols)`.
- `W = 2*padding + C*cell + (C-1)*gap`, `H = 2*padding + Rw*cell + (Rw-1)*gap`.
- Plate `i` (0-based, time order): `col = i % C`, `row = floor(i / C)`,
  `x = padding + col*(cell + gap)`, `y = padding + row*(cell + gap)`.
- Every plate occupies exactly `cell × cell` at `(x, y)`; plates are never cropped or scaled.
- Sheet background transparent. SVG sheet = each frame's content in `<g transform="translate(x,y)">`.
- Web only: if `W > 16384` or `H > 16384` or `W*H > 268,435,456` for PNG, warn and offer grid mode.

## 12. Outputs
- CLI writes into `--out` (default `./cymatics_out/<input stem>/`):
  `frame_001.png`, `frame_001.svg`, …, `sheet.png`, `sheet.svg` (per `--format png|svg|both`),
  and `frames.json` = `{ "source", "duration", "mode", "settings": {...},
  "frames": [{ "index": 1, "t": 1.234, "m": 3, "n": 5, "a": 0.71, "b": -0.71 }, ...] }`
  (`t` rounded to 3 decimals).
- Web: preview + download sheet PNG / sheet SVG / ZIP of all frames (`frame_001.png` + `.svg` + `frames.json`).

## 13. Golden fixtures (`spec/golden/`)
`make_golden.py` writes deterministic 22050 Hz mono 16-bit WAVs (so no resampling in tests) and
`expected.json` = CLI analysis output (`frames` list) for each WAV in Mode B (count 4) and Mode A defaults.
The web tests read the same WAVs and must match `m, n` exactly and `a, b, t` within 0.011.

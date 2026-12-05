# Strategy — Almost Got It!

## The moment
Cuteness at first glance is the brief, so the picture is one frozen
moment rather than a posed portrait: a tiny cream puppy stretching one
paw up — pink toe beans to the viewer — to touch a soap bubble that is
about to pop. Tongue out, tail wagging (motion arcs), eyes huge and
glossy looking up at the bubble. The raised paw and the bubble give the
eye a story to finish: *almost got it.*

## Composition
- The head fills most of the frame; oversized eyes with three
  highlights each are the first thing read at small size.
- Floppy caramel ears frame the face; a forehead patch, blush cheeks,
  brow dots and lashes add character without clutter.
- Warm peach morning background with soft bokeh and sparkles; a green
  meadow strip with grass and small flowers grounds the puppy.
- Teal collar with a gold bell is the one cool-colour accent against
  the warm palette.

## Craft (drawn entirely with code)
- No image assets, no network: `main.ts` rasterises shapes itself —
  scanline-filled polygons and bezier blobs, thick stroked paths,
  vertical gradients — at 2x supersampling, then downsamples for soft
  anti-aliased edges.
- Fur is hundreds of short seeded strokes clipped to the head and body,
  so every run draws the identical picture (deterministic RNG).
- The PNG is encoded by hand (IHDR/IDAT/IEND with CRC32 and zlib
  deflate): 1024x1024, well under the 1 MiB gate, written to
  `/output/entry.png` (or `$MAKEFUN_OUTPUT_DIR`).

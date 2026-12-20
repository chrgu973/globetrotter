# Flag Quiz data

Builds `data/flags.json` (look-alike flags, zoom windows, similar flags) from `vendor/flags/4x3`. Not part of the site; run it when a flag is added or changed. Needs Node and sharp (`npm install sharp` in a scratch folder, or set `NODE_PATH` to one).

Run from this folder, with the repo root as the argument (intermediate files are written here; delete them afterwards):

```
node analyze.cjs ../.. raw.json   # pixel comparisons (colour, grey, per block)
node struct.cjs ../..             # same layout without colours -> struct.json
node zoomclash.cjs ../..          # zoom windows and zoom look-alikes -> zoom.json (a few minutes)
node similar.cjs ../..            # similar flags per continent -> like.json
node build.cjs ../..              # writes data/flags.json
```

Thresholds and what they mean: `data/SOURCES.md` (flags.json).

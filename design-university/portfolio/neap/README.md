# Neap

An invented tide app for sea swimmers, used to practise a whole brand at once. Open `index.html`, `app.html` and `guide.html` from disk, and play `film.mp4`. The posters and `thread-end.jpg` are finished images.

- Tides are NOAA predictions for San Francisco, station 9414290, 27 December 2026 to 3 January 2027, stored in `source/tide.json`. After that the app shows an example day.
- The Tide Post is a Blender model (`source/post.py`). Its pictures, and the swim cap, are renders, not photographs. `source/label.html` draws the printed scale.
- `source/score.py` writes the music. It also reads the owner's sound effects library, which is not in this repository and must never be added.
- To rebuild, bundle each `source/*.mjs` with esbuild. `post3d.mjs` needs three.js and `--global-name=neapPost`.
- Fonts: Anybody and Instrument Sans, SIL Open Font License.

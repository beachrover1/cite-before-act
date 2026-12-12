# Pitch video

`cite-before-act-pitch.mp4` is the 30-second pitch (1080p, H.264 with stereo AAC).

`src/` holds what it was made from:

- `scene.html` and `timing.js`: the animation, driven frame by frame from one timing sheet.
- `encode.html`: the music, sound effects and voice mix, plus the MP4 encoder (WebCodecs in Chrome).
- `tts.mjs`: records the voice lines with Kokoro, an open model from Hugging Face, run locally.
- `render.mjs` and `shots.mjs`: drive Chrome to render the frames and encode the file.

To rebuild it, install `kokoro-js`, `puppeteer-core`, `gsap` and `mp4-muxer` in `src/`, then run `node tts.mjs af_heart 0.95` and `node render.mjs all`. It needs Google Chrome installed.

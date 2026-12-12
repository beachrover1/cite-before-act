// One source of truth for when things happen (seconds). Used by the picture and by the sound.
window.T = {
  dur: 30, fps: 30,
  vo: { l1a: 0.35, l1b: 3.95, l2: 7.85, l3: 11.4, l4: 17.55, l5: 20.5, l6: 25.6 },
  voLen: { l1a: 3.2, l1b: 2.9, l2: 3.05, l3: 5.4, l4: 1.3, l5: 3.25, l6: 2.8 },
  cuts: [7.5, 11.25, 20, 25],
  s1: { docs: 0.25, docGap: 0.12, countEnd: 2.9, collapse: 3.4, card: 3.5, claims: [3.95, 4.4, 4.85], claimDur: 0.42, glitch: 5.45, head: 5.95, out: 7.05 },
  s2: { in: 7.5, typeStart: 7.95, typeEnd: 8.5, click: 8.8, tools: 8.9, toolGap: 0.1, tiles: 9.12, tileGap: 0.065, flip: 9.5, flipGap: 0.06, out: 10.8 },
  s3: { in: 11.25, capture: 11.5, captureGap: 0.16, quote: 13.15, quoteEnd: 13.9, scan: 13.95, scanEnd: 14.45, words: 14.5, wordsEnd: 15.3, accept: 15.4, swap: 16.1, scan2: 16.3, scan2End: 16.65, discard: 16.68, slam: 17.5, out: 19.55 },
  s4: { in: 20.0, gauge: 20.35, gaugeEnd: 21.6, ladder: 21.1, ladderGap: 0.16, fire: 22.25, stamp: 22.9, out: 24.55 },
  s5: { in: 25.0, title: 25.5, tag: 26.25, chips: 27.1, url: 27.6, fade: 29.3 },
};

import { KokoroTTS } from 'kokoro-js';
import fs from 'node:fs';
const voice = process.argv[2] || 'af_heart';
const speed = Number(process.argv[3] || 0.95);
const LINES = [
  ['l1a', 'Vetting a vendor means reading hundreds of pages.'],
  ['l1b', 'A.I. can do it in seconds. But can you trust it?'],
  ['l2', 'Cite Before Act runs thirteen fixed checks on any vendor.'],
  ['l3', 'Tavily gathers the evidence. Claude proposes the findings. Code verifies every quote.'],
  ['l4', 'No quote, no claim.'],
  ['l5', 'The verdict comes from published rules. Never from the model.'],
  ['l6', 'Cite Before Act. Vendor risk you can verify.'],
];
const tts = await KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', { dtype: 'fp32', device: 'cpu' });
const out = {};
const only = process.argv[4] ? process.argv[4].split(',') : null;
for (const [id, text] of LINES) {
  if (only && !only.includes(id)) continue;
  const a = await tts.generate(text, { voice, speed });
  await a.save(`audio/${voice}-${id}.wav`);
  out[id] = +(a.audio.length / a.sampling_rate).toFixed(2);
}
console.log(voice, speed, JSON.stringify(out), 'total', Object.values(out).reduce((x, y) => x + y, 0).toFixed(2));

// Module worker: holds the decoded signal and runs analysis off the UI thread.
// Messages in:  {type:'load', buffer:ArrayBuffer (Float64 samples, transferred)}
//               {type:'analyse', id, mode, count, sensitivity, dedup, minGap, maxPlates}
// Messages out: {type:'loaded', duration}
//               {type:'progress', id, done, total}
//               {type:'result', id, plates, duration}
//               {type:'error', id, message}
import { SR, onsetEnvelope } from './dsp.js';
import { platesAuto, platesCount } from './slicing.js';

let y = null;
let envelope = null; // cached onset envelope for y (independent of the auto-mode sliders)

self.onmessage = (e) => {
  const msg = e.data;
  try {
    if (msg.type === 'load') {
      y = new Float64Array(msg.buffer);
      envelope = null;
      self.postMessage({ type: 'loaded', duration: y.length / SR });
      return;
    }
    if (msg.type === 'analyse') {
      if (!y) throw new Error('no audio loaded');
      const { id } = msg;
      const duration = y.length / SR;
      let plates;
      if (msg.mode === 'count') {
        plates = platesCount(y, duration, msg.count);
      } else {
        if (!envelope) {
          envelope = onsetEnvelope(y, (done, total) =>
            self.postMessage({ type: 'progress', id, done, total }));
        }
        plates = platesAuto(y, duration, {
          sensitivity: msg.sensitivity, dedup: msg.dedup, minGap: msg.minGap,
          maxPlates: msg.maxPlates, envelope,
        });
      }
      self.postMessage({ type: 'result', id, plates, duration });
    }
  } catch (err) {
    self.postMessage({ type: 'error', id: msg && msg.id, message: String((err && err.message) || err) });
  }
};

// ISBN-Scanner: nutzt den eingebauten BarcodeDetector, wenn vorhanden, sonst ZXing (wird beim ersten Mal geladen).
const ZXING = 'https://cdn.jsdelivr.net/npm/@zxing/browser@0.1.5/+esm';

export function createScanner(video, onCode) {
  let stopped = false, stream = null, timer = null, controls = null;

  function stop() {
    stopped = true;
    clearTimeout(timer);
    if (controls) { try { controls.stop(); } catch {} }
    if (stream) stream.getTracks().forEach(t => t.stop());
    try { video.srcObject = null; } catch {}
  }
  function found(code) {
    if (stopped) return;
    stop();
    onCode(code);
  }

  async function start() {
    if ('BarcodeDetector' in window) {
      try {
        const formats = await window.BarcodeDetector.getSupportedFormats();
        if (formats.includes('ean_13')) {
          const det = new window.BarcodeDetector({ formats: ['ean_13'] });
          stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
          if (stopped) return stop();
          video.srcObject = stream;
          await video.play();
          const tick = async () => {
            if (stopped) return;
            try {
              const r = await det.detect(video);
              const c = r.find(x => /^97[89]\d{10}$/.test(x.rawValue));
              if (c) return found(c.rawValue);
            } catch {}
            timer = setTimeout(tick, 150);
          };
          tick();
          return;
        }
      } catch (e) {
        if (e && e.name === 'NotAllowedError') throw e;
      }
    }
    const { BrowserMultiFormatReader } = await import(ZXING);
    if (stopped) return;
    const reader = new BrowserMultiFormatReader();
    controls = await reader.decodeFromConstraints(
      { video: { facingMode: { ideal: 'environment' } }, audio: false },
      video,
      res => {
        if (!res) return;
        const t = res.getText();
        if (/^97[89]\d{10}$/.test(t)) found(t);
      }
    );
    if (stopped) stop();
  }

  return { start, stop };
}

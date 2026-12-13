// Turns a goal replay into a vertical MP4 (Reels / TikTok / Shorts) and hands it to Android to share or save.
import { Muxer, ArrayBufferTarget } from 'mp4-muxer';

export const CLIP_W = 720, CLIP_H = 1280, CLIP_FPS = 30;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** drawFrame(i) must paint frame i into `canvas`. */
export async function encodeClip(canvas, total, drawFrame, onProgress) {
  if (typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined') {
    try { return await encodeWebCodecs(canvas, total, drawFrame, onProgress); } catch (e) { console.warn('WebCodecs clip failed, falling back', e); }
  }
  return encodeMediaRecorder(canvas, total, drawFrame, onProgress);
}

async function encodeWebCodecs(canvas, total, drawFrame, onProgress) {
  let config = null;
  for (const codec of ['avc1.4d0028', 'avc1.42002a', 'avc1.640028', 'avc1.42001f']) {
    const c = { codec, width: CLIP_W, height: CLIP_H, bitrate: 6_000_000, framerate: CLIP_FPS };
    try { const s = await VideoEncoder.isConfigSupported(c); if (s.supported) { config = c; break; } } catch { /* try next */ }
  }
  if (!config) throw new Error('No H.264 encoder');
  const muxer = new Muxer({ target: new ArrayBufferTarget(), video: { codec: 'avc', width: CLIP_W, height: CLIP_H, frameRate: CLIP_FPS }, fastStart: 'in-memory', firstTimestampBehavior: 'offset' });
  let err = null;
  const enc = new VideoEncoder({ output: (chunk, meta) => muxer.addVideoChunk(chunk, meta), error: (e) => { err = e; } });
  enc.configure(config);
  const us = 1e6 / CLIP_FPS;
  for (let i = 0; i < total; i++) {
    if (err) throw err;
    await drawFrame(i);
    const vf = new VideoFrame(canvas, { timestamp: Math.round(i * us), duration: Math.round(us) });
    enc.encode(vf, { keyFrame: i % 60 === 0 });
    vf.close();
    while (enc.encodeQueueSize > 3) await sleep(3);
    if (i % 3 === 0) { onProgress(i / total); await sleep(0); }
  }
  await enc.flush();
  enc.close();
  if (err) throw err;
  muxer.finalize();
  onProgress(1);
  return { blob: new Blob([muxer.target.buffer], { type: 'video/mp4' }), mime: 'video/mp4', ext: 'mp4' };
}

async function encodeMediaRecorder(canvas, total, drawFrame, onProgress) {
  const types = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
  const mime = types.find((m) => window.MediaRecorder?.isTypeSupported?.(m));
  if (!mime || !canvas.captureStream) throw new Error('Video recording is not supported on this device');
  const stream = canvas.captureStream(0);
  const track = stream.getVideoTracks()[0];
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 6_000_000 });
  const chunks = [];
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  const done = new Promise((r) => { rec.onstop = r; });
  rec.start(250);
  const t0 = performance.now();
  for (let i = 0; i < total; i++) {
    await drawFrame(i);
    track.requestFrame?.();
    onProgress(i / total);
    await sleep(Math.max(0, t0 + ((i + 1) * 1000) / CLIP_FPS - performance.now()));
  }
  rec.stop();
  await done;
  const type = mime.split(';')[0];
  return { blob: new Blob(chunks, { type }), mime: type, ext: type.includes('mp4') ? 'mp4' : 'webm' };
}

function b64(u8) {
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s);
}

/** action: 'share' | 'save'. Uses the Android app bridge when present, else the browser. */
export async function deliverClip(clip, action) {
  const bridge = window.FloppyBridge;
  if (bridge) {
    const u8 = new Uint8Array(await clip.blob.arrayBuffer());
    const CH = 393216; // multiple of 3, so each base64 chunk decodes on its own
    bridge.clipBegin();
    for (let i = 0; i < u8.length; i += CH) bridge.clipChunk(b64(u8.subarray(i, i + CH)));
    bridge.clipEnd(action, clip.mime, clip.ext);
    return 'android';
  }
  const file = new File([clip.blob], `floppy-fc-goal.${clip.ext}`, { type: clip.mime });
  if (action === 'share' && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: 'Floppy FC' }); return 'shared'; } catch { /* cancelled */ }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(clip.blob); a.download = file.name; a.click();
  return 'downloaded';
}

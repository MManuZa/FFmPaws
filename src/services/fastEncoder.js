/**
 * Motor RÁPIDO: WebCodecs (decodificación + codificación H.264 por hardware/nativa del
 * navegador) a través de mediabunny. Suele ser 10-50x más rápido que x264 en WebAssembly.
 *
 * Si algo no está soportado (codec de entrada, falta de VideoEncoder, etc.) lanza
 * FastUnsupportedError y el orquestador cae automáticamente al motor ffmpeg.wasm.
 */
import { CancelError, calculateTargetBitrate } from '../utils/files.js';

export class FastUnsupportedError extends Error {
  constructor(msg) {
    super(msg);
    this.name = 'FastUnsupportedError';
  }
}

const even = (n) => Math.max(2, Math.round(n / 2) * 2);
const evenDown = (n) => Math.max(2, Math.floor(n / 2) * 2);

export const webCodecsAvailable = () =>
  typeof VideoEncoder !== 'undefined' &&
  typeof VideoDecoder !== 'undefined' &&
  typeof VideoFrame !== 'undefined';

/**
 * CRF (x264) -> bits por píxel por fotograma. Calibrado para encoders de hardware, que son
 * ~30-40% menos eficientes que x264 al mismo CRF.
 */
const bitsPerPixel = (crf) => 0.09 * Math.pow(2, (23 - crf) / 6);

const parseKbps = (s) => (parseInt(String(s || '128k'), 10) || 128) * 1000;

export async function fastCompress({ file, settings, extras, probe, onStatus, onProgress, onLog, signal }) {
  if (!webCodecsAvailable()) throw new FastUnsupportedError('WebCodecs no disponible');

  const mb = await import('mediabunny');
  const {
    Input, Output, Conversion, BlobSource, BufferTarget, Mp4OutputFormat,
    ALL_FORMATS, canEncodeVideo, canEncodeAudio,
  } = mb;

  onStatus?.('Analizando video...');
  // File "liviano" con extensión conocida para que el sniffing de formato sea estable.
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  let conversion = null;
  let bitmap = null;
  const onAbort = () => conversion?.cancel().catch(() => {});
  signal?.addEventListener('abort', onAbort);

  try {
    const vTrack = await input.getPrimaryVideoTrack();
    if (!vTrack) throw new FastUnsupportedError('El archivo no tiene pista de video');
    if (!(await vTrack.canDecode())) {
      throw new FastUnsupportedError(`El navegador no puede decodificar este códec (${vTrack.codec || '?'})`);
    }

    const srcW = vTrack.displayWidth;
    const srcH = vTrack.displayHeight;
    const totalDuration = probe?.duration || (await input.computeDuration());

    // ---- Trim ----
    const rawT0 = Math.max(0, extras?.trimStart || 0);
    const t0 = totalDuration ? Math.min(rawT0, Math.max(0, totalDuration - 0.1)) : rawT0;
    const rawT1 = extras?.trimEnd > 0 ? Math.min(extras.trimEnd, totalDuration || Infinity) : 0;
    const t1 = rawT1 > t0 + 0.05 ? rawT1 : 0;
    const hasTrim = t0 > 0.05 || (t1 > 0 && totalDuration && t1 < totalDuration - 0.05);
    const outDuration = hasTrim ? Math.max(0.1, (t1 || totalDuration) - t0) : totalDuration;

    // ---- Crop (porcentajes -> píxeles pares) ----
    let crop;
    let cropW = srcW;
    let cropH = srcH;
    const c = extras?.cropRect;
    if (c && (c.x !== 0 || c.y !== 0 || c.w !== 100 || c.h !== 100)) {
      const left = Math.min(evenDown((c.x / 100) * srcW), srcW - 2);
      const top = Math.min(evenDown((c.y / 100) * srcH), srcH - 2);
      cropW = Math.min(evenDown((c.w / 100) * srcW), evenDown(srcW - left));
      cropH = Math.min(evenDown((c.h / 100) * srcH), evenDown(srcH - top));
      crop = { left, top, width: cropW, height: cropH };
    }

    // ---- Target MB (calculado antes de escalar para aplicar autoescala si width === 0) ----
    const target = settings.targetSizeMB > 0 && outDuration > 0
      ? calculateTargetBitrate({
          targetSizeMB: settings.targetSizeMB,
          durationSec: outDuration,
          audioBitrate: settings.audioBitrate,
          muteAudio: settings.muteAudio,
          sourceFileSizeBytes: file.size,
          sourceDurationSec: totalDuration,
        })
      : null;

    // ---- Escala ----
    const effectiveMaxWidth = settings.width > 0 ? settings.width : (target?.suggestedWidth || 0);
    let outW = cropW;
    let outH = cropH;
    if (effectiveMaxWidth > 0 && cropW > effectiveMaxWidth) {
      outW = even(effectiveMaxWidth);
      outH = even((cropH * outW) / cropW);
    } else {
      outW = even(cropW);
      outH = even(cropH);
    }

    // ---- Bitrate objetivo ----
    onStatus?.('Calculando calidad...');
    let srcFps = 30;
    let srcVideoBitrate = 0;
    try {
      const stats = await vTrack.computePacketStats(120);
      if (isFinite(stats.averagePacketRate) && stats.averagePacketRate > 1) srcFps = stats.averagePacketRate;
      if (isFinite(stats.averageBitrate)) srcVideoBitrate = stats.averageBitrate;
    } catch { /* usamos defaults */ }
    if (!srcVideoBitrate && totalDuration) srcVideoBitrate = (file.size * 8) / totalDuration;

    const outFps = settings.fps > 0 ? Math.min(settings.fps, srcFps) : Math.min(srcFps, 60);
    const wantAudio = !settings.muteAudio;
    const audioBps = wantAudio ? (target ? target.audioBps : parseKbps(settings.audioBitrate)) : 0;

    let videoBitrate;
    if (target) {
      videoBitrate = target.videoBps;
      if (srcVideoBitrate) {
        videoBitrate = Math.min(videoBitrate, srcVideoBitrate * 0.95);
      }
      videoBitrate = Math.round(Math.max(100_000, videoBitrate));
    } else {
      videoBitrate = outW * outH * outFps * bitsPerPixel(settings.crf);
      // Nunca generar un archivo más pesado que el original: tope al 85% del bitrate de origen
      // (ajustado por la proporción de píxeles si se achicó la imagen).
      if (srcVideoBitrate) {
        const pixelRatio = (outW * outH) / (srcW * srcH);
        const cap = srcVideoBitrate * 0.85 * Math.max(pixelRatio, 0.35);
        videoBitrate = Math.min(videoBitrate, cap);
      }
      videoBitrate = Math.round(Math.max(150_000, videoBitrate));
    }

    const canAvc = await canEncodeVideo('avc', { width: outW, height: outH, bitrate: videoBitrate });
    if (!canAvc) throw new FastUnsupportedError('El navegador no puede codificar H.264 a esta resolución');

    const aacOk = wantAudio ? await canEncodeAudio('aac', { bitrate: audioBps }).catch(() => false) : false;

    onLog?.(
      `[rápido] ${srcW}x${srcH} → ${outW}x${outH} @${outFps.toFixed(0)}fps · ` +
      `video ${(videoBitrate / 1e6).toFixed(2)} Mbps` +
      (target ? ` (objetivo ${settings.targetSizeMB} MB)` : '') +
      ` · audio ${wantAudio ? (aacOk ? 'AAC' : 'original/auto') : 'sin audio'}`
    );

    // ---- Marca de agua (se dibuja sobre el frame ya recortado/escalado) ----
    let processFn;
    const wm = extras?.watermark;
    if (wm?.file) {
      bitmap = await createImageBitmap(wm.file);
      let canvas;
      if (typeof OffscreenCanvas !== 'undefined') {
        canvas = new OffscreenCanvas(outW, outH);
      } else {
        canvas = document.createElement('canvas');
        canvas.width = outW;
        canvas.height = outH;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new FastUnsupportedError('No se pudo crear contexto 2D para marca de agua');
      const wmW = Math.max(2, Math.round((outW * wm.scale) / 100));
      const wmH = Math.max(2, Math.round((wmW * bitmap.height) / bitmap.width));
      const wmX = Math.max(0, Math.min(Math.round((outW * wm.x) / 100), outW - wmW));
      const wmY = Math.max(0, Math.min(Math.round((outH * wm.y) / 100), outH - wmH));
      processFn = (sample) => {
        sample.draw(ctx, 0, 0, outW, outH);
        ctx.globalAlpha = wm.opacity;
        ctx.drawImage(bitmap, wmX, wmY, wmW, wmH);
        ctx.globalAlpha = 1;
        return canvas;
      };
    }

    // ---- Conversión ----
    const output = new Output({
      format: new Mp4OutputFormat({ fastStart: 'in-memory' }),
      target: new BufferTarget(),
    });

    conversion = await Conversion.init({
      input,
      output,
      trim: hasTrim ? { start: t0, end: t1 || undefined } : undefined,
      video: {
        codec: 'avc',
        width: outW,
        height: outH,
        fit: 'fill',
        crop,
        frameRate: settings.fps > 0 ? outFps : undefined,
        bitrate: videoBitrate,
        forceTranscode: true,
        keyFrameInterval: 4,
        process: processFn,
        processedWidth: processFn ? outW : undefined,
        processedHeight: processFn ? outH : undefined,
      },
      audio: wantAudio
        ? (aacOk ? { codec: 'aac', bitrate: audioBps } : {})
        : { discard: true },
      showWarnings: false,
    });

    if (!conversion.isValid) {
      const reasons = conversion.discardedTracks.map((d) => d.reason).join(', ');
      throw new FastUnsupportedError(`Conversión no válida (${reasons || 'desconocido'})`);
    }
    const videoDropped = conversion.discardedTracks.some((d) => d.track.type === 'video');
    if (videoDropped) throw new FastUnsupportedError('Pista de video descartada');

    const started = performance.now();
    conversion.onProgress = (p) => {
      const clamped = Number.isFinite(p) ? Math.min(1, Math.max(0, p)) : 0;
      const pct = Math.min(99, Math.round(clamped * 100));
      const elapsed = (performance.now() - started) / 1000;
      const speed = outDuration ? (clamped * outDuration) / Math.max(elapsed, 0.001) : 0;
      onProgress?.({
        pct,
        etaSec: clamped > 0.02 ? (elapsed / clamped) * (1 - clamped) : null,
        speed,
      });
    };

    onStatus?.('Comprimiendo con aceleración del navegador...');
    await conversion.execute();

    if (signal?.aborted) throw new CancelError();
    const buffer = output.target.buffer;
    if (!buffer || buffer.byteLength < 1024) throw new Error('El archivo resultante está vacío');
    onProgress?.({ pct: 100, etaSec: 0, speed: 0 });
    return new Blob([buffer], { type: 'video/mp4' });
  } catch (err) {
    if (signal?.aborted || err?.name === 'ConversionCanceledError') throw new CancelError();
    throw err;
  } finally {
    signal?.removeEventListener('abort', onAbort);
    bitmap?.close?.();
    try { input.dispose?.(); } catch { /* noop */ }
  }
}

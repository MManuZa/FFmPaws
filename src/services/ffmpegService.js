/**
 * Motor de RESPALDO: ffmpeg.wasm (x264 por software). Se usa cuando WebCodecs no puede
 * procesar el archivo (códec de entrada no soportado, navegador sin VideoEncoder, etc.).
 *
 * Optimizaciones respecto a la versión anterior:
 *  - Núcleo multihilo (core-mt) cuando la página está "cross-origin isolated" (SharedArrayBuffer).
 *  - Núcleo servido desde el mismo origen (cacheable) en vez de bajarlo de unpkg en cada carga.
 *  - El video se monta con WORKERFS: no se copia entero a la memoria de WASM.
 *  - Carga perezosa: solo se descarga si realmente hace falta.
 *  - Cancelación real, progreso/ETA por trabajo y limpieza garantizada de archivos temporales.
 *  - Cadena de filtros más barata (fps -> crop -> scale) y escalado bilinear.
 */
import { FFmpeg } from '@ffmpeg/ffmpeg';
import { fetchFile, toBlobURL } from '@ffmpeg/util';
import { CancelError, getExt, calculateTargetBitrate } from '../utils/files.js';

export { formatBytes } from '../utils/files.js';

let instance = null; // { ffmpeg, threaded }
let loadPromise = null;

export const canUseThreads = () =>
  typeof SharedArrayBuffer !== 'undefined' && typeof self !== 'undefined' && self.crossOriginIsolated === true;

export const getThreadCount = () => Math.max(1, Math.min(8, navigator.hardwareConcurrency || 4));

const coreBase = (dir) => `${window.location.origin}${import.meta.env.BASE_URL}ffmpeg/${dir}`;
const CDN_CORE_BASE = 'https://unpkg.com/@ffmpeg/core@0.12.10/dist/esm';

async function loadCore(onStatus, threaded) {
  const base = coreBase(threaded ? 'mt' : 'st');
  const ffmpeg = new FFmpeg();
  onStatus?.({
    status: 'loading',
    text: threaded ? `Cargando motor multihilo (${getThreadCount()} hilos)...` : 'Cargando motor de respaldo...',
    pct: 30,
  });
  try {
    await ffmpeg.load({
      coreURL: `${base}/ffmpeg-core.js`,
      wasmURL: `${base}/ffmpeg-core.wasm`,
      ...(threaded ? { workerURL: `${base}/ffmpeg-core.worker.js` } : {}),
    });
    return { ffmpeg, threaded };
  } catch (err) {
    try { ffmpeg.terminate(); } catch { /* noop */ }
    throw err;
  }
}

async function loadCoreFromCDN(onStatus) {
  const ffmpeg = new FFmpeg();
  onStatus?.({
    status: 'loading',
    text: 'Descargando motor de respaldo desde CDN...',
    pct: 35,
  });
  try {
    const coreURL = await toBlobURL(`${CDN_CORE_BASE}/ffmpeg-core.js`, 'text/javascript');
    const wasmURL = await toBlobURL(`${CDN_CORE_BASE}/ffmpeg-core.wasm`, 'application/wasm');
    await ffmpeg.load({ coreURL, wasmURL });
    return { ffmpeg, threaded: false };
  } catch (err) {
    try { ffmpeg.terminate(); } catch { /* noop */ }
    throw err;
  }
}

/** Singleton con carga perezosa. Intenta multihilo local, luego un hilo local y finalmente CDN. */
export async function getFFmpeg(onStatus) {
  if (instance?.ffmpeg.loaded) return instance;
  if (loadPromise) return loadPromise;

  loadPromise = (async () => {
    onStatus?.({ status: 'loading', text: 'Descargando motor FFmpeg...', pct: 10 });
    let result = null;
    if (canUseThreads()) {
      try {
        result = await loadCore(onStatus, true);
      } catch (err) {
        console.warn('Núcleo multihilo no disponible, usando un solo hilo:', err);
      }
    }
    if (!result) {
      try {
        result = await loadCore(onStatus, false);
      } catch (localErr) {
        console.warn('Carga local de FFmpeg falló, reintentando vía CDN:', localErr);
        result = await loadCoreFromCDN(onStatus);
      }
    }
    instance = result;
    onStatus?.({
      status: 'ready',
      text: result.threaded ? `Motor listo · ${getThreadCount()} hilos` : 'Motor listo',
      pct: 100,
    });
    return result;
  })().catch((err) => {
    loadPromise = null;
    instance = null;
    onStatus?.({ status: 'error', text: 'Error al cargar · clic para reintentar', pct: 0, error: err.message });
    throw err;
  });

  return loadPromise;
}

const timeToSec = (h, m, s) => parseInt(h, 10) * 3600 + parseInt(m, 10) * 60 + parseFloat(s);

/**
 * Construye los argumentos de ffmpeg. Exportada para poder probarla de forma aislada.
 */
export function buildArgs({
  inputPath,
  outputName,
  watermarkName,
  settings,
  extras,
  threads,
  targetVideoBps = 0,
}) {
  const args = ['-hide_banner', '-nostdin'];
  const hasTrimStart = extras?.trimStart > 0;

  if (threads > 1) args.push('-threads', String(threads));
  if (hasTrimStart) args.push('-ss', String(extras.trimStart));
  args.push('-i', inputPath);
  if (watermarkName) args.push('-i', watermarkName);

  if (extras?.trimEnd > 0) {
    const duration = extras.trimEnd - (hasTrimStart ? extras.trimStart : 0);
    if (duration > 0) args.push('-t', duration.toFixed(3));
  }

  // Cadena de filtros ordenada para procesar la menor cantidad de píxeles posible:
  // primero se descartan fotogramas, luego se recorta y al final se escala.
  const vf = [];
  if (settings.fps > 0) vf.push(`fps=${settings.fps}`);

  const c = extras?.cropRect;
  const hasCrop = !!(c && (c.x !== 0 || c.y !== 0 || c.w !== 100 || c.h !== 100));
  if (hasCrop) {
    const f = (v) => (v / 100).toFixed(5);
    // Dimensiones pares (>= 2px): requisito de yuv420p / H.264.
    vf.push(
      `crop='max(2,trunc(iw*${f(c.w)}/2)*2)':'max(2,trunc(ih*${f(c.h)}/2)*2)':'trunc(iw*${f(c.x)}/2)*2':'trunc(ih*${f(c.y)}/2)*2'`
    );
  }
  if (settings.width > 0) {
    vf.push(`scale='max(2,trunc(min(${settings.width},iw)/2)*2)':-2:flags=bilinear`);
  } else if (!hasCrop) {
    // Asegurar dimensiones pares sin reescalar si el video original tiene ancho/alto impar.
    vf.push('pad=ceil(iw/2)*2:ceil(ih/2)*2');
  }

  if (watermarkName) {
    const wm = extras.watermark;
    const op = wm.opacity.toFixed(2);
    const sc = (wm.scale / 100).toFixed(4);
    const px = (wm.x / 100).toFixed(4);
    const py = (wm.y / 100).toFixed(4);
    const base = vf.length ? `[0:v]${vf.join(',')}[base];` : '[0:v]null[base];';
    // scale2ref: el tamaño del logo es relativo al ANCHO DEL VIDEO (antes lo era al del propio logo).
    const graph =
      base +
      `[1:v]format=rgba,colorchannelmixer=aa=${op}[wm0];` +
      `[wm0][base]scale2ref=w='max(2,trunc(main_w*${sc}/2)*2)':h='max(2,trunc(ow/a/2)*2)'[wm][b2];` +
      `[b2][wm]overlay='min(main_w*${px},main_w-overlay_w)':'min(main_h*${py},main_h-overlay_h)'[out]`;
    args.push('-filter_complex', graph, '-map', '[out]');
  } else {
    args.push('-map', '0:v:0');
    if (vf.length) args.push('-vf', vf.join(','));
  }

  // Solo la primera pista de audio; se descartan subtítulos/datos (los .mkv con subtítulos
  // hacían fallar el muxer de MP4).
  if (settings.muteAudio) {
    args.push('-an');
  } else {
    args.push('-map', '0:a:0?', '-c:a', 'aac', '-b:a', settings.audioBitrate || '128k', '-ac', '2');
  }
  args.push('-sn', '-dn');

  args.push(
    '-c:v', 'libx264',
    '-preset', settings.presetSpeed || 'superfast',
  );
  if (targetVideoBps > 0) {
    const kbps = Math.max(100, Math.round(targetVideoBps / 1000));
    const maxrateKbps = Math.round(kbps * 1.15);
    const bufsizeKbps = Math.round(kbps * 2);
    args.push('-b:v', `${kbps}k`, '-maxrate', `${maxrateKbps}k`, '-bufsize', `${bufsizeKbps}k`);
  } else {
    args.push('-crf', String(settings.crf));
  }
  args.push(
    '-pix_fmt', 'yuv420p',
    '-max_muxing_queue_size', '1024',
    '-movflags', '+faststart',
  );
  if (threads > 1) args.push('-threads', String(threads));
  args.push('-y', outputName);
  return args;
}

export async function ffmpegCompress({ file, settings, extras, probe, onStatus, onProgress, onLog, onEngine, signal }) {
  onStatus?.('Preparando motor...');
  const { ffmpeg, threaded } = await getFFmpeg((s) => onEngine?.(s));
  if (signal?.aborted) throw new CancelError();

  const stamp = Date.now();
  const ext = getExt(file.name);
  const inputName = `input_${stamp}${ext}`;
  const outputName = `output_${stamp}.mp4`;
  const wmName = extras?.watermark?.file ? `wm_${stamp}${getExt(extras.watermark.file.name, '.png')}` : null;
  const mountDir = `/in_${stamp}`;
  let mounted = false;
  let wroteInputToMem = false;
  let inputPath;

  const expected = (() => {
    const total = probe?.duration || 0;
    const start = extras?.trimStart > 0 ? extras.trimStart : 0;
    const end = extras?.trimEnd > 0 ? Math.min(extras.trimEnd, total || Infinity) : total;
    return Math.max(0, (end || 0) - start);
  })();

  const started = performance.now();
  const onFfLog = ({ message }) => {
    onLog?.(message);
    const t = message.match(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/);
    if (t && expected > 0) {
      const done = timeToSec(t[1], t[2], t[3]);
      const p = Math.min(0.99, Math.max(0, done / expected));
      const elapsed = (performance.now() - started) / 1000;
      const sp = message.match(/speed=\s*([\d.]+)x/);
      onProgress?.({
        pct: Math.round(p * 100),
        etaSec: p > 0.02 ? (elapsed / p) * (1 - p) : null,
        speed: sp ? parseFloat(sp[1]) : 0,
      });
    }
  };
  const onAbort = () => {
    try { ffmpeg.terminate(); } catch { /* noop */ }
    instance = null;
    loadPromise = null;
  };

  ffmpeg.on('log', onFfLog);
  signal?.addEventListener('abort', onAbort);

  try {
    // WORKERFS: ffmpeg lee el File directamente, sin copiarlo a la memoria de WASM.
    onStatus?.('Abriendo video...');
    try {
      const named = new File([file], inputName, { type: file.type });
      await ffmpeg.createDir(mountDir);
      await ffmpeg.mount('WORKERFS', { files: [named] }, mountDir);
      mounted = true;
      inputPath = `${mountDir}/${inputName}`;
    } catch (e) {
      console.warn('WORKERFS no disponible, copiando a memoria:', e);
      onStatus?.('Cargando video en memoria...');
      await ffmpeg.writeFile(inputName, await fetchFile(file));
      wroteInputToMem = true;
      inputPath = inputName;
    }

    if (wmName) await ffmpeg.writeFile(wmName, await fetchFile(extras.watermark.file));

    const effectiveSettings = { ...settings };
    let targetVideoBps = 0;
    if (settings.targetSizeMB > 0) {
      if (expected > 0) {
        const target = calculateTargetBitrate({
          targetSizeMB: settings.targetSizeMB,
          durationSec: expected,
          audioBitrate: settings.audioBitrate,
          muteAudio: settings.muteAudio,
          sourceFileSizeBytes: file.size,
          sourceDurationSec: probe?.duration || expected,
        });
        if (target) {
          targetVideoBps = target.videoBps;
          if (!effectiveSettings.width && target.suggestedWidth) {
            effectiveSettings.width = target.suggestedWidth;
          }
          if (target.effectiveAudioBitrate) {
            effectiveSettings.audioBitrate = target.effectiveAudioBitrate;
          }
          onLog?.(
            `[ffmpeg] objetivo ${settings.targetSizeMB} MB -> video ~${(target.videoBps / 1e6).toFixed(2)} Mbps` +
            (target.suggestedWidth && !settings.width ? ` · escala auto máx. ${target.suggestedWidth}px` : '')
          );
        }
      } else {
        effectiveSettings.crf = settings.crf || 24;
        onLog?.(
          `[ffmpeg] no se pudo determinar la duración del contenedor; usando CRF ${effectiveSettings.crf} de respaldo.`
        );
      }
    }

    const args = buildArgs({
      inputPath, outputName, watermarkName: wmName, settings: effectiveSettings, extras,
      threads: threaded ? getThreadCount() : 1,
      targetVideoBps,
    });

    onStatus?.(threaded ? `Comprimiendo (${getThreadCount()} hilos)...` : 'Comprimiendo...');
    onLog?.(`> ffmpeg ${args.join(' ')}`);
    const rc = await ffmpeg.exec(args);
    if (signal?.aborted) throw new CancelError();
    if (rc !== 0) throw new Error(`FFmpeg terminó con código ${rc}. Revisá el registro para más detalles.`);

    onStatus?.('Generando archivo final...');
    const data = await ffmpeg.readFile(outputName);
    if (!data?.length) throw new Error('El archivo resultante está vacío');
    onProgress?.({ pct: 100, etaSec: 0, speed: 0 });
    return new Blob([data], { type: 'video/mp4' });
  } catch (err) {
    if (signal?.aborted) throw new CancelError();
    throw err;
  } finally {
    ffmpeg.off('log', onFfLog);
    signal?.removeEventListener('abort', onAbort);
    if (!signal?.aborted) {
      // Limpieza siempre, también si hubo error (antes quedaba basura en la memoria de WASM).
      const safe = async (fn) => { try { await fn(); } catch { /* noop */ } };
      await safe(() => ffmpeg.deleteFile(outputName));
      if (wmName) await safe(() => ffmpeg.deleteFile(wmName));
      if (wroteInputToMem) await safe(() => ffmpeg.deleteFile(inputName));
      if (mounted) {
        await safe(() => ffmpeg.unmount(mountDir));
        await safe(() => ffmpeg.deleteDir(mountDir));
      }
    }
  }
}

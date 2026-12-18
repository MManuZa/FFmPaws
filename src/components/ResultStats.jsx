import React, { useEffect, useState } from 'react';
import { Download, RefreshCw, Sparkles, ArrowRight } from 'lucide-react';
import confetti from 'canvas-confetti';
import { formatBytes, stripExt } from '../utils/files';
import VideoCompareViewer from './VideoCompareViewer';

export default function ResultStats({
  originalFile,
  compressedBlob,
  compressedUrl,
  resolution,
  engine,
  onReset,
  onUseCompressed,
}) {
  const originalSize = originalFile?.size || 0;
  const compressedSize = compressedBlob?.size || 0;
  const savingsPct = originalSize > 0
    ? Math.max(0, Math.round((1 - compressedSize / originalSize) * 100))
    : 0;
  const isLarger = originalSize > 0 && compressedSize >= originalSize;

  // Crear y revocar el ObjectURL dentro de useEffect para que sobreviva al doble montaje de StrictMode.
  const [originalUrl, setOriginalUrl] = useState(null);
  useEffect(() => {
    if (!originalFile) {
      setOriginalUrl(null);
      return;
    }
    const url = URL.createObjectURL(originalFile);
    setOriginalUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [originalFile]);

  useEffect(() => {
    // Trigger confetti on successful compression display
    try {
      confetti({
        particleCount: 80,
        spread: 60,
        origin: { y: 0.6 },
        colors: ['#8b5cf6', '#10b981', '#c4b5fd'],
      });
    } catch (e) {}
  }, []);

  const downloadFilename = originalFile
    ? stripExt(originalFile.name) + '-comprimido.mp4'
    : 'video-comprimido.mp4';

  return (
    <section className="panel results">
      <div className="section-label">
        <Sparkles className="w-4 h-4 text-emerald-400" />
        Resultado de Compresión
      </div>

      {isLarger && (
        <div className="error-box" style={{ marginBottom: '12px' }}>
          <span>
            El resultado pesa igual o más que el original: el video ya estaba muy optimizado.
            Probá el preset “Archivo Chico” o bajá la resolución.
          </span>
        </div>
      )}
      {engine && (
        <div style={{ fontSize: '0.8em', color: 'var(--ink-muted)', marginBottom: '8px' }}>
          Procesado con: {engine === 'fast' ? 'motor rápido (aceleración del navegador)' : 'FFmpeg WebAssembly'}
        </div>
      )}

      <div className="stats-grid">
        <div className="stat-card">
          <div className="num">{formatBytes(originalSize)}</div>
          <div className="lbl">Tamaño Original</div>
        </div>
        <div className="stat-card">
          <div className="num">{formatBytes(compressedSize)}</div>
          <div className="lbl">Tamaño Comprimido</div>
        </div>
        <div className="stat-card savings">
          <div className="num">-{savingsPct}%</div>
          <div className="lbl">Ahorro Obtenido</div>
        </div>
        <div className="stat-card">
          <div className="num">{resolution || '—'}</div>
          <div className="lbl">Resolución Salida</div>
        </div>
      </div>

      {originalUrl && (
        <VideoCompareViewer
          originalUrl={originalUrl}
          compressedUrl={compressedUrl}
        />
      )}

      <div className="download-row">
        <a
          className="dl-btn"
          href={compressedUrl}
          download={downloadFilename}
        >
          <Download className="w-5 h-5" />
          Descargar Video Comprimido ({formatBytes(compressedSize)})
        </a>

        <button className="reset-btn" onClick={onReset}>
          <RefreshCw className="w-4 h-4" />
          Comprimir otro video
        </button>
      </div>

      {/* Use compressed video as new input */}
      {onUseCompressed && (
        <div className="use-compressed-row">
          <button className="use-compressed-btn" onClick={onUseCompressed}>
            <ArrowRight className="w-4 h-4" />
            Usar este video como entrada nueva
          </button>
          <span className="use-compressed-hint">
            Seguí editando: recortá, reencuadrá o agregá marca de agua al video comprimido
          </span>
        </div>
      )}
    </section>
  );
}

import React, { useState } from 'react';
import { Sliders, Zap, Play, Target, X, Mail } from 'lucide-react';
import { calculateTargetBitrate } from '../utils/files';
import { webCodecsAvailable } from '../services/compressor';

function DiscordIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M20.317 4.37a19.79 19.79 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994.021-.041.001-.09-.041-.106a13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.028zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z" />
    </svg>
  );
}

const PRESETS = [
  {
    id: 'high',
    name: 'Alta Calidad',
    desc: 'Mínima pérdida visual. Excelente para videos importantes.',
    crf: 19,
    width: 0,
    audioBitrate: '160k',
    badge: 'Recomendado',
  },
  {
    id: 'balanced',
    name: 'Equilibrado',
    desc: 'Gran reducción de tamaño conservando buena nitidez.',
    crf: 24,
    width: 1920,
    audioBitrate: '128k',
  },
  {
    id: 'small',
    name: 'Archivo Chico',
    desc: 'Máxima compresión ideal para enviar por chat o email.',
    crf: 30,
    width: 1280,
    audioBitrate: '96k',
  },
];

const TARGET_PRESETS = [
  { id: 'discord', name: 'Discord', mb: 20, accent: '#818cf8', icon: DiscordIcon },
  { id: 'email', name: 'Email', mb: 25, accent: '#c4b5fd', icon: Mail },
];

export const DEFAULT_COMPRESSION_CONFIG = {
  activePreset: 'high',
  targetSizeMB: null,
  customCrf: 19,
  customWidth: 0,
  widthIsExplicit: false,
  presetSpeed: 'superfast',
  targetFps: 0,
  audioBitrate: '160k',
  muteAudio: false,
  engine: 'auto',
};

export default function QualityPresets({
  config = DEFAULT_COMPRESSION_CONFIG,
  onConfigChange,
  onStartCompress,
  isProcessing,
  disabledEngine,
  buttonLabel,
  effectiveDuration = 0,
  sourceDuration = 0,
  originalSize = 0,
  videoInfoLoaded = false,
  isBulk = false,
}) {
  const [showAdvanced, setShowAdvanced] = useState(false);
  const webCodecsOk = webCodecsAvailable();

  const patch = (updates) => {
    onConfigChange?.({ ...config, ...updates });
  };

  const hasTarget = config.targetSizeMB > 0;
  const isEngineBlocked = disabledEngine && (!webCodecsOk || config.engine === 'wasm');

  const targetEstimate = !isBulk && hasTarget && effectiveDuration > 0
    ? calculateTargetBitrate({
        targetSizeMB: config.targetSizeMB,
        durationSec: effectiveDuration,
        audioBitrate: config.audioBitrate,
        muteAudio: config.muteAudio,
        sourceFileSizeBytes: originalSize,
        sourceDurationSec: sourceDuration || effectiveDuration,
      })
    : null;

  const alreadySmaller = !isBulk && hasTarget && originalSize > 0 && config.targetSizeMB * 1024 * 1024 >= originalSize;

  const handleSelectPreset = (p) => {
    patch({
      activePreset: p.id,
      targetSizeMB: null,
      customCrf: p.crf,
      customWidth: p.width,
      widthIsExplicit: false,
      audioBitrate: p.audioBitrate,
    });
  };

  const handleSelectTargetMB = (mb) => {
    if (config.targetSizeMB === mb) {
      patch({ targetSizeMB: null });
    } else {
      patch({ targetSizeMB: mb });
    }
  };

  const handleRun = () => {
    const settings = {
      crf: config.customCrf,
      width: hasTarget && !config.widthIsExplicit ? 0 : config.customWidth,
      presetSpeed: config.presetSpeed,
      fps: config.targetFps,
      audioBitrate: config.audioBitrate,
      muteAudio: config.muteAudio,
      targetSizeMB: hasTarget ? config.targetSizeMB : null,
      engine: config.engine || 'auto',
    };
    onStartCompress(settings);
  };

  return (
    <section className="panel workflow">
      <div className="section-label">
        <Zap size={16} style={{ color: 'var(--violet-light)' }} />
        Configuración de Compresión
      </div>

      <div className="quality-grid">
        {PRESETS.map((p) => (
          <div
            key={p.id}
            className={`quality-opt ${config.activePreset === p.id && !hasTarget ? 'active' : ''}`}
            onClick={() => handleSelectPreset(p)}
          >
            {p.badge && <span className="badge">{p.badge}</span>}
            <div className="qname">{p.name}</div>
            <div className="qdesc">{p.desc}</div>
          </div>
        ))}
      </div>

      <div className="target-size-bar">
        <div className="target-size-header">
          <Target size={15} style={{ color: 'var(--emerald)', flexShrink: 0 }} />
          <span>Tamaño objetivo (opcional)</span>
          {hasTarget && (
            <button
              type="button"
              className="target-clear-btn"
              onClick={() => patch({ targetSizeMB: null })}
            >
              <X size={13} />
              Quitar
            </button>
          )}
        </div>

        <div className="target-size-pills">
          {TARGET_PRESETS.map((tp) => {
            const Icon = tp.icon;
            return (
              <button
                key={tp.id}
                type="button"
                className={`target-pill ${config.targetSizeMB === tp.mb ? 'active' : ''}`}
                onClick={() => handleSelectTargetMB(tp.mb)}
              >
                <span className="target-pill-left">
                  <span className="target-pill-icon" style={{ color: tp.accent }}>
                    <Icon size={16} />
                  </span>
                  <span className="target-pill-name">{tp.name}</span>
                </span>
                <span className="target-pill-mb">{tp.mb} MB</span>
              </button>
            );
          })}
        </div>

        {hasTarget && isBulk && (
          <div className="target-hint">
            Se calculará el bitrate de cada video según su duración.
          </div>
        )}

        {hasTarget && !isBulk && targetEstimate && (
          <div className={`target-hint ${targetEstimate.tooSmall ? 'warn' : ''}`}>
            {targetEstimate.tooSmall
              ? `El límite de ${config.targetSizeMB} MB es muy ajustado para esta duración; la calidad será muy baja o podría superarse levemente.`
              : `≈ ${(targetEstimate.videoBps / 1e6).toFixed(2)} Mbps video` +
                (!config.widthIsExplicit && targetEstimate.suggestedWidth > 0
                  ? ` · escala auto máx. ${targetEstimate.suggestedWidth}px`
                  : '') +
                (targetEstimate.effectiveAudioBitrate && !config.muteAudio
                  ? ` · audio ${targetEstimate.effectiveAudioBitrate}`
                  : '')}
          </div>
        )}

        {alreadySmaller && (
          <div className="target-hint">
            El video original ya pesa menos que {config.targetSizeMB} MB; se aplicará un tope para no inflar el archivo.
          </div>
        )}

        {hasTarget && !isBulk && videoInfoLoaded && effectiveDuration === 0 && (
          <div className="target-hint">
            Duración no legible previamente; se calculará al iniciar o usará CRF si el contenedor no la reporta.
          </div>
        )}
      </div>

      <div
        className="advanced-toggle"
        onClick={() => setShowAdvanced(!showAdvanced)}
      >
        <Sliders size={15} style={{ color: 'var(--violet-light)', flexShrink: 0 }} />
        {showAdvanced ? '▾ Ocultar ajustes avanzados' : '▸ Controles avanzados (CRF, motor, resolución, audio)'}
      </div>

      {showAdvanced && (
        <div className="advanced-panel">
          <div className="adv-row">
            <label>
              Factor de Calidad (CRF: 18 = Casi sin pérdida, 36 = Muy liviano)
              {hasTarget ? ' · desactivado con tamaño objetivo' : ''}:
            </label>
            <span className="val">{hasTarget ? 'Auto' : config.customCrf}</span>
          </div>
          <input
            type="range"
            min="18"
            max="36"
            disabled={hasTarget}
            value={config.customCrf}
            onChange={(e) => patch({ customCrf: parseInt(e.target.value, 10) })}
          />

          <div className="adv-row" style={{ marginTop: '8px' }}>
            <label>Motor de Compresión:</label>
            <select
              value={config.engine}
              onChange={(e) => patch({ engine: e.target.value })}
            >
              <option value="auto">Automático (WebCodecs + respaldo FFmpeg)</option>
              <option value="fast" disabled={!webCodecsOk}>
                {webCodecsOk ? 'Rápido — WebCodecs (GPU)' : 'Rápido — WebCodecs (no disponible)'}
              </option>
              <option value="wasm">Compatible — FFmpeg x264</option>
            </select>
          </div>

          <div className="adv-row">
            <label>Ancho Máximo (Escala):</label>
            <select
              value={hasTarget && !config.widthIsExplicit ? 0 : config.customWidth}
              onChange={(e) => {
                const val = parseInt(e.target.value, 10);
                patch({ customWidth: val, widthIsExplicit: val > 0 });
              }}
            >
              <option value="0">
                {hasTarget && !config.widthIsExplicit ? 'Automático (según tamaño objetivo)' : 'Original (Sin escalar)'}
              </option>
              <option value="1920">1920px (Full HD)</option>
              <option value="1280">1280px (HD 720p)</option>
              <option value="854">854px (FWVGA 480p)</option>
              <option value="640">640px (SD 360p)</option>
            </select>
          </div>

          <div className="adv-row">
            <label>Velocidad de Encoder (solo motor FFmpeg):</label>
            <select
              disabled={config.engine === 'fast'}
              value={config.presetSpeed}
              onChange={(e) => patch({ presetSpeed: e.target.value })}
            >
              <option value="ultrafast">Ultrafast (Más rápido, archivo más grande)</option>
              <option value="superfast">Superfast (Recomendado)</option>
              <option value="veryfast">Veryfast</option>
              <option value="faster">Faster</option>
              <option value="fast">Fast</option>
              <option value="medium">Medium (Mayor compresión, procesa más lento)</option>
            </select>
          </div>

          <div className="adv-row">
            <label>Cuadros por segundo (FPS):</label>
            <select
              value={config.targetFps}
              onChange={(e) => patch({ targetFps: parseInt(e.target.value, 10) })}
            >
              <option value="0">Conservar FPS original</option>
              <option value="60">60 FPS</option>
              <option value="30">30 FPS</option>
              <option value="24">24 FPS (Cine)</option>
            </select>
          </div>

          <div className="adv-row">
            <label>Calidad de Audio (AAC):</label>
            <select
              disabled={config.muteAudio}
              value={config.audioBitrate}
              onChange={(e) => patch({ audioBitrate: e.target.value })}
            >
              <option value="192k">192 kbps (Estudio)</option>
              <option value="160k">160 kbps (Alta)</option>
              <option value="128k">128 kbps (Estándar)</option>
              <option value="96k">96 kbps (Economía)</option>
            </select>
          </div>

          <div className="adv-row" style={{ justifyContent: 'flex-start', gap: '10px' }}>
            <input
              type="checkbox"
              id="muteAudio"
              checked={config.muteAudio}
              onChange={(e) => patch({ muteAudio: e.target.checked })}
              style={{ width: '16px', height: '16px', accentColor: 'var(--violet-primary)' }}
            />
            <label htmlFor="muteAudio" style={{ cursor: 'pointer' }}>
              Silenciar pista de audio (Eliminar audio para reducir peso extra)
            </label>
          </div>
        </div>
      )}

      <button
        className="run-btn"
        onClick={handleRun}
        disabled={isProcessing || isEngineBlocked}
      >
        <Play size={18} fill="currentColor" />
        {isProcessing ? 'Comprimiendo video...' : (buttonLabel || 'Comprimir Video Ahora')}
      </button>
    </section>
  );
}

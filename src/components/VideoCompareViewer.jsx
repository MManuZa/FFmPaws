import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  Play, Pause, RotateCcw, SlidersHorizontal,
  Volume2, VolumeX, Headphones, Camera,
} from 'lucide-react';
import { formatDuration } from '../utils/files';

export default function VideoCompareViewer({ originalUrl, compressedUrl }) {
  const vidBeforeRef = useRef(null);
  const vidAfterRef = useRef(null);
  const compareBoxRef = useRef(null);

  const [sliderPct, setSliderPct] = useState(50);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [duration, setDuration] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);

  // Audio controls state
  const [audioSource, setAudioSource] = useState('compressed'); // 'compressed' | 'original' | 'muted'
  const [volume, setVolume] = useState(0.8);

  // Apply audio routing whenever source or volume changes
  useEffect(() => {
    const vBefore = vidBeforeRef.current;
    const vAfter = vidAfterRef.current;
    if (!vBefore || !vAfter) return;

    if (audioSource === 'muted') {
      vBefore.muted = true;
      vAfter.muted = true;
    } else if (audioSource === 'original') {
      vBefore.muted = false;
      vBefore.volume = volume;
      vAfter.muted = true;
    } else {
      // 'compressed' (default)
      vBefore.muted = true;
      vAfter.muted = false;
      vAfter.volume = volume;
    }
  }, [audioSource, volume]);

  const togglePlay = useCallback(() => {
    const vBefore = vidBeforeRef.current;
    const vAfter = vidAfterRef.current;
    if (!vBefore || !vAfter) return;

    if (isPlaying) {
      vBefore.pause();
      vAfter.pause();
      setIsPlaying(false);
    } else {
      vBefore.play().catch(() => {});
      vAfter.play().catch(() => {});
      setIsPlaying(true);
    }
  }, [isPlaying]);

  const handleRestart = () => {
    if (vidBeforeRef.current) vidBeforeRef.current.currentTime = 0;
    if (vidAfterRef.current) vidAfterRef.current.currentTime = 0;
    setCurrentTime(0);
  };

  const handleLoadedMetadata = () => {
    const d = vidAfterRef.current?.duration;
    if (Number.isFinite(d) && d > 0) {
      setDuration(d);
    }
  };

  const handleTimeUpdate = () => {
    const vAfter = vidAfterRef.current;
    const vBefore = vidBeforeRef.current;
    if (!vAfter) return;
    const t = vAfter.currentTime || 0;
    setCurrentTime(t);

    // Re-sincronización fina solo cuando ambos videos tienen duración comparable (no recortados).
    if (
      isPlaying &&
      vBefore &&
      vBefore.readyState >= 2 &&
      Number.isFinite(vBefore.duration) &&
      Number.isFinite(vAfter.duration) &&
      Math.abs(vBefore.duration - vAfter.duration) <= 0.5 &&
      Math.abs(vBefore.currentTime - t) > 0.15
    ) {
      vBefore.currentTime = t;
    }
  };

  const handleSeek = (e) => {
    const target = parseFloat(e.target.value);
    if (!Number.isFinite(target)) return;
    const vBefore = vidBeforeRef.current;
    const vAfter = vidAfterRef.current;
    if (vAfter) vAfter.currentTime = target;
    if (vBefore) {
      vBefore.currentTime = Number.isFinite(vBefore.duration)
        ? Math.min(target, vBefore.duration)
        : target;
    }
    setCurrentTime(target);
  };

  const handleCaptureFrame = () => {
    const v = vidAfterRef.current;
    if (!v || !v.videoWidth || !v.videoHeight) return;
    const canvas = document.createElement('canvas');
    canvas.width = v.videoWidth;
    canvas.height = v.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
    canvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `frame-${formatDuration(v.currentTime || 0).replace(/:/g, '-')}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    }, 'image/png');
  };

  // Reset play state and timeline if video sources change
  useEffect(() => {
    setIsPlaying(false);
    setSliderPct(50);
    setDuration(0);
    setCurrentTime(0);
  }, [originalUrl, compressedUrl]);

  // Keyboard shortcut: Space toggles play/pause when focus is outside interactive inputs
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.code !== 'Space') return;
      const el = e.target;
      const tag = el?.tagName;
      if (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        tag === 'BUTTON' ||
        tag === 'A' ||
        el?.isContentEditable
      ) {
        return;
      }
      e.preventDefault();
      togglePlay();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [togglePlay]);

  const updateSliderFromEvent = useCallback((e) => {
    if (!compareBoxRef.current) return;
    const rect = compareBoxRef.current.getBoundingClientRect();
    if (!rect.width) return;
    const clientX = e.touches && e.touches.length > 0 ? e.touches[0].clientX : e.clientX;
    let pct = ((clientX - rect.left) / rect.width) * 100;
    pct = Math.min(100, Math.max(0, pct));
    setSliderPct(pct);
  }, []);

  // Drag handler for interactive handle on video
  const handlePointerMove = useCallback((e) => {
    if (e.type === 'touchmove' && e.cancelable) {
      e.preventDefault();
    }
    updateSliderFromEvent(e);
  }, [updateSliderFromEvent]);

  const handlePointerUp = useCallback(() => {
    setIsDragging(false);
  }, []);

  const handlePointerDown = useCallback((e) => {
    setIsDragging(true);
    updateSliderFromEvent(e);
  }, [updateSliderFromEvent]);

  useEffect(() => {
    if (isDragging) {
      window.addEventListener('mousemove', handlePointerMove);
      window.addEventListener('mouseup', handlePointerUp);
      window.addEventListener('touchmove', handlePointerMove, { passive: false });
      window.addEventListener('touchend', handlePointerUp);
      window.addEventListener('touchcancel', handlePointerUp);
    }
    return () => {
      window.removeEventListener('mousemove', handlePointerMove);
      window.removeEventListener('mouseup', handlePointerUp);
      window.removeEventListener('touchmove', handlePointerMove);
      window.removeEventListener('touchend', handlePointerUp);
      window.removeEventListener('touchcancel', handlePointerUp);
    };
  }, [isDragging, handlePointerMove, handlePointerUp]);

  return (
    <div>
      <div
        className="compare-container"
        ref={compareBoxRef}
        onMouseDown={handlePointerDown}
        onTouchStart={handlePointerDown}
      >
        <video
          ref={vidBeforeRef}
          src={originalUrl}
          muted
          loop
          playsInline
        />
        <video
          ref={vidAfterRef}
          src={compressedUrl}
          muted
          loop
          playsInline
          onLoadedMetadata={handleLoadedMetadata}
          onTimeUpdate={handleTimeUpdate}
          style={{ clipPath: `inset(0 ${100 - sliderPct}% 0 0)` }}
        />

        <div className="compare-label before">Original</div>
        <div className="compare-label after">Comprimido</div>

        <div
          className="divider-line"
          style={{ left: `${sliderPct}%` }}
        >
          <div className="divider-handle">
            <SlidersHorizontal className="w-4 h-4 text-white" />
          </div>
        </div>
      </div>

      <input
        type="range"
        className="compare-slider-input"
        aria-label="Deslizador de comparación"
        min="0"
        max="100"
        value={sliderPct}
        onChange={(e) => setSliderPct(parseInt(e.target.value, 10))}
      />

      {duration > 0 && (
        <div className="compare-timeline">
          <span className="compare-time">{formatDuration(currentTime)}</span>
          <input
            type="range"
            className="compare-seek-input"
            aria-label="Línea de tiempo del video"
            min="0"
            max={duration}
            step="0.05"
            value={Math.min(currentTime, duration)}
            onChange={handleSeek}
          />
          <span className="compare-time">{formatDuration(duration)}</span>
        </div>
      )}

      <div className="compare-controls">
        <button type="button" className="icon-btn" onClick={togglePlay} title="Espacio para reproducir o pausar">
          {isPlaying ? <Pause size={16} /> : <Play size={16} fill="currentColor" />}
          {isPlaying ? 'Pausar' : 'Reproducir'}
        </button>
        <button type="button" className="icon-btn" onClick={handleRestart}>
          <RotateCcw size={16} />
          Reiniciar
        </button>
        <button type="button" className="icon-btn" onClick={handleCaptureFrame} title="Guardar fotograma actual como PNG">
          <Camera size={16} />
          Capturar frame
        </button>
      </div>

      {/* ── Audio Controls ── */}
      <div className="audio-controls">
        <div className="audio-controls-header">
          <Headphones className="w-4 h-4" style={{ color: 'var(--violet-light)' }} />
          <span className="audio-controls-title">Control de Audio</span>
        </div>

        <div className="audio-controls-body">
          {/* Source selector */}
          <div className="audio-source-group">
            <button
              type="button"
              className={`audio-source-btn ${audioSource === 'compressed' ? 'active' : ''}`}
              onClick={() => setAudioSource('compressed')}
            >
              <Volume2 className="w-3.5 h-3.5" />
              Comprimido
            </button>
            <button
              type="button"
              className={`audio-source-btn ${audioSource === 'original' ? 'active' : ''}`}
              onClick={() => setAudioSource('original')}
            >
              <Volume2 className="w-3.5 h-3.5" />
              Original
            </button>
            <button
              type="button"
              className={`audio-source-btn ${audioSource === 'muted' ? 'active' : ''}`}
              onClick={() => setAudioSource('muted')}
            >
              <VolumeX className="w-3.5 h-3.5" />
              Silenciar
            </button>
          </div>

          {/* Volume slider */}
          <div className="audio-volume-row">
            <button
              type="button"
              className="audio-mute-toggle"
              onClick={() => setAudioSource(audioSource === 'muted' ? 'compressed' : 'muted')}
              title={audioSource === 'muted' ? 'Activar audio' : 'Silenciar'}
            >
              {audioSource === 'muted'
                ? <VolumeX className="w-4 h-4" />
                : <Volume2 className="w-4 h-4" />
              }
            </button>
            <input
              type="range"
              className="audio-volume-slider"
              min="0"
              max="100"
              value={Math.round(volume * 100)}
              onChange={(e) => {
                const val = parseInt(e.target.value, 10) / 100;
                setVolume(val);
                if (val > 0 && audioSource === 'muted') {
                  setAudioSource('compressed');
                }
              }}
              disabled={audioSource === 'muted'}
            />
            <span className="audio-volume-label">
              {audioSource === 'muted' ? '—' : `${Math.round(volume * 100)}%`}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

import React, { useState, useRef, useEffect } from 'react';
import { Scissors, Play, Pause } from 'lucide-react';

function formatTime(seconds) {
  if (!seconds || isNaN(seconds)) return '00:00.0';
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${secs.toFixed(1).padStart(4, '0')}`;
}

// Acepta "ss", "mm:ss" o "hh:mm:ss" (con decimales en los segundos). Devuelve NaN si no es válido.
function parseTime(str) {
  const parts = String(str).trim().split(':');
  if (parts.length < 1 || parts.length > 3 || parts.some((p) => p.trim() === '')) return NaN;
  const nums = parts.map(Number);
  if (nums.some((n) => !isFinite(n) || n < 0)) return NaN;
  return nums.reduce((acc, n) => acc * 60 + n, 0);
}

// El input anterior reformateaba en cada tecla, por lo que era imposible escribir un tiempo.
// Ahora se edita libremente y se valida/aplica al salir del campo o con Enter.
function TimeInput({ value, onCommit }) {
  const [draft, setDraft] = useState(null);
  const commit = () => {
    if (draft !== null) {
      const t = parseTime(draft);
      if (!isNaN(t)) onCommit(t);
    }
    setDraft(null);
  };
  return (
    <input
      type="text"
      inputMode="decimal"
      value={draft ?? formatTime(value)}
      onFocus={(e) => e.target.select()}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') setDraft(null);
      }}
    />
  );
}

export default function TrimTool({ file, trimStart, trimEnd, onTrimChange, onDuration }) {
  const videoRef = useRef(null);
  const timelineRef = useRef(null);
  const [duration, setDuration] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [dragging, setDragging] = useState(null); // 'start' | 'end' | null
  const [videoUrl, setVideoUrl] = useState(null);

  useEffect(() => {
    setIsPlaying(false);
    setCurrentTime(0);
    if (file instanceof Blob) {
      const url = URL.createObjectURL(file);
      setVideoUrl(url);
      return () => URL.revokeObjectURL(url);
    }
    setVideoUrl(null);
    setDuration(0);
    return undefined;
  }, [file]);

  const handleLoadedMetadata = () => {
    const dur = videoRef.current?.duration || 0;
    setDuration(dur);
    onDuration?.(dur);
    if (trimEnd === 0) {
      onTrimChange(trimStart, dur);
    }
  };

  const handleTimeUpdate = () => {
    const ct = videoRef.current?.currentTime || 0;
    setCurrentTime(ct);
    if (ct >= trimEnd && trimEnd > 0) {
      videoRef.current.pause();
      setIsPlaying(false);
    }
  };

  const togglePlay = () => {
    if (!videoRef.current) return;
    if (isPlaying) {
      videoRef.current.pause();
      setIsPlaying(false);
    } else {
      if (videoRef.current.currentTime >= trimEnd) {
        videoRef.current.currentTime = trimStart;
      }
      if (videoRef.current.currentTime < trimStart) {
        videoRef.current.currentTime = trimStart;
      }
      videoRef.current.play().catch(() => {});
      setIsPlaying(true);
    }
  };

  const handleTimelineMouseDown = (e, handle) => {
    if (e.cancelable) e.preventDefault();
    e.stopPropagation();
    setDragging(handle);
  };

  const handleTimelineClick = (e) => {
    if (dragging || !timelineRef.current || !duration) return;
    const rect = timelineRef.current.getBoundingClientRect();
    let pct = (e.clientX - rect.left) / rect.width;
    pct = Math.min(1, Math.max(0, pct));
    const targetTime = pct * duration;
    if (videoRef.current) {
      videoRef.current.currentTime = targetTime;
    }
  };

  useEffect(() => {
    if (!dragging) return;
    const handleMove = (e) => {
      if (e.type === 'touchmove' && e.cancelable) {
        e.preventDefault();
      }
      if (!timelineRef.current || !duration) return;
      const rect = timelineRef.current.getBoundingClientRect();
      if (!rect.width) return;
      const clientX = e.touches && e.touches.length > 0 ? e.touches[0].clientX : e.clientX;
      let pct = (clientX - rect.left) / rect.width;
      pct = Math.min(1, Math.max(0, pct));
      const timeVal = pct * duration;

      if (dragging === 'start') {
        const newStart = Math.min(timeVal, trimEnd - 0.1);
        onTrimChange(Math.max(0, newStart), trimEnd);
        if (videoRef.current) videoRef.current.currentTime = Math.max(0, newStart);
      } else if (dragging === 'end') {
        const newEnd = Math.max(timeVal, trimStart + 0.1);
        onTrimChange(trimStart, Math.min(duration, newEnd));
        if (videoRef.current) videoRef.current.currentTime = Math.min(duration, newEnd);
      }
    };

    const handleUp = () => setDragging(null);
    window.addEventListener('mousemove', handleMove);
    window.addEventListener('mouseup', handleUp);
    window.addEventListener('touchmove', handleMove, { passive: false });
    window.addEventListener('touchend', handleUp);
    window.addEventListener('touchcancel', handleUp);
    return () => {
      window.removeEventListener('mousemove', handleMove);
      window.removeEventListener('mouseup', handleUp);
      window.removeEventListener('touchmove', handleMove);
      window.removeEventListener('touchend', handleUp);
      window.removeEventListener('touchcancel', handleUp);
    };
  }, [dragging, duration, trimStart, trimEnd, onTrimChange]);

  const startPct = duration > 0 ? (trimStart / duration) * 100 : 0;
  const endPct = duration > 0 ? (trimEnd / duration) * 100 : 100;
  const playheadPct = duration > 0 ? (currentTime / duration) * 100 : 0;

  return (
    <div className="tool-panel">
      <div className="section-label">
        <Scissors className="w-4 h-4" style={{ color: '#f59e0b' }} />
        Recortar Video
      </div>

      {videoUrl && (
        <div className="trim-preview">
          <video
            ref={videoRef}
            src={videoUrl}
            onLoadedMetadata={handleLoadedMetadata}
            onTimeUpdate={handleTimeUpdate}
            onEnded={() => setIsPlaying(false)}
            playsInline
          />
          <button className="trim-play-btn" onClick={togglePlay}>
            {isPlaying ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5 fill-current" />}
          </button>
        </div>
      )}

      <div className="trim-timeline-wrapper">
        <div className="trim-timeline" ref={timelineRef} onClick={handleTimelineClick}>
          {/* Dimmed zones */}
          <div className="trim-dim" style={{ left: 0, width: `${startPct}%` }} />
          <div className="trim-dim" style={{ left: `${endPct}%`, width: `${100 - endPct}%` }} />

          {/* Selected range */}
          <div
            className="trim-range"
            style={{ left: `${startPct}%`, width: `${endPct - startPct}%` }}
          />

          {/* Playhead */}
          <div className="trim-playhead" style={{ left: `${playheadPct}%` }} />

          {/* Large Hitbox Drag Handles */}
          <div
            className="trim-handle trim-handle-start"
            style={{ left: `${startPct}%` }}
            onMouseDown={(e) => handleTimelineMouseDown(e, 'start')}
            onTouchStart={(e) => handleTimelineMouseDown(e, 'start')}
          >
            <div className="trim-handle-grip" />
          </div>
          <div
            className="trim-handle trim-handle-end"
            style={{ left: `${endPct}%` }}
            onMouseDown={(e) => handleTimelineMouseDown(e, 'end')}
            onTouchStart={(e) => handleTimelineMouseDown(e, 'end')}
          >
            <div className="trim-handle-grip" />
          </div>
        </div>
      </div>

      <div className="trim-inputs">
        <div className="trim-input-group">
          <label>Inicio</label>
          <TimeInput
            value={trimStart}
            onCommit={(t) => {
              const max = Math.max(0, (trimEnd || duration) - 0.1);
              onTrimChange(Math.min(Math.max(0, t), max), trimEnd);
            }}
          />
        </div>
        <div className="trim-duration-badge">
          {formatTime(Math.max(0, trimEnd - trimStart))}
        </div>
        <div className="trim-input-group">
          <label>Final</label>
          <TimeInput
            value={trimEnd}
            onCommit={(t) => {
              const max = duration || t;
              onTrimChange(trimStart, Math.min(max, Math.max(t, trimStart + 0.1)));
            }}
          />
        </div>
      </div>
    </div>
  );
}

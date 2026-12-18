import React, { useState, useRef, useEffect, useCallback } from 'react';
import { Image, Type, Move, Upload, X } from 'lucide-react';
import { renderTextWatermarkFile } from '../utils/textWatermark';

const COLOR_SWATCHES = [
  { color: '#ffffff', label: 'Blanco' },
  { color: '#000000', label: 'Negro' },
  { color: '#c4b5fd', label: 'Violeta' },
  { color: '#facc15', label: 'Amarillo' },
];

export default function WatermarkTool({ file, watermark, onWatermarkChange }) {
  const videoRef = useRef(null);
  const containerRef = useRef(null);
  const imgInputRef = useRef(null);
  const wmBoxRef = useRef(null);
  const watermarkRef = useRef(watermark);
  watermarkRef.current = watermark;

  const [videoUrl, setVideoUrl] = useState(null);
  const [displayDims, setDisplayDims] = useState({ w: 0, h: 0 });
  const [dragging, setDragging] = useState(false);
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });

  const [mode, setMode] = useState(() => (watermark?.mode === 'text' ? 'text' : 'image'));
  const [textInput, setTextInput] = useState(() => watermark?.textConfig?.text || '');
  const [textColor, setTextColor] = useState(() => watermark?.textConfig?.color || '#ffffff');
  const [textShadow, setTextShadow] = useState(() => watermark?.textConfig?.shadow ?? true);

  // watermark = { file, previewUrl, x, y, scale, opacity, mode?, textConfig? } or null

  useEffect(() => {
    if (file instanceof Blob) {
      const url = URL.createObjectURL(file);
      setVideoUrl(url);
      return () => URL.revokeObjectURL(url);
    }
    setVideoUrl(null);
    setDisplayDims({ w: 0, h: 0 });
    return undefined;
  }, [file]);

  // Regeneración debounced de la marca de agua de texto -> PNG Blob
  useEffect(() => {
    if (mode !== 'text') return undefined;

    const trimmed = textInput.trim();
    const current = watermarkRef.current;

    if (!trimmed) {
      if (current?.mode === 'text') {
        onWatermarkChange(null);
      }
      return undefined;
    }

    if (
      current?.mode === 'text' &&
      current.textConfig?.text === textInput &&
      current.textConfig?.color === textColor &&
      current.textConfig?.shadow === textShadow
    ) {
      return undefined;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      const rendered = await renderTextWatermarkFile({
        text: textInput,
        color: textColor,
        shadow: textShadow,
      });
      if (!rendered) return;
      if (cancelled) {
        URL.revokeObjectURL(rendered.previewUrl);
        return;
      }
      const prev = watermarkRef.current;
      onWatermarkChange({
        file: rendered.file,
        previewUrl: rendered.previewUrl,
        x: prev?.x ?? 5,
        y: prev?.y ?? 5,
        scale: prev?.scale ?? 25,
        opacity: prev?.opacity ?? 0.85,
        mode: 'text',
        textConfig: { text: textInput, color: textColor, shadow: textShadow },
      });
    }, 150);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [mode, textInput, textColor, textShadow, onWatermarkChange]);

  const updateDisplayDims = useCallback(() => {
    if (!containerRef.current || !videoRef.current) return;
    const container = containerRef.current.getBoundingClientRect();
    const vw = videoRef.current.videoWidth;
    const vh = videoRef.current.videoHeight;
    if (!vw || !vh) return;

    const containerAR = container.width / container.height;
    const videoAR = vw / vh;
    let dw, dh;
    if (videoAR > containerAR) {
      dw = container.width;
      dh = container.width / videoAR;
    } else {
      dh = container.height;
      dw = container.height * videoAR;
    }
    setDisplayDims({ w: dw, h: dh });
  }, []);

  const handleLoadedMetadata = () => {
    updateDisplayDims();
  };

  useEffect(() => {
    window.addEventListener('resize', updateDisplayDims);
    return () => window.removeEventListener('resize', updateDisplayDims);
  }, [updateDisplayDims]);

  const handleImageUpload = (e) => {
    const imgFile = e.target.files?.[0];
    e.target.value = '';
    if (!imgFile) return;
    const url = URL.createObjectURL(imgFile);
    onWatermarkChange({
      file: imgFile,
      previewUrl: url,
      x: 5,
      y: 5,
      scale: 20,
      opacity: 0.7,
      mode: 'image',
    });
  };

  const removeWatermark = () => {
    if (watermark?.mode === 'text') {
      setTextInput('');
    }
    onWatermarkChange(null);
  };

  const getPointerCoords = (e) => {
    const touch = e.touches && e.touches.length > 0 ? e.touches[0] : null;
    return {
      clientX: touch ? touch.clientX : e.clientX,
      clientY: touch ? touch.clientY : e.clientY,
    };
  };

  const handleWatermarkPointerDown = (e) => {
    if (e.cancelable) e.preventDefault();
    if (!containerRef.current || !displayDims.w || !watermark) return;
    const containerRect = containerRef.current.getBoundingClientRect();
    const { clientX, clientY } = getPointerCoords(e);
    const offsetX = (containerRect.width - displayDims.w) / 2;
    const offsetY = (containerRect.height - displayDims.h) / 2;
    const px = ((clientX - containerRect.left - offsetX) / displayDims.w) * 100;
    const py = ((clientY - containerRect.top - offsetY) / displayDims.h) * 100;
    setDragOffset({ x: px - watermark.x, y: py - watermark.y });
    setDragging(true);
  };

  useEffect(() => {
    if (!dragging || !watermark) return;
    const handleMove = (e) => {
      if (e.type === 'touchmove' && e.cancelable) {
        e.preventDefault();
      }
      if (!containerRef.current || !displayDims.w || !displayDims.h) return;
      const containerRect = containerRef.current.getBoundingClientRect();
      const { clientX, clientY } = getPointerCoords(e);
      const offsetX = (containerRect.width - displayDims.w) / 2;
      const offsetY = (containerRect.height - displayDims.h) / 2;
      const px = ((clientX - containerRect.left - offsetX) / displayDims.w) * 100;
      const py = ((clientY - containerRect.top - offsetY) / displayDims.h) * 100;
      const wmHeightPct = wmBoxRef.current
        ? Math.min(100, (wmBoxRef.current.offsetHeight / displayDims.h) * 100)
        : watermark.scale;
      let nx = px - dragOffset.x;
      let ny = py - dragOffset.y;
      nx = Math.max(0, Math.min(100 - watermark.scale, nx));
      ny = Math.max(0, Math.min(100 - wmHeightPct, ny));
      onWatermarkChange({ ...watermark, x: nx, y: ny });
    };
    const handleUp = () => setDragging(false);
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
  }, [dragging, dragOffset, watermark, displayDims, onWatermarkChange]);

  return (
    <div className="tool-panel">
      <div className="section-label">
        <Image className="w-4 h-4" style={{ color: '#ec4899' }} />
        Marca de Agua
      </div>

      <div className="wm-mode-tabs">
        <button
          type="button"
          className={`wm-mode-tab ${mode === 'image' ? 'active' : ''}`}
          onClick={() => setMode('image')}
        >
          <Image size={15} />
          Imagen
        </button>
        <button
          type="button"
          className={`wm-mode-tab ${mode === 'text' ? 'active' : ''}`}
          onClick={() => setMode('text')}
        >
          <Type size={15} />
          Texto
        </button>
      </div>

      <input
        type="file"
        ref={imgInputRef}
        accept="image/*"
        style={{ display: 'none' }}
        onChange={handleImageUpload}
      />

      {mode === 'image' ? (
        !watermark || watermark.mode === 'text' ? (
          <button type="button" className="wm-upload-btn" onClick={() => imgInputRef.current?.click()}>
            <Upload className="w-5 h-5" />
            Subir imagen de marca de agua
          </button>
        ) : (
          <div className="wm-file-row" style={{ marginBottom: '14px' }}>
            <img src={watermark.previewUrl} alt="Watermark" className="wm-thumb" />
            <span className="wm-filename">{watermark.file.name}</span>
            <button type="button" className="wm-remove-btn" onClick={removeWatermark} title="Quitar marca de agua">
              <X className="w-4 h-4" />
            </button>
          </div>
        )
      ) : (
        <div className="wm-text-controls">
          <div className="wm-text-input-row">
            <input
              type="text"
              className="wm-text-input"
              maxLength={60}
              placeholder="Ej: @miusuario"
              value={textInput}
              onChange={(e) => setTextInput(e.target.value)}
            />
            {watermark && (
              <button type="button" className="wm-remove-btn" onClick={removeWatermark} title="Quitar marca de agua">
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="wm-text-style-row">
            <div className="wm-color-swatches">
              {COLOR_SWATCHES.map((sw) => (
                <button
                  key={sw.color}
                  type="button"
                  title={sw.label}
                  className={`wm-swatch ${textColor.toLowerCase() === sw.color ? 'active' : ''}`}
                  style={{ background: sw.color }}
                  onClick={() => setTextColor(sw.color)}
                />
              ))}
              <input
                type="color"
                className="wm-color-picker"
                aria-label="Color personalizado"
                value={textColor}
                onChange={(e) => setTextColor(e.target.value)}
              />
            </div>

            <label className="wm-shadow-toggle">
              <input
                type="checkbox"
                checked={textShadow}
                onChange={(e) => setTextShadow(e.target.checked)}
              />
              Sombra para legibilidad
            </label>
          </div>
        </div>
      )}

      {watermark && (
        <div className="wm-controls" style={{ marginTop: mode === 'image' && watermark.mode === 'text' ? '14px' : undefined }}>
          <div className="wm-slider-row">
            <label>Opacidad</label>
            <input
              type="range"
              min="5"
              max="100"
              value={Math.round(watermark.opacity * 100)}
              onChange={(e) => onWatermarkChange({
                ...watermark,
                opacity: parseInt(e.target.value, 10) / 100
              })}
            />
            <span className="wm-val">{Math.round(watermark.opacity * 100)}%</span>
          </div>

          <div className="wm-slider-row">
            <label>Tamaño</label>
            <input
              type="range"
              min="5"
              max="60"
              value={watermark.scale}
              onChange={(e) => onWatermarkChange({
                ...watermark,
                scale: parseInt(e.target.value, 10)
              })}
            />
            <span className="wm-val">{watermark.scale}%</span>
          </div>
        </div>
      )}

      {videoUrl && (
        <div className="wm-video-container" ref={containerRef}>
          <video
            ref={videoRef}
            src={videoUrl}
            onLoadedMetadata={handleLoadedMetadata}
            playsInline
            muted
          />
          {watermark && displayDims.w > 0 && (
            <div
              className="wm-overlay"
              style={{
                width: `${displayDims.w}px`,
                height: `${displayDims.h}px`,
              }}
            >
              <div
                ref={wmBoxRef}
                className="wm-draggable"
                style={{
                  left: `${watermark.x}%`,
                  top: `${watermark.y}%`,
                  width: `${watermark.scale}%`,
                  opacity: watermark.opacity,
                }}
                onMouseDown={handleWatermarkPointerDown}
                onTouchStart={handleWatermarkPointerDown}
              >
                <img src={watermark.previewUrl} alt="Watermark" draggable={false} />
                <div className="wm-drag-hint">
                  <Move className="w-3 h-3" />
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

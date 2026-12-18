import React, { useRef, useState } from 'react';
import { UploadCloud, Film, ShieldCheck } from 'lucide-react';
import { formatBytes, formatDuration, isVideoFile } from '../utils/files';

export default function HeroDropzone({ currentFile, videoInfo, onFilesSelect, onChangeFile, onError }) {
  const fileInputRef = useRef(null);
  const [isDragging, setIsDragging] = useState(false);

  const handleDragOver = (e) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (e) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragging(false);
    const files = Array.from(e.dataTransfer.files).filter(isVideoFile);
    if (files.length > 0) {
      onFilesSelect(files);
    } else {
      onError('No se encontraron videos válidos (usá MP4, MOV, WEBM, AVI o MKV).');
    }
  };

  const handleInputChange = (e) => {
    const files = Array.from(e.target.files).filter(isVideoFile);
    if (files.length > 0) {
      onFilesSelect(files);
    }
    e.target.value = '';
  };

  return (
    <section className="hero">
      <div className="hero-copy">
        <div className="eyebrow">
          <span className="eyebrow-dot" />
          100% Privado · 100% Local
        </div>
        <h1>
          Reducí el peso.<br />
          Conservá <span>la nitidez</span>.
        </h1>
        <p className="sub">
          Comprimí tus videos usando FFmpeg directamente en tu navegador. Podés procesar varios archivos juntos o uno individual.
        </p>
      </div>

      <div className="panel hero-panel">
        <input
          type="file"
          ref={fileInputRef}
          onChange={handleInputChange}
          accept="video/*"
          multiple
          style={{ display: 'none' }}
        />

        {!currentFile ? (
          <div
            className={`dropzone-box ${isDragging ? 'drag' : ''}`}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
          >
            <button type="button" className="pill-btn">
              <UploadCloud className="w-5 h-5" />
              Seleccionar video(s)
            </button>
            <div className="drop-hint">o arrastrá y soltá uno o varios videos acá</div>
            <div className="drop-formats">
              <span className="format-tag">MP4</span>
              <span className="format-tag">MOV</span>
              <span className="format-tag">WEBM</span>
              <span className="format-tag">AVI</span>
              <span className="format-tag">MKV</span>
            </div>
          </div>
        ) : (
          <div className="file-row">
            <div className="file-info">
              <Film className="w-7 h-7 file-icon" />
              <div>
                <div className="file-name" title={currentFile.name}>
                  {currentFile.name}
                </div>
                <div className="file-meta">
                  {formatBytes(currentFile.size)}
                  {videoInfo?.width > 0 && videoInfo?.height > 0 && ` · ${videoInfo.width}×${videoInfo.height}`}
                  {videoInfo?.duration > 0 && ` · ${formatDuration(videoInfo.duration)}`}
                </div>
              </div>
            </div>
            <button className="change-btn" onClick={onChangeFile}>
              Elegir otro
            </button>
          </div>
        )}

        <div className="privacy-note">
          <ShieldCheck className="w-4 h-4" />
          <span>
            Tus videos nunca salen de este dispositivo. Todo el código de compresión se ejecuta en la memoria de esta pestaña.
          </span>
        </div>
      </div>
    </section>
  );
}

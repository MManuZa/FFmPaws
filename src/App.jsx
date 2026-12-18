import React, { useState, useEffect, useRef } from 'react';
import Header from './components/Header';
import HeroDropzone from './components/HeroDropzone';
import Sidebar from './components/Sidebar';
import QualityPresets, { DEFAULT_COMPRESSION_CONFIG } from './components/QualityPresets';
import TrimTool from './components/TrimTool';
import CropTool from './components/CropTool';
import WatermarkTool from './components/WatermarkTool';
import BulkQueue from './components/BulkQueue';
import LedgerProgress from './components/LedgerProgress';
import ResultStats from './components/ResultStats';
import { compressVideo, webCodecsAvailable } from './services/compressor';
import { getFFmpeg } from './services/ffmpegService';
import { isVideoFile, probeVideo, stripExt } from './utils/files';
import { AlertTriangle, Heart, Cpu, UploadCloud } from 'lucide-react';

export default function App() {
  const [engineState, setEngineState] = useState({
    status: 'loading',
    text: 'Cargando motor...',
    pct: 0,
  });

  const [currentFile, setCurrentFile] = useState(null);
  const [activeTool, setActiveTool] = useState('compress');
  const [isProcessing, setIsProcessing] = useState(false);
  const [statusText, setStatusText] = useState('');
  const [progress, setProgress] = useState({ pct: 0, etaSec: null, speed: 0 });
  const [engineUsed, setEngineUsed] = useState(null);
  const [videoDuration, setVideoDuration] = useState(0);
  const [videoInfo, setVideoInfo] = useState(null);
  const [videoInfoLoaded, setVideoInfoLoaded] = useState(false);
  const [singleConfig, setSingleConfig] = useState(DEFAULT_COMPRESSION_CONFIG);
  const [bulkConfig, setBulkConfig] = useState(DEFAULT_COMPRESSION_CONFIG);
  const [logLines, setLogLines] = useState([]);
  const [errorMsg, setErrorMsg] = useState(null);

  const [compressedBlob, setCompressedBlob] = useState(null);
  const [compressedUrl, setCompressedUrl] = useState(null);
  const [outputResolution, setOutputResolution] = useState(null);

  // Trim state
  const [trimStart, setTrimStart] = useState(0);
  const [trimEnd, setTrimEnd] = useState(0);

  // Crop state
  const [cropRect, setCropRect] = useState({ x: 0, y: 0, w: 100, h: 100 });

  // Watermark state
  const [watermark, setWatermark] = useState(null);

  // Bulk state
  const [bulkFiles, setBulkFiles] = useState([]);
  const [bulkResults, setBulkResults] = useState([]);
  const [bulkCurrentIndex, setBulkCurrentIndex] = useState(-1);
  const [noFileDrag, setNoFileDrag] = useState(false);

  const workflowRef = useRef(null);
  const resultsRef = useRef(null);
  const fileInputRef = useRef(null);
  const abortRef = useRef(null);
  const compressedUrlRef = useRef(null);
  const watermarkUrlRef = useRef(null);
  const logBuf = useRef([]);
  const logTimer = useRef(null);

  // Los logs de ffmpeg llegan a cientos por segundo: se agrupan para no re-renderizar en cada línea.
  const pushLog = (msg) => {
    logBuf.current.push(msg);
    if (logTimer.current) return;
    logTimer.current = setTimeout(() => {
      const batch = logBuf.current;
      logBuf.current = [];
      logTimer.current = null;
      setLogLines((prev) => [...prev, ...batch].slice(-60));
    }, 300);
  };
  const resetLogs = () => {
    if (logTimer.current) {
      clearTimeout(logTimer.current);
      logTimer.current = null;
    }
    logBuf.current = [];
    setLogLines([]);
  };
  // Solo se re-renderiza cuando cambia el porcentaje entero.
  const pushProgress = (p) => setProgress((prev) => (prev.pct === p.pct ? prev : p));

  const updateWatermark = (next) => {
    const nextUrl = next?.previewUrl || null;
    if (watermarkUrlRef.current && watermarkUrlRef.current !== nextUrl) {
      URL.revokeObjectURL(watermarkUrlRef.current);
    }
    watermarkUrlRef.current = nextUrl;
    setWatermark(next);
  };

  const clearResult = () => {
    if (compressedUrlRef.current) {
      URL.revokeObjectURL(compressedUrlRef.current);
      compressedUrlRef.current = null;
    }
    setCompressedBlob(null);
    setCompressedUrl(null);
    setOutputResolution(null);
  };

  useEffect(() => () => {
    if (logTimer.current) clearTimeout(logTimer.current);
    if (compressedUrlRef.current) URL.revokeObjectURL(compressedUrlRef.current);
    if (watermarkUrlRef.current) URL.revokeObjectURL(watermarkUrlRef.current);
  }, []);

  // Con WebCodecs no hace falta descargar nada (~32 MB de WASM solo se bajan si se necesitan).
  const initEngine = () => {
    setErrorMsg(null);
    if (webCodecsAvailable()) {
      setEngineState({ status: 'ready', text: 'Motor rápido · aceleración del navegador', pct: 100 });
      return;
    }
    getFFmpeg((statusObj) => setEngineState(statusObj)).catch((err) => {
      console.error('Failed to load engine:', err);
    });
  };

  useEffect(() => {
    initEngine();
  }, []);

  useEffect(() => {
    if (!currentFile) {
      setVideoInfo(null);
      setVideoInfoLoaded(false);
      return;
    }
    let cancelled = false;
    setVideoInfo(null);
    setVideoInfoLoaded(false);
    probeVideo(currentFile).then((info) => {
      if (cancelled) return;
      setVideoInfo(info);
      setVideoInfoLoaded(true);
      if (info.duration > 0) {
        setVideoDuration((prev) => prev || info.duration);
      }
    });
    return () => { cancelled = true; };
  }, [currentFile]);

  const handleFilesSelect = (files) => {
    setErrorMsg(null);
    if (!files || files.length === 0) return;

    if (files.length === 1) {
      // Single file mode
      setCurrentFile(files[0]);
      clearResult();
      setTrimStart(0);
      setTrimEnd(0);
      setVideoDuration(0);
      setCropRect({ x: 0, y: 0, w: 100, h: 100 });
      updateWatermark(null);
      setSingleConfig((prev) => ({ ...prev, targetSizeMB: null }));
      if (activeTool === 'bulk') setActiveTool('compress');
    } else {
      // Multiple files -> Bulk mode
      setBulkFiles(files);
      setBulkResults([]);
      setActiveTool('bulk');
    }

    setTimeout(() => {
      workflowRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 100);
  };

  const handleChangeFile = () => {
    setCurrentFile(null);
    clearResult();
    setErrorMsg(null);
    setTrimStart(0);
    setTrimEnd(0);
    setVideoDuration(0);
    setCropRect({ x: 0, y: 0, w: 100, h: 100 });
    updateWatermark(null);
    setSingleConfig((prev) => ({ ...prev, targetSizeMB: null }));
  };

  // Use compressed video as new input
  const handleUseCompressed = () => {
    if (!compressedBlob) return;
    const newFile = new File([compressedBlob], 'video-comprimido.mp4', { type: 'video/mp4' });
    setCurrentFile(newFile);
    clearResult();
    setTrimStart(0);
    setTrimEnd(0);
    setVideoDuration(0);
    setCropRect({ x: 0, y: 0, w: 100, h: 100 });
    updateWatermark(null);
    setSingleConfig((prev) => ({ ...prev, targetSizeMB: null }));
    resetLogs();
    setProgress({ pct: 0, etaSec: null, speed: 0 });
    setErrorMsg(null);
    setTimeout(() => {
      workflowRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 100);
  };

  const isTrimmed =
    trimStart > 0.05 ||
    (trimEnd > 0 && (videoDuration === 0 ? trimEnd !== trimStart : trimEnd < videoDuration - 0.05));
  const isCropped = cropRect.x !== 0 || cropRect.y !== 0 || cropRect.w !== 100 || cropRect.h !== 100;
  const effectiveDuration =
    isTrimmed && trimEnd > trimStart
      ? trimEnd - trimStart
      : (videoDuration || videoInfo?.duration || 0);

  // `forBulk`: el recorte y el reencuadre de UN video no tienen sentido para otros; solo se
  // reutiliza la marca de agua.
  const buildExtras = (forBulk = false) => {
    const extras = {};
    if (!forBulk && isTrimmed) {
      extras.trimStart = trimStart;
      extras.trimEnd = trimEnd;
    }
    if (!forBulk && isCropped) extras.cropRect = cropRect;
    if (watermark) extras.watermark = watermark;
    return extras;
  };

  const handleCancel = () => abortRef.current?.abort();

  const handleStartCompress = async (settings) => {
    if (!currentFile) return;

    setErrorMsg(null);
    setIsProcessing(true);
    resetLogs();
    setProgress({ pct: 0, etaSec: null, speed: 0 });
    setStatusText('Iniciando...');
    const ac = new AbortController();
    abortRef.current = ac;

    try {
      const { blob, engine } = await compressVideo({
        file: currentFile,
        settings,
        extras: buildExtras(),
        engine: settings.engine || 'auto',
        probe: videoInfo,
        signal: ac.signal,
        onLog: pushLog,
        onProgress: pushProgress,
        onStatus: setStatusText,
        onEngine: setEngineState,
      });

      clearResult();
      const newUrl = URL.createObjectURL(blob);
      compressedUrlRef.current = newUrl;
      setCompressedBlob(blob);
      setCompressedUrl(newUrl);
      setEngineUsed(engine);

      const v = document.createElement('video');
      v.preload = 'metadata';
      const cleanupMeta = () => {
        v.onloadedmetadata = null;
        v.onerror = null;
        v.removeAttribute('src');
        v.load();
      };
      v.onloadedmetadata = () => {
        if (compressedUrlRef.current === newUrl && v.videoWidth && v.videoHeight) {
          setOutputResolution(`${v.videoWidth}×${v.videoHeight}`);
        }
        cleanupMeta();
      };
      v.onerror = cleanupMeta;
      v.src = newUrl;

      setTimeout(() => {
        resultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 150);
    } catch (err) {
      if (err?.name === 'CancelError') {
        setStatusText('Compresión cancelada');
      } else {
        console.error('Error durante la compresión:', err);
        setErrorMsg(
          `Hubo un inconveniente durante el procesamiento: ${err?.message || 'Error desconocido'}. ` +
          'Intentá con un preset distinto o reduciendo las opciones.'
        );
      }
    } finally {
      abortRef.current = null;
      setIsProcessing(false);
    }
  };

  // Bulk processing
  const handleBulkStart = async (settings) => {
    if (bulkFiles.length === 0) return;

    setIsProcessing(true);
    setErrorMsg(null);
    const results = new Array(bulkFiles.length).fill(null);
    setBulkResults([...results]);
    const ac = new AbortController();
    abortRef.current = ac;
    let cancelled = false;

    for (let i = 0; i < bulkFiles.length; i++) {
      if (ac.signal.aborted) { cancelled = true; break; }
      setBulkCurrentIndex(i);
      resetLogs();
      setProgress({ pct: 0, etaSec: null, speed: 0 });
      setStatusText(`Procesando ${i + 1} de ${bulkFiles.length}: ${bulkFiles[i].name}`);

      try {
        const { blob } = await compressVideo({
          file: bulkFiles[i],
          settings,
          extras: buildExtras(true),
          engine: settings.engine || 'auto',
          signal: ac.signal,
          onLog: pushLog,
          onProgress: pushProgress,
          onStatus: (st) => setStatusText(`[${i + 1}/${bulkFiles.length}] ${st}`),
          onEngine: setEngineState,
        });

        const savingsPct = bulkFiles[i].size > 0
          ? Math.max(0, Math.round((1 - blob.size / bulkFiles[i].size) * 100))
          : 0;
        // No se guarda el blob en el estado (en lotes grandes agotaba la memoria).
        results[i] = { status: 'done', savingsPct };

        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${stripExt(bulkFiles[i].name)}-comprimido.mp4`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        // Revocar enseguida cancelaba la descarga en algunos navegadores.
        setTimeout(() => URL.revokeObjectURL(url), 30000);
      } catch (err) {
        if (err?.name === 'CancelError') { cancelled = true; break; }
        results[i] = { status: 'error', error: err.message };
      }
      setBulkResults([...results]);
    }

    abortRef.current = null;
    setBulkCurrentIndex(-1);
    setIsProcessing(false);
    setStatusText(cancelled ? 'Lote cancelado' : '¡Bulk completado!');
  };

  const renderNoFilePrompt = () => (
    <div className="tool-panel no-file-prompt">
      <input
        type="file"
        ref={fileInputRef}
        accept="video/*"
        multiple
        style={{ display: 'none' }}
        onChange={(e) => {
          const files = Array.from(e.target.files).filter(isVideoFile);
          if (files.length > 0) handleFilesSelect(files);
          e.target.value = '';
        }}
      />
      <div
        className={`no-file-box ${noFileDrag ? 'drag' : ''}`}
        onClick={() => fileInputRef.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setNoFileDrag(true); }}
        onDragLeave={(e) => { e.preventDefault(); setNoFileDrag(false); }}
        onDrop={(e) => {
          e.preventDefault();
          setNoFileDrag(false);
          const files = Array.from(e.dataTransfer.files).filter(isVideoFile);
          if (files.length > 0) {
            handleFilesSelect(files);
          } else {
            setErrorMsg('No se encontraron videos válidos (usá MP4, MOV, WEBM, AVI o MKV).');
          }
        }}
      >
        <UploadCloud className="w-10 h-10 text-violet-400" />
        <h3>Seleccioná un video para comenzar</h3>
        <p>Hacé clic acá o arrastrá un archivo para usar esta herramienta</p>
      </div>
    </div>
  );

  const renderToolPanel = () => {
    if (activeTool === 'bulk') {
      return (
        <BulkQueue
          files={bulkFiles}
          onAddFiles={(newFiles) => setBulkFiles((prev) => [...prev, ...newFiles])}
          onRemoveFile={(idx) => {
            setBulkFiles((prev) => prev.filter((_, i) => i !== idx));
            setBulkResults((prev) => prev.filter((_, i) => i !== idx));
          }}
          onClearAll={() => { setBulkFiles([]); setBulkResults([]); }}
          currentIndex={bulkCurrentIndex}
          results={bulkResults}
          isProcessing={isProcessing}
        />
      );
    }

    if (!currentFile) {
      return renderNoFilePrompt();
    }

    switch (activeTool) {
      case 'compress':
        return (
          <QualityPresets
            config={singleConfig}
            onConfigChange={setSingleConfig}
            onStartCompress={handleStartCompress}
            isProcessing={isProcessing}
            disabledEngine={engineState.status === 'error'}
            effectiveDuration={effectiveDuration}
            sourceDuration={videoDuration || videoInfo?.duration || 0}
            originalSize={currentFile?.size || 0}
            videoInfoLoaded={videoInfoLoaded}
          />
        );
      case 'trim':
        return (
          <TrimTool
            file={currentFile}
            trimStart={trimStart}
            trimEnd={trimEnd}
            onTrimChange={(start, end) => { setTrimStart(start); setTrimEnd(end); }}
            onDuration={setVideoDuration}
          />
        );
      case 'crop':
        return (
          <CropTool
            file={currentFile}
            cropRect={cropRect}
            onCropChange={setCropRect}
          />
        );
      case 'watermark':
        return (
          <WatermarkTool
            file={currentFile}
            watermark={watermark}
            onWatermarkChange={updateWatermark}
          />
        );
      default:
        return null;
    }
  };

  const hasExtras = isTrimmed || isCropped || watermark !== null;

  const getActiveTags = () => {
    const tags = [];
    if (isTrimmed) tags.push('Recortado');
    if (isCropped) tags.push('Reencuadrado');
    if (watermark) tags.push('Marca de Agua');
    return tags;
  };

  return (
    <>
      <div className="glow-bg glow-1" />
      <div className="glow-bg glow-2" />

      <div className="wrap">
        <Header engineState={engineState} onRetryEngine={initEngine} />

        <HeroDropzone
          currentFile={currentFile}
          videoInfo={videoInfo}
          onFilesSelect={handleFilesSelect}
          onChangeFile={handleChangeFile}
          onError={(msg) => setErrorMsg(msg)}
        />

        {errorMsg && (
          <div className="error-box">
            <AlertTriangle className="w-5 h-5 flex-shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Workspace Layout is ALWAYS visible */}
        <div ref={workflowRef} className="workspace-layout">
          <Sidebar
            activeTool={activeTool}
            onToolChange={setActiveTool}
            hasBulk={true}
          />

          <div className="workspace-main">
            {hasExtras && activeTool === 'compress' && currentFile && (
              <div className="extras-tags">
                {getActiveTags().map((tag) => (
                  <span key={tag} className="extra-tag">{tag}</span>
                ))}
                <span className="extra-tag-hint">
                  Estas opciones se aplicarán al comprimir
                </span>
              </div>
            )}

            {renderToolPanel()}

            {currentFile && activeTool !== 'compress' && activeTool !== 'bulk' && (
              <div className="tool-actions">
                <button
                  className="run-btn"
                  onClick={() => setActiveTool('compress')}
                >
                  ← Ir a Comprimir con estos ajustes
                </button>
              </div>
            )}

            {activeTool === 'bulk' && bulkFiles.length > 0 && (
              <QualityPresets
                config={bulkConfig}
                onConfigChange={setBulkConfig}
                onStartCompress={handleBulkStart}
                isProcessing={isProcessing}
                disabledEngine={engineState.status === 'error'}
                isBulk={true}
                buttonLabel={isProcessing ? `Procesando... (${bulkCurrentIndex + 1}/${bulkFiles.length})` : `Comprimir ${bulkFiles.length} videos`}
              />
            )}

            {(isProcessing || logLines.length > 0) && (
              <LedgerProgress
                statusText={statusText}
                progressPct={progress.pct}
                etaSec={progress.etaSec}
                speed={progress.speed}
                logLines={logLines}
                isProcessing={isProcessing}
                onCancel={handleCancel}
              />
            )}
          </div>
        </div>

        {compressedBlob && compressedUrl && (
          <div ref={resultsRef}>
            <ResultStats
              key={compressedUrl}
              originalFile={currentFile}
              compressedBlob={compressedBlob}
              compressedUrl={compressedUrl}
              resolution={outputResolution}
              engine={engineUsed}
              onReset={handleChangeFile}
              onUseCompressed={handleUseCompressed}
            />
          </div>
        )}

        <footer>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <Cpu className="w-4 h-4 text-violet-400" />
            <span>WebCodecs + FFmpeg WebAssembly · Sin servidor</span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <Heart className="w-4 h-4 text-emerald-400" />
            <span>
              By{" "}
              <a
                href="https://github.com/MManuZa"
                target="_blank"
                rel="noopener noreferrer"
                style={{
                  color: "#d334b3ff",
                  textDecoration: "none",
                  fontWeight: 600,
                }}
              >
                ManuZa
              </a>
            </span>
          </div>
        </footer>
      </div>
    </>
  );
}

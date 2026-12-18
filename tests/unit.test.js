import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatBytes,
  formatDuration,
  isVideoFile,
  getExt,
  stripExt,
  probeVideo,
  calculateTargetBitrate,
} from '../src/utils/files.js';
import { buildArgs } from '../src/services/ffmpegService.js';
import {
  computeTextWatermarkDimensions,
  renderTextWatermarkFile,
} from '../src/utils/textWatermark.js';

test('formatBytes handles zero, negative, sub-KB, KB, MB and GB accurately', () => {
  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(-50), '0 B');
  assert.equal(formatBytes(NaN), '0 B');
  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(1), '1 B');
  assert.equal(formatBytes(1023), '1023 B');
  assert.equal(formatBytes(1024), '1 KB');
  assert.equal(formatBytes(1024 * 500), '500 KB');
  assert.equal(formatBytes(1024 * 1024), '1.0 MB');
  assert.equal(formatBytes(1024 * 1024 * 1024), '1.00 GB');
});

test('formatDuration handles invalid, seconds, minutes, and hours', () => {
  assert.equal(formatDuration(NaN), '--:--');
  assert.equal(formatDuration(Infinity), '--:--');
  assert.equal(formatDuration(-5), '--:--');
  assert.equal(formatDuration(0), '00:00');
  assert.equal(formatDuration(65), '01:05');
  assert.equal(formatDuration(3661), '1:01:01');
});

test('isVideoFile accepts MIME video/* and video extensions even without MIME', () => {
  assert.equal(isVideoFile({ name: 'clip.mp4', type: 'video/mp4' }), true);
  assert.equal(isVideoFile({ name: 'movie.mkv', type: '' }), true);
  assert.equal(isVideoFile({ name: 'clip.MOV', type: '' }), true);
  assert.equal(isVideoFile({ name: 'photo.png', type: 'image/png' }), false);
  assert.equal(isVideoFile(null), false);
});

test('getExt and stripExt normalize extensions safely', () => {
  assert.equal(getExt('video.MKV'), '.mkv');
  assert.equal(getExt('noext'), '.mp4');
  assert.equal(getExt('logo.PNG', '.png'), '.png');
  assert.equal(stripExt('my.video.mp4'), 'my.video');
});

test('buildArgs adds even-dimension pad when no scale/crop is specified', () => {
  const args = buildArgs({
    inputPath: '/in/input.mp4',
    outputName: 'out.mp4',
    watermarkName: null,
    settings: { crf: 24, width: 0, presetSpeed: 'superfast', fps: 0, audioBitrate: '128k', muteAudio: false },
    extras: {},
    threads: 4,
  });

  const vfIdx = args.indexOf('-vf');
  assert.ok(vfIdx !== -1, 'expected -vf flag');
  assert.equal(args[vfIdx + 1], 'pad=ceil(iw/2)*2:ceil(ih/2)*2');
  assert.ok(args.includes('-threads'));
  assert.ok(args.includes('4'));
  assert.ok(args.includes('-sn') && args.includes('-dn'));
});

test('buildArgs enforces even minimum width on crop, scale, and watermark scale2ref', () => {
  const args = buildArgs({
    inputPath: '/in/input.mp4',
    outputName: 'out.mp4',
    watermarkName: 'wm.png',
    settings: { crf: 22, width: 1280, presetSpeed: 'veryfast', fps: 30, audioBitrate: '96k', muteAudio: true },
    extras: {
      trimStart: 2.5,
      trimEnd: 10.5,
      cropRect: { x: 10, y: 10, w: 50, h: 50 },
      watermark: { x: 5, y: 5, scale: 20, opacity: 0.7 },
    },
    threads: 1,
  });

  assert.ok(args.includes('-ss'));
  assert.equal(args[args.indexOf('-ss') + 1], '2.5');
  assert.ok(args.includes('-t'));
  assert.equal(args[args.indexOf('-t') + 1], '8.000');
  assert.ok(args.includes('-an'));
  assert.ok(!args.includes('-threads'));

  const fcIdx = args.indexOf('-filter_complex');
  assert.ok(fcIdx !== -1, 'expected -filter_complex');
  const graph = args[fcIdx + 1];
  assert.match(graph, /fps=30/);
  assert.match(graph, /crop='max\(2,trunc\(iw\*0\.50000\/2\)\*2\)'/);
  assert.match(graph, /scale='max\(2,trunc\(min\(1280,iw\)\/2\)\*2\)':-2:flags=bilinear/);
  assert.match(graph, /scale2ref=w='max\(2,trunc\(main_w\*0\.2000\/2\)\*2\)':h='max\(2,trunc\(ow\/a\/2\)\*2\)'/);
});

test('probeVideo sanitizes Infinity duration and cleans up exactly once', async () => {
  const origDoc = globalThis.document;
  const origCreate = URL.createObjectURL;
  const origRevoke = URL.revokeObjectURL;

  let revokeCount = 0;
  URL.createObjectURL = () => 'blob:mock-video';
  URL.revokeObjectURL = () => { revokeCount += 1; };

  globalThis.document = {
    createElement: () => {
      const el = {
        preload: '',
        duration: Infinity,
        videoWidth: 1280,
        videoHeight: 720,
        onloadedmetadata: null,
        onerror: null,
        removeAttribute() {},
        load() {
          // Simulate browser firing onerror when load() runs without src
          el.onerror?.();
        },
        set src(_val) {
          queueMicrotask(() => el.onloadedmetadata?.());
        },
      };
      return el;
    },
  };

  try {
    const info = await probeVideo({});
    assert.deepEqual(info, { duration: 0, width: 1280, height: 720 });
    assert.equal(revokeCount, 1);
  } finally {
    globalThis.document = origDoc;
    URL.createObjectURL = origCreate;
    URL.revokeObjectURL = origRevoke;
  }
});

test('calculateTargetBitrate returns null on invalid target or duration', () => {
  assert.equal(calculateTargetBitrate({ targetSizeMB: 0, durationSec: 60 }), null);
  assert.equal(calculateTargetBitrate({ targetSizeMB: 10, durationSec: 0 }), null);
  assert.equal(calculateTargetBitrate({ targetSizeMB: -5, durationSec: 30 }), null);
  assert.equal(calculateTargetBitrate({ targetSizeMB: NaN, durationSec: 30 }), null);
});

test('calculateTargetBitrate computes 6% overhead margin, audio budget, and suggestedWidth', () => {
  const res = calculateTargetBitrate({
    targetSizeMB: 10,
    durationSec: 60,
    audioBitrate: '128k',
    muteAudio: false,
  });
  assert.ok(res);
  assert.equal(res.audioBps, 128_000);
  assert.equal(res.effectiveAudioBitrate, '128k');
  assert.equal(res.suggestedWidth, 1280);
  assert.equal(res.tooSmall, false);
  assert.equal(res.cappedBySource, false);
  assert.ok(res.videoBps > 1_180_000 && res.videoBps < 1_195_000);
});

test('calculateTargetBitrate zeroes audio when muteAudio is true and preserves high-bitrate width', () => {
  const res = calculateTargetBitrate({
    targetSizeMB: 25,
    durationSec: 30,
    audioBitrate: '160k',
    muteAudio: true,
  });
  assert.equal(res.audioBps, 0);
  assert.equal(res.effectiveAudioBitrate, null);
  assert.equal(res.suggestedWidth, 0);
  assert.equal(res.tooSmall, false);
});

test('calculateTargetBitrate steps down audio and flags tooSmall on extreme targets', () => {
  const res = calculateTargetBitrate({
    targetSizeMB: 1,
    durationSec: 120,
    audioBitrate: '160k',
    muteAudio: false,
  });
  assert.equal(res.effectiveAudioBitrate, '48k');
  assert.equal(res.audioBps, 48_000);
  assert.equal(res.videoBps, 100_000);
  assert.equal(res.tooSmall, true);
  assert.equal(res.suggestedWidth, 640);
});

test('calculateTargetBitrate caps videoBps at 95% of source video bitrate when target exceeds original size', () => {
  const res = calculateTargetBitrate({
    targetSizeMB: 10,
    durationSec: 60,
    audioBitrate: '128k',
    muteAudio: false,
    sourceFileSizeBytes: 4 * 1024 * 1024,
    sourceDurationSec: 60,
  });
  assert.equal(res.cappedBySource, true);
  assert.ok(res.videoBps <= 420_000 && res.videoBps >= 390_000);
  assert.equal(res.suggestedWidth, 640);
});

test('buildArgs emits constrained VBV bitrate flags instead of -crf when targetVideoBps is set', () => {
  const args = buildArgs({
    inputPath: '/in/input.mp4',
    outputName: 'out.mp4',
    watermarkName: null,
    settings: { crf: 24, width: 1280, presetSpeed: 'superfast', fps: 0, audioBitrate: '96k', muteAudio: false },
    extras: {},
    threads: 2,
    targetVideoBps: 1_000_000,
  });

  assert.equal(args.includes('-crf'), false);
  assert.equal(args[args.indexOf('-b:v') + 1], '1000k');
  assert.equal(args[args.indexOf('-maxrate') + 1], '1150k');
  assert.equal(args[args.indexOf('-bufsize') + 1], '2000k');
  assert.equal(args[args.indexOf('-b:a') + 1], '96k');
});

test('computeTextWatermarkDimensions ensures positive even dimensions with padding', () => {
  const dims = computeTextWatermarkDimensions(301, 96, 24);
  assert.equal(dims.width % 2, 0);
  assert.equal(dims.height % 2, 0);
  assert.ok(dims.width >= 348);
  assert.ok(dims.height >= 144);
});

test('renderTextWatermarkFile returns null for empty or whitespace-only text', async () => {
  assert.equal(await renderTextWatermarkFile({ text: '   ', color: '#ffffff', shadow: true }), null);
});

test('calculateTargetBitrate steps down audio against source bitrate for low-bitrate files smaller than target', () => {
  // 2 MB over 120s ~= 139.8 kbps total; with 10 MB target and 160k requested audio,
  // audio must step down to 48k so output does not inflate above source unnecessarily.
  const res = calculateTargetBitrate({
    targetSizeMB: 10,
    durationSec: 120,
    audioBitrate: '160k',
    muteAudio: false,
    sourceFileSizeBytes: 2 * 1024 * 1024,
    sourceDurationSec: 120,
  });
  assert.equal(res.cappedBySource, true);
  assert.equal(res.effectiveAudioBitrate, '48k');
  assert.equal(res.audioBps, 48_000);
  assert.equal(res.videoBps, 100_000);
});

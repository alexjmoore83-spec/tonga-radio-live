import { pipeline, env } from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3';

env.allowLocalModels = true;
env.useBrowserCache = true;

let transcriber = null;
let translator = null;
let activeAsrModel = null;
let activeTranslatorModel = null;
let isProcessing = false;
const queue = [];

function reportProgress(info) {
  if (info.status === 'progress' || info.status === 'initiate' || info.status === 'done') {
    self.postMessage({
      type: 'progress',
      file: info.file || info.name || 'model',
      progress: typeof info.progress === 'number' ? info.progress : 0,
      status: info.status,
    });
  }
}

async function detectDevice() {
  if (typeof navigator !== 'undefined' && 'gpu' in navigator) {
    try {
      const adapter = await navigator.gpu.requestAdapter();
      if (adapter) return 'webgpu';
    } catch {
      // Fallback to wasm
    }
  }
  return 'wasm';
}

async function ensureTranslator(modelId) {
  if (translator && activeTranslatorModel === modelId) return translator;
  const device = await detectDevice();
  self.postMessage({ type: 'status', state: 'loading', text: `Loading Tongan → English translator (${device})...` });
  const dtype = modelId.includes('opus-mt') ? 'fp32' : 'q8';
  translator = await pipeline('translation', modelId, {
    device,
    dtype,
    progress_callback: reportProgress,
  });
  activeTranslatorModel = modelId;
  return translator;
}

async function ensureAsr(modelId) {
  if (transcriber && activeAsrModel === modelId) return transcriber;
  const device = await detectDevice();
  self.postMessage({ type: 'status', state: 'loading', text: `Loading Tongan ASR model (${device})...` });
  const dtype = modelId.startsWith('./') || modelId.startsWith('/') ? 'fp32' : 'q8';
  transcriber = await pipeline('automatic-speech-recognition', modelId, {
    device,
    dtype,
    progress_callback: reportProgress,
  });
  activeAsrModel = modelId;
  return transcriber;
}

async function processQueue() {
  if (isProcessing || queue.length === 0) return;
  isProcessing = true;

  // Drop stale chunks if falling behind live radio
  while (queue.length > 2) {
    queue.shift();
  }

  const audio = queue.shift();
  try {
    if (!transcriber || !translator) return;

    self.postMessage({ type: 'status', state: 'live', text: 'Listening & transcribing Tongan speech...' });
    const asrOut = await transcriber(audio, {
      chunk_length_s: 10,
      return_timestamps: false,
    });

    const tonganText = (asrOut?.text || '').trim();
    if (!tonganText || tonganText.length < 2) {
      self.postMessage({ type: 'status', state: 'live', text: 'Live radio active (no speech detected in last chunk).' });
      return;
    }

    self.postMessage({ type: 'status', state: 'live', text: `Translating: "${tonganText.slice(0, 40)}..."` });
    const transOpts = activeTranslatorModel?.includes('nllb')
      ? { src_lang: 'smo_Latn', tgt_lang: 'eng_Latn' }
      : {};
    const transOut = await translator(tonganText, transOpts);

    const englishText = (transOut?.[0]?.translation_text || '').trim();
    if (englishText) {
      self.postMessage({
        type: 'caption',
        tongan: tonganText,
        english: englishText,
        timestamp: new Date().toLocaleTimeString(),
      });
      self.postMessage({ type: 'status', state: 'live', text: 'Live radio + Tongan ASR + English translation active.' });
    }
  } catch (err) {
    self.postMessage({ type: 'error', message: err.message || String(err) });
  } finally {
    isProcessing = false;
    if (queue.length > 0) processQueue();
  }
}

self.addEventListener('message', async (event) => {
  const { type } = event.data;

  if (type === 'init') {
    const { asrModel, translatorModel } = event.data;
    const device = await detectDevice();
    self.postMessage({ type: 'runtime', device });

    try {
      await ensureTranslator(translatorModel);
      try {
        await ensureAsr(asrModel);
        self.postMessage({
          type: 'ready',
          asrReady: true,
          translatorReady: true,
        });
      } catch (asrErr) {
        self.postMessage({
          type: 'ready',
          asrReady: false,
          translatorReady: true,
          asrError: asrErr.message || String(asrErr),
        });
      }
    } catch (err) {
      self.postMessage({ type: 'error', message: err.message || String(err) });
    }
  } else if (type === 'audio') {
    if (!transcriber) return;
    queue.push(event.data.audio);
    processQueue();
  } else if (type === 'translate_text') {
    try {
      await ensureTranslator(event.data.translatorModel);
      const transOpts = activeTranslatorModel?.includes('nllb')
        ? { src_lang: 'smo_Latn', tgt_lang: 'eng_Latn' }
        : {};
      const out = await translator(event.data.text, transOpts);
      self.postMessage({
        type: 'test_translation',
        english: out?.[0]?.translation_text || '',
      });
    } catch (err) {
      self.postMessage({ type: 'error', message: err.message || String(err) });
    }
  }
});

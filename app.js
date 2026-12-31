const stationSelect = document.getElementById('stationSelect');
const customUrlRow = document.getElementById('customUrlRow');
const customUrlInput = document.getElementById('customUrlInput');
const applyCustomUrlBtn = document.getElementById('applyCustomUrlBtn');

const providerSelect = document.getElementById('providerSelect');
const apiKeyField = document.getElementById('apiKeyField');
const apiKeyInput = document.getElementById('apiKeyInput');
const toggleKeyBtn = document.getElementById('toggleKeyBtn');
const providerExtra = document.getElementById('providerExtra');
const endpointField = document.getElementById('endpointField');
const endpointInput = document.getElementById('endpointInput');
const apiModelField = document.getElementById('apiModelField');
const apiModelInput = document.getElementById('apiModelInput');
const fetchModelsBtn = document.getElementById('fetchModelsBtn');
const fetchedModelsSelect = document.getElementById('fetchedModelsSelect');

const playBtn = document.getElementById('playBtn');
const playIcon = document.getElementById('playIcon');
const playLabel = document.getElementById('playLabel');
const volumeSlider = document.getElementById('volumeSlider');
const radioAudio = document.getElementById('radioAudio');
const visualizer = document.getElementById('visualizer');
const statusDot = document.getElementById('statusDot');
const statusText = document.getElementById('statusText');
const runtimePill = document.getElementById('runtimePill');
const progressWrap = document.getElementById('progressWrap');
const progressFile = document.getElementById('progressFile');
const progressPct = document.getElementById('progressPct');
const progressFill = document.getElementById('progressFill');
const captionsList = document.getElementById('captionsList');
const showTonganToggle = document.getElementById('showTonganToggle');
const saveTxtBtn = document.getElementById('saveTxtBtn');
const clearBtn = document.getElementById('clearBtn');
const themeToggleBtn = document.getElementById('themeToggleBtn');
const themeIcon = document.getElementById('themeIcon');
const themeLabel = document.getElementById('themeLabel');
const asrModelInput = document.getElementById('asrModelInput');
const translatorModelInput = document.getElementById('translatorModelInput');
const testTonganInput = document.getElementById('testTonganInput');
const testTranslateBtn = document.getElementById('testTranslateBtn');
const testTranslateOutput = document.getElementById('testTranslateOutput');

const DEFAULT_MODELS = {
  gemini: 'gemini-3.5-flash-lite',
  openrouter: 'google/gemini-2.5-flash',
  custom_openai: 'nvidia/llama-3.1-nemotron-70b-instruct',
};

const PROMPT =
  'Listen carefully to this Tongan radio audio clip (it may have background music, singing, or quiet speech). ' +
  'Transcribe any Tongan or English speech or sung words you hear and translate them into natural English. ' +
  'Return ONLY valid JSON with keys "tongan" and "english", e.g. {"tongan":"...","english":"..."}. ' +
  'Only return {"tongan":"","english":""} if there is pure silence or instrumental noise with zero words.';

let worker = null;
let audioCtx = null;
let analyser = null;
let sourceNode = null;
let workletNode = null;
let isPlaying = false;
let modelsInitialized = false;
let animFrameId = null;

const apiQueue = [];
let apiBusy = false;
let chunkCount = 0;
let workletGotAudio = false;
let fetchAbortController = null;
let fallbackTimerId = null;

function getWorker() {
  if (!worker) {
    worker = new Worker('./worker.js', { type: 'module' });
    worker.addEventListener('message', handleWorkerMessage);
  }
  return worker;
}

function setStatus(state, text) {
  statusDot.className = `status-dot ${state}`;
  statusText.textContent = text;
}

function getStreamUrl() {
  if (stationSelect.value === 'custom') {
    return customUrlInput.value.trim();
  }
  return stationSelect.value;
}

function updateProviderUI() {
  const p = providerSelect.value;
  localStorage.setItem('tonga_provider', p);

  if (p === 'local') {
    apiKeyField.classList.add('hidden');
    providerExtra.classList.add('hidden');
    runtimePill.textContent = 'Local ONNX Mode';
    if (!isPlaying) setStatus('', 'Idle — click Play to load local ONNX models.');
  } else {
    apiKeyField.classList.remove('hidden');
    providerExtra.classList.remove('hidden');
    endpointField.classList.toggle('hidden', p !== 'custom_openai');
    apiModelField.classList.remove('hidden');

    apiKeyInput.value = localStorage.getItem(`tonga_key_${p}`) || '';
    let savedModel = localStorage.getItem(`tonga_model_${p}`);
    if (p === 'gemini' && savedModel === 'gemini-2.5-flash') {
      savedModel = 'gemini-3.5-flash-lite';
      localStorage.setItem(`tonga_model_${p}`, savedModel);
    }
    apiModelInput.value = savedModel || DEFAULT_MODELS[p] || '';
    fetchedModelsSelect.classList.add('hidden');
    fetchedModelsSelect.innerHTML = '';

    const labels = {
      gemini: 'Gemini API',
      openrouter: 'OpenRouter API',
      custom_openai: 'Custom API',
    };
    runtimePill.textContent = labels[p] || 'API Mode';
    if (!isPlaying) {
      setStatus('', `Idle — enter your ${labels[p]} key and click Play.`);
    }
  }
}

function addCaption(english, tongan, timestamp) {
  const empty = captionsList.querySelector('.empty-state');
  if (empty) empty.remove();

  const item = document.createElement('div');
  item.className = 'caption-item';

  const meta = document.createElement('div');
  meta.className = 'caption-meta';
  meta.textContent = timestamp;

  const en = document.createElement('div');
  en.className = 'caption-en';
  en.textContent = english;

  const to = document.createElement('div');
  to.className = 'caption-to';
  to.textContent = tongan;

  item.append(meta, en, to);
  captionsList.prepend(item);
  captionsList.scrollTop = 0;
}

function float32ToWavBase64(samples, sampleRate = 16000) {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);

  const writeStr = (offset, str) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM
  view.setUint16(20, 1, true); // Linear PCM
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, samples.length * 2, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }

  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function parseTranslationJson(raw) {
  const cleaned = raw.trim().replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/```$/, '').trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    return { tongan: '', english: cleaned };
  }
}

async function translateChunkViaApi(samples) {
  const provider = providerSelect.value;
  const key = apiKeyInput.value.trim();
  const model = apiModelInput.value.trim() || DEFAULT_MODELS[provider];

  if (!key) {
    setStatus('error', 'Please paste an API key to translate live audio.');
    return;
  }

  const base64Wav = float32ToWavBase64(samples, 16000);
  setStatus('live', `Translating audio chunk via ${provider} (${model})...`);

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 15000);

  let rawText = '';
  try {
    if (provider === 'gemini') {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`;
      const generationConfig = {
        temperature: 0.2,
        maxOutputTokens: 256,
      };
      if (model.toLowerCase().includes('gemini')) {
        generationConfig.responseMimeType = 'application/json';
      }
      const res = await fetch(url, {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{
            parts: [
              { text: PROMPT },
              { inlineData: { mimeType: 'audio/wav', data: base64Wav } },
            ],
          }],
          generationConfig,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error?.message || `Gemini HTTP ${res.status}`);
      const parts = data?.candidates?.[0]?.content?.parts || [];
      rawText = parts
        .filter((p) => !p.thought && typeof p.text === 'string')
        .map((p) => p.text)
        .join('')
        .trim();
      if (!rawText) {
        const reason = data?.candidates?.[0]?.finishReason || data?.promptFeedback?.blockReason || 'empty';
        setStatus('live', `Gemini returned no text (${reason}). Waiting for next speech chunk...`);
        return;
      }
    } else {
      const url =
        provider === 'openrouter'
          ? 'https://openrouter.ai/api/v1/chat/completions'
          : endpointInput.value.trim();

      const headers = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${key}`,
      };
      if (provider === 'openrouter') {
        headers['HTTP-Referer'] = window.location.origin;
        headers['X-Title'] = 'Tonga Radio Live';
      }

      const res = await fetch(url, {
        method: 'POST',
        signal: controller.signal,
        headers,
        body: JSON.stringify({
          model,
          temperature: 0.2,
          max_tokens: 256,
          messages: [{
            role: 'user',
            content: [
              { type: 'text', text: PROMPT },
              { type: 'input_audio', input_audio: { data: base64Wav, format: 'wav' } },
            ],
          }],
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error?.message || `API HTTP ${res.status}`);
      rawText = data?.choices?.[0]?.message?.content || '';
    }
  } catch (err) {
    if (err.name === 'AbortError') {
      throw new Error(`Request timed out (>15s) for ${model}`);
    }
    throw err;
  } finally {
    clearTimeout(timeoutId);
  }

  const parsed = parseTranslationJson(rawText);
  const english = (parsed?.english || '').trim();
  const tongan = (parsed?.tongan || '').trim();

  if (english) {
    addCaption(english, tongan, new Date().toLocaleTimeString());
    setStatus('live', `Live radio + ${provider} translation active.`);
  } else {
    setStatus('live', 'Live radio active (music/silence in last chunk).');
  }
}

async function processApiQueue() {
  if (apiBusy || apiQueue.length === 0) return;
  apiBusy = true;
  while (apiQueue.length > 2) apiQueue.shift();
  const samples = apiQueue.shift();
  try {
    await translateChunkViaApi(samples);
  } catch (err) {
    setStatus('error', `API error: ${err.message}`);
  } finally {
    apiBusy = false;
    if (apiQueue.length > 0 && isPlaying) processApiQueue();
  }
}

function drawVisualizer() {
  const ctx = visualizer.getContext('2d');
  const w = visualizer.width;
  const h = visualizer.height;
  ctx.clearRect(0, 0, w, h);

  if (!analyser || !isPlaying) return;

  const data = new Uint8Array(analyser.frequencyBinCount);
  analyser.getByteFrequencyData(data);

  const bars = 48;
  const step = Math.floor(data.length / bars);
  const barWidth = w / bars - 3;

  for (let i = 0; i < bars; i++) {
    const val = data[i * step] / 255;
    const barH = Math.max(3, val * (h - 10));
    ctx.fillStyle = val > 0.55 ? '#e11d48' : '#14b8a6';
    ctx.fillRect(i * (barWidth + 3) + 1.5, h - barH - 4, barWidth, barH);
  }

  animFrameId = requestAnimationFrame(drawVisualizer);
}

async function resampleTo16kMono(audioBuffer) {
  const targetRate = 16000;
  const length = Math.ceil(audioBuffer.duration * targetRate);
  const offline = new OfflineAudioContext(1, length, targetRate);
  const src = offline.createBufferSource();
  src.buffer = audioBuffer;
  src.connect(offline.destination);
  src.start(0);
  const rendered = await offline.startRendering();
  return rendered.getChannelData(0);
}

function stopFetchStreamCapture() {
  if (fallbackTimerId) {
    clearTimeout(fallbackTimerId);
    fallbackTimerId = null;
  }
  if (fetchAbortController) {
    fetchAbortController.abort();
    fetchAbortController = null;
  }
}

async function startFetchStreamCapture(url) {
  stopFetchStreamCapture();
  fetchAbortController = new AbortController();
  const signal = fetchAbortController.signal;

  try {
    setStatus('live', 'Safari audio fallback active (streaming MP3 chunks)...');
    const res = await fetch(url, { signal });
    if (!res.ok || !res.body) throw new Error(`Stream HTTP ${res.status}`);

    const reader = res.body.getReader();
    let chunks = [];
    let totalBytes = 0;
    const TARGET_BYTES = 48 * 1024; // ~3-6s of MP3 audio

    while (isPlaying && !signal.aborted) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        chunks.push(value);
        totalBytes += value.byteLength;
      }

      if (totalBytes >= TARGET_BYTES) {
        const merged = new Uint8Array(totalBytes);
        let offset = 0;
        for (const c of chunks) {
          merged.set(c, offset);
          offset += c.byteLength;
        }
        chunks = [];
        totalBytes = 0;

        try {
          const decoded = await audioCtx.decodeAudioData(merged.buffer.slice(0));
          const pcm16k = await resampleTo16kMono(decoded);
          chunkCount++;
          if (providerSelect.value === 'local') {
            getWorker().postMessage({ type: 'audio', audio: pcm16k }, [pcm16k.buffer]);
          } else {
            apiQueue.push(pcm16k);
            processApiQueue();
          }
        } catch {
          // Ignore partial MP3 frame boundary errors and continue
        }
      }
    }
  } catch (err) {
    if (err.name !== 'AbortError' && isPlaying) {
      setStatus('error', `Stream capture error: ${err.message}`);
    }
  }
}

async function setupAudioGraph() {
  if (audioCtx) return;

  audioCtx = new AudioContext();
  sourceNode = audioCtx.createMediaElementSource(radioAudio);
  analyser = audioCtx.createAnalyser();
  analyser.fftSize = 256;

  await audioCtx.audioWorklet.addModule('./audio-processor.js');
  workletNode = new AudioWorkletNode(audioCtx, 'speech-chunk-processor');
  workletNode.port.onmessage = (e) => {
    if (e.data.type !== 'chunk' || !isPlaying) return;
    workletGotAudio = true;
    chunkCount++;
    if (providerSelect.value === 'local') {
      getWorker().postMessage({ type: 'audio', audio: e.data.audio }, [e.data.audio.buffer]);
    } else {
      if (!apiBusy) {
        setStatus('live', `Captured speech chunk #${chunkCount} (${(e.data.audio.length / 16000).toFixed(1)}s)...`);
      }
      apiQueue.push(e.data.audio);
      processApiQueue();
    }
  };

  sourceNode.connect(analyser);
  analyser.connect(audioCtx.destination);
  sourceNode.connect(workletNode);

  // Keep AudioWorklet active across all browsers (Safari/Chrome) without echoing audio
  const silentGain = audioCtx.createGain();
  silentGain.gain.value = 0;
  workletNode.connect(silentGain);
  silentGain.connect(audioCtx.destination);
}

function initLocalModelsIfNeeded() {
  if (providerSelect.value !== 'local' || modelsInitialized) return;
  modelsInitialized = true;
  progressWrap.classList.remove('hidden');
  getWorker().postMessage({
    type: 'init',
    asrModel: asrModelInput.value.trim(),
    translatorModel: translatorModelInput.value.trim(),
  });
}

async function togglePlay() {
  if (isPlaying) {
    radioAudio.pause();
    isPlaying = false;
    stopFetchStreamCapture();
    playIcon.textContent = '▶';
    playLabel.textContent = 'Play Radio & Start Live Translation';
    setStatus('', 'Paused.');
    if (animFrameId) cancelAnimationFrame(animFrameId);
    return;
  }

  const url = getStreamUrl();
  if (!url) {
    setStatus('error', 'Please enter a valid HTTPS stream URL.');
    return;
  }

  try {
    setStatus('loading', 'Connecting to Tonga radio stream...');
    if (radioAudio.src !== url) {
      radioAudio.src = url;
    }
    radioAudio.volume = parseFloat(volumeSlider.value);

    await setupAudioGraph();
    if (audioCtx.state === 'suspended') {
      await audioCtx.resume();
    }

    await radioAudio.play();
    isPlaying = true;
    workletGotAudio = false;
    playIcon.textContent = '⏸';
    playLabel.textContent = 'Pause Radio';
    drawVisualizer();
    initLocalModelsIfNeeded();
    setStatus('live', 'Playing live Tongan radio...');

    // Safari outputs zeros from createMediaElementSource on redirected Icecast streams;
    // if AudioWorklet hasn't received any speech after 7s, fall back to direct fetch stream capture.
    fallbackTimerId = setTimeout(() => {
      if (isPlaying && !workletGotAudio) {
        startFetchStreamCapture(getStreamUrl());
      }
    }, 7000);
  } catch (err) {
    setStatus('error', `Playback failed: ${err.message}`);
  }
}

function handleWorkerMessage(e) {
  const msg = e.data;
  if (msg.type === 'runtime') {
    runtimePill.textContent = msg.device === 'webgpu' ? 'WebGPU Active' : 'WASM Fallback';
  } else if (msg.type === 'status') {
    setStatus(msg.state, msg.text);
  } else if (msg.type === 'progress') {
    progressWrap.classList.remove('hidden');
    progressFile.textContent = msg.file;
    const pct = Math.round(msg.progress);
    progressPct.textContent = `${pct}%`;
    progressFill.style.width = `${pct}%`;
  } else if (msg.type === 'ready') {
    progressWrap.classList.add('hidden');
    if (msg.asrReady && msg.translatorReady) {
      setStatus('live', 'Live radio + Tongan ASR + English translation active.');
    } else if (msg.translatorReady && !msg.asrReady) {
      setStatus('loading', 'NLLB/Marian ready, but local Tongan ASR ONNX model was not found.');
    }
  } else if (msg.type === 'caption') {
    addCaption(msg.english, msg.tongan, msg.timestamp);
  } else if (msg.type === 'test_translation') {
    progressWrap.classList.add('hidden');
    if (!isPlaying) setStatus('', 'Translator ready.');
    testTranslateOutput.textContent = msg.english;
  } else if (msg.type === 'error') {
    setStatus('error', `AI Worker error: ${msg.message}`);
  }
}

stationSelect.addEventListener('change', () => {
  if (stationSelect.value === 'custom') {
    customUrlRow.classList.remove('hidden');
  } else {
    customUrlRow.classList.add('hidden');
    if (isPlaying) {
      radioAudio.src = stationSelect.value;
      radioAudio.play().catch((err) => setStatus('error', err.message));
    }
  }
});

applyCustomUrlBtn.addEventListener('click', () => {
  const url = customUrlInput.value.trim();
  if (url && isPlaying) {
    radioAudio.src = url;
    radioAudio.play().catch((err) => setStatus('error', err.message));
  }
});

providerSelect.addEventListener('change', updateProviderUI);

apiKeyInput.addEventListener('input', () => {
  localStorage.setItem(`tonga_key_${providerSelect.value}`, apiKeyInput.value.trim());
});

apiModelInput.addEventListener('input', () => {
  localStorage.setItem(`tonga_model_${providerSelect.value}`, apiModelInput.value.trim());
});

async function fetchAvailableModels() {
  const provider = providerSelect.value;
  const key = apiKeyInput.value.trim();

  if (provider === 'gemini' && !key) {
    setStatus('error', 'Enter your Gemini API key first to fetch available Gemini models.');
    return;
  }

  fetchModelsBtn.disabled = true;
  fetchModelsBtn.textContent = 'Loading...';

  try {
    let models = [];
    if (provider === 'gemini') {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(key)}`
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error?.message || `Gemini HTTP ${res.status}`);
      models = (data.models || [])
        .filter((m) => (m.supportedGenerationMethods || []).includes('generateContent'))
        .map((m) => ({
          id: m.name.replace(/^models\//, ''),
          label: `${m.name.replace(/^models\//, '')}${m.displayName ? ` — ${m.displayName}` : ''}`,
        }));
    } else if (provider === 'openrouter') {
      const headers = key ? { Authorization: `Bearer ${key}` } : {};
      const res = await fetch('https://openrouter.ai/api/v1/models', { headers });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error?.message || `OpenRouter HTTP ${res.status}`);
      const all = data.data || [];
      models = all.map((m) => {
        const isAudio = (m.architecture?.input_modalities || []).includes('audio');
        const isFree =
          m.id.endsWith(':free') ||
          (m.pricing && Number(m.pricing.prompt) === 0 && Number(m.pricing.completion) === 0);
        const tag = `${isFree ? '[free]' : ''}${isAudio ? '[audio]' : ''}`;
        return {
          id: m.id,
          label: tag ? `${tag} ${m.id}` : m.id,
        };
      });
    } else if (provider === 'custom_openai') {
      const chatUrl = endpointInput.value.trim();
      const modelsUrl = chatUrl.replace(/\/chat\/completions\/?$/, '/models');
      const headers = key ? { Authorization: `Bearer ${key}` } : {};
      const res = await fetch(modelsUrl, { headers });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error?.message || `HTTP ${res.status}`);
      models = (data.data || []).map((m) => ({ id: m.id, label: m.id }));
    }

    fetchedModelsSelect.innerHTML = '';
    if (models.length === 0) {
      setStatus('error', 'No compatible models returned.');
      fetchedModelsSelect.classList.add('hidden');
      return;
    }

    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = `Select from ${models.length} available models...`;
    fetchedModelsSelect.appendChild(placeholder);

    for (const m of models) {
      const opt = document.createElement('option');
      opt.value = m.id;
      opt.textContent = m.label;
      if (m.id === apiModelInput.value.trim()) opt.selected = true;
      fetchedModelsSelect.appendChild(opt);
    }

    fetchedModelsSelect.classList.remove('hidden');
    if (!isPlaying) {
      setStatus('', `Loaded ${models.length} models for ${provider}.`);
    }
  } catch (err) {
    setStatus('error', `Could not fetch models: ${err.message}`);
  } finally {
    fetchModelsBtn.disabled = false;
    fetchModelsBtn.textContent = 'Fetch Models';
  }
}

fetchModelsBtn.addEventListener('click', fetchAvailableModels);

fetchedModelsSelect.addEventListener('change', () => {
  if (!fetchedModelsSelect.value) return;
  apiModelInput.value = fetchedModelsSelect.value;
  localStorage.setItem(`tonga_model_${providerSelect.value}`, apiModelInput.value);
});

toggleKeyBtn.addEventListener('click', () => {
  const isPwd = apiKeyInput.type === 'password';
  apiKeyInput.type = isPwd ? 'text' : 'password';
  toggleKeyBtn.textContent = isPwd ? 'Hide' : 'Show';
});

playBtn.addEventListener('click', togglePlay);

volumeSlider.addEventListener('input', () => {
  radioAudio.volume = parseFloat(volumeSlider.value);
});

showTonganToggle.addEventListener('change', () => {
  captionsList.classList.toggle('hide-tongan', !showTonganToggle.checked);
});

saveTxtBtn.addEventListener('click', () => {
  const items = [...captionsList.querySelectorAll('.caption-item')];
  if (items.length === 0) {
    setStatus('', 'No translations to save yet.');
    return;
  }

  const stationName = stationSelect.options[stationSelect.selectedIndex]?.textContent || 'Tonga Radio';
  const lines = [
    `Tonga Radio Live — Translation Transcript`,
    `Station: ${stationName}`,
    `Exported: ${new Date().toLocaleString()}`,
    `----------------------------------------`,
    '',
  ];

  // Reverse so saved file reads in chronological order (oldest -> newest)
  for (const item of items.reverse()) {
    const time = item.querySelector('.caption-meta')?.textContent?.trim() || '';
    const en = item.querySelector('.caption-en')?.textContent?.trim() || '';
    const to = item.querySelector('.caption-to')?.textContent?.trim() || '';
    lines.push(`[${time}]`);
    if (en) lines.push(`English: ${en}`);
    if (to) lines.push(`Tongan:  ${to}`);
    lines.push('');
  }

  const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  a.href = url;
  a.download = `tonga-radio-translation-${stamp}.txt`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  setStatus(isPlaying ? 'live' : '', `Saved ${items.length} translation(s) to .txt.`);
});

clearBtn.addEventListener('click', () => {
  captionsList.innerHTML =
    '<div class="empty-state">Translated English captions will appear here as Tongan speech is detected.</div>';
});

testTranslateBtn.addEventListener('click', () => {
  const text = testTonganInput.value.trim();
  if (!text) return;
  testTranslateOutput.textContent = 'Translating...';
  getWorker().postMessage({
    type: 'translate_text',
    text,
    translatorModel: translatorModelInput.value.trim(),
  });
});

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem('tonga_theme', theme);
  if (theme === 'light') {
    themeIcon.textContent = '🌙';
    themeLabel.textContent = 'Dark';
  } else {
    themeIcon.textContent = '☀️';
    themeLabel.textContent = 'Light';
  }
}

themeToggleBtn.addEventListener('click', () => {
  const current = document.documentElement.getAttribute('data-theme') || 'dark';
  applyTheme(current === 'dark' ? 'light' : 'dark');
});

// Restore saved theme & provider settings (optional ?theme=light|dark override)
const urlTheme = new URLSearchParams(window.location.search).get('theme');
applyTheme(urlTheme === 'light' || urlTheme === 'dark' ? urlTheme : localStorage.getItem('tonga_theme') || 'dark');
const savedProvider = localStorage.getItem('tonga_provider');
if (savedProvider && [...providerSelect.options].some((o) => o.value === savedProvider)) {
  providerSelect.value = savedProvider;
}
updateProviderUI();

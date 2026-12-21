import type { KaldiRecognizer, Model } from 'vosk-browser';

/**
 * Small English Vosk model (~41 MB). Downloaded on first use, then kept by vosk-browser in
 * IndexedDB under this URL, so recognition runs offline afterwards. Keep the URL fixed: a new
 * URL downloads the model again. VITE_VOSK_MODEL_URL points it at a local copy instead.
 */
const DEFAULT_MODEL_URL = 'https://ccoreilly.github.io/vosk-browser/models/vosk-model-small-en-us-0.15.tar.gz';

function modelUrl(): string {
  const env = (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env;
  return env?.VITE_VOSK_MODEL_URL || DEFAULT_MODEL_URL;
}

export interface VoskListenerHandlers {
  onResult: (text: string) => void;
  onPartial?: (text: string) => void;
}

/** Microphone → offline Vosk recogniser. The vocabulary can change while listening. */
export class VoskListener {
  private model: Model | null = null;
  private recognizer: KaldiRecognizer | null = null;
  private stream: MediaStream | null = null;
  private context: AudioContext | null = null;
  private processor: ScriptProcessorNode | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private grammarKey = '';
  private stopped = false;
  /** While true, audio is not fed in: the app's own speech must not be heard as a command. */
  muted = false;

  constructor(private readonly handlers: VoskListenerHandlers) {}

  async start(grammar: readonly string[]): Promise<void> {
    const { createModel } = await import('vosk-browser');
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
      video: false,
    });
    if (this.stopped) return this.release();
    // Log level -1: errors only (0 prints every file it unpacks).
    this.model = await createModel(modelUrl(), -1);
    if (this.stopped) return this.release();

    this.context = new AudioContext();
    this.setGrammar(grammar);
    this.source = this.context.createMediaStreamSource(this.stream);
    // ScriptProcessor is deprecated but is what vosk-browser's acceptWaveform(AudioBuffer) is built for.
    this.processor = this.context.createScriptProcessor(4096, 1, 1);
    this.processor.onaudioprocess = (event) => {
      if (this.muted || !this.recognizer) return;
      try {
        this.recognizer.acceptWaveform(event.inputBuffer);
      } catch {
        // A recogniser replaced mid-buffer; the next buffer goes to the new one.
      }
    };
    this.source.connect(this.processor);
    // The node only runs while connected; it writes no output, so nothing is heard.
    this.processor.connect(this.context.destination);
    if (this.context.state === 'suspended') await this.context.resume().catch(() => undefined);
  }

  /** Replace the recogniser's vocabulary. A no-op when it has not changed. */
  setGrammar(grammar: readonly string[]): void {
    const key = grammar.join('|');
    if (!this.model || !this.context || key === this.grammarKey) return;
    this.grammarKey = key;
    const previous = this.recognizer;
    const recognizer = new this.model.KaldiRecognizer(this.context.sampleRate, JSON.stringify(grammar));
    recognizer.on('result', (message) => {
      if (message.event !== 'result') return;
      const text = message.result.text?.trim();
      if (text) this.handlers.onResult(text);
    });
    recognizer.on('partialresult', (message) => {
      if (message.event !== 'partialresult') return;
      const text = message.result.partial?.trim();
      if (text) this.handlers.onPartial?.(text);
    });
    this.recognizer = recognizer;
    previous?.remove();
  }

  stop(): void {
    this.stopped = true;
    this.release();
  }

  private release(): void {
    this.processor?.disconnect();
    this.source?.disconnect();
    if (this.processor) this.processor.onaudioprocess = null;
    this.recognizer?.remove();
    this.recognizer = null;
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = null;
    void this.context?.close().catch(() => undefined);
    this.context = null;
    this.model?.terminate();
    this.model = null;
  }
}

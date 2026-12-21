import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useVoiceInstructions } from '../hooks/useVoiceInstructions';
import { grammarFor, matchLabel, parseUtterance, WAKE_ARM_MS } from './voiceCommands';
import { VoskListener } from './voskListener';

export type VoiceNavStatus = 'off' | 'loading' | 'ready' | 'error';

const VoiceNavContext = createContext<VoiceNavStatus>('off');

/** Whether voice navigation is ready, for the on-screen hints. */
export function useVoiceNavStatus(): VoiceNavStatus {
  return useContext(VoiceNavContext);
}

/** Off in tests, with VITE_VOICE_NAV=0, or after `localStorage.setItem('bpsy.voiceNav', '0')`. */
function voiceNavAllowed(): boolean {
  const env = (import.meta as ImportMeta & { env?: Record<string, string | boolean | undefined> }).env;
  if (env?.MODE === 'test' || env?.VITE_VOICE_NAV === '0') return false;
  try {
    if (globalThis.localStorage?.getItem('bpsy.voiceNav') === '0') return false;
  } catch {
    // Storage blocked: keep the default.
  }
  return typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia);
}

function buttonLabel(button: HTMLButtonElement): string {
  return (button.getAttribute('aria-label') || button.textContent || '').replace(/\s+/g, ' ').trim();
}

/** Buttons a person can see and press now, in screen order. */
function visibleButtons(): HTMLButtonElement[] {
  return Array.from(document.querySelectorAll<HTMLButtonElement>('button')).filter((button) => {
    if (button.disabled || button.closest('[aria-hidden="true"]')) return false;
    if (button.getClientRects().length === 0) return false;
    const label = buttonLabel(button);
    return label.length > 0 && label.length <= 40;
  });
}

/** How long "Heard: …" stays on screen. */
const HEARD_SHOW_MS = 2500;
/** After the app stops speaking, keep the microphone deaf this long for the room's echo. */
const SPEECH_TAIL_MS = 400;

/**
 * Hands-free navigation: "Mirror, <button name>" clicks that button on whatever screen is up.
 * "Mirror" alone waits for the command; "Mirror, help" reads the buttons out.
 */
export function VoiceNavigation({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<VoiceNavStatus>('off');
  const [armed, setArmed] = useState(false);
  const [heard, setHeard] = useState<string | null>(null);
  const armedUntilRef = useRef(0);
  const { speak } = useVoiceInstructions(true);
  const speakRef = useRef(speak);
  speakRef.current = speak;

  useEffect(() => {
    if (!voiceNavAllowed()) return;
    let cancelled = false;
    let heardTimer = 0;
    let armTimer = 0;

    const show = (text: string) => {
      setHeard(text);
      window.clearTimeout(heardTimer);
      heardTimer = window.setTimeout(() => setHeard(null), HEARD_SHOW_MS);
    };
    const arm = (on: boolean) => {
      armedUntilRef.current = on ? performance.now() + WAKE_ARM_MS : 0;
      setArmed(on);
      window.clearTimeout(armTimer);
      if (on) armTimer = window.setTimeout(() => setArmed(false), WAKE_ARM_MS);
    };

    const onResult = (text: string) => {
      const intent = parseUtterance(text, performance.now() < armedUntilRef.current);
      if (!intent) return;
      if (intent.kind === 'wake') {
        arm(true);
        return;
      }
      arm(false);
      const buttons = visibleButtons();
      const labels = buttons.map(buttonLabel);
      if (intent.kind === 'help') {
        show('Help');
        speakRef.current(
          labels.length > 0
            ? `Say Mirror, then one of: ${labels.join(', ')}.`
            : 'There are no buttons on this screen.',
          { priority: 'high' },
        );
        return;
      }
      let index = matchLabel(intent.words, labels);
      // Most screens go home through their Back button.
      if (index === null && intent.words.includes('home')) index = matchLabel(['back'], labels);
      if (index === null) {
        show(`Not found: “${intent.words.join(' ')}”`);
        speakRef.current('Sorry, I did not find that button. Say Mirror, help, to hear the options.', {
          priority: 'high',
        });
        return;
      }
      show(`Heard: ${labels[index]}`);
      buttons[index]!.click();
    };

    const listener = new VoskListener({ onResult });
    setStatus('loading');
    listener
      .start(grammarFor(visibleButtons().map(buttonLabel)))
      .then(() => {
        if (!cancelled) setStatus('ready');
      })
      .catch((error: unknown) => {
        console.warn('[voice] Voice navigation is unavailable.', error);
        if (!cancelled) setStatus('error');
      });

    // Keep the vocabulary in step with the screen, and stay deaf while the app speaks.
    let speechEndedAt = 0;
    const tick = window.setInterval(() => {
      const speaking = Boolean(window.speechSynthesis?.speaking);
      if (speaking) speechEndedAt = performance.now();
      listener.muted = speaking || performance.now() - speechEndedAt < SPEECH_TAIL_MS;
      listener.setGrammar(grammarFor(visibleButtons().map(buttonLabel)));
    }, 250);

    return () => {
      cancelled = true;
      window.clearInterval(tick);
      window.clearTimeout(heardTimer);
      window.clearTimeout(armTimer);
      listener.stop();
    };
  }, []);

  const pill = armed ? 'Listening… say a button name' : heard ?? (status === 'loading' ? 'Loading voice control…' : null);

  return (
    <VoiceNavContext.Provider value={status}>
      {children}
      {pill ? (
        <p
          role="status"
          data-testid="voice-nav-status"
          className="pointer-events-none absolute left-1/2 top-10 z-50 -translate-x-1/2 whitespace-nowrap rounded-full bg-black/75 px-3 py-1 text-xs text-white"
        >
          {pill}
        </p>
      ) : null}
    </VoiceNavContext.Provider>
  );
}

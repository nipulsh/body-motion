import type { ExerciseFormResult, FormFaultCode, RepPhase } from '@vision';
import type { CountdownStep } from './sessionState';

export type CoachingPriority = 'normal' | 'high';

export interface CoachingThrottleState {
  lastKey: string | null;
  lastSpokenAt: number;
}

export interface CoachingDecision {
  speak: boolean;
  voiceText: string;
  key: string;
  priority: CoachingPriority;
}

/** The same phase cue is not repeated sooner than this. */
const DEFAULT_MIN_INTERVAL_MS = 6000;

export function createCoachingThrottleState(): CoachingThrottleState {
  return { lastKey: null, lastSpokenAt: 0 };
}

export function shouldSpeakCoaching(
  state: CoachingThrottleState,
  key: string,
  now: number,
  minIntervalMs = DEFAULT_MIN_INTERVAL_MS,
  priority: CoachingPriority = 'normal',
): boolean {
  if (priority === 'high') return true;
  if (state.lastKey !== key) return true;
  return now - state.lastSpokenAt >= minIntervalMs;
}

export function recordCoachingSpeech(
  _state: CoachingThrottleState,
  key: string,
  now: number,
): CoachingThrottleState {
  return { lastKey: key, lastSpokenAt: now };
}

/** What to say for each half of a rep, in the words of the exercise being done. */
export interface MovementCues {
  toward: string;
  back: string;
}

const GENERIC_CUES: MovementCues = {
  toward: 'Move slowly to the target position',
  back: 'Now come back slowly to the start',
};

/** Exercise-specific wording for the movement, from the exercise's name and form check. */
export function movementCuesFor(exercise: { name?: string; formCheck?: string } | null | undefined): MovementCues {
  const name = exercise?.name?.toLowerCase() ?? '';
  if (/\bcurls?\b|\belbow flexion\b|\bbiceps?\b/.test(name)) {
    return { toward: 'Bend your elbows and bring your hands up', back: 'Now straighten your arms slowly' };
  }
  if (/\belbow extension\b|\btriceps?\b/.test(name)) {
    return { toward: 'Straighten your elbows fully', back: 'Now bend your elbows slowly' };
  }
  if (/\bfront raises?\b|\bshoulder flexion\b/.test(name)) {
    return { toward: 'Raise your arms in front of you', back: 'Now lower your arms slowly' };
  }
  if (/\blateral raises?\b|\bshoulder abduction\b/.test(name)) {
    return { toward: 'Raise your arms out to the side', back: 'Now lower your arms slowly' };
  }
  switch (exercise?.formCheck) {
    case 'squat':
      return { toward: 'Bend your knees and sit back', back: 'Now stand back up' };
    case 'lunge':
      return { toward: 'Step forward and lower your back knee', back: 'Now push back up to standing' };
    case 'deadlift':
      return { toward: 'Hinge at your hips, keep your back flat', back: 'Now stand up tall' };
    case 'shoulder':
      return { toward: 'Raise your arms', back: 'Now lower your arms slowly' };
    default:
      return GENERIC_CUES;
  }
}

export function mapPhaseToVoice(phase: RepPhase | null, cues: MovementCues = GENERIC_CUES): string | null {
  switch (phase) {
    case 'MOVING_TO_TARGET':
      return cues.toward;
    case 'HOLDING':
      return 'Hold it there';
    case 'RETURNING':
      return cues.back;
    case 'REP_COMPLETED':
      return 'Good rep';
    // READY needs no words, and TARGET_REACHED is gone a moment later.
    default:
      return null;
  }
}

export function mapFeedbackToVoice(feedback: string | undefined): string | null {
  if (!feedback) return null;
  const normalized = feedback.toLowerCase();
  if (normalized === 'good') return 'Good rep';
  if (normalized === 'hold' || normalized === 'hold at target position') return 'Hold it there';
  if (normalized === 'move toward target position') return GENERIC_CUES.toward;
  if (normalized === 'return to starting position') return GENERIC_CUES.back;
  if (normalized === 'exercise complete') return 'Exercise complete';
  if (normalized.includes('visible to the camera')) return 'Step back until your whole body is on the screen';
  if (normalized.includes('move toward target')) return GENERIC_CUES.toward;
  if (normalized.includes('move your')) return GENERIC_CUES.toward;
  return null;
}

export function coachingForRepPhase(
  phase: RepPhase,
  previousPhase: RepPhase | null,
  now: number,
  state: CoachingThrottleState,
  repCount = 0,
  cues: MovementCues = GENERIC_CUES,
): { decision: CoachingDecision | null; state: CoachingThrottleState } {
  if (phase === 'READY') {
    return { decision: null, state };
  }

  if (phase === 'REP_COMPLETED') {
    if (previousPhase === 'REP_COMPLETED') {
      return { decision: null, state };
    }
    const voiceText = repCount > 0 ? String(repCount) : 'Good rep';
    return {
      decision: {
        speak: true,
        voiceText,
        key: `rep_completed:${voiceText}`,
        priority: 'high',
      },
      state: recordCoachingSpeech(state, `rep_completed:${voiceText}`, now),
    };
  }

  // Movement cues teach the first rep. After that only the counts are spoken, so the patient is
  // not talked through every rep.
  if (repCount > 0) return { decision: null, state };

  const voiceText = mapPhaseToVoice(phase, cues);
  if (!voiceText) return { decision: null, state };

  const key = `phase:${phase}`;
  if (!shouldSpeakCoaching(state, key, now)) {
    return { decision: null, state };
  }

  return {
    decision: { speak: true, voiceText, key, priority: 'normal' },
    state: recordCoachingSpeech(state, key, now),
  };
}

export function coachingForRestStarted(restSeconds: number): CoachingDecision {
  return {
    speak: true,
    voiceText: `Set complete. Rest for ${restSeconds} seconds.`,
    key: 'rest_started',
    priority: 'high',
  };
}

export function coachingForRestEnding(): CoachingDecision {
  return {
    speak: true,
    voiceText: 'Get ready for the next set.',
    key: 'rest_ending',
    priority: 'high',
  };
}

export function coachingForExerciseTransition(exerciseName: string): CoachingDecision {
  return {
    speak: true,
    voiceText: `${exerciseName} complete.`,
    key: `exercise_complete:${exerciseName}`,
    priority: 'high',
  };
}

export function coachingForCountdownStep(step: CountdownStep): CoachingDecision | null {
  switch (step) {
    case 'ready':
      return { speak: true, voiceText: 'Get ready', key: 'countdown_ready', priority: 'high' };
    case 1:
    case 2:
    case 3:
      return {
        speak: true,
        voiceText: String(step),
        key: `countdown_${step}`,
        priority: 'high',
      };
    case 'start':
      return null;
    default: {
      const _exhaustive: never = step;
      return _exhaustive;
    }
  }
}

/** Minimum gap before the same form correction is spoken again: time to act on it first. */
const FORM_CORRECTION_REPEAT_MS = 8000;
/** Minimum gap between any two form corrections, so alternating faults do not talk over each other. */
const FORM_CORRECTION_GAP_MS = 5000;

export interface FormCoachingState {
  lastSpokenAt: number;
  spokenAtByCode: Partial<Record<FormFaultCode, number>>;
}

export function createFormCoachingState(): FormCoachingState {
  return { lastSpokenAt: 0, spokenAtByCode: {} };
}

export function formFaultCorrection(code: FormFaultCode): string {
  switch (code) {
    case 'left_knee_inward':
      return 'Push your left knee out, keep it over your toes';
    case 'right_knee_inward':
      return 'Push your right knee out, keep it over your toes';
    case 'left_knee_outward':
      return 'Bring your left knee in, keep it over your toes';
    case 'right_knee_outward':
      return 'Bring your right knee in, keep it over your toes';
    case 'knee_past_toes':
      return 'Sit back, keep your knees over your toes';
    case 'chest_dropping':
      return 'Keep your chest up and your back straight';
    case 'possible_upper_back_rounding':
      return 'Your upper back may be rounding, keep it flat';
    case 'possible_lower_back_rounding':
      return 'Your lower back may be rounding, keep it flat';
    case 'possible_combined_rounding':
      return 'Your back may be rounding, keep it flat';
    case 'trunk_leaning_sideways':
      return 'Stay upright, do not lean to the side';
    case 'hips_uneven':
      return 'Keep your hips level';
    case 'shoulders_uneven':
      return 'Keep your shoulders level';
    default: {
      const _exhaustive: never = code;
      return _exhaustive;
    }
  }
}

/** The highest-priority fault that has lasted past the sustain time, if any. */
export function activeFormFault(form: ExerciseFormResult | null | undefined): FormFaultCode | null {
  if (!form) return null;
  const faults: readonly { code: FormFaultCode; sustained: boolean }[] = form.faults;
  return faults.find((fault) => fault.sustained)?.code ?? null;
}

export function coachingForFormFault(
  code: FormFaultCode | null,
  now: number,
  state: FormCoachingState,
): { decision: CoachingDecision | null; state: FormCoachingState } {
  if (!code) return { decision: null, state };
  if (state.lastSpokenAt > 0 && now - state.lastSpokenAt < FORM_CORRECTION_GAP_MS) {
    return { decision: null, state };
  }
  const lastForCode = state.spokenAtByCode[code];
  if (lastForCode !== undefined && now - lastForCode < FORM_CORRECTION_REPEAT_MS) {
    return { decision: null, state };
  }
  return {
    // Normal priority queues behind a rep count instead of cutting it off.
    decision: { speak: true, voiceText: formFaultCorrection(code), key: `form:${code}`, priority: 'normal' },
    state: { lastSpokenAt: now, spokenAtByCode: { ...state.spokenAtByCode, [code]: now } },
  };
}

export function coachingForPositioning(message: string): CoachingDecision | null {
  const normalized = message.toUpperCase();
  if (normalized.includes('FULL BODY')) {
    return {
      speak: true,
      voiceText: 'Step back so the mirror can see you from head to feet',
      key: 'position_full_body',
      priority: 'normal',
    };
  }
  if (normalized.includes('MOVE INTO POSITION')) {
    return {
      speak: true,
      voiceText: 'Stand in the middle of the mirror, facing it',
      key: 'position_adjust',
      priority: 'normal',
    };
  }
  return null;
}

/** Squat or lunge model: the outcome of a judged rep (its count, or the correction when not counted). */
export function coachingForRangeRep(voiceText: string, attempt: number): CoachingDecision {
  return { speak: true, voiceText, key: `range_rep:${attempt}`, priority: 'high' };
}

/** Squat or lunge model: the patient faces the wrong way for this set. Queues behind a rep count. */
export function coachingForViewPrompt(voiceText: string): CoachingDecision {
  return { speak: true, voiceText, key: `view_prompt:${voiceText}`, priority: 'normal' };
}

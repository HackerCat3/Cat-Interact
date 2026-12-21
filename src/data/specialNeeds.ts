import type { CatSpecialNeed } from '../types/cat';

export interface SpecialNeedMeta {
  id: CatSpecialNeed;
  label: string;
  short: string;
  emoji: string;
  tone: 'care' | 'warm' | 'info';
}

export const SPECIAL_NEED_META: Record<CatSpecialNeed, SpecialNeedMeta> = {
  wobbly_ch: {
    id: 'wobbly_ch',
    label: 'Cerebellar Hypoplasia (Wobbly CH)',
    short: 'Wobbly CH',
    emoji: '🌀',
    tone: 'care',
  },
  happy_drooler: {
    id: 'happy_drooler',
    label: 'Happy Purr-Drooler',
    short: 'Happy Drooler',
    emoji: '💧',
    tone: 'warm',
  },
  anxiety_meds: {
    id: 'anxiety_meds',
    label: 'Anxiety Care & Personal Space',
    short: 'Anxiety Care',
    emoji: '🫶',
    tone: 'care',
  },
  social_eater: {
    id: 'social_eater',
    label: 'Social Eater (Loves Mealtime Company)',
    short: 'Social Eater',
    emoji: '🍽️',
    tone: 'warm',
  },
  catio_window_lover: {
    id: 'catio_window_lover',
    label: 'Window & Catio Watcher',
    short: 'Window Lover',
    emoji: '☀️',
    tone: 'info',
  },
  senior_gentle: {
    id: 'senior_gentle',
    label: 'Gentle Senior Comfort',
    short: 'Senior',
    emoji: '🤍',
    tone: 'warm',
  },
  kitten_antics: {
    id: 'kitten_antics',
    label: 'Growing Kitten Energy',
    short: 'Kitten',
    emoji: '🐾',
    tone: 'info',
  },
  hoarding_survivor: {
    id: 'hoarding_survivor',
    label: 'Hoarding Rescue Survivor',
    short: 'Rescue Survivor',
    emoji: '🌱',
    tone: 'warm',
  },
  gi_sensitive: {
    id: 'gi_sensitive',
    label: 'Stress-Sensitive Digestion',
    short: 'Gentle Tummy',
    emoji: '🩺',
    tone: 'care',
  },
  deaf: {
    id: 'deaf',
    label: 'Deaf / Hard of Hearing',
    short: 'Visual Cues',
    emoji: '👀',
    tone: 'care',
  },
  visually_impaired: {
    id: 'visually_impaired',
    label: 'Visually Impaired',
    short: 'Voice Cues',
    emoji: '🔊',
    tone: 'care',
  },
  solo_only: {
    id: 'solo_only',
    label: 'Prefers Solo Cat Home',
    short: 'Solo Cat',
    emoji: '👑',
    tone: 'info',
  },
  needs_cat_friend: {
    id: 'needs_cat_friend',
    label: 'Loves Other Cats',
    short: 'Cat-Friendly',
    emoji: '💞',
    tone: 'warm',
  },
  foster_home: {
    id: 'foster_home',
    label: 'In MEOW Foster Home',
    short: 'Foster Home',
    emoji: '🏡',
    tone: 'info',
  },
  kinked_tail: {
    id: 'kinked_tail',
    label: 'Cute Kinked Tail',
    short: 'Kinked Tail',
    emoji: '✨',
    tone: 'warm',
  },
};

export const ALL_SPECIAL_NEEDS: SpecialNeedMeta[] = Object.values(SPECIAL_NEED_META);

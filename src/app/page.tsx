const MOOD_CONFIG: Record<
  MoodKey,
  {
    label: string;
    v?: number;
    e?: number;
    bpm?: number;
    instRule?: (inst: number) => boolean;
    vibe?: string;
  }
> = {
  relax: {
    label: "リラックス",
    v: 0.65,
    e: 0.25,
    bpm: 75,
    instRule: (i) => i > 0.5,
    vibe: "Chill",
  },
  refresh: {
    label: "気分転換・爽快",
    v: 0.8,
    e: 0.7,
    bpm: 120,
    instRule: (i) => i < 0.5,
    vibe: "Refresh",
  },
  party: {
    label: "盛り上がり",
    v: 0.85,
    e: 0.85,
    bpm: 150,
    instRule: (i) => i < 0.3,
    vibe: "Party",
  },
  focus: {
    label: "集中・眠気覚まし",
    v: 0.5,
    e: 0.75,
    bpm: 165,
    instRule: (i) => i > 0.6,
    vibe: "Focus",
  },
  emotional: {
    label: "エモい・浸りたい",
    v: 0.35,
    e: 0.4,
    bpm: 90,
    instRule: (i) => i < 0.5,
    vibe: "Emotional",
  },
  auto: {
    label: "おまかせ",
  },
};
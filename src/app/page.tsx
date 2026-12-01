"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";

// ==========================================
// 型定義
// ==========================================
type Track = {
  id: string;
  trackId: number;
  title: string;
  artist: string;
  valence: number;
  energy: number;
  bpm: number;
  instrumentalness: number;
  vibe: string;
  spotifyId: string | null;
};

type WhoKey = "alone" | "partner" | "friend" | "family";
type MoodKey = "relax" | "refresh" | "party" | "focus" | "emotional" | "auto";
type TimeKey = "morning" | "noon" | "evening" | "night";
type WeatherKey = "clear" | "rain" | "heavy";
type SeasonKey = "normal" | "summer" | "winter";
type LocationKey = "normal" | "sea" | "mountain" | "scenic";
type DriveKey = "normal" | "jam" | "highway";
type EmergencyKey = "none" | "drowsy" | "brake" | "fatigue";
type Phase = "setup" | "running" | "finished";

type HistoryItem = {
  trackId: string;
  isoStep: number;
  emergency: EmergencyKey;
  isRated: boolean;
  isSkipped: boolean;
};

type LogEntry = {
  timestamp: string;
  participant_id: string;
  scenario_id: string;
  event_type: "EVAL" | "SKIP";
  rating: number | null;
  memo: string;
  who: WhoKey;
  mood: MoodKey;
  time_of_day: TimeKey;
  weather: WeatherKey;
  season: SeasonKey;
  location: LocationKey;
  drive_mode: DriveKey;
  emergency: EmergencyKey;
  iso_step: number;
  target_valence: number;
  target_energy: number;
  target_bpm_min: number;
  target_bpm_max: number;
  target_vibe: string;
  track_title: string;
  track_artist: string;
  track_valence: number;
  track_energy: number;
  track_bpm: number;
  track_vibe: string;
  total_score: number;
  spotify_id: string;
};

const ISO_STEPS = 3;

// ==========================================
// 実験シナリオ定義（全6セット）
// ==========================================
type ScenarioPreset = {
  id: string;
  label: string;
  videoLabel: string;
  recommendedWho: WhoKey;
  recommendedMood: MoodKey;
  time: TimeKey;
  weather: WeatherKey;
  season: SeasonKey;
  location: LocationKey;
  drive: DriveKey;
};

const SCENARIOS: ScenarioPreset[] = [
  {
    id: "control_A",
    label: "① 対照群（基準データ）",
    videoLabel: "動画A：昼 × 晴れ × 市街地（通常走行）",
    recommendedWho: "alone",
    recommendedMood: "relax",
    time: "noon",
    weather: "clear",
    season: "normal",
    location: "normal",
    drive: "normal",
  },
  {
    id: "exp1_B",
    label: "② 実験群1（環境デバフ回復）",
    videoLabel: "動画B：夕方・夜 × 雨 × 渋滞（ストップ＆ゴー）",
    recommendedWho: "alone",
    recommendedMood: "relax",
    time: "night",
    weather: "rain",
    season: "normal",
    location: "normal",
    drive: "jam",
  },
  {
    id: "exp2_C",
    label: "③ 実験群2（高速テンポ維持）",
    videoLabel: "動画C：昼 × 晴れ × 高速道路（一定速度）",
    recommendedWho: "alone",
    recommendedMood: "refresh",
    time: "noon",
    weather: "clear",
    season: "normal",
    location: "normal",
    drive: "highway",
  },
  {
    id: "exp3_D",
    label: "④ 実験群3（緊急時・安全上書き）",
    videoLabel: "動画D：夜 × 晴れ × 通常走行（※途中で急ブレーキ発生）",
    recommendedWho: "partner",
    recommendedMood: "emotional",
    time: "night",
    weather: "clear",
    season: "normal",
    location: "normal",
    drive: "normal",
  },
  {
    id: "exp4_A_clip",
    label: "⑤ 実験群4（矛盾回避・クリッピング壁）",
    videoLabel: "動画A：昼 × 晴れ × 市街地（使い回し）",
    recommendedWho: "friend",
    recommendedMood: "emotional",
    time: "noon",
    weather: "clear",
    season: "normal",
    location: "normal",
    drive: "normal",
  },
  {
    id: "exp5_F_loc",
    label: "⑥ 追加シナリオ（ロケーション加点・Vibeボーナス）",
    videoLabel: "動画F：普通の市街地 → 途中で海辺に出る映像（※途中で海辺へ切替）",
    recommendedWho: "alone",
    recommendedMood: "refresh",
    time: "noon",
    weather: "clear",
    season: "normal",
    location: "normal",
    drive: "normal",
  },
];

// ==========================================
// 最新Excel（PDF）準拠マスタデータ
// ==========================================
const WHO_CONFIG: Record<
  WhoKey,
  {
    label: string;
    vRange: [number, number];
    eRange: [number, number];
    bpmRange: [number, number];
    maxInst?: number;
    desc: string;
  }
> = {
  alone: {
    label: "ひとり",
    vRange: [0.0, 1.0],
    eRange: [0.0, 1.0],
    bpmRange: [0, 300],
    desc: "フィルターなし（好み最優先）",
  },
  partner: {
    label: "パートナー",
    vRange: [0.3, 0.7],
    eRange: [0.2, 0.7],
    bpmRange: [0, 120],
    desc: "V:0.3~0.7 / E:0.2~0.7 / BPM<120",
  },
  friend: {
    label: "友人",
    vRange: [0.5, 1.0],
    eRange: [0.5, 0.9],
    bpmRange: [100, 300],
    maxInst: 0.5,
    desc: "V:0.5~1.0 / E:0.5~0.9 / BPM>100 / Inst<0.50",
  },
  family: {
    label: "グループ・家族",
    vRange: [0.4, 0.8],
    eRange: [0.3, 0.7],
    bpmRange: [80, 120],
    desc: "V:0.4~0.8 / E:0.3~0.7 / BPM:80~120",
  },
};

const MOOD_CONFIG: Record<
  MoodKey,
  {
    label: string;
    v?: number;
    e?: number;
    bpm?: number;
    instRule?: (inst: number) => boolean;
    instDesc?: string;
    vibe?: string;
  }
> = {
  relax: {
    label: "リラックス",
    v: 0.65,
    e: 0.25,
    bpm: 75,
    instRule: (i) => i > 0.5,
    instDesc: "Inst > 0.50",
    vibe: "Chill",
  },
  refresh: {
    label: "気分転換・爽快",
    v: 0.8,
    e: 0.7,
    bpm: 115,
    instRule: (i) => i < 0.5,
    instDesc: "Inst < 0.50",
    vibe: "Refresh",
  },
  party: {
    label: "盛り上がり",
    v: 0.85,
    e: 0.85,
    bpm: 140,
    instRule: (i) => i < 0.3,
    instDesc: "Inst < 0.30",
    vibe: "Party",
  },
  focus: {
    label: "集中・眠気覚まし",
    v: 0.5,
    e: 0.75,
    bpm: 125,
    instRule: (i) => i > 0.6,
    instDesc: "Inst > 0.60",
    vibe: "Focus",
  },
  emotional: {
    label: "エモい・浸りたい",
    v: 0.35,
    e: 0.4,
    bpm: 85,
    instRule: (i) => i < 0.5,
    instDesc: "Inst < 0.50",
    vibe: "Emotional",
  },
  auto: {
    label: "おまかせ",
  },
};

const TIME_CONFIG: Record<
  TimeKey,
  { label: string; v: number; e: number; bpmRange: [number, number] }
> = {
  morning: { label: "朝 (6-10時)", v: 0.6, e: 0.6, bpmRange: [100, 120] },
  noon: { label: "昼 (10-16時)", v: 0.5, e: 0.5, bpmRange: [100, 120] },
  evening: { label: "夕方 (16-18時)", v: 0.4, e: 0.4, bpmRange: [80, 100] },
  night: { label: "夜/深夜 (18-5時)", v: 0.3, e: 0.3, bpmRange: [60, 90] },
};

const RATING_LABELS: Record<number, string> = {
  1: "1: 全く合っていない",
  2: "2: あまり合っていない",
  3: "3: どちらともいえない",
  4: "4: やや合っている",
  5: "5: とても合っている",
};

const EMERGENCY_LABELS: Record<Exclude<EmergencyKey, "none">, string> = {
  brake: "急ブレーキ対応（V>0.6 / E<0.3 / BPM<80 / Inst>0.5 / Chill制限）",
  drowsy: "眠気検知対応（E>0.8 / BPM>120 / Inst<0.3）",
  fatigue:
    "疲労蓄積対応（V>0.6 / E:0.6~0.8 / BPM:100~120 / Inst<0.5 / Refresh制限）",
};

const clamp = (val: number, min: number, max: number) =>
  Math.min(max, Math.max(min, val));

function parseCSVLine(line: string): string[] {
  const result: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === "," && !inQuotes) {
      result.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  result.push(cur.trim());
  return result;
}

function extractSpotifyId(row: string[]): string | null {
  for (let i = row.length - 1; i >= 0; i--) {
    const cell = row[i] || "";
    const match = cell.match(/spotify:track:([a-zA-Z0-9]{22})/);
    if (match) return match[1];
    const urlMatch = cell.match(/track\/([a-zA-Z0-9]{22})/);
    if (urlMatch) return urlMatch[1];
  }
  return null;
}

function csvEscape(val: string | number | null | undefined): string {
  const s = val == null ? "" : String(val);
  if (s.includes(",") || s.includes('"') || s.includes("\n")) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

// ==========================================
// 最新Excel（PDF）完全準拠：ターゲット算出 & 10点満点スコアリング
// ==========================================
function computeTargetsAndRanked(params: {
  tracks: Track[];
  who: WhoKey;
  mood: MoodKey;
  time: TimeKey;
  weather: WeatherKey;
  season: SeasonKey;
  location: LocationKey;
  drive: DriveKey;
  emergency: EmergencyKey;
  isoStep: number;
  excludeIds: string[];
}) {
  const {
    tracks,
    who,
    mood,
    time,
    weather,
    season,
    location,
    drive,
    emergency,
    isoStep,
    excludeIds,
  } = params;
  const stepZeroBased = isoStep - 1;

  // 1. 出発点ベース値（Step 2：時間帯）
  const baseV = TIME_CONFIG[time].v;
  const baseE = TIME_CONFIG[time].e;
  let startBpmMin = TIME_CONFIG[time].bpmRange[0];
  let startBpmMax = TIME_CONFIG[time].bpmRange[1];

  // 2. コンテキストシフト補正（Step 3）
  let shiftV = 0.0;
  let shiftE = 0.0;
  const contextInstRules: ((i: number) => boolean)[] = [];
  const contextVibes: string[] = [];

  if (time === "night") {
    contextInstRules.push((i) => i > 0.5);
  }

  if (weather === "heavy") {
    shiftV -= 0.2;
    shiftE -= 0.3;
    startBpmMin = 60;
    startBpmMax = 90;
    contextInstRules.push((i) => i > 0.6);
  } else if (weather === "rain") {
    shiftV -= 0.1;
    shiftE -= 0.2;
    startBpmMin = 75;
    startBpmMax = 105;
  } else {
    shiftV += 0.1;
    shiftE += 0.1;
  }

  if (season === "summer") {
    shiftV += 0.1;
    shiftE += 0.1;
  } else if (season === "winter") {
    shiftV -= 0.1;
    shiftE -= 0.1;
  }

  if (location === "sea") {
    shiftV += 0.15;
    shiftE += 0.1;
    startBpmMin = 105;
    startBpmMax = 125;
    contextVibes.push("Refresh");
  } else if (location === "mountain") {
    shiftV += 0.05;
    shiftE += 0.15;
    startBpmMin = 110;
    startBpmMax = 130;
    contextInstRules.push((i) => i < 0.4);
    contextVibes.push("Focus");
  } else if (location === "scenic") {
    shiftV += 0.1;
    shiftE += 0.05;
    startBpmMin = 100;
    startBpmMax = 120;
    contextVibes.push("Refresh");
  }

  if (drive === "jam") {
    shiftV -= 0.2;
    shiftE += 0.2;
    startBpmMin = 70;
    startBpmMax = 100;
  } else if (drive === "highway") {
    const wave = Math.sin((stepZeroBased * Math.PI) / 2.0) * 0.15;
    shiftV += wave;
    shiftE += wave;
    startBpmMin = 100;
    startBpmMax = 120;
  }

  const startV = clamp(baseV + shiftV, 0.0, 1.0);
  const startE = clamp(baseE + shiftE, 0.0, 1.0);

  // 3. 到達点（Step 1：Mood）＆ 許容境界（Who）
  const whoRule = WHO_CONFIG[who];
  const moodRule = MOOD_CONFIG[mood];

  const rawGoalV = mood === "auto" ? startV : moodRule.v ?? startV;
  const rawGoalE = mood === "auto" ? startE : moodRule.e ?? startE;
  const goalBpmMin = mood === "auto" ? startBpmMin : moodRule.bpm ?? startBpmMin;
  const goalBpmMax = mood === "auto" ? startBpmMax : moodRule.bpm ?? startBpmMax;

  const goalV = clamp(rawGoalV, whoRule.vRange[0], whoRule.vRange[1]);
  const goalE = clamp(rawGoalE, whoRule.eRange[0], whoRule.eRange[1]);
  const isClipped = goalV !== rawGoalV || goalE !== rawGoalE;

  // 4. ISO原理（3曲線形補間）＆ Whoクリッピング
  const ratio = Math.min(1.0, isoStep / ISO_STEPS);
  let targetV = clamp(
    startV + (rawGoalV - startV) * ratio,
    whoRule.vRange[0],
    whoRule.vRange[1]
  );
  let targetE = clamp(
    startE + (rawGoalE - startE) * ratio,
    whoRule.eRange[0],
    whoRule.eRange[1]
  );
  let targetBpmMin = clamp(
    startBpmMin + (goalBpmMin - startBpmMin) * ratio,
    whoRule.bpmRange[0],
    whoRule.bpmRange[1]
  );
  let targetBpmMax = clamp(
    startBpmMax + (goalBpmMax - startBpmMax) * ratio,
    whoRule.bpmRange[0],
    whoRule.bpmRange[1]
  );
  if (targetBpmMin > targetBpmMax) {
    const mid = (targetBpmMin + targetBpmMax) / 2;
    targetBpmMin = mid;
    targetBpmMax = mid;
  }

  if (drive === "highway") {
    targetBpmMin = 100;
    targetBpmMax = 120;
  }

  let targetVibes: string[] = [];
  if (moodRule.vibe) targetVibes.push(moodRule.vibe);
  contextVibes.forEach((v) => {
    if (!targetVibes.includes(v)) targetVibes.push(v);
  });

  let checkInstBonus = (inst: number): boolean => {
    if (moodRule.instRule && moodRule.instRule(inst)) return true;
    return contextInstRules.some((fn) => fn(inst));
  };

  // 5. 最優先：例外処理（緊急割り込み）の厳格な範囲制限＋フォールバック
  let filterStatusNote = "";
  let filteredPool: Track[] = [];

  if (emergency === "drowsy") {
    targetV = startV;
    targetE = 0.9;
    targetBpmMin = 120;
    targetBpmMax = 220;
    targetVibes = [];
    checkInstBonus = (i) => i < 0.3;

    const strict = tracks.filter(
      (t) => t.energy > 0.8 && t.bpm > 120 && t.instrumentalness < 0.3
    );
    const relaxed = tracks.filter((t) => t.energy > 0.8 && t.bpm > 120);
    if (strict.length > 0) {
      filteredPool = strict;
      filterStatusNote = `緊急制限適用 (厳格一致: ${strict.length}曲)`;
    } else if (relaxed.length > 0) {
      filteredPool = relaxed;
      filterStatusNote = `緊急制限・Inst緩和適用 (${relaxed.length}曲)`;
    } else {
      filteredPool = tracks;
      filterStatusNote = "0曲回避フォールバック（全曲から最近傍選出）";
    }
  } else if (emergency === "brake") {
    targetV = 0.75;
    targetE = 0.2;
    targetBpmMin = 50;
    targetBpmMax = 80;
    targetVibes = ["Chill"];
    checkInstBonus = (i) => i > 0.5;

    const strict = tracks.filter(
      (t) =>
        t.valence > 0.6 &&
        t.energy < 0.3 &&
        t.bpm < 80 &&
        t.instrumentalness > 0.5 &&
        t.vibe.toLowerCase() === "chill"
    );
    const relaxed = tracks.filter(
      (t) => t.valence > 0.6 && t.energy < 0.3 && t.bpm < 80
    );
    if (strict.length > 0) {
      filteredPool = strict;
      filterStatusNote = `緊急制限適用 (厳格一致: ${strict.length}曲)`;
    } else if (relaxed.length > 0) {
      filteredPool = relaxed;
      filterStatusNote = `緊急制限・Vibe/Inst緩和適用 (${relaxed.length}曲)`;
    } else {
      filteredPool = tracks;
      filterStatusNote = "0曲回避フォールバック（全曲から最近傍選出）";
    }
  } else if (emergency === "fatigue") {
    targetV = 0.75;
    targetE = 0.7;
    targetBpmMin = 100;
    targetBpmMax = 120;
    targetVibes = ["Refresh"];
    checkInstBonus = (i) => i < 0.5;

    const strict = tracks.filter(
      (t) =>
        t.valence > 0.6 &&
        t.energy >= 0.6 &&
        t.energy <= 0.8 &&
        t.bpm >= 100 &&
        t.bpm <= 120 &&
        t.instrumentalness < 0.5 &&
        t.vibe.toLowerCase() === "refresh"
    );
    const relaxed = tracks.filter(
      (t) =>
        t.valence > 0.6 &&
        t.energy >= 0.6 &&
        t.energy <= 0.8 &&
        t.bpm >= 100 &&
        t.bpm <= 120
    );
    if (strict.length > 0) {
      filteredPool = strict;
      filterStatusNote = `緊急制限適用 (厳格一致: ${strict.length}曲)`;
    } else if (relaxed.length > 0) {
      filteredPool = relaxed;
      filterStatusNote = `緊急制限・Vibe/Inst緩和適用 (${relaxed.length}曲)`;
    } else {
      filteredPool = tracks;
      filterStatusNote = "0曲回避フォールバック（全曲から最近傍選出）";
    }
  } else {
    const whoFiltered = tracks.filter((t) => {
      const inV =
        t.valence >= whoRule.vRange[0] && t.valence <= whoRule.vRange[1];
      const inE =
        t.energy >= whoRule.eRange[0] && t.energy <= whoRule.eRange[1];
      const inBpm =
        t.bpm >= whoRule.bpmRange[0] && t.bpm <= whoRule.bpmRange[1];
      const inInst =
        whoRule.maxInst !== undefined
          ? t.instrumentalness < whoRule.maxInst
          : true;
      return inV && inE && inBpm && inInst;
    });
    if (whoFiltered.length > 0) {
      filteredPool = whoFiltered;
      filterStatusNote = `Who通過: ${whoFiltered.length}曲`;
    } else {
      filteredPool = tracks;
      filterStatusNote = "Who緩和フォールバック（全曲対象）";
    }
  }

  // 6. 総合スコア計算式（PDF準拠：10点満点）
  const scoreTrack = (t: Track) => {
    const sv = (1.0 - Math.abs(targetV - t.valence)) * 3.0;
    const se = (1.0 - Math.abs(targetE - t.energy)) * 3.0;

    let bpmDiff = 0.0;
    if (t.bpm < targetBpmMin) bpmDiff = targetBpmMin - t.bpm;
    else if (t.bpm > targetBpmMax) bpmDiff = t.bpm - targetBpmMax;
    const sbpm = Math.max(0.0, 1.0 - bpmDiff / 60.0) * 2.0;

    const svibe = targetVibes.some(
      (v) => v.toLowerCase() === t.vibe.toLowerCase()
    )
      ? 1.0
      : 0.0;
    const sinst = checkInstBonus(t.instrumentalness) ? 1.0 : 0.0;

    const total = sv + se + sbpm + svibe + sinst;
    return {
      track: t,
      total,
      breakdown: { sv, se, sbpm, svibe, sinst },
    };
  };

  const unplayedPool = filteredPool.filter((t) => !excludeIds.includes(t.id));
  const pool = unplayedPool.length > 0 ? unplayedPool : filteredPool;

  const ranked = pool
    .map(scoreTrack)
    .sort((a, b) => b.total - a.total)
    .slice(0, 5);

  return {
    startV,
    startE,
    goalV,
    goalE,
    targetV,
    targetE,
    targetBpmMin,
    targetBpmMax,
    targetVibeLabel: targetVibes.length > 0 ? targetVibes.join(" / ") : "指定なし",
    isClipped,
    filterStatusNote,
    ranked,
    scoreTrack,
  };
}

export default function Home() {
  const [tracks, setTracks] = useState<Track[]>([]);
  const [loading, setLoading] = useState(true);

  // 実験フェーズ・被験者・シナリオ
  const [phase, setPhase] = useState<Phase>("setup");
  const [participantId, setParticipantId] = useState<string>("P001");
  const [scenarioId, setScenarioId] = useState<string>(SCENARIOS[0].id);
  const [showResearcherPanel, setShowResearcherPanel] = useState<boolean>(true);

  // 2タップUI
  const [who, setWho] = useState<WhoKey>("alone");
  const [mood, setMood] = useState<MoodKey>("relax");
  const lastTwoTapRef = useRef<string>("alone:relax");

  // コンテキスト
  const [time, setTime] = useState<TimeKey>("noon");
  const [weather, setWeather] = useState<WeatherKey>("clear");
  const [season, setSeason] = useState<SeasonKey>("normal");
  const [location, setLocation] = useState<LocationKey>("normal");
  const [drive, setDrive] = useState<DriveKey>("normal");

  // 割り込み制御ステート
  const [pendingEmergency, setPendingEmergency] = useState<EmergencyKey>("none");
  const [alertMessage, setAlertMessage] = useState<string | null>(null);

  // 再生履歴 ＆ 重複防止リスト（2タップ変更まで維持）
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [historyIdx, setHistoryIdx] = useState<number>(0);
  const [playedIds, setPlayedIds] = useState<string[]>([]);

  // 5段階評価 ＆ 自由記述メモ ＆ CSV出力用ログ
  const [rating, setRating] = useState<number | null>(null);
  const [memo, setMemo] = useState<string>("");
  const [sessionLogs, setSessionLogs] = useState<LogEntry[]>([]);
  const [saving, setSaving] = useState(false);
  const [feedbackStatus, setFeedbackStatus] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  // CSV読み込み
  useEffect(() => {
    fetch("/sdv_music_db.csv")
      .then((res) => res.text())
      .then((text) => {
        const cleaned = text.replace(/^\uFEFF/, "");
        const lines = cleaned.split(/\r?\n/).filter((l) => l.trim().length > 0);
        if (lines.length < 2) return;
        const parsed: Track[] = [];
        for (let i = 1; i < lines.length; i++) {
          const cols = parseCSVLine(lines[i]);
          if (cols.length < 8) continue;
          const trackId = parseInt(cols[0], 10);
          const v = parseFloat(cols[3]);
          const e = parseFloat(cols[4]);
          const bpm = parseFloat(cols[5]);
          const inst = parseFloat(cols[6]);
          if (isNaN(v) || isNaN(e) || isNaN(bpm)) continue;
          parsed.push({
            id: `${i}-${cols[1]}`,
            trackId: isNaN(trackId) ? i : trackId,
            title: cols[1] || "Unknown",
            artist: cols[2] || "Unknown",
            valence: v,
            energy: e,
            bpm,
            instrumentalness: isNaN(inst) ? 0 : inst,
            vibe: cols[7] || "",
            spotifyId: extractSpotifyId(cols),
          });
        }
        setTracks(parsed);
      })
      .finally(() => setLoading(false));
  }, []);

  const updateTwoTap = (nextWho: WhoKey, nextMood: MoodKey) => {
    const nextKey = `${nextWho}:${nextMood}`;
    setWho(nextWho);
    setMood(nextMood);
    if (lastTwoTapRef.current !== nextKey) {
      setPlayedIds([]);
      lastTwoTapRef.current = nextKey;
    }
  };

  const applyScenario = (preset: ScenarioPreset) => {
    setScenarioId(preset.id);
    setTime(preset.time);
    setWeather(preset.weather);
    setSeason(preset.season);
    setLocation(preset.location);
    setDrive(preset.drive);
    updateTwoTap(preset.recommendedWho, preset.recommendedMood);
    setPendingEmergency("none");
    setAlertMessage(null);
  };

  const currentEntry = history[historyIdx] || null;
  const isoStep = currentEntry?.isoStep ?? 1;
  const activeEmergency: EmergencyKey = currentEntry?.emergency ?? "none";

  // ★現在のセットで評価を付けた曲数（スキップは含まない）
  const ratedCount = useMemo(
    () => history.filter((h) => h.isRated).length,
    [history]
  );

  const calculation = useMemo(
    () =>
      computeTargetsAndRanked({
        tracks,
        who,
        mood,
        time,
        weather,
        season,
        location,
        drive,
        emergency: activeEmergency,
        isoStep,
        excludeIds: playedIds,
      }),
    [
      tracks,
      who,
      mood,
      time,
      weather,
      season,
      location,
      drive,
      activeEmergency,
      isoStep,
      playedIds,
    ]
  );

  const activeItem = useMemo(() => {
    if (!currentEntry) return null;
    const found = tracks.find((t) => t.id === currentEntry.trackId);
    if (!found) return null;
    return calculation.scoreTrack(found);
  }, [currentEntry, tracks, calculation]);

  const pickNextRandomTrack = (
    nextStep: number,
    nextEmergency: EmergencyKey,
    currentPlayedIds: string[]
  ) => {
    const res = computeTargetsAndRanked({
      tracks,
      who,
      mood,
      time,
      weather,
      season,
      location,
      drive,
      emergency: nextEmergency,
      isoStep: nextStep,
      excludeIds: currentPlayedIds,
    });
    if (res.ranked.length === 0) return null;
    const randomIdx = Math.floor(Math.random() * res.ranked.length);
    return res.ranked[randomIdx].track;
  };

  // ==========================================
  // 拡張A：割り込み発火（音声再生 → 今の曲継続 → 次曲のみ強制変更）
  // ==========================================
  const triggerEmergency = (type: Exclude<EmergencyKey, "none">) => {
    const speechMap = {
      drowsy:
        "眠気を検知しました。安全のため、次の曲から覚醒を促すアップテンポな楽曲へ切り替えます。",
      brake:
        "急ブレーキを検知しました。落ち着いて運転してください。次の曲から心拍数を落ち着かせるスローな楽曲へ切り替えます。",
      fatigue:
        "長時間の運転を検知しました。適度に休憩を取りましょう。次の曲からリフレッシュできる楽曲へ切り替えます。",
    };

    setPendingEmergency(type);
    setAlertMessage(speechMap[type]);

    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      const ctx = new AudioCtx();
      const freq = type === "drowsy" ? 880 : type === "brake" ? 520 : 660;
      [0, 0.25].forEach((offset) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = type === "drowsy" ? "sawtooth" : "sine";
        osc.frequency.setValueAtTime(freq, ctx.currentTime + offset);
        gain.gain.setValueAtTime(0.18, ctx.currentTime + offset);
        gain.gain.exponentialRampToValueAtTime(
          0.001,
          ctx.currentTime + offset + 0.2
        );
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(ctx.currentTime + offset);
        osc.stop(ctx.currentTime + offset + 0.22);
      });
    } catch {
      // ignore
    }

    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(speechMap[type]);
      utter.lang = "ja-JP";
      utter.rate = 1.05;
      utter.onend = () => setAlertMessage(null);
      utter.onerror = () => setAlertMessage(null);
      window.speechSynthesis.speak(utter);
    } else {
      setTimeout(() => setAlertMessage(null), 4000);
    }
  };

  // ◀ 前の曲へ戻る（再計算せず履歴を1つ戻る）
  const handlePrevTrack = () => {
    if (historyIdx <= 0) return;
    setHistoryIdx((idx) => idx - 1);
    setRating(null);
    setMemo("");
    setFeedbackStatus({
      type: "success",
      message: `${historyIdx}曲目に戻りました（評価入力をリセットしました）`,
    });
  };

  // ==========================================
  // 評価記録 ＆ スキップ処理（評価済みが3曲に達するまでスキップ可能）
  // ==========================================
  const recordAndAdvance = async (eventType: "EVAL" | "SKIP") => {
    if (!activeItem || saving) return;
    if (eventType === "EVAL" && rating === null) return;
    if (eventType === "SKIP" && ratedCount >= ISO_STEPS) return;

    setSaving(true);
    setFeedbackStatus(null);

    const entry: LogEntry = {
      timestamp: new Date().toISOString(),
      participant_id: participantId.trim() || "P001",
      scenario_id: scenarioId,
      event_type: eventType,
      rating: eventType === "EVAL" ? rating : null,
      memo: memo.trim(),
      who,
      mood,
      time_of_day: time,
      weather,
      season,
      location,
      drive_mode: drive,
      emergency: activeEmergency,
      iso_step: isoStep,
      target_valence: Number(calculation.targetV.toFixed(3)),
      target_energy: Number(calculation.targetE.toFixed(3)),
      target_bpm_min: Math.round(calculation.targetBpmMin),
      target_bpm_max: Math.round(calculation.targetBpmMax),
      target_vibe: calculation.targetVibeLabel,
      track_title: activeItem.track.title,
      track_artist: activeItem.track.artist,
      track_valence: activeItem.track.valence,
      track_energy: activeItem.track.energy,
      track_bpm: activeItem.track.bpm,
      track_vibe: activeItem.track.vibe,
      total_score: Number(activeItem.total.toFixed(2)),
      spotify_id: activeItem.track.spotifyId ?? "",
    };

    setSessionLogs((prev) => [...prev, entry]);

    let dbWarning = "";
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

    if (supabaseUrl && supabaseKey) {
      try {
        const res = await fetch(`${supabaseUrl}/rest/v1/experiment_logs`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            apikey: supabaseKey,
            Authorization: `Bearer ${supabaseKey}`,
            Prefer: "return=minimal",
          },
          body: JSON.stringify({
            participant_id: entry.participant_id,
            scenario_id: entry.scenario_id,
            rating: entry.rating,
            feedback:
              entry.rating !== null ? (entry.rating >= 4 ? 1 : 0) : null,
            memo: entry.memo || null,
            who: entry.who,
            mood: entry.mood,
            time_of_day: entry.time_of_day,
            weather: entry.weather,
            season: entry.season,
            location: entry.location,
            drive_mode: entry.drive_mode,
            emergency: entry.emergency,
            iso_step: entry.iso_step,
            target_valence: entry.target_valence,
            target_energy: entry.target_energy,
            target_bpm_min: entry.target_bpm_min,
            target_bpm_max: entry.target_bpm_max,
            target_vibe: entry.target_vibe,
            track_title: entry.track_title,
            track_artist: entry.track_artist,
            track_valence: entry.track_valence,
            track_energy: entry.track_energy,
            track_bpm: entry.track_bpm,
            track_vibe: entry.track_vibe,
            total_score: entry.total_score,
            spotify_id: entry.spotify_id || null,
          }),
        });
        if (!res.ok) {
          const errText = await res.text();
          dbWarning = `（※DB保存のみ失敗: ${errText} / ローカルCSVには記録済）`;
        }
      } catch (err) {
        dbWarning = `（※DB通信失敗: ${
          err instanceof Error ? err.message : "不明"
        } / ローカルCSVには記録済）`;
      }
    }

    // 現在の履歴アイテムに評価済 / スキップ済フラグを反映
    const updatedHistory = history.map((item, idx) =>
      idx === historyIdx
        ? {
            ...item,
            isRated: eventType === "EVAL" ? true : item.isRated,
            isSkipped: eventType === "SKIP" ? !item.isRated : false,
          }
        : item
    );
    const nextRatedCount = updatedHistory.filter((h) => h.isRated).length;

    setRating(null);
    setMemo("");

    const actionText =
      eventType === "EVAL" ? `評価「${entry.rating}」` : "スキップ";

    // 1. 前の曲に戻っていた場合は、そのまま履歴の次へ進む
    if (historyIdx < updatedHistory.length - 1) {
      setHistory(updatedHistory);
      const nextIdx = historyIdx + 1;
      setHistoryIdx(nextIdx);
      setFeedbackStatus({
        type: dbWarning ? "error" : "success",
        message: `${actionText}を記録 → 履歴の${nextIdx + 1}曲目へ進みました（評価完了: ${nextRatedCount}/${ISO_STEPS}曲） ${dbWarning}`,
      });
      setSaving(false);
      return;
    }

    // 2. 評価を付けた曲が3曲に達したら完了
    if (eventType === "EVAL" && nextRatedCount >= ISO_STEPS) {
      setHistory(updatedHistory);
      setFeedbackStatus({
        type: dbWarning ? "error" : "success",
        message: `3曲目の${actionText}を記録しました！（評価完了: ${nextRatedCount}/${ISO_STEPS}曲。「1セット終了」またはCSV出力を押せます） ${dbWarning}`,
      });
      setSaving(false);
      return;
    }

    // 3. 次の1曲を新規選出（スキップ時はISOステップを進めず別曲を選出）
    let nextStep: number;
    let nextEmergency: EmergencyKey = "none";
    let statusMsg = "";

    if (eventType === "SKIP") {
      nextStep = isoStep; // スキップなのでISOステップはそのまま
      if (pendingEmergency !== "none") {
        nextEmergency = pendingEmergency;
        setPendingEmergency("none");
        statusMsg = `スキップを記録 → 🚨 割り込み対応曲（${EMERGENCY_LABELS[nextEmergency]}）へ切り替えました`;
      } else {
        nextEmergency = activeEmergency; // 割り込み曲をスキップしたら別候補の割り込み曲を出す
        statusMsg = `スキップを記録 → ISO Step ${nextStep} の別曲を選出しました（評価完了: ${nextRatedCount}/${ISO_STEPS}曲）`;
      }
    } else {
      // EVAL（評価記録）で次へ進む
      nextStep = Math.min(ISO_STEPS, nextRatedCount + 1);
      if (pendingEmergency !== "none") {
        nextEmergency = pendingEmergency;
        setPendingEmergency("none");
        statusMsg = `${actionText}を記録 → 🚨 割り込み対応曲（${EMERGENCY_LABELS[nextEmergency]}）へ切り替えました（評価完了: ${nextRatedCount}/${ISO_STEPS}曲）`;
      } else if (activeEmergency !== "none") {
        nextEmergency = "none";
        statusMsg = `割り込み対応曲の${actionText}を記録 → 本来の選曲軌道（ISO Step ${nextStep}）へ復帰しました（評価完了: ${nextRatedCount}/${ISO_STEPS}曲）`;
      } else {
        statusMsg = `${actionText}を記録 → 次の曲（ISO Step ${nextStep}）へ進みました（評価完了: ${nextRatedCount}/${ISO_STEPS}曲）`;
      }
    }

    const nextTrack = pickNextRandomTrack(nextStep, nextEmergency, playedIds);
    if (!nextTrack) {
      setHistory(updatedHistory);
      setSaving(false);
      return;
    }

    setPlayedIds((prev) =>
      prev.includes(nextTrack.id) ? prev : [...prev, nextTrack.id]
    );
    const finalHistory: HistoryItem[] = [
      ...updatedHistory,
      {
        trackId: nextTrack.id,
        isoStep: nextStep,
        emergency: nextEmergency,
        isRated: false,
        isSkipped: false,
      },
    ];
    setHistory(finalHistory);
    setHistoryIdx(finalHistory.length - 1);
    setFeedbackStatus({
      type: dbWarning ? "error" : "success",
      message: `${statusMsg} ${dbWarning}`,
    });
    setSaving(false);
  };

  const handleManualPickFromTop5 = (trackId: string) => {
    setHistory((prev) =>
      prev.map((item, idx) =>
        idx === historyIdx ? { ...item, trackId } : item
      )
    );
    setPlayedIds((prev) => (prev.includes(trackId) ? prev : [...prev, trackId]));
  };

  const handleExportCsv = () => {
    if (sessionLogs.length === 0) return;
    const headers = Object.keys(sessionLogs[0]) as (keyof LogEntry)[];
    const rows = [
      headers.join(","),
      ...sessionLogs.map((row) =>
        headers.map((h) => csvEscape(row[h])).join(",")
      ),
    ];
    const bom = "\uFEFF";
    const blob = new Blob([bom + rows.join("\r\n")], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `sdv_eval_${participantId || "P001"}_${new Date()
      .toISOString()
      .slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const startExperiment = () => {
    const firstTrack = pickNextRandomTrack(1, "none", playedIds);
    if (!firstTrack) return;

    setPlayedIds((prev) =>
      prev.includes(firstTrack.id) ? prev : [...prev, firstTrack.id]
    );
    setHistory([
      {
        trackId: firstTrack.id,
        isoStep: 1,
        emergency: "none",
        isRated: false,
        isSkipped: false,
      },
    ]);
    setHistoryIdx(0);
    setRating(null);
    setMemo("");
    setPendingEmergency("none");
    setAlertMessage(null);
    setFeedbackStatus(null);
    setPhase("running");
  };

  const currentScenario =
    SCENARIOS.find((s) => s.id === scenarioId) || SCENARIOS[0];
  const uriCount = useMemo(
    () => tracks.filter((t) => t.spotifyId).length,
    [tracks]
  );

  const targetBpmDisplay =
    Math.round(calculation.targetBpmMin) === Math.round(calculation.targetBpmMax)
      ? `${Math.round(calculation.targetBpmMin)}`
      : `${Math.round(calculation.targetBpmMin)}~${Math.round(
          calculation.targetBpmMax
        )}`;

  // 今の曲に評価を付けると3曲完了になるかどうか
  const willCompleteSet =
    !currentEntry?.isRated && ratedCount + 1 >= ISO_STEPS;

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 p-4 md:p-6">
      <div className="max-w-6xl mx-auto space-y-5">
        {/* ヘッダー */}
        <header className="flex flex-wrap items-center justify-between border-b border-slate-800 pb-4 gap-3">
          <div>
            <h1 className="text-xl md:text-2xl font-bold text-white">
              状況適応型車載BGMシステム 評価実験サイト
            </h1>
            <p className="text-xs text-slate-400 mt-1">
              {loading
                ? "DB読込中..."
                : `DB読込: 全${tracks.length}曲 (URI登録済: ${uriCount}曲) | 被験者: ${participantId} | 再生済: ${playedIds.length}曲 | 記録済: ${sessionLogs.length}件`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={handleExportCsv}
              disabled={sessionLogs.length === 0}
              className="px-3 py-1.5 rounded-lg text-xs font-bold bg-emerald-700 hover:bg-emerald-600 disabled:bg-slate-800 disabled:text-slate-500 text-white"
            >
              📥 CSVエクスポート ({sessionLogs.length}件)
            </button>

            {phase === "running" && (
              <>
                <button
                  onClick={() => setShowResearcherPanel((v) => !v)}
                  className="px-3 py-1.5 rounded-lg text-xs bg-slate-800 hover:bg-slate-700 border border-slate-700"
                >
                  実験者パネル{showResearcherPanel ? "隠す" : "表示"}
                </button>
                <button
                  onClick={() => {
                    setAlertMessage(null);
                    setPhase("finished");
                  }}
                  className="px-3 py-1.5 rounded-lg text-xs font-bold bg-rose-700 hover:bg-rose-600 text-white"
                >
                  1セット終了
                </button>
              </>
            )}
          </div>
        </header>

        {/* ====================================================
            PHASE 1: 実験セットアップ
           ==================================================== */}
        {phase === "setup" && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <section className="lg:col-span-6 bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
              <h2 className="text-sm font-bold text-amber-400 uppercase tracking-wider">
                STEP 1. 被験者ID ＆ 実験シナリオ選択（運営設定）
              </h2>

              <div>
                <label className="text-xs text-slate-400 block mb-1">
                  被験者ID
                </label>
                <input
                  type="text"
                  value={participantId}
                  onChange={(e) => setParticipantId(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-sm"
                  placeholder="例: P001"
                />
              </div>

              <div className="space-y-2">
                <label className="text-xs text-slate-400 block">
                  実施するシナリオ（選ぶと環境条件が自動セットされます）
                </label>
                {SCENARIOS.map((sc) => (
                  <button
                    key={sc.id}
                    onClick={() => applyScenario(sc)}
                    className={`w-full p-3 rounded-xl text-left border transition ${
                      scenarioId === sc.id
                        ? "bg-amber-500/15 border-amber-400 text-white"
                        : "bg-slate-950 border-slate-800 text-slate-400 hover:border-slate-700"
                    }`}
                  >
                    <div className="font-bold text-sm">{sc.label}</div>
                    <div className="text-xs text-slate-300 mt-0.5">
                      {sc.videoLabel}
                    </div>
                    <div className="text-[11px] text-amber-300/90 mt-0.5">
                      指定UI：【{WHO_CONFIG[sc.recommendedWho].label}】＋【
                      {MOOD_CONFIG[sc.recommendedMood].label}】
                    </div>
                  </button>
                ))}
              </div>
            </section>

            <section className="lg:col-span-6 bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-5 flex flex-col justify-between">
              <div className="space-y-5">
                <h2 className="text-sm font-bold text-sky-400 uppercase tracking-wider">
                  STEP 2. 2タップUI入力（被験者操作）
                </h2>

                <div>
                  <label className="text-xs text-slate-400 block mb-2">
                    ① 同乗者の構成（Who）
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {(Object.keys(WHO_CONFIG) as WhoKey[]).map((k) => (
                      <button
                        key={k}
                        onClick={() => updateTwoTap(k, mood)}
                        className={`p-3 rounded-xl text-left border transition ${
                          who === k
                            ? "bg-sky-600/25 border-sky-400 text-white"
                            : "bg-slate-950 border-slate-800 text-slate-400 hover:border-slate-700"
                        }`}
                      >
                        <div className="font-bold text-sm">
                          {WHO_CONFIG[k].label}
                        </div>
                        <div className="text-[10px] opacity-75 mt-0.5">
                          {WHO_CONFIG[k].desc}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="text-xs text-slate-400 block mb-2">
                    ② 目標の気分（Mood）
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {(Object.keys(MOOD_CONFIG) as MoodKey[]).map((k) => (
                      <button
                        key={k}
                        onClick={() => updateTwoTap(who, k)}
                        className={`px-3 py-2.5 rounded-xl text-sm font-semibold border transition ${
                          mood === k
                            ? "bg-indigo-600/30 border-indigo-400 text-white"
                            : "bg-slate-950 border-slate-800 text-slate-400 hover:border-slate-700"
                        }`}
                      >
                        {MOOD_CONFIG[k].label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <button
                onClick={startExperiment}
                disabled={loading || tracks.length === 0}
                className="w-full py-4 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:bg-slate-800 text-white font-bold text-base transition"
              >
                ▶ この条件で実験を開始する（1曲目を選曲）
              </button>
            </section>
          </div>
        )}

        {/* ====================================================
            PHASE 2: 実験実行画面
           ==================================================== */}
        {phase === "running" && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <section
              className={
                showResearcherPanel
                  ? "lg:col-span-7 space-y-4"
                  : "lg:col-span-12 max-w-3xl mx-auto w-full space-y-4"
              }
            >
              {/* 音声案内中バナー */}
              {alertMessage && (
                <div className="bg-rose-950 border-2 border-rose-500 rounded-2xl p-5 space-y-3 animate-pulse">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-rose-300 uppercase tracking-widest">
                      🚨 割り込み音声案内を再生中...（終了後に自動で元の画面へ戻ります）
                    </span>
                    <button
                      onClick={() => setAlertMessage(null)}
                      className="text-xs text-rose-200 underline"
                    >
                      今すぐ閉じる
                    </button>
                  </div>
                  <p className="text-base font-bold text-white">{alertMessage}</p>
                </div>
              )}

              {/* 次曲予約中／現在割り込み対応中ステータス表示 */}
              {pendingEmergency !== "none" && !alertMessage && (
                <div className="bg-amber-950/80 border border-amber-500 rounded-xl px-4 py-2.5 text-xs text-amber-200 font-semibold">
                  ⏳ 割り込み予約中：今の曲の続きを再生後、次の1曲は「
                  {EMERGENCY_LABELS[pendingEmergency]}」へ切り替わります。
                </div>
              )}
              {activeEmergency !== "none" && (
                <div className="bg-rose-950/80 border border-rose-500 rounded-xl px-4 py-2.5 text-xs text-rose-200 font-semibold">
                  🚨 割り込み対応曲を再生中（{EMERGENCY_LABELS[activeEmergency]}
                  ）※この曲の次は自動で本来の軌道に戻ります。
                </div>
              )}

              {/* ISO 3曲ステップ進捗バー ＆ 前後の曲ボタン */}
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-amber-300">
                    {currentScenario.label} ｜ {WHO_CONFIG[who].label} ×{" "}
                    {MOOD_CONFIG[mood].label}
                    <span className="ml-2 px-2 py-0.5 rounded-full bg-emerald-900/80 text-emerald-300 font-bold">
                      評価完了: {ratedCount} / {ISO_STEPS}曲
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      onClick={handlePrevTrack}
                      disabled={historyIdx <= 0}
                      className="px-2.5 py-1 rounded-lg text-xs font-bold bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200"
                    >
                      ◀ 前の曲
                    </button>
                    {history.map((item, idx) => (
                      <button
                        key={idx}
                        onClick={() => {
                          setHistoryIdx(idx);
                          setRating(null);
                          setMemo("");
                        }}
                        className={`px-2.5 py-1 rounded-lg text-xs font-bold transition ${
                          historyIdx === idx
                            ? "bg-amber-500 text-slate-950"
                            : "bg-slate-800 text-slate-300 hover:bg-slate-700"
                        }`}
                      >
                        #{idx + 1}
                        {item.isRated
                          ? "✓"
                          : item.isSkipped
                          ? "(スキップ)"
                          : ""}
                        {item.emergency !== "none" ? "(割込)" : ""}
                      </button>
                    ))}
                    <button
                      onClick={() => {
                        if (historyIdx < history.length - 1) {
                          setHistoryIdx((idx) => idx + 1);
                          setRating(null);
                          setMemo("");
                        } else {
                          recordAndAdvance("SKIP");
                        }
                      }}
                      disabled={
                        saving ||
                        (historyIdx === history.length - 1 &&
                          ratedCount >= ISO_STEPS)
                      }
                      className="px-2.5 py-1 rounded-lg text-xs font-bold bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200"
                    >
                      次の曲 ▶
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2 text-center text-xs font-mono">
                  <div className="bg-slate-950 p-2 rounded-xl border border-slate-800">
                    <div className="text-[10px] text-slate-400">出発点</div>
                    <div>
                      V:{calculation.startV.toFixed(2)} E:
                      {calculation.startE.toFixed(2)}
                    </div>
                  </div>
                  <div className="bg-amber-500/10 p-2 rounded-xl border border-amber-500/40">
                    <div className="text-[10px] text-amber-300">
                      ターゲット (ISO {isoStep}/{ISO_STEPS})
                    </div>
                    <div className="font-bold text-white">
                      V:{calculation.targetV.toFixed(2)} E:
                      {calculation.targetE.toFixed(2)} BPM:{targetBpmDisplay}
                    </div>
                  </div>
                  <div className="bg-slate-950 p-2 rounded-xl border border-slate-800">
                    <div className="text-[10px] text-slate-400">
                      到達点{calculation.isClipped ? " (壁制限)" : ""}
                    </div>
                    <div>
                      V:{calculation.goalV.toFixed(2)} E:
                      {calculation.goalE.toFixed(2)}
                    </div>
                  </div>
                </div>
              </div>

              {/* 楽曲プレイヤー ＆ 5段階評価エリア */}
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
                {activeItem ? (
                  <>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-xs text-emerald-400 font-semibold">
                          NOW PLAYING - #{historyIdx + 1}（ISO Step {isoStep} / スコア:{" "}
                          {activeItem.total.toFixed(2)} / 10.00）
                        </div>
                        <h2 className="text-xl font-bold text-white mt-0.5">
                          {activeItem.track.title}
                        </h2>
                        <p className="text-sm text-slate-400">
                          {activeItem.track.artist}
                        </p>
                      </div>
                      <div className="text-right text-xs font-mono text-slate-400 shrink-0">
                        <div>
                          V:{activeItem.track.valence.toFixed(2)} / E:
                          {activeItem.track.energy.toFixed(2)}
                        </div>
                        <div>
                          BPM:{Math.round(activeItem.track.bpm)} /{" "}
                          {activeItem.track.vibe || "-"}
                        </div>
                      </div>
                    </div>

                    {activeItem.track.spotifyId ? (
                      <iframe
                        key={`${historyIdx}-${activeItem.track.spotifyId}`}
                        src={`https://open.spotify.com/embed/track/${activeItem.track.spotifyId}?utm_source=generator&theme=0`}
                        width="100%"
                        height="152"
                        allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
                        loading="lazy"
                        className="rounded-xl"
                      />
                    ) : (
                      <div className="p-4 bg-slate-950 rounded-xl text-xs text-slate-400">
                        ※この曲はCSVにSpotify URIが未登録です。
                      </div>
                    )}

                    {/* 5段階評価 ＋ 自由記述メモ */}
                    <div className="pt-3 border-t border-slate-800 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs text-slate-300 font-semibold">
                          この曲の評価（1: 全く合っていない 〜 5: とても合っている）
                        </span>
                        {rating !== null && (
                          <span className="text-xs text-cyan-400 font-bold">
                            {RATING_LABELS[rating]}
                          </span>
                        )}
                      </div>

                      <div className="grid grid-cols-5 gap-2">
                        {[1, 2, 3, 4, 5].map((num) => (
                          <button
                            key={num}
                            onClick={() => setRating(num)}
                            className={`py-3 rounded-xl font-bold text-lg border transition ${
                              rating === num
                                ? "bg-cyan-500 border-white text-slate-950 scale-[1.02]"
                                : "bg-slate-950 border-slate-700 text-slate-300 hover:border-cyan-400"
                            }`}
                          >
                            {num}
                          </button>
                        ))}
                      </div>

                      <input
                        type="text"
                        value={memo}
                        onChange={(e) => setMemo(e.target.value)}
                        placeholder="自由記述メモ（例：イントロが長くて退屈だった、海辺の雰囲気にピッタリ等）"
                        className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2.5 text-xs focus:outline-none focus:border-cyan-400"
                      />

                      <div className="grid grid-cols-3 gap-2">
                        <button
                          disabled={saving || rating === null}
                          onClick={() => recordAndAdvance("EVAL")}
                          className="col-span-2 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-800 disabled:text-slate-500 text-white font-bold text-sm transition"
                        >
                          {saving
                            ? "記録中..."
                            : willCompleteSet
                            ? "評価を記録して3曲完了 ✓"
                            : pendingEmergency !== "none"
                            ? "評価を記録して割り込み対応曲へ ➔"
                            : activeEmergency !== "none"
                            ? "評価を記録して本来の軌道へ復帰 ➔"
                            : "評価を記録して次の曲へ ➔"}
                        </button>
                        <button
                          disabled={saving || ratedCount >= ISO_STEPS}
                          onClick={() => recordAndAdvance("SKIP")}
                          className="py-3 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-xs text-slate-300 font-semibold"
                        >
                          ⏭ 評価不能スキップ
                        </button>
                      </div>

                      {feedbackStatus && (
                        <div
                          className={`text-xs px-3 py-2 rounded-lg ${
                            feedbackStatus.type === "success"
                              ? "bg-emerald-950/70 text-emerald-300 border border-emerald-700/50"
                              : "bg-amber-950/70 text-amber-200 border border-amber-700/50"
                          }`}
                        >
                          {feedbackStatus.message}
                        </div>
                      )}
                    </div>
                  </>
                ) : (
                  <div className="h-36 flex items-center justify-center text-sm text-slate-400">
                    選曲中...
                  </div>
                )}
              </div>
            </section>

            {/* 右：実験実施者用コントロールパネル */}
            {showResearcherPanel && (
              <section className="lg:col-span-5 space-y-4">
                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
                  <h3 className="text-xs font-bold text-rose-400 uppercase tracking-wider">
                    拡張A：緊急割り込み（音声再生 → 今の曲継続 → 次曲のみ強制制限）
                  </h3>
                  <div className="grid grid-cols-3 gap-2 text-xs">
                    <button
                      onClick={() => triggerEmergency("brake")}
                      className="py-2 rounded-lg bg-amber-950 hover:bg-amber-900 border border-amber-600 text-amber-200 font-bold"
                    >
                      🛑 急ブレーキ
                    </button>
                    <button
                      onClick={() => triggerEmergency("drowsy")}
                      className="py-2 rounded-lg bg-rose-950 hover:bg-rose-900 border border-rose-600 text-rose-200 font-bold"
                    >
                      ⚠️ 眠気検知
                    </button>
                    <button
                      onClick={() => triggerEmergency("fatigue")}
                      className="py-2 rounded-lg bg-orange-950 hover:bg-orange-900 border border-orange-600 text-orange-200 font-bold"
                    >
                      ☕ 疲労蓄積
                    </button>
                  </div>
                  {pendingEmergency !== "none" && (
                    <button
                      onClick={() => {
                        setPendingEmergency("none");
                        setAlertMessage(null);
                      }}
                      className="w-full text-[11px] text-slate-400 hover:text-white underline"
                    >
                      割り込み予約を手動解除する
                    </button>
                  )}
                </div>

                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
                  <h3 className="text-xs font-bold text-emerald-400 uppercase tracking-wider">
                    拡張B：環境コンディション変更（次曲から反映）
                  </h3>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <select
                      value={time}
                      onChange={(e) => setTime(e.target.value as TimeKey)}
                      className="bg-slate-950 border border-slate-700 rounded-lg p-2"
                    >
                      {(Object.keys(TIME_CONFIG) as TimeKey[]).map((k) => (
                        <option key={k} value={k}>
                          {TIME_CONFIG[k].label}
                        </option>
                      ))}
                    </select>
                    <select
                      value={weather}
                      onChange={(e) => setWeather(e.target.value as WeatherKey)}
                      className="bg-slate-950 border border-slate-700 rounded-lg p-2"
                    >
                      <option value="clear">☀️ 晴れ・曇り</option>
                      <option value="rain">🌧️ 雨</option>
                      <option value="heavy">⛈️ 雪・豪雨</option>
                    </select>
                    <select
                      value={season}
                      onChange={(e) => setSeason(e.target.value as SeasonKey)}
                      className="bg-slate-950 border border-slate-700 rounded-lg p-2"
                    >
                      <option value="normal">🍃 春・秋 (補正なし)</option>
                      <option value="summer">🌻 夏 (+0.1/+0.1)</option>
                      <option value="winter">❄️ 冬 (-0.1/-0.1)</option>
                    </select>
                    <select
                      value={location}
                      onChange={(e) =>
                        setLocation(e.target.value as LocationKey)
                      }
                      className="bg-slate-950 border border-slate-700 rounded-lg p-2"
                    >
                      <option value="normal">🏙️ 市街地・通常</option>
                      <option value="sea">🏖️ 海辺 (+Refresh)</option>
                      <option value="mountain">⛰️ 山道 (+Focus)</option>
                      <option value="scenic">🌅 見晴らしのいい道</option>
                    </select>
                    <select
                      value={drive}
                      onChange={(e) => setDrive(e.target.value as DriveKey)}
                      className="col-span-2 bg-slate-950 border border-slate-700 rounded-lg p-2"
                    >
                      <option value="normal">🚗 通常走行</option>
                      <option value="jam">🚦 渋滞</option>
                      <option value="highway">🛣️ 高速道路 (BPM 100~120維持)</option>
                    </select>
                  </div>
                </div>

                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-2">
                  <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider">
                    次曲候補のスコア上位 TOP 5（{calculation.filterStatusNote}）
                  </h3>
                  <div className="divide-y divide-slate-800">
                    {calculation.ranked.map((item, idx) => (
                      <button
                        key={item.track.id}
                        onClick={() => handleManualPickFromTop5(item.track.id)}
                        className={`w-full py-2 px-2 text-left flex justify-between items-center rounded-lg text-xs ${
                          activeItem?.track.id === item.track.id
                            ? "bg-slate-800"
                            : "hover:bg-slate-800/40"
                        }`}
                      >
                        <div className="truncate pr-2">
                          <span className="text-amber-400 font-bold mr-1.5">
                            #{idx + 1}
                          </span>
                          <span className="text-white font-semibold">
                            {item.track.title}
                          </span>
                          <div className="text-[10px] text-slate-400">
                            {item.track.artist} (V:{item.track.valence.toFixed(2)}{" "}
                            E:{item.track.energy.toFixed(2)} BPM:
                            {Math.round(item.track.bpm)} / {item.track.vibe})
                          </div>
                        </div>
                        <div className="text-right font-mono shrink-0">
                          <div className="text-emerald-400 font-bold">
                            {item.total.toFixed(2)}pt
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>

                {/* 選曲スコア計算式（内部処理の可視化） */}
                {activeItem && (
                  <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <h3 className="text-xs font-bold text-cyan-400 uppercase tracking-wider">
                        🧮 選曲スコア計算式（内部処理）
                      </h3>
                      <span className="text-[11px] font-mono text-slate-400 truncate max-w-[180px]">
                        {activeItem.track.title}
                      </span>
                    </div>

                    <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 font-mono text-[11px] space-y-1.5 text-slate-300">
                      <div className="flex justify-between gap-2">
                        <span className="text-slate-400">
                          V: (1 - |{calculation.targetV.toFixed(2)} -{" "}
                          {activeItem.track.valence.toFixed(2)}|) × 3.0
                        </span>
                        <span className="text-cyan-300 font-bold shrink-0">
                          = {activeItem.breakdown.sv.toFixed(2)}
                        </span>
                      </div>

                      <div className="flex justify-between gap-2">
                        <span className="text-slate-400">
                          E: (1 - |{calculation.targetE.toFixed(2)} -{" "}
                          {activeItem.track.energy.toFixed(2)}|) × 3.0
                        </span>
                        <span className="text-cyan-300 font-bold shrink-0">
                          = {activeItem.breakdown.se.toFixed(2)}
                        </span>
                      </div>

                      <div className="flex justify-between gap-2">
                        <span className="text-slate-400">
                          BPM: 曲{Math.round(activeItem.track.bpm)} vs 目標[
                          {targetBpmDisplay}] (許容60) × 2.0
                        </span>
                        <span className="text-amber-300 font-bold shrink-0">
                          = {activeItem.breakdown.sbpm.toFixed(2)}
                        </span>
                      </div>

                      <div className="flex justify-between gap-2">
                        <span className="text-slate-400">
                          Vibe: [{activeItem.track.vibe || "-"}] vs [
                          {calculation.targetVibeLabel}]
                        </span>
                        <span className="text-emerald-300 font-bold shrink-0">
                          = +{activeItem.breakdown.svibe.toFixed(1)}
                        </span>
                      </div>

                      <div className="flex justify-between gap-2">
                        <span className="text-slate-400">
                          Inst: ({activeItem.track.instrumentalness.toFixed(2)})
                          条件判定
                        </span>
                        <span className="text-emerald-300 font-bold shrink-0">
                          = +{activeItem.breakdown.sinst.toFixed(1)}
                        </span>
                      </div>

                      <div className="border-t border-slate-800 pt-1.5 mt-1.5 flex justify-between items-center text-xs">
                        <span className="text-slate-200 font-bold">
                          合計スコア
                        </span>
                        <span className="text-emerald-400 font-extrabold">
                          {activeItem.total.toFixed(2)} / 10.00 pt
                        </span>
                      </div>
                    </div>
                  </div>
                )}
              </section>
            )}
          </div>
        )}

        {/* ====================================================
            PHASE 3: 1セット終了画面
           ==================================================== */}
        {phase === "finished" && (
          <div className="max-w-lg mx-auto bg-slate-900 border border-slate-800 rounded-2xl p-8 text-center space-y-5">
            <div className="text-4xl">✅</div>
            <h2 className="text-2xl font-bold text-white">1セット完了</h2>
            <p className="text-sm text-slate-300">
              被験者 <b>{participantId}</b> の累計記録数：
              <b>{sessionLogs.length}件</b>
            </p>
            <div className="space-y-2.5">
              <button
                onClick={() => setPhase("setup")}
                className="w-full py-3.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-bold transition"
              >
                次のシナリオ・被験者の準備画面へ戻る
              </button>
              <button
                onClick={handleExportCsv}
                disabled={sessionLogs.length === 0}
                className="w-full py-3 rounded-xl bg-emerald-700 hover:bg-emerald-600 disabled:bg-slate-800 text-white font-bold text-sm transition"
              >
                📥 現在の全ログをCSVダウンロード
              </button>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
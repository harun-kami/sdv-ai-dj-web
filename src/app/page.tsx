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
type LocationKey = "normal" | "sea" | "mountain";
type DriveKey = "normal" | "jam" | "highway";
type EmergencyKey = "none" | "drowsy" | "brake" | "fatigue";
type Phase = "setup" | "running" | "finished";

type HistoryItem = {
  trackId: string;
  isoStep: number;
  emergency: EmergencyKey;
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
  location: LocationKey;
  drive_mode: DriveKey;
  emergency: EmergencyKey;
  iso_step: number;
  target_valence: number;
  target_energy: number;
  target_bpm: number;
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
    location: "normal",
    drive: "normal",
  },
];

// ==========================================
// PDF & C# 準拠マスタデータ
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
    desc: "V:0.5~1.0 / E:0.5~0.9 / BPM>100 / ボーカル推奨",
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
    bpm: 115,
    instRule: (i) => i < 0.5,
    vibe: "Refresh",
  },
  party: {
    label: "盛り上がり",
    v: 0.85,
    e: 0.85,
    bpm: 140,
    instRule: (i) => i < 0.3,
    vibe: "Party",
  },
  focus: {
    label: "集中・眠気覚まし",
    v: 0.5,
    e: 0.75,
    bpm: 125,
    instRule: (i) => i > 0.6,
    vibe: "Focus",
  },
  emotional: {
    label: "エモい・浸りたい",
    v: 0.35,
    e: 0.4,
    bpm: 85,
    instRule: (i) => i < 0.5,
    vibe: "Emotional",
  },
  auto: {
    label: "おまかせ",
  },
};

const TIME_CONFIG: Record<
  TimeKey,
  { label: string; v: number; e: number; bpm: number }
> = {
  morning: { label: "朝 (6-10時)", v: 0.6, e: 0.6, bpm: 110 },
  noon: { label: "昼 (10-16時)", v: 0.5, e: 0.5, bpm: 110 },
  evening: { label: "夕方 (16-18時)", v: 0.4, e: 0.4, bpm: 90 },
  night: { label: "夜/深夜 (18-5時)", v: 0.3, e: 0.3, bpm: 75 },
};

const RATING_LABELS: Record<number, string> = {
  1: "1: 全く合っていない",
  2: "2: あまり合っていない",
  3: "3: どちらともいえない",
  4: "4: やや合っている",
  5: "5: とても合っている",
};

const EMERGENCY_LABELS: Record<Exclude<EmergencyKey, "none">, string> = {
  brake: "急ブレーキ対応（心音スロー＆Chill）",
  drowsy: "眠気検知対応（高覚醒＆アップテンポ）",
  fatigue: "疲労蓄積対応（中テンポ＆Refresh）",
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
// ターゲット値 & スコア計算ヘルパー関数
// ==========================================
function computeTargetsAndRanked(params: {
  tracks: Track[];
  who: WhoKey;
  mood: MoodKey;
  time: TimeKey;
  weather: WeatherKey;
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
    location,
    drive,
    emergency,
    isoStep,
    excludeIds,
  } = params;
  const stepZeroBased = isoStep - 1;

  // 1. 出発点（時間帯ベース）
  const baseV = TIME_CONFIG[time].v;
  const baseE = TIME_CONFIG[time].e;
  let startBpm = TIME_CONFIG[time].bpm;

  // 2. コンテキストシフト（天気・ロケーション・走行状況）
  let shiftV = 0.0;
  let shiftE = 0.0;

  if (weather === "heavy") {
    shiftV -= 0.2;
    shiftE -= 0.3;
    startBpm = Math.min(startBpm, 85);
  } else if (weather === "rain") {
    shiftV -= 0.1;
    shiftE -= 0.2;
    startBpm = 90;
  } else {
    shiftV += 0.1;
    shiftE += 0.1;
  }

  let locationVibe: string | undefined;
  if (location === "sea") {
    shiftV += 0.15;
    shiftE += 0.1;
    startBpm = 115;
    locationVibe = "Refresh";
  } else if (location === "mountain") {
    shiftV += 0.05;
    shiftE += 0.15;
    startBpm = 120;
    locationVibe = "Focus";
  }

  if (drive === "highway") {
    shiftV += 0.1;
    shiftE += 0.1;
    startBpm = 110;
  } else if (drive === "jam") {
    shiftV -= 0.2;
    shiftE += 0.2;
    startBpm = 85;
  }

  const startV = clamp(baseV + shiftV, 0.0, 1.0);
  const startE = clamp(baseE + shiftE, 0.0, 1.0);

  // 3. 到達点（Mood）
  const whoRule = WHO_CONFIG[who];
  const moodRule = MOOD_CONFIG[mood];

  const rawGoalV = mood === "auto" ? startV : moodRule.v ?? startV;
  const rawGoalE = mood === "auto" ? startE : moodRule.e ?? startE;
  const goalBpm = mood === "auto" ? startBpm : moodRule.bpm ?? startBpm;

  const goalV = clamp(rawGoalV, whoRule.vRange[0], whoRule.vRange[1]);
  const goalE = clamp(rawGoalE, whoRule.eRange[0], whoRule.eRange[1]);
  const isClipped = goalV !== rawGoalV || goalE !== rawGoalE;

  // 4. ISO原理（3曲線形補間）
  const ratio = Math.min(1.0, isoStep / ISO_STEPS);
  let rawTargetV = startV + (rawGoalV - startV) * ratio;
  let rawTargetE = startE + (rawGoalE - startE) * ratio;
  let rawTargetBpm = startBpm + (goalBpm - startBpm) * ratio;

  if (drive === "highway") {
    rawTargetE += Math.sin((stepZeroBased * Math.PI) / 2.0) * 0.15;
  }

  // 5. Whoの許容境界でクリッピング
  let targetV = clamp(rawTargetV, whoRule.vRange[0], whoRule.vRange[1]);
  let targetE = clamp(rawTargetE, whoRule.eRange[0], whoRule.eRange[1]);
  let targetBpm = clamp(rawTargetBpm, whoRule.bpmRange[0], whoRule.bpmRange[1]);

  if (drive === "highway") {
    targetBpm = 110.0 + Math.sin((stepZeroBased * Math.PI) / 2.0) * 10.0;
  }

  let targetVibe = locationVibe ?? moodRule.vibe;
  let instRule = moodRule.instRule;
  if (location === "mountain" && !instRule) {
    instRule = (i) => i < 0.4;
  }

  // 6. 割り込み対応曲のときだけパラメータを上書き
  if (emergency === "drowsy") {
    targetV = startV;
    targetE = 0.85;
    targetBpm = 135;
    instRule = (i) => i < 0.3;
    targetVibe = "Party";
  } else if (emergency === "brake") {
    targetV = clamp(startV + 0.2, 0.0, 1.0);
    targetE = clamp(startE - 0.3, 0.0, 1.0);
    targetBpm = 72;
    instRule = (i) => i > 0.5;
    targetVibe = "Chill";
  } else if (emergency === "fatigue") {
    targetV = clamp(startV + 0.1, 0.0, 1.0);
    targetE = clamp(startE + 0.15, 0.0, 1.0);
    targetBpm = clamp(targetBpm, 100, 120);
    instRule = (i) => i < 0.5;
    targetVibe = "Refresh";
  }

  const scoreTrack = (t: Track) => {
    const sv = (1.0 - Math.abs(targetV - t.valence)) * 3.0;
    const se = (1.0 - Math.abs(targetE - t.energy)) * 3.0;
    const sbpm =
      Math.max(0.0, 1.0 - Math.abs(targetBpm - t.bpm) / 60.0) * 2.0;
    const svibe =
      targetVibe && t.vibe.toLowerCase() === targetVibe.toLowerCase()
        ? 1.0
        : 0.0;
    const instMatch = instRule
      ? instRule(t.instrumentalness)
      : who === "friend" && t.instrumentalness < 0.5;
    const sinst = instMatch ? 1.0 : 0.0;
    const total = sv + se + sbpm + svibe + sinst;
    return {
      track: t,
      total,
      breakdown: { sv, se, sbpm, svibe, sinst },
    };
  };

  // 7. Whoフィルター（割り込み対応曲のときだけ一時無効化）＆ 未再生曲優先
  const whoFiltered =
    emergency !== "none"
      ? tracks
      : tracks.filter((t) => {
          const inV =
            t.valence >= whoRule.vRange[0] && t.valence <= whoRule.vRange[1];
          const inE =
            t.energy >= whoRule.eRange[0] && t.energy <= whoRule.eRange[1];
          const inBpm =
            t.bpm >= whoRule.bpmRange[0] && t.bpm <= whoRule.bpmRange[1];
          const inInst =
            whoRule.maxInst !== undefined
              ? t.instrumentalness <= whoRule.maxInst
              : true;
          return inV && inE && inBpm && inInst;
        });

  const basePool = whoFiltered.length > 0 ? whoFiltered : tracks;
  const unplayedPool = basePool.filter((t) => !excludeIds.includes(t.id));
  const pool = unplayedPool.length > 0 ? unplayedPool : basePool;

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
    targetBpm,
    targetVibe,
    isClipped,
    filteredCount: whoFiltered.length,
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

  // コンテキスト（時間帯・天気・ロケーション・走行状況）
  const [time, setTime] = useState<TimeKey>("noon");
  const [weather, setWeather] = useState<WeatherKey>("clear");
  const [location, setLocation] = useState<LocationKey>("normal");
  const [drive, setDrive] = useState<DriveKey>("normal");

  // 割り込み制御ステート
  const [pendingEmergency, setPendingEmergency] = useState<EmergencyKey>("none");
  const [alertMessage, setAlertMessage] = useState<string | null>(null);

  // ★再生履歴（C#の musicDatabase + currentTrackIndex と同じ動きを実現）
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [historyIdx, setHistoryIdx] = useState<number>(0);

  // 2タップ変更まで重複防止するための再生済みIDリスト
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

  // 2タップ（Who / Mood）が再設定されたときだけ再生済み履歴をリセット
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
    setLocation(preset.location);
    setDrive(preset.drive);
    updateTwoTap(preset.recommendedWho, preset.recommendedMood);
    setPendingEmergency("none");
    setAlertMessage(null);
  };

  // 現在表示中の履歴エントリ
  const currentEntry = history[historyIdx] || null;
  const isoStep = currentEntry?.isoStep ?? 1;
  const activeEmergency: EmergencyKey = currentEntry?.emergency ?? "none";

  // 現在のターゲット値・TOP5候補を計算
  const calculation = useMemo(
    () =>
      computeTargetsAndRanked({
        tracks,
        who,
        mood,
        time,
        weather,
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
      location,
      drive,
      activeEmergency,
      isoStep,
      playedIds,
    ]
  );

  // 現在表示中の楽曲とスコア内訳（履歴にある曲をそのまま表示）
  const activeItem = useMemo(() => {
    if (!currentEntry) return null;
    const found = tracks.find((t) => t.id === currentEntry.trackId);
    if (!found) return null;
    return calculation.scoreTrack(found);
  }, [currentEntry, tracks, calculation]);

  // ★新しい1曲をTOP5からランダム選出して履歴に追加する関数
  const appendNextRandomTrack = (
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
      location,
      drive,
      emergency: nextEmergency,
      isoStep: nextStep,
      excludeIds: currentPlayedIds,
    });
    if (res.ranked.length === 0) return null;
    const randomIdx = Math.floor(Math.random() * res.ranked.length);
    const chosen = res.ranked[randomIdx].track;
    return chosen;
  };

  // ==========================================
  // 拡張A：割り込み発火（今の曲は変えず、音声後に自動復帰＆次曲を予約）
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

  // ==========================================
  // ◀ 前の曲へ戻る（C#の BtnPrevTrack_Click と同じ：再計算せず履歴を1つ戻る）
  // ==========================================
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
  // 次の曲へ進む（履歴の先があるなら履歴を進む／先端なら新規選出）
  // ==========================================
  const goToNextTrack = (actionText: string, dbWarning: string) => {
    // 1. すでに先の履歴がある（前の曲に戻っていた）場合は、そのまま次の履歴へ進むだけ
    if (historyIdx < history.length - 1) {
      const nextIdx = historyIdx + 1;
      setHistoryIdx(nextIdx);
      setFeedbackStatus({
        type: dbWarning ? "error" : "success",
        message: `${actionText}を記録 → 履歴の${nextIdx + 1}曲目へ進みました ${dbWarning}`,
      });
      return;
    }

    // 2. 先端にいる場合：割り込み予約・割り込み復帰・通常ISO遷移を判定して1曲選出
    let nextEmergency: EmergencyKey = "none";
    let nextStep = Math.min(ISO_STEPS, isoStep + 1);
    let statusMsg = "";

    if (pendingEmergency !== "none") {
      nextEmergency = pendingEmergency;
      setPendingEmergency("none");
      statusMsg = `${actionText}を記録 → 🚨 割り込み対応曲（${EMERGENCY_LABELS[nextEmergency]}）へ切り替えました`;
    } else if (activeEmergency !== "none") {
      nextEmergency = "none";
      statusMsg = `割り込み対応曲の${actionText}を記録 → 本来の選曲軌道（${nextStep}曲目）へ復帰しました`;
    } else if (isoStep < ISO_STEPS) {
      statusMsg = `${isoStep}曲目の${actionText}を記録 → ${nextStep}曲目へ進みました`;
    } else {
      setFeedbackStatus({
        type: dbWarning ? "error" : "success",
        message: `${ISO_STEPS}曲目の${actionText}を記録しました（全3曲完了！「1セット終了」またはCSV出力を押せます） ${dbWarning}`,
      });
      return;
    }

    const nextTrack = appendNextRandomTrack(nextStep, nextEmergency, playedIds);
    if (!nextTrack) return;

    setPlayedIds((prev) =>
      prev.includes(nextTrack.id) ? prev : [...prev, nextTrack.id]
    );
    setHistory((prev) => [
      ...prev,
      { trackId: nextTrack.id, isoStep: nextStep, emergency: nextEmergency },
    ]);
    setHistoryIdx(history.length);
    setFeedbackStatus({
      type: dbWarning ? "error" : "success",
      message: `${statusMsg} ${dbWarning}`,
    });
  };

  // ==========================================
  // 評価記録 ＆ 次の曲へ
  // ==========================================
  const recordAndAdvance = async (eventType: "EVAL" | "SKIP") => {
    if (!activeItem || saving) return;
    if (eventType === "EVAL" && rating === null) return;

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
      location,
      drive_mode: drive,
      emergency: activeEmergency,
      iso_step: isoStep,
      target_valence: Number(calculation.targetV.toFixed(3)),
      target_energy: Number(calculation.targetE.toFixed(3)),
      target_bpm: Math.round(calculation.targetBpm),
      target_vibe: calculation.targetVibe ?? "",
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
            location: entry.location,
            drive_mode: entry.drive_mode,
            emergency: entry.emergency,
            iso_step: entry.iso_step,
            target_valence: entry.target_valence,
            target_energy: entry.target_energy,
            target_bpm_min: entry.target_bpm,
            target_bpm_max: entry.target_bpm,
            target_vibe: entry.target_vibe || null,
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

    setRating(null);
    setMemo("");

    const actionText =
      eventType === "EVAL" ? `評価「${entry.rating}」` : "スキップ";
    goToNextTrack(actionText, dbWarning);
    setSaving(false);
  };

  // TOP5リストから手動で曲を切り替えた場合は現在位置の履歴を差し替える
  const handleManualPickFromTop5 = (trackId: string) => {
    setHistory((prev) =>
      prev.map((item, idx) =>
        idx === historyIdx ? { ...item, trackId } : item
      )
    );
    setPlayedIds((prev) => (prev.includes(trackId) ? prev : [...prev, trackId]));
  };

  // ==========================================
  // CSV エクスポート
  // ==========================================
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

  // 実験開始（1曲目をTOP5からランダム選出して履歴にセット）
  const startExperiment = () => {
    const firstTrack = appendNextRandomTrack(1, "none", playedIds);
    if (!firstTrack) return;

    setPlayedIds((prev) =>
      prev.includes(firstTrack.id) ? prev : [...prev, firstTrack.id]
    );
    setHistory([{ trackId: firstTrack.id, isoStep: 1, emergency: "none" }]);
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
                  </div>
                  <div className="flex items-center gap-1.5">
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
                        {idx + 1}曲目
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
                      disabled={saving}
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
                      {calculation.targetE.toFixed(2)} BPM:
                      {Math.round(calculation.targetBpm)}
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
                          NOW PLAYING - {historyIdx + 1}曲目 (スコア:{" "}
                          {activeItem.total.toFixed(2)} / 10.00)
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
                          {historyIdx + 1}曲目の評価（1: 全く合っていない 〜 5: とても合っている）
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
                            : pendingEmergency !== "none"
                            ? "評価を記録して割り込み対応曲へ ➔"
                            : activeEmergency !== "none"
                            ? "評価を記録して本来の軌道へ復帰 ➔"
                            : isoStep < ISO_STEPS
                            ? "評価を記録して次の曲へ ➔"
                            : "評価を記録して3曲目完了 ✓"}
                        </button>
                        <button
                          disabled={saving}
                          onClick={() => recordAndAdvance("SKIP")}
                          className="py-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs text-slate-300 font-semibold"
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
                    拡張A：緊急割り込み（音声再生 → 今の曲継続 → 次曲で対応曲）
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
                      value={location}
                      onChange={(e) =>
                        setLocation(e.target.value as LocationKey)
                      }
                      className="bg-slate-950 border border-slate-700 rounded-lg p-2"
                    >
                      <option value="normal">🏙️ 市街地・通常</option>
                      <option value="sea">🏖️ 海辺 (+Refresh)</option>
                      <option value="mountain">⛰️ 山道 (+Focus)</option>
                    </select>
                    <select
                      value={drive}
                      onChange={(e) => setDrive(e.target.value as DriveKey)}
                      className="bg-slate-950 border border-slate-700 rounded-lg p-2"
                    >
                      <option value="normal">🚗 通常走行</option>
                      <option value="jam">🚦 渋滞</option>
                      <option value="highway">🛣️ 高速道路</option>
                    </select>
                  </div>
                </div>

                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-2">
                  <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider">
                    次曲候補のスコア上位 TOP 5（Who通過: {calculation.filteredCount}曲）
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
                            {Math.round(item.track.bpm)})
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
                          BPM: max(0, 1 - |{Math.round(calculation.targetBpm)} -{" "}
                          {Math.round(activeItem.track.bpm)}| / 60) × 2.0
                        </span>
                        <span className="text-amber-300 font-bold shrink-0">
                          = {activeItem.breakdown.sbpm.toFixed(2)}
                        </span>
                      </div>

                      <div className="flex justify-between gap-2">
                        <span className="text-slate-400">
                          Vibe: [{activeItem.track.vibe || "-"}] vs [
                          {calculation.targetVibe || "指定なし"}]
                          {location === "sea"
                            ? " (海辺加点)"
                            : location === "mountain"
                            ? " (山道加点)"
                            : ""}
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
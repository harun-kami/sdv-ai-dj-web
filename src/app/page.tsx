"use client";

import React, { useEffect, useMemo, useState } from "react";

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
type LocationKey = "normal" | "sea" | "mountain";
type DriveKey = "normal" | "jam" | "highway";
type EmergencyKey = "none" | "drowsy" | "brake" | "fatigue";
type Phase = "setup" | "running" | "finished";

const ISO_STEPS = 3;

// ==========================================
// 実験シナリオ定義（5セットの対照実験）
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
  purpose: string;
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
    purpose: "標準状態での3曲遷移が綺麗に決まるかの基準データ",
  },
  {
    id: "exp1_B",
    label: "② 実験群1（環境デバフ回復）",
    videoLabel: "動画B：夜 × 雨 × 渋滞（ストップ＆ゴー）",
    recommendedWho: "alone",
    recommendedMood: "relax",
    time: "night",
    weather: "rain",
    season: "normal",
    location: "normal",
    drive: "jam",
    purpose: "雨・渋滞のマイナス補正から違和感なくリラックスへ導けるかの証明",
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
    purpose: "高速時のBPM100〜120維持＋周期ゆらぎによる運転体験向上の証明",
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
    purpose: "急ブレーキ発生時にマイルド音声＋心音スローへ強制上書きできるかの証明",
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
    purpose: "友人(明るめ縛り)×エモい(暗め)の矛盾を壁ギリギリで回避できるかの証明",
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

  // コンテキスト
  const [time, setTime] = useState<TimeKey>("noon");
  const [weather, setWeather] = useState<WeatherKey>("clear");
  const [season, setSeason] = useState<SeasonKey>("normal");
  const [location, setLocation] = useState<LocationKey>("normal");
  const [drive, setDrive] = useState<DriveKey>("normal");

  // 例外（緊急割り込み：拡張A）
  const [emergency, setEmergency] = useState<EmergencyKey>("none");
  const [emergencyAlertOpen, setEmergencyAlertOpen] = useState<boolean>(false);

  // ISO原理ステップ（1〜3曲目）＆ 再生済み曲リスト（重複防止）
  const [isoStep, setIsoStep] = useState<number>(1);
  const [playedIds, setPlayedIds] = useState<string[]>([]);
  const [selectedTrackId, setSelectedTrackId] = useState<string | null>(null);

  // DB保存状態
  const [saving, setSaving] = useState(false);
  const [savedCount, setSavedCount] = useState(0);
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

  // シナリオ選択時に環境条件を自動セット
  const applyScenario = (preset: ScenarioPreset) => {
    setScenarioId(preset.id);
    setTime(preset.time);
    setWeather(preset.weather);
    setSeason(preset.season);
    setLocation(preset.location);
    setDrive(preset.drive);
    setWho(preset.recommendedWho);
    setMood(preset.recommendedMood);
    setEmergency("none");
    setEmergencyAlertOpen(false);
  };

  // ==========================================
  // C# & PDF 準拠の選曲ロジック計算
  // ==========================================
  const calculation = useMemo(() => {
    const stepZeroBased = isoStep - 1;

    // 1. 出発点（Step 2 時間帯ベース）
    const baseV = TIME_CONFIG[time].v;
    const baseE = TIME_CONFIG[time].e;
    let startBpm = TIME_CONFIG[time].bpm;

    // 2. コンテキストシフト（Step 3）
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

    if (season === "summer") {
      shiftV += 0.1;
      shiftE += 0.1;
    } else if (season === "winter") {
      shiftV -= 0.1;
      shiftE -= 0.1;
    }

    let contextVibe: string | undefined;
    if (location === "sea") {
      shiftV += 0.15;
      shiftE += 0.1;
      startBpm = 115;
      contextVibe = "Refresh";
    } else if (location === "mountain") {
      shiftV += 0.05;
      shiftE += 0.15;
      startBpm = 120;
      contextVibe = "Focus";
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

    // Whoクリッピング後のゴール表示用
    const goalV = clamp(rawGoalV, whoRule.vRange[0], whoRule.vRange[1]);
    const goalE = clamp(rawGoalE, whoRule.eRange[0], whoRule.eRange[1]);
    const isClipped = goalV !== rawGoalV || goalE !== rawGoalE;

    // 4. ISO原理（3曲線形補間）
    const ratio = Math.min(1.0, isoStep / ISO_STEPS);
    let rawTargetV = startV + (rawGoalV - startV) * ratio;
    let rawTargetE = startE + (rawGoalE - startE) * ratio;
    let rawTargetBpm = startBpm + (goalBpm - startBpm) * ratio;

    // C#実装準拠：高速道路の周期ゆらぎ（Energy ±0.15）
    if (drive === "highway") {
      rawTargetE += Math.sin((stepZeroBased * Math.PI) / 2.0) * 0.15;
    }

    // 5. Whoの許容境界でクリッピング
    let targetV = clamp(rawTargetV, whoRule.vRange[0], whoRule.vRange[1]);
    let targetE = clamp(rawTargetE, whoRule.eRange[0], whoRule.eRange[1]);
    let targetBpm = clamp(rawTargetBpm, whoRule.bpmRange[0], whoRule.bpmRange[1]);

    // C#実装準拠：高速道路時はBPM 100~120の中で周期ゆらぎ維持
    if (drive === "highway") {
      targetBpm = 110.0 + Math.sin((stepZeroBased * Math.PI) / 2.0) * 10.0;
    }

    let targetVibe = moodRule.vibe ?? contextVibe;
    let instRule = moodRule.instRule;

    // 6. 最優先：緊急割り込み（Whoの壁も一時解除して強制上書き）
    let emergencyMessage = "";
    if (emergency === "drowsy") {
      targetV = startV;
      targetE = 0.85;
      targetBpm = 135;
      instRule = (i) => i < 0.3;
      targetVibe = "Party";
      emergencyMessage =
        "【強い警告音】眠気・注意散漫を検知しました。安全のため、覚醒を促すアップテンポな楽曲へ切り替えます。";
    } else if (emergency === "brake") {
      targetV = clamp(startV + 0.2, 0.0, 1.0);
      targetE = clamp(startE - 0.3, 0.0, 1.0);
      targetBpm = 72;
      instRule = (i) => i > 0.5;
      targetVibe = "Chill";
      emergencyMessage =
        "【マイルド音声】急ブレーキを検知しました。落ち着いて運転を続けてください。心拍数を落ち着かせるスローな楽曲へ切り替えます。";
    } else if (emergency === "fatigue") {
      targetV = clamp(startV + 0.1, 0.0, 1.0);
      targetE = clamp(startE + 0.15, 0.0, 1.0);
      targetBpm = clamp(targetBpm, 100, 120);
      instRule = (i) => i < 0.5;
      targetVibe = "Refresh";
      emergencyMessage =
        "【休憩提案音声】長時間の運転を検知しました。適度に休憩を取りましょう。疲労軽減に適した中テンポ曲へ切り替えます。";
    }

    // 7. Whoフィルター（緊急時は無効化）＆ 未再生曲優先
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
    const unplayedPool = basePool.filter((t) => !playedIds.includes(t.id));
    const pool = unplayedPool.length > 0 ? unplayedPool : basePool;

    // 8. 10点満点スコアリング（V:3 / E:3 / BPM:2 / Vibe:1 / Inst:1）
    const scored = pool
      .map((t) => {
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
      })
      .sort((a, b) => b.total - a.total);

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
      emergencyMessage,
      filteredCount: whoFiltered.length,
      ranked: scored.slice(0, 5),
    };
  }, [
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
    playedIds,
  ]);

  const activeItem =
    calculation.ranked.find((r) => r.track.id === selectedTrackId) ||
    calculation.ranked[0];

  // ==========================================
  // 拡張A：緊急割り込み発火（音楽即停止＋警告音＋音声案内）
  // ==========================================
  const triggerEmergency = (type: Exclude<EmergencyKey, "none">) => {
    setEmergency(type);
    setEmergencyAlertOpen(true);
    setSelectedTrackId(null);

    // 警告音（Web Audio API）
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

    // 音声案内（SpeechSynthesis）
    const speechMap = {
      drowsy:
        "眠気を検知しました。安全のため、覚醒を促すアップテンポな楽曲へ切り替えます。",
      brake:
        "急ブレーキを検知しました。落ち着いて運転してください。心拍数を落ち着かせるスローな楽曲へ切り替えます。",
      fatigue:
        "長時間の運転を検知しました。休憩をおすすめします。リフレッシュできる楽曲へ切り替えます。",
    };
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(speechMap[type]);
      utter.lang = "ja-JP";
      utter.rate = 1.05;
      window.speechSynthesis.speak(utter);
    }
  };

  // ==========================================
  // Supabaseへ評価保存 ＆ 自動で次の曲へ
  // ==========================================
  const handleFeedback = async (feedbackValue: 1 | 0) => {
    if (!activeItem || saving) return;

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

    if (!supabaseUrl || !supabaseKey) {
      setFeedbackStatus({
        type: "error",
        message:
          "環境変数（NEXT_PUBLIC_SUPABASE_URL / ANON_KEY）が未設定です。",
      });
      return;
    }

    setSaving(true);
    setFeedbackStatus(null);

    const payload = {
      participant_id: participantId.trim() || "P001",
      scenario_id: scenarioId,
      feedback: feedbackValue, // 1: 違和感なし, 0: 違和感あり
      who,
      mood,
      time_of_day: time,
      weather,
      season,
      location,
      drive_mode: drive,
      emergency,
      iso_step: isoStep,
      target_valence: Number(calculation.targetV.toFixed(3)),
      target_energy: Number(calculation.targetE.toFixed(3)),
      target_bpm_min: Math.round(calculation.targetBpm),
      target_bpm_max: Math.round(calculation.targetBpm),
      target_vibe: calculation.targetVibe ?? null,
      track_title: activeItem.track.title,
      track_artist: activeItem.track.artist,
      track_valence: activeItem.track.valence,
      track_energy: activeItem.track.energy,
      track_bpm: activeItem.track.bpm,
      track_vibe: activeItem.track.vibe,
      total_score: Number(activeItem.total.toFixed(2)),
      spotify_id: activeItem.track.spotifyId,
    };

    try {
      const res = await fetch(`${supabaseUrl}/rest/v1/experiment_logs`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          apikey: supabaseKey,
          Authorization: `Bearer ${supabaseKey}`,
          Prefer: "return=minimal",
        },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const errText = await res.text();
        throw new Error(errText || `HTTP ${res.status}`);
      }

      setSavedCount((c) => c + 1);
      const label = feedbackValue === 1 ? "違和感なし" : "違和感あり";

      // 再生済みリストに追加して次曲へ自動進行
      setPlayedIds((prev) => [...prev, activeItem.track.id]);
      setSelectedTrackId(null);

      if (isoStep < ISO_STEPS) {
        const nextStep = isoStep + 1;
        setIsoStep(nextStep);
        setFeedbackStatus({
          type: "success",
          message: `${isoStep}曲目の「${label}」を保存しました → ${nextStep}曲目へ進みました`,
        });
      } else {
        setFeedbackStatus({
          type: "success",
          message: `${ISO_STEPS}曲目の「${label}」を保存しました！（全${ISO_STEPS}曲の評価完了・実験終了を押せます）`,
        });
      }
    } catch (err) {
      setFeedbackStatus({
        type: "error",
        message: `保存エラー: ${
          err instanceof Error ? err.message : "不明なエラー"
        }`,
      });
    } finally {
      setSaving(false);
    }
  };

  // スキップ（未評価で次曲へ）
  const handleSkip = () => {
    if (!activeItem) return;
    setPlayedIds((prev) => [...prev, activeItem.track.id]);
    setSelectedTrackId(null);
    if (isoStep < ISO_STEPS) setIsoStep((s) => s + 1);
    setFeedbackStatus({
      type: "success",
      message: "曲をスキップして次の候補を選出しました。",
    });
  };

  // 実験開始
  const startExperiment = () => {
    setIsoStep(1);
    setPlayedIds([]);
    setSelectedTrackId(null);
    setEmergency("none");
    setEmergencyAlertOpen(false);
    setFeedbackStatus(null);
    setSavedCount(0);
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
                : `DB読込: 全${tracks.length}曲 (URI登録済: ${uriCount}曲) | 被験者: ${participantId} | 保存済: ${savedCount}件`}
            </p>
          </div>

          {phase === "running" && (
            <div className="flex items-center gap-2">
              <button
                onClick={() => setShowResearcherPanel((v) => !v)}
                className="px-3 py-1.5 rounded-lg text-xs bg-slate-800 hover:bg-slate-700 border border-slate-700"
              >
                実験者パネル{showResearcherPanel ? "隠す" : "表示"}
              </button>
              <button
                onClick={() => {
                  setEmergencyAlertOpen(false);
                  setPhase("finished");
                }}
                className="px-3 py-1.5 rounded-lg text-xs font-bold bg-rose-700 hover:bg-rose-600 text-white"
              >
                実験終了
              </button>
            </div>
          )}
        </header>

        {/* ====================================================
            PHASE 1: 実験セットアップ（被験者ID・シナリオ・2タップUI）
           ==================================================== */}
        {phase === "setup" && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* 左：実験者用シナリオ選択 */}
            <section className="lg:col-span-6 bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
              <h2 className="text-sm font-bold text-amber-400 uppercase tracking-wider">
                STEP 1. 被験者ID ＆ 実験シナリオ選択（実験者設定）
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

            {/* 右：被験者2タップUI入力 */}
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
                        onClick={() => setWho(k)}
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
                    ② 現在の気分（Mood）
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {(Object.keys(MOOD_CONFIG) as MoodKey[]).map((k) => (
                      <button
                        key={k}
                        onClick={() => setMood(k)}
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
            PHASE 2: 実験実行画面（手順書 主シーケンス＋拡張A/B）
           ==================================================== */}
        {phase === "running" && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* 左：被験者向けプレイヤー＆評価 */}
            <section
              className={
                showResearcherPanel
                  ? "lg:col-span-7 space-y-4"
                  : "lg:col-span-12 max-w-3xl mx-auto w-full space-y-4"
              }
            >
              {/* 拡張A：緊急割り込みオーバーレイ（音楽即座停止） */}
              {emergencyAlertOpen && (
                <div className="bg-rose-950 border-2 border-rose-500 rounded-2xl p-6 space-y-4 animate-pulse">
                  <div className="text-xs font-bold text-rose-300 uppercase tracking-widest">
                    🚨 拡張A：緊急イベント割り込み（再生を即座停止中）
                  </div>
                  <p className="text-base font-bold text-white">
                    {calculation.emergencyMessage}
                  </p>
                  <button
                    onClick={() => setEmergencyAlertOpen(false)}
                    className="w-full py-3 rounded-xl bg-white text-rose-950 font-extrabold hover:bg-rose-100 transition"
                  >
                    危険状態を解除し、安全対応楽曲の再生を再開する
                  </button>
                </div>
              )}

              {/* ISO 3曲ステップ進捗バー */}
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-amber-300">
                    {currentScenario.label} ｜ {WHO_CONFIG[who].label} ×{" "}
                    {MOOD_CONFIG[mood].label}
                  </div>
                  <div className="flex gap-1.5">
                    {[1, 2, 3].map((step) => (
                      <button
                        key={step}
                        onClick={() => {
                          setIsoStep(step);
                          setSelectedTrackId(null);
                        }}
                        className={`px-3 py-1 rounded-lg text-xs font-bold transition ${
                          isoStep === step
                            ? "bg-amber-500 text-slate-950"
                            : "bg-slate-800 text-slate-300 hover:bg-slate-700"
                        }`}
                      >
                        {step}曲目{step === 3 ? " (到達)" : ""}
                      </button>
                    ))}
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
                      ターゲット ({isoStep}/3)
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

              {/* 楽曲プレイヤー ＆ 評価ボタン */}
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
                {activeItem && !emergencyAlertOpen ? (
                  <>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-xs text-emerald-400 font-semibold">
                          NOW PLAYING - {isoStep}曲目 (スコア:{" "}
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
                        key={`${isoStep}-${activeItem.track.spotifyId}`}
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

                    {/* 違和感あり / なし 評価ボタン（押すと保存＆自動で次曲へ） */}
                    <div className="pt-3 border-t border-slate-800 space-y-3">
                      <div className="text-xs text-slate-300 font-semibold">
                        この曲の評価を選択してください（保存して自動で次の曲へ進みます）
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <button
                          disabled={saving}
                          onClick={() => handleFeedback(1)}
                          className="py-3.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold text-sm transition"
                        >
                          {saving ? "保存中..." : "👍 違和感がない（次へ）"}
                        </button>
                        <button
                          disabled={saving}
                          onClick={() => handleFeedback(0)}
                          className="py-3.5 px-4 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white font-bold text-sm transition"
                        >
                          {saving ? "保存中..." : "👎 違和感がある（次へ）"}
                        </button>
                      </div>

                      <button
                        onClick={handleSkip}
                        className="w-full py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs text-slate-300 font-semibold"
                      >
                        ⏭ 評価せずにスキップして次の曲へ
                      </button>

                      {feedbackStatus && (
                        <div
                          className={`text-xs px-3 py-2 rounded-lg ${
                            feedbackStatus.type === "success"
                              ? "bg-emerald-950/70 text-emerald-300 border border-emerald-700/50"
                              : "bg-rose-950/70 text-rose-300 border border-rose-700/50"
                          }`}
                        >
                          {feedbackStatus.message}
                        </div>
                      )}
                    </div>
                  </>
                ) : (
                  <div className="h-36 flex items-center justify-center text-sm text-slate-400">
                    {emergencyAlertOpen
                      ? "緊急割り込みのため再生停止中"
                      : "選曲中..."}
                  </div>
                )}
              </div>
            </section>

            {/* 右：実験実施者用コントロールパネル（拡張A・拡張B・スコア確認） */}
            {showResearcherPanel && (
              <section className="lg:col-span-5 space-y-4">
                {/* 拡張A：緊急割り込みトリガー */}
                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
                  <h3 className="text-xs font-bold text-rose-400 uppercase tracking-wider">
                    拡張A：緊急割り込みトリガー（音楽即停止＋音声）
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
                  {emergency !== "none" && (
                    <button
                      onClick={() => {
                        setEmergency("none");
                        setEmergencyAlertOpen(false);
                      }}
                      className="w-full text-[11px] text-slate-400 hover:text-white underline"
                    >
                      通常走行モードへ戻す
                    </button>
                  )}
                </div>

                {/* 拡張B：環境変化のリアルタイム変更 */}
                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
                  <h3 className="text-xs font-bold text-emerald-400 uppercase tracking-wider">
                    拡張B：環境コンディション変更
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
                      <option value="clear">晴れ・曇り</option>
                      <option value="rain">雨</option>
                      <option value="heavy">雪・豪雨</option>
                    </select>
                    <select
                      value={drive}
                      onChange={(e) => setDrive(e.target.value as DriveKey)}
                      className="bg-slate-950 border border-slate-700 rounded-lg p-2"
                    >
                      <option value="normal">通常走行</option>
                      <option value="jam">渋滞 (&lt;15km/h)</option>
                      <option value="highway">高速道路 (&gt;80km/h)</option>
                    </select>
                    <select
                      value={location}
                      onChange={(e) =>
                        setLocation(e.target.value as LocationKey)
                      }
                      className="bg-slate-950 border border-slate-700 rounded-lg p-2"
                    >
                      <option value="normal">市街地・通常</option>
                      <option value="sea">海辺</option>
                      <option value="mountain">山道</option>
                    </select>
                  </div>
                </div>

                {/* スコア上位TOP5（実験者確認用） */}
                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-2">
                  <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider">
                    現在ステップのスコア上位 TOP 5（Who通過: {calculation.filteredCount}曲）
                  </h3>
                  <div className="divide-y divide-slate-800">
                    {calculation.ranked.map((item, idx) => (
                      <button
                        key={item.track.id}
                        onClick={() => setSelectedTrackId(item.track.id)}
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
                          <div className="text-[10px] text-slate-400">
                            +{item.breakdown.svibe + item.breakdown.sinst}
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              </section>
            )}
          </div>
        )}

        {/* ====================================================
            PHASE 3: 実験終了画面（事後条件）
           ==================================================== */}
        {phase === "finished" && (
          <div className="max-w-lg mx-auto bg-slate-900 border border-slate-800 rounded-2xl p-8 text-center space-y-5">
            <div className="text-4xl">✅</div>
            <h2 className="text-2xl font-bold text-white">実験終了</h2>
            <p className="text-sm text-slate-300">
              被験者 <b>{participantId}</b>（{currentScenario.label}）の評価ログ計{" "}
              <b>{savedCount}件</b> を保存しました。
            </p>
            <button
              onClick={() => setPhase("setup")}
              className="w-full py-3.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-bold transition"
            >
              次のシナリオ・被験者の準備画面へ戻る
            </button>
          </div>
        )}
      </div>
    </main>
  );
}
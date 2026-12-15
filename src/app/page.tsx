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
  vibe: string;
  spotifyId: string | null;
};

type WhoKey = "alone" | "partner" | "friend" | "family";
type MoodKey = "relax" | "refresh" | "party" | "focus" | "emotional" | "auto";
type TimeKey = "morning" | "noon" | "evening" | "night";
type WeatherKey = "clear" | "rain" | "snow" | "heavy";
type SeasonKey = "normal" | "summer";
type LocationKey = "normal" | "sea" | "mountain" | "scenic";
type DriveKey = "normal" | "jam" | "highway";
type EmergencyKey = "none" | "drowsy" | "brake";
type FamiliarityKey = "known" | "unknown";
type Phase = "setup" | "running" | "finished";

type ContextFactor = {
  priority: number; // 1:走行状況 > 2:天気 > 3:ロケーション > 4:季節
  category: string;
  label: string;
  kind: "shift" | "zone";
  shiftV?: number;
  shiftE?: number;
  zoneV?: [number, number];
  zoneE?: [number, number];
  bpmCenter?: number;
  forceHighway?: boolean;
  vibe?: string;
};

type GateLogItem = {
  priority: number;
  category: string;
  label: string;
  status: "adopted" | "dropped" | "gated";
  reason: string;
  detail: string;
};

type LogEntry = {
  timestamp: string;
  participant_id: string;
  scenario_id: string;
  event_type: "EVAL" | "SKIP" | "FINAL_EVAL";
  rating: number | null;
  track_familiarity: FamiliarityKey | "";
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
  target_bpm_center: number;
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
const MAX_SCORE = 9.0;

// ==========================================
// 実験シナリオ定義（v19.6・全6セット）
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

const INITIAL_SCENARIOS: ScenarioPreset[] = [
  {
    id: "control_A",
    label: "① 対照群（基準）",
    videoLabel: "動画A：昼 × 晴れ × 市街地（通常走行）",
    recommendedWho: "alone",
    recommendedMood: "refresh",
    time: "noon",
    weather: "clear",
    season: "normal",
    location: "normal",
    drive: "normal",
  },
  {
    id: "exp1_B",
    label: "② 実験群1（デバフ回復）",
    videoLabel: "動画B：夜 × 雨 × 混雑（ストップ＆ゴー）",
    recommendedWho: "alone",
    recommendedMood: "refresh",
    time: "night",
    weather: "rain",
    season: "normal",
    location: "normal",
    drive: "jam",
  },
  {
    id: "exp2_C",
    label: "③ 実験群2（高速道路・疲労軽減）",
    videoLabel: "動画C：昼 × 曇り × 高速道路（一定速度）",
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
    label: "④ 実験群3（緊急・安全）",
    videoLabel: "動画D：夜 × 晴れ × 通常（※急ブレーキ発生・計4曲）",
    recommendedWho: "partner",
    recommendedMood: "emotional",
    time: "night",
    weather: "clear",
    season: "normal",
    location: "normal",
    drive: "normal",
  },
  {
    id: "exp4_E_clip",
    label: "⑤ 実験群4（UI矛盾・壁）",
    videoLabel: "動画E：昼 × 曇り × 市街地",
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
    label: "⑥ 実験群5（環境変化・Zero-UI）",
    videoLabel: "動画F：昼 × 曇り × 市街地 → 海辺（※1:30時点で海辺突入）",
    recommendedWho: "alone",
    recommendedMood: "auto",
    time: "noon",
    weather: "clear",
    season: "normal",
    location: "normal",
    drive: "normal",
  },
];

// ==========================================
// システム設計図_v19_6.xlsx 準拠マスタデータ（4軸・9点満点モデル）
// ==========================================
const WHO_CONFIG: Record<
  WhoKey,
  {
    label: string;
    vRange: [number, number];
    eRange: [number, number];
    bpmClipRange: [number, number];
    bpmFilter: (bpm: number) => boolean;
    desc: string;
  }
> = {
  alone: {
    label: "ひとり",
    vRange: [0.0, 1.0],
    eRange: [0.0, 1.0],
    bpmClipRange: [0, 300],
    bpmFilter: () => true,
    desc: "フィルターなし（好み最優先）",
  },
  partner: {
    label: "パートナー",
    vRange: [0.3, 0.7],
    eRange: [0.2, 0.7],
    bpmClipRange: [0, 139],
    bpmFilter: (b) => b < 140,
    desc: "V:0.30~0.70 / E:0.20~0.70 / BPM<140",
  },
  friend: {
    label: "友人",
    vRange: [0.5, 1.0],
    eRange: [0.4, 1.0],
    bpmClipRange: [101, 300],
    bpmFilter: (b) => b > 100,
    desc: "V:0.50~1.00 / E:0.40~1.00 / BPM>100",
  },
  family: {
    label: "グループ・家族",
    vRange: [0.4, 0.85],
    eRange: [0.3, 0.88],
    bpmClipRange: [80, 175],
    bpmFilter: (b) => b >= 80 && b <= 175,
    desc: "V:0.40~0.85 / E:0.30~0.88 / BPM:80~175",
  },
};

const MOOD_CONFIG: Record<
  MoodKey,
  {
    label: string;
    v?: number;
    e?: number;
    bpm?: number;
    vibe?: string;
  }
> = {
  relax: {
    label: "リラックス",
    v: 0.6,
    e: 0.35,
    bpm: 80,
    vibe: "Chill",
  },
  refresh: {
    label: "気分転換・爽快",
    v: 0.78,
    e: 0.8,
    bpm: 125,
    vibe: "Refresh",
  },
  party: {
    label: "盛り上がり",
    v: 0.85,
    e: 0.93,
    bpm: 170,
    vibe: "Party",
  },
  focus: {
    label: "集中・眠気覚まし",
    v: 0.58,
    e: 0.85,
    bpm: 160,
    vibe: "Focus",
  },
  emotional: {
    label: "エモい・浸りたい",
    v: 0.38,
    e: 0.52,
    bpm: 95,
    vibe: "Emotional",
  },
  auto: {
    label: "おまかせ",
  },
};

const TIME_CONFIG: Record<
  TimeKey,
  { label: string; v: number; e: number; bpmCenter: number }
> = {
  morning: { label: "朝 (6:00-9:59)", v: 0.65, e: 0.6, bpmCenter: 110 },
  noon: { label: "昼 (10:00-15:59)", v: 0.5, e: 0.5, bpmCenter: 110 },
  evening: { label: "夕方 (16:00-17:59)", v: 0.4, e: 0.4, bpmCenter: 90 },
  night: { label: "夜/深夜 (18:00-5:59)", v: 0.3, e: 0.3, bpmCenter: 80 },
};

const RATING_LABELS: Record<number, string> = {
  1: "1: 全く合っていない",
  2: "2: あまり合っていない",
  3: "3: どちらともいえない",
  4: "4: やや合っている",
  5: "5: とても合っている",
};

const FINAL_RATING_LABELS: Record<number, string> = {
  1: "1: 全く近づけなかった",
  2: "2: あまり近づけなかった",
  3: "3: どちらともいえない",
  4: "4: やや近づけた",
  5: "5: とても近づけた",
};

const EMERGENCY_LABELS: Record<Exclude<EmergencyKey, "none">, string> = {
  drowsy: "眠気・注意散漫対応（ハード抽出：E>0.80 / BPM>140）",
  brake: "急ブレーキ対応（ハード抽出：V>0.55 / E<0.35 / BPM<85 / Chill）",
};

const clamp = (val: number, min: number, max: number) =>
  Math.min(max, Math.max(min, val));

const fmtSigned = (n: number) => `${n >= 0 ? "+" : ""}${n.toFixed(2)}`;

const rollJitter = () => ({
  v: Math.random() < 0.5 ? 0.1 : -0.1,
  e: Math.random() < 0.5 ? 0.1 : -0.1,
});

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

function formatSec(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

// ==========================================
// システム設計図_v19_6.xlsx 完全準拠：
// Step 0〜4 ターゲット算出 & 4軸9点満点スコアリング（BPM比率±15%）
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
  highwayJitter: { v: number; e: number };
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
    highwayJitter,
    excludeIds,
  } = params;

  // ---------------------------------------------------
  // Step 2：主コンテキスト（時間帯）ベース設定
  // ---------------------------------------------------
  const baseV = TIME_CONFIG[time].v;
  const baseE = TIME_CONFIG[time].e;
  const baseBpmCenter = TIME_CONFIG[time].bpmCenter;

  // ---------------------------------------------------
  // Step 3：有効ゲート判定 ＆ 優先順位ソート（上位2枠抽出）
  // 優先度: ① 走行状況 > ② 天気 > ③ ロケーション > ④ 季節
  // ---------------------------------------------------
  const validFactors: ContextFactor[] = [];
  const gatedLogs: GateLogItem[] = [];

  // ① 走行状況（混雑 > 高速道路、通常走行はスルー）
  if (drive === "jam") {
    validFactors.push({
      priority: 1,
      category: "走行状況",
      label: "混雑",
      kind: "shift",
      shiftV: -0.15,
      shiftE: 0.1,
      bpmCenter: 85,
    });
  } else if (drive === "highway") {
    validFactors.push({
      priority: 1,
      category: "走行状況",
      label: "高速道路",
      kind: "shift",
      shiftV: 0,
      shiftE: 0,
      bpmCenter: 110,
      forceHighway: true,
    });
  } else {
    gatedLogs.push({
      priority: 1,
      category: "走行状況",
      label: "通常走行",
      status: "gated",
      reason: "標準状態のためスルー",
      detail: "-",
    });
  }

  // ② 天気（吹雪/豪雨 > 雪 > 雨、晴れ・曇りは標準状態のため無効）
  if (weather === "heavy") {
    validFactors.push({
      priority: 2,
      category: "天気",
      label: "吹雪/豪雨",
      kind: "shift",
      shiftV: -0.2,
      shiftE: -0.3,
      bpmCenter: 75,
    });
  } else if (weather === "snow") {
    validFactors.push({
      priority: 2,
      category: "天気",
      label: "雪",
      kind: "shift",
      shiftV: -0.15,
      shiftE: -0.25,
      bpmCenter: 80,
    });
  } else if (weather === "rain") {
    validFactors.push({
      priority: 2,
      category: "天気",
      label: "雨",
      kind: "shift",
      shiftV: -0.1,
      shiftE: -0.2,
      bpmCenter: 90,
    });
  } else {
    gatedLogs.push({
      priority: 2,
      category: "天気",
      label: "晴れ・曇り",
      status: "gated",
      reason: "標準状態のため無効",
      detail: "-",
    });
  }

  // ③ ロケーション（目標帯方式：海辺・見晴らしは夕方/夜/深夜以外かつ晴天のみ、山道は常時有効）
  const isScenicVisible =
    time !== "evening" && time !== "night" && weather === "clear";
  const locNameMap: Record<LocationKey, string> = {
    normal: "市街地・通常",
    sea: "海辺",
    mountain: "山道",
    scenic: "見晴らしのいい道",
  };
  if (location === "normal") {
    gatedLogs.push({
      priority: 3,
      category: "ロケーション",
      label: locNameMap[location],
      status: "gated",
      reason: "標準状態のためスルー",
      detail: "-",
    });
  } else if (location === "mountain") {
    validFactors.push({
      priority: 3,
      category: "ロケーション",
      label: "山道",
      kind: "zone",
      zoneV: [0.45, 0.65],
      zoneE: [0.65, 0.85],
      bpmCenter: 135,
      vibe: "Focus",
    });
  } else if (!isScenicVisible) {
    gatedLogs.push({
      priority: 3,
      category: "ロケーション",
      label: locNameMap[location],
      status: "gated",
      reason: "夕方・夜/悪天候で条件外のため無効",
      detail: "-",
    });
  } else if (location === "sea") {
    validFactors.push({
      priority: 3,
      category: "ロケーション",
      label: "海辺",
      kind: "zone",
      zoneV: [0.75, 0.95],
      zoneE: [0.8, 1.0],
      bpmCenter: 155,
      vibe: "Party",
    });
  } else if (location === "scenic") {
    validFactors.push({
      priority: 3,
      category: "ロケーション",
      label: "見晴らしのいい道",
      kind: "zone",
      zoneV: [0.6, 0.8],
      zoneE: [0.55, 0.75],
      bpmCenter: 120,
      vibe: "Refresh",
    });
  }

  // ④ 季節（夏は晴れ・曇りのみ有効）
  if (season === "summer" && weather === "clear") {
    validFactors.push({
      priority: 4,
      category: "季節",
      label: "夏(晴天)",
      kind: "shift",
      shiftV: 0.05,
      shiftE: 0.05,
    });
  } else {
    gatedLogs.push({
      priority: 4,
      category: "季節",
      label: season === "summer" ? "夏" : "春・秋・冬",
      status: "gated",
      reason:
        season === "summer"
          ? "夏は晴れ/曇り時のみ有効"
          : "補正なし（雪は天気で判定）",
      detail: "-",
    });
  }

  // 優先順位でソートして上位2枠のみ採用
  const sortedValid = [...validFactors].sort((a, b) => a.priority - b.priority);
  const appliedFactors = sortedValid.slice(0, 2);
  const droppedFactors = sortedValid.slice(2);

  const formatFactorDetail = (f: ContextFactor) => {
    if (f.forceHighway) return "BPM110(±10)固定 / V・E毎曲±0.10揺らぎ";
    if (f.kind === "zone" && f.zoneV && f.zoneE) {
      return `目標帯 V:${f.zoneV[0].toFixed(2)}~${f.zoneV[1].toFixed(
        2
      )} / E:${f.zoneE[0].toFixed(2)}~${f.zoneE[1].toFixed(2)} / BPM:${
        f.bpmCenter
      }${f.vibe ? ` / ${f.vibe}` : ""}`;
    }
    const bpmText =
      f.bpmCenter !== undefined
        ? f.category === "天気"
          ? ` / BPM:${Math.min(baseBpmCenter, f.bpmCenter)}(MIN適用)`
          : ` / BPM:${f.bpmCenter}`
        : "";
    return `シフト V:${fmtSigned(f.shiftV ?? 0)} / E:${fmtSigned(
      f.shiftE ?? 0
    )}${bpmText}`;
  };

  const gateLogs: GateLogItem[] = [
    ...appliedFactors.map((f) => ({
      priority: f.priority,
      category: f.category,
      label: f.label,
      status: "adopted" as const,
      reason: "上位2枠に採用",
      detail: formatFactorDetail(f),
    })),
    ...droppedFactors.map((f) => ({
      priority: f.priority,
      category: f.category,
      label: f.label,
      status: "dropped" as const,
      reason: "優先順位3位以下のため除外",
      detail: formatFactorDetail(f),
    })),
    ...gatedLogs,
  ].sort((a, b) => a.priority - b.priority);

  // シフト系とロケーション（目標帯）を分離して出発点を算出
  let otherShiftV = 0.0;
  let otherShiftE = 0.0;
  let locationZone: ContextFactor | null = null;
  let startBpmCenter = baseBpmCenter;
  let bpmOverridden = false;
  let hasForceHighway = false;
  let locationVibe: string | null = null;

  for (const f of appliedFactors) {
    if (f.kind === "zone") {
      locationZone = f;
    } else {
      otherShiftV += f.shiftV ?? 0;
      otherShiftE += f.shiftE ?? 0;
    }
    if (f.bpmCenter !== undefined && !bpmOverridden) {
      // 天気（雨・雪・吹雪）はベースより速くならないよう MIN(ベースBPM, 天気BPM) を適用
      startBpmCenter =
        f.category === "天気"
          ? Math.min(baseBpmCenter, f.bpmCenter)
          : f.bpmCenter;
      bpmOverridden = true;
    }
    if (f.forceHighway) hasForceHighway = true;
    if (f.vibe) locationVibe = f.vibe;
  }

  let preClampStartV = baseV + otherShiftV;
  let preClampStartE = baseE + otherShiftE;
  let locationZoneNote = "";

  // ロケーション実質目標帯ロジック
  if (locationZone && locationZone.zoneV && locationZone.zoneE) {
    const effVMin = locationZone.zoneV[0] + otherShiftV;
    const effVMax = locationZone.zoneV[1] + otherShiftV;
    const effVCenter = (effVMin + effVMax) / 2;

    const effEMin = locationZone.zoneE[0] + otherShiftE;
    const effEMax = locationZone.zoneE[1] + otherShiftE;
    const effECenter = (effEMin + effEMax) / 2;

    const vInZone = preClampStartV >= effVMin && preClampStartV <= effVMax;
    const eInZone = preClampStartE >= effEMin && preClampStartE <= effEMax;

    if (!vInZone) preClampStartV = effVCenter;
    if (!eInZone) preClampStartE = effECenter;

    locationZoneNote = `${locationZone.label}実質目標帯 V[${effVMin.toFixed(
      2
    )}~${effVMax.toFixed(2)}] E[${effEMin.toFixed(2)}~${effEMax.toFixed(
      2
    )}] → ${vInZone ? "V維持" : "V中心移動"} / ${eInZone ? "E維持" : "E中心移動"}`;
  }

  const appliedShiftLabel =
    appliedFactors.length > 0
      ? appliedFactors.map((f) => f.label).join(" + ")
      : "なし（時間帯ベースのみ）";

  // 初期出発点 Clamp：0.20〜0.90（v19.6準拠）
  const startV = clamp(preClampStartV, 0.2, 0.9);
  const startE = clamp(preClampStartE, 0.2, 0.9);

  // ---------------------------------------------------
  // Step 1：到達点（Mood）＆ 許容境界（Who）
  // ---------------------------------------------------
  const whoRule = WHO_CONFIG[who];
  const moodRule = MOOD_CONFIG[mood];

  const rawGoalV = mood === "auto" ? startV : moodRule.v ?? startV;
  const rawGoalE = mood === "auto" ? startE : moodRule.e ?? startE;
  const rawGoalBpm =
    mood === "auto" ? startBpmCenter : moodRule.bpm ?? startBpmCenter;

  const goalV = clamp(rawGoalV, whoRule.vRange[0], whoRule.vRange[1]);
  const goalE = clamp(rawGoalE, whoRule.eRange[0], whoRule.eRange[1]);
  const goalBpm = clamp(
    rawGoalBpm,
    whoRule.bpmClipRange[0],
    whoRule.bpmClipRange[1]
  );
  const isClipped =
    goalV !== rawGoalV || goalE !== rawGoalE || goalBpm !== rawGoalBpm;

  // ---------------------------------------------------
  // Step 4：ISO動的再計算（V/E/BPM すべて k/3 線形補間）＆ Whoクリッピング
  // ---------------------------------------------------
  const ratio = Math.min(1.0, isoStep / ISO_STEPS);
  const interpV = startV + (goalV - startV) * ratio;
  const interpE = startE + (goalE - startE) * ratio;
  const interpBpm = startBpmCenter + (goalBpm - startBpmCenter) * ratio;

  // 高速道路時は毎曲ランダム揺らぎ（±0.10）を加算 → 0.00〜1.00 Clamp → Whoクリップ
  const preClipTargetV = hasForceHighway
    ? clamp(interpV + highwayJitter.v, 0.0, 1.0)
    : interpV;
  const preClipTargetE = hasForceHighway
    ? clamp(interpE + highwayJitter.e, 0.0, 1.0)
    : interpE;

  let targetV = clamp(preClipTargetV, whoRule.vRange[0], whoRule.vRange[1]);
  let targetE = clamp(preClipTargetE, whoRule.eRange[0], whoRule.eRange[1]);

  // BPM：通常は中心値の比率 ±15%（Tol = BPMtarget × 0.15）、高速道路は 110 ±10（100〜120）強制固定
  let targetBpmCenter = Math.round(
    clamp(
      hasForceHighway ? 110 : interpBpm,
      whoRule.bpmClipRange[0],
      whoRule.bpmClipRange[1]
    )
  );
  let bpmTolerance = hasForceHighway ? 10 : targetBpmCenter * 0.15;
  let rawBpmMin = targetBpmCenter - bpmTolerance;
  let rawBpmMax = targetBpmCenter + bpmTolerance;
  let targetBpmMin = clamp(
    Math.round(rawBpmMin),
    whoRule.bpmClipRange[0],
    whoRule.bpmClipRange[1]
  );
  let targetBpmMax = clamp(
    Math.round(rawBpmMax),
    whoRule.bpmClipRange[0],
    whoRule.bpmClipRange[1]
  );

  // Vibe単一上書きルール（優先順位：Step.0 急ブレーキ > Step.3 ロケーション > Step.1 Mood）
  let targetVibe: string | null = locationVibe ?? moodRule.vibe ?? null;

  // ---------------------------------------------------
  // Step 0：最優先・緊急イベント処理（ハードフィルター抽出）
  // ---------------------------------------------------
  let filterStatusNote = "";
  let filteredPool: Track[] = [];
  let isEmergencyHardFilter = false;

  if (emergency === "drowsy") {
    isEmergencyHardFilter = true;
    targetV = startV;
    targetE = 0.9;
    targetBpmCenter = 160;
    bpmTolerance = 20;
    rawBpmMin = 140;
    rawBpmMax = 220;
    targetBpmMin = 140;
    targetBpmMax = 220;
    targetVibe = null;

    const strict = tracks.filter((t) => t.energy > 0.8 && t.bpm > 140);
    if (strict.length > 0) {
      filteredPool = strict;
      filterStatusNote = `Step.0 ハード抽出一致: ${strict.length}曲`;
    } else {
      filteredPool = tracks;
      filterStatusNote = "0曲回避フォールバック（最寄り曲から選出）";
    }
  } else if (emergency === "brake") {
    isEmergencyHardFilter = true;
    targetV = 0.7;
    targetE = 0.25;
    targetBpmCenter = 70;
    bpmTolerance = 15;
    rawBpmMin = 50;
    rawBpmMax = 85;
    targetBpmMin = 50;
    targetBpmMax = 85;
    targetVibe = "Chill";

    const strict = tracks.filter(
      (t) =>
        t.valence > 0.55 &&
        t.energy < 0.35 &&
        t.bpm < 85 &&
        t.vibe.toLowerCase() === "chill"
    );
    const relaxed = tracks.filter(
      (t) => t.valence > 0.55 && t.energy < 0.35 && t.bpm < 85
    );
    if (strict.length > 0) {
      filteredPool = strict;
      filterStatusNote = `Step.0 ハード抽出一致: ${strict.length}曲`;
    } else if (relaxed.length > 0) {
      filteredPool = relaxed;
      filterStatusNote = `Step.0 緩和抽出 (Vibe除外): ${relaxed.length}曲`;
    } else {
      filteredPool = tracks;
      filterStatusNote = "0曲回避フォールバック（最寄り曲から選出）";
    }
  } else {
    const whoFiltered = tracks.filter((t) => {
      const inV =
        t.valence >= whoRule.vRange[0] && t.valence <= whoRule.vRange[1];
      const inE =
        t.energy >= whoRule.eRange[0] && t.energy <= whoRule.eRange[1];
      const inBpm = whoRule.bpmFilter(t.bpm);
      return inV && inE && inBpm;
    });
    if (whoFiltered.length > 0) {
      filteredPool = whoFiltered;
      filterStatusNote = `Who通過: ${whoFiltered.length}曲`;
    } else {
      filteredPool = tracks;
      filterStatusNote = "Who緩和フォールバック（全曲対象）";
    }
  }

  // ---------------------------------------------------
  // 総合スコア計算式（v19.6準拠：4軸・9点満点）
  // (Sv×3.0) + (Se×3.0) + (Sbpm×2.0) + (Svibe×1.0)
  // ---------------------------------------------------
  const scoreTrack = (t: Track) => {
    const sv = (1.0 - Math.abs(targetV - t.valence)) * 3.0;
    const se = (1.0 - Math.abs(targetE - t.energy)) * 3.0;

    let bpmDiff = 0.0;
    if (t.bpm < rawBpmMin) bpmDiff = rawBpmMin - t.bpm;
    else if (t.bpm > rawBpmMax) bpmDiff = t.bpm - rawBpmMax;
    const sbpm = Math.max(0.0, 1.0 - bpmDiff / 60.0) * 2.0;

    const svibe =
      targetVibe && targetVibe.toLowerCase() === t.vibe.toLowerCase()
        ? 1.0
        : 0.0;

    const total = sv + se + sbpm + svibe;
    return {
      track: t,
      total,
      breakdown: { sv, se, sbpm, svibe, bpmDiff },
    };
  };

  const unplayedPool = filteredPool.filter((t) => !excludeIds.includes(t.id));
  const pool = unplayedPool.length > 0 ? unplayedPool : filteredPool;

  // Step.0 ハード抽出一致時は通常スコア計算を行わず候補プールからランダム選出用リストを返す
  const ranked =
    isEmergencyHardFilter && filteredPool.length !== tracks.length
      ? pool.map(scoreTrack).slice(0, 5)
      : pool
          .map(scoreTrack)
          .sort((a, b) => b.total - a.total)
          .slice(0, 5);

  return {
    baseV,
    baseE,
    baseBpmCenter,
    otherShiftV,
    otherShiftE,
    locationZoneNote,
    gateLogs,
    startV,
    startE,
    startBpmCenter,
    rawGoalV,
    rawGoalE,
    goalV,
    goalE,
    goalBpm,
    ratio,
    interpV,
    interpE,
    preClipTargetV,
    preClipTargetE,
    hasForceHighway,
    highwayJitter,
    bpmTolerance,
    rawBpmMin,
    rawBpmMax,
    targetV,
    targetE,
    targetBpmCenter,
    targetBpmMin,
    targetBpmMax,
    targetVibeLabel: targetVibe ?? "指定なし",
    vibeSourceNote:
      emergency === "brake"
        ? "Step.0 急ブレーキ強制"
        : locationVibe
        ? "ロケーション優先上書き"
        : moodRule.vibe
        ? "Mood設定"
        : "指定なし",
    appliedShiftLabel,
    isClipped,
    isEmergencyHardFilter,
    filterStatusNote,
    hardFilterPool: pool,
    ranked,
    scoreTrack,
  };
}

export default function Home() {
  const [tracks, setTracks] = useState<Track[]>([]);
  const [loading, setLoading] = useState(true);

  const [scenarios, setScenarios] =
    useState<ScenarioPreset[]>(INITIAL_SCENARIOS);

  const [phase, setPhase] = useState<Phase>("setup");
  const [participantId, setParticipantId] = useState<string>("P001");
  const [scenarioId, setScenarioId] = useState<string>(INITIAL_SCENARIOS[0].id);
  const [showResearcherPanel, setShowResearcherPanel] = useState<boolean>(true);
  const [calcTab, setCalcTab] = useState<"score" | "context">("score");

  // 2タップUI
  const [who, setWho] = useState<WhoKey>("alone");
  const [mood, setMood] = useState<MoodKey>("refresh");
  const lastTwoTapRef = useRef<string>("alone:refresh");

  // コンテキスト
  const [time, setTime] = useState<TimeKey>("noon");
  const [weather, setWeather] = useState<WeatherKey>("clear");
  const [season, setSeason] = useState<SeasonKey>("normal");
  const [location, setLocation] = useState<LocationKey>("normal");
  const [drive, setDrive] = useState<DriveKey>("normal");

  // 高速道路時の1曲ごとのランダム揺らぎ（±0.10）
  const [highwayJitter, setHighwayJitter] = useState<{ v: number; e: number }>({
    v: 0.1,
    e: 0.1,
  });

  // 音声再生管理（.wav用）
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isIntroPlaying, setIsIntroPlaying] = useState<boolean>(false);

  // 割り込み制御ステート
  const [pendingEmergency, setPendingEmergency] = useState<EmergencyKey>("none");
  const [activeEmergency, setActiveEmergency] = useState<EmergencyKey>("none");
  const [alertMessage, setAlertMessage] = useState<string | null>(null);

  // 完全一方通行の進行ステート
  const [currentTrackId, setCurrentTrackId] = useState<string | null>(null);
  const [isoStep, setIsoStep] = useState<number>(1);
  const [ratedCount, setRatedCount] = useState<number>(0);
  const [playedInSetCount, setPlayedInSetCount] = useState<number>(1);
  const [playedIds, setPlayedIds] = useState<string[]>([]);

  // 運営用タイマー
  const [elapsedSec, setElapsedSec] = useState<number>(0);
  const [timerRunning, setTimerRunning] = useState<boolean>(false);

  // 評価・既知/未知・ログ
  const [rating, setRating] = useState<number | null>(null);
  const [familiarity, setFamiliarity] = useState<FamiliarityKey | null>(null);
  const [memo, setMemo] = useState<string>("");
  const [finalRating, setFinalRating] = useState<number | null>(null);
  const [finalMemo, setFinalMemo] = useState<string>("");
  const [finalSaved, setFinalSaved] = useState<boolean>(false);
  const [sessionLogs, setSessionLogs] = useState<LogEntry[]>([]);
  const [saving, setSaving] = useState(false);
  const [feedbackStatus, setFeedbackStatus] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  const stopCurrentAudio = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      audioRef.current = null;
    }
    setIsIntroPlaying(false);
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
  };

  useEffect(() => {
    return () => {
      stopCurrentAudio();
    };
  }, []);

  useEffect(() => {
    if (!timerRunning) return;
    const id = setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [timerRunning]);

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
          if (isNaN(v) || isNaN(e) || isNaN(bpm)) continue;
          parsed.push({
            id: `${i}-${cols[1]}`,
            trackId: isNaN(trackId) ? i : trackId,
            title: cols[1] || "Unknown",
            artist: cols[2] || "Unknown",
            valence: v,
            energy: e,
            bpm,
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
    setActiveEmergency("none");
    setAlertMessage(null);
  };

  const shuffleScenarios = () => {
    const copy = [...scenarios];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    setScenarios(copy);
    applyScenario(copy[0]);
  };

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
        highwayJitter,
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
      highwayJitter,
      playedIds,
    ]
  );

  const activeItem = useMemo(() => {
    if (!currentTrackId) return null;
    const found = tracks.find((t) => t.id === currentTrackId);
    if (!found) return null;
    return calculation.scoreTrack(found);
  }, [currentTrackId, tracks, calculation]);

  const pickNextRandomTrack = (
    nextStep: number,
    nextEmergency: EmergencyKey,
    currentPlayedIds: string[],
    nextJitter: { v: number; e: number }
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
      highwayJitter: nextJitter,
      excludeIds: currentPlayedIds,
    });
    // Step.0 緊急割り込み（ハード抽出成功時）は抽出プール全体からランダム選出
    if (res.isEmergencyHardFilter && res.hardFilterPool.length > 0) {
      const randomIdx = Math.floor(Math.random() * res.hardFilterPool.length);
      return res.hardFilterPool[randomIdx];
    }
    if (res.ranked.length === 0) return null;
    const randomIdx = Math.floor(Math.random() * res.ranked.length);
    return res.ranked[randomIdx].track;
  };

  const toggleIntroAudio = () => {
    if (isIntroPlaying) {
      stopCurrentAudio();
      return;
    }
    stopCurrentAudio();
    const audio = new Audio("/audio/intro.wav");
    audioRef.current = audio;
    setIsIntroPlaying(true);

    audio.onended = () => {
      setIsIntroPlaying(false);
      audioRef.current = null;
    };
    audio.onerror = () => {
      setIsIntroPlaying(false);
      audioRef.current = null;
      alert(
        "public/audio/intro.wav が見つかりません。ファイル配置を確認してください。"
      );
    };
    audio.play().catch(() => {
      setIsIntroPlaying(false);
      audioRef.current = null;
    });
  };

  // Step.0 カテゴリ内優先順位：眠気(1) > 急ブレーキ(2) > 疲労(3)
  const triggerEmergency = (type: "brake" | "drowsy" | "fatigue") => {
    if (pendingEmergency === "drowsy" && type !== "drowsy") {
      setFeedbackStatus({
        type: "error",
        message:
          "※最優先の「眠気・注意散漫」が予約中のため、低優先度の割り込みは抑止されました。",
      });
      return;
    }

    const speechMap = {
      brake:
        "急ブレーキを検知しました。安全運転のため、次の曲は落ち着いた楽曲に切り替えます。",
      drowsy:
        "ふらつきを検知しました。眠気防止のため、次の曲はテンポの速い楽曲に切り替えます。",
      fatigue:
        "長時間の運転が続いています。安全のため、そろそろ休憩をとりませんか？",
    };

    const audioPathMap = {
      brake: "/audio/brake.wav",
      drowsy: "/audio/drowsy.wav",
      fatigue: "/audio/fatigue.wav",
    };

    if (type !== "fatigue") {
      setPendingEmergency(type);
    }
    setAlertMessage(speechMap[type]);
    stopCurrentAudio();

    const fallbackSpeech = () => {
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

    const audio = new Audio(audioPathMap[type]);
    audioRef.current = audio;
    audio.onended = () => {
      setAlertMessage(null);
      audioRef.current = null;
    };
    audio.onerror = () => {
      audioRef.current = null;
      fallbackSpeech();
    };
    audio.play().catch(() => {
      audioRef.current = null;
      fallbackSpeech();
    });
  };

  const postToSupabase = async (entry: LogEntry): Promise<string> => {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!supabaseUrl || !supabaseKey) return "";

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
          feedback: entry.rating !== null ? (entry.rating >= 4 ? 1 : 0) : null,
          memo: entry.track_familiarity
            ? `[${
                entry.track_familiarity === "known" ? "既知" : "未知"
              }] ${entry.memo}`.trim()
            : entry.memo || null,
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
        return `（※DB保存のみ失敗: ${errText} / ローカルCSVには記録済）`;
      }
      return "";
    } catch (err) {
      return `（※DB通信失敗: ${
        err instanceof Error ? err.message : "不明"
      } / ローカルCSVには記録済）`;
    }
  };

  const isTracksComplete =
    ratedCount >= ISO_STEPS &&
    activeEmergency === "none" &&
    pendingEmergency === "none";

  const recordAndAdvance = async (eventType: "EVAL" | "SKIP") => {
    if (!activeItem || saving || isTracksComplete) return;
    if (eventType === "EVAL" && (rating === null || familiarity === null)) return;

    setSaving(true);
    setFeedbackStatus(null);
    setTimerRunning(false);

    const entry: LogEntry = {
      timestamp: new Date().toISOString(),
      participant_id: participantId.trim() || "P001",
      scenario_id: scenarioId,
      event_type: eventType,
      rating: eventType === "EVAL" ? rating : null,
      track_familiarity: familiarity ?? "",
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
      target_bpm_center: Math.round(calculation.targetBpmCenter),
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
    const dbWarning = await postToSupabase(entry);

    setRating(null);
    setFamiliarity(null);
    setMemo("");

    const famLabel =
      entry.track_familiarity === "known"
        ? "既知"
        : entry.track_familiarity === "unknown"
        ? "未知"
        : "";
    const actionText =
      eventType === "EVAL"
        ? `評価「${entry.rating}・${famLabel}」`
        : "スキップ";

    const nextJitter = rollJitter();
    setHighwayJitter(nextJitter);

    if (eventType === "EVAL") {
      const isEmergencyTrack = activeEmergency !== "none";
      const nextRatedCount = isEmergencyTrack ? ratedCount : ratedCount + 1;
      setRatedCount(nextRatedCount);

      if (pendingEmergency !== "none") {
        const nextEmergency = pendingEmergency;
        const resumeStep = Math.min(ISO_STEPS, nextRatedCount + 1);
        setPendingEmergency("none");

        const nextTrack = pickNextRandomTrack(
          resumeStep,
          nextEmergency,
          playedIds,
          nextJitter
        );
        if (nextTrack) {
          setPlayedIds((prev) =>
            prev.includes(nextTrack.id) ? prev : [...prev, nextTrack.id]
          );
          setCurrentTrackId(nextTrack.id);
          setIsoStep(resumeStep);
          setActiveEmergency(nextEmergency);
          setPlayedInSetCount((c) => c + 1);
          setElapsedSec(0);
        }

        setFeedbackStatus({
          type: dbWarning ? "error" : "success",
          message: `${actionText}を記録 → 🚨 割り込み対応曲（カウント外）へ切り替えました（通常評価: ${nextRatedCount}/${ISO_STEPS}曲） ${dbWarning}`,
        });
        setSaving(false);
        return;
      }

      if (nextRatedCount >= ISO_STEPS) {
        setActiveEmergency("none");
        setFeedbackStatus({
          type: dbWarning ? "error" : "success",
          message: `${actionText}を記録しました！最後に「最終的に目標の気分に近づけたか」を5段階で記録してください。 ${dbWarning}`,
        });
        setSaving(false);
        return;
      }

      const nextStep = Math.min(ISO_STEPS, nextRatedCount + 1);
      const nextTrack = pickNextRandomTrack(
        nextStep,
        "none",
        playedIds,
        nextJitter
      );
      if (nextTrack) {
        setPlayedIds((prev) =>
          prev.includes(nextTrack.id) ? prev : [...prev, nextTrack.id]
        );
        setCurrentTrackId(nextTrack.id);
        setIsoStep(nextStep);
        setActiveEmergency("none");
        setPlayedInSetCount((c) => c + 1);
        setElapsedSec(0);
      }

      const statusMsg = isEmergencyTrack
        ? `割り込み対応曲の${actionText}を記録 → 本来の選曲軌道（ISO Step ${nextStep}）へ復帰しました`
        : `${actionText}を記録 → 次の曲（ISO Step ${nextStep}）へ進みました`;

      setFeedbackStatus({
        type: dbWarning ? "error" : "success",
        message: `${statusMsg}（通常評価: ${nextRatedCount}/${ISO_STEPS}曲） ${dbWarning}`,
      });
      setSaving(false);
      return;
    }

    let nextEmergency: EmergencyKey = activeEmergency;
    let statusMsg = "";

    if (pendingEmergency !== "none") {
      nextEmergency = pendingEmergency;
      setPendingEmergency("none");
      statusMsg = `スキップを記録 → 🚨 割り込み対応曲（カウント外）へ切り替えました`;
    } else if (activeEmergency !== "none") {
      statusMsg = `スキップを記録 → 割り込み対応曲の別候補を選出しました`;
    } else {
      statusMsg = `スキップを記録 → ISO Step ${isoStep} の別曲を選出しました`;
    }

    const nextTrack = pickNextRandomTrack(
      isoStep,
      nextEmergency,
      playedIds,
      nextJitter
    );
    if (nextTrack) {
      setPlayedIds((prev) =>
        prev.includes(nextTrack.id) ? prev : [...prev, nextTrack.id]
      );
      setCurrentTrackId(nextTrack.id);
      setActiveEmergency(nextEmergency);
      setPlayedInSetCount((c) => c + 1);
      setElapsedSec(0);
    }

    setFeedbackStatus({
      type: dbWarning ? "error" : "success",
      message: `${statusMsg} ${dbWarning}`,
    });
    setSaving(false);
  };

  const recordFinalEvaluation = async () => {
    if (finalRating === null || saving) return;
    setSaving(true);

    const entry: LogEntry = {
      timestamp: new Date().toISOString(),
      participant_id: participantId.trim() || "P001",
      scenario_id: scenarioId,
      event_type: "FINAL_EVAL",
      rating: finalRating,
      track_familiarity: "",
      memo: finalMemo.trim(),
      who,
      mood,
      time_of_day: time,
      weather,
      season,
      location,
      drive_mode: drive,
      emergency: "none",
      iso_step: ISO_STEPS,
      target_valence: Number(calculation.goalV.toFixed(3)),
      target_energy: Number(calculation.goalE.toFixed(3)),
      target_bpm_center: Math.round(calculation.targetBpmCenter),
      target_bpm_min: Math.round(calculation.targetBpmMin),
      target_bpm_max: Math.round(calculation.targetBpmMax),
      target_vibe: calculation.targetVibeLabel,
      track_title: "[SET_FINAL_EVAL]",
      track_artist: "",
      track_valence: 0,
      track_energy: 0,
      track_bpm: 0,
      track_vibe: "",
      total_score: 0,
      spotify_id: "",
    };

    setSessionLogs((prev) => [...prev, entry]);
    await postToSupabase(entry);

    setFinalSaved(true);
    setSaving(false);
    setAlertMessage(null);
    stopCurrentAudio();
    setPhase("finished");
  };

  const handleManualPickFromTop5 = (trackId: string) => {
    setCurrentTrackId(trackId);
    setPlayedIds((prev) => (prev.includes(trackId) ? prev : [...prev, trackId]));
    setElapsedSec(0);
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
    stopCurrentAudio();
    const firstJitter = rollJitter();
    setHighwayJitter(firstJitter);

    const firstTrack = pickNextRandomTrack(1, "none", playedIds, firstJitter);
    if (!firstTrack) return;

    setPlayedIds((prev) =>
      prev.includes(firstTrack.id) ? prev : [...prev, firstTrack.id]
    );
    setCurrentTrackId(firstTrack.id);
    setIsoStep(1);
    setRatedCount(0);
    setPlayedInSetCount(1);
    setActiveEmergency("none");
    setPendingEmergency("none");
    setAlertMessage(null);
    setRating(null);
    setFamiliarity(null);
    setMemo("");
    setFinalRating(null);
    setFinalMemo("");
    setFinalSaved(false);
    setElapsedSec(0);
    setTimerRunning(false);
    setFeedbackStatus(null);
    setPhase("running");
  };

  const currentScenario =
    scenarios.find((s) => s.id === scenarioId) || scenarios[0];
  const uriCount = useMemo(
    () => tracks.filter((t) => t.spotifyId).length,
    [tracks]
  );

  const bpmBandLabel = calculation.hasForceHighway ? "±10" : "±15%";
  const targetBpmDisplay = `${Math.round(
    calculation.targetBpmCenter
  )} (${bpmBandLabel}: ${Math.round(calculation.targetBpmMin)}~${Math.round(
    calculation.targetBpmMax
  )})`;

  const willCompleteTracksAfterThisEval =
    pendingEmergency === "none" &&
    (activeEmergency !== "none"
      ? ratedCount >= ISO_STEPS
      : ratedCount + 1 >= ISO_STEPS);

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 p-4 md:p-6">
      <div className="max-w-6xl mx-auto space-y-5">
        {/* ヘッダー */}
        <header className="flex flex-wrap items-center justify-between border-b border-slate-800 pb-4 gap-3">
          <div>
            <h1 className="text-xl md:text-2xl font-bold text-white">
              状況適応型車載BGMシステム 評価実験サイト（v19.6）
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
                    stopCurrentAudio();
                    setAlertMessage(null);
                    setTimerRunning(false);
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
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-amber-400 uppercase tracking-wider">
                  STEP 1. 被験者ID ＆ シナリオ選択（運営設定）
                </h2>
                <button
                  onClick={shuffleScenarios}
                  className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-slate-800 hover:bg-slate-700 border border-slate-700 text-amber-300"
                >
                  🎲 順序をランダムシャッフル
                </button>
              </div>

              <button
                onClick={toggleIntroAudio}
                className={`w-full py-2.5 px-3 rounded-xl text-xs font-bold border transition flex items-center justify-center gap-2 ${
                  isIntroPlaying
                    ? "bg-rose-900/70 border-rose-400 text-white animate-pulse"
                    : "bg-slate-950 hover:bg-slate-800 border-sky-500/50 text-sky-300"
                }`}
              >
                {isIntroPlaying
                  ? "⏹ 事前説明音声を停止する（再生中...）"
                  : "📢 事前説明スクリプト音声を再生する（1:16）"}
              </button>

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
                  実施するシナリオ（選ぶと環境条件・推奨UIが自動セットされます）
                </label>
                {scenarios.map((sc, idx) => (
                  <button
                    key={sc.id}
                    onClick={() => applyScenario(sc)}
                    className={`w-full p-3 rounded-xl text-left border transition ${
                      scenarioId === sc.id
                        ? "bg-amber-500/15 border-amber-400 text-white"
                        : "bg-slate-950 border-slate-800 text-slate-400 hover:border-slate-700"
                    }`}
                  >
                    <div className="font-bold text-sm">
                      <span className="text-slate-500 mr-1.5">
                        [{idx + 1}番目]
                      </span>
                      {sc.label}
                    </div>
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
                  STEP 2. 2タップUI入力（運営による代理入力）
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
            PHASE 2: 実験実行画面（完全一方通行）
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
              {alertMessage && (
                <div className="bg-rose-950 border-2 border-rose-500 rounded-2xl p-5 space-y-3 animate-pulse">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-rose-300 uppercase tracking-widest">
                      🚨 割り込み音声案内を再生中...（終了後に自動で元の画面へ戻ります）
                    </span>
                    <button
                      onClick={() => {
                        stopCurrentAudio();
                        setAlertMessage(null);
                      }}
                      className="text-xs text-rose-200 underline"
                    >
                      今すぐ閉じる
                    </button>
                  </div>
                  <p className="text-base font-bold text-white">{alertMessage}</p>
                </div>
              )}

              {pendingEmergency !== "none" && !alertMessage && (
                <div className="bg-amber-950/80 border border-amber-500 rounded-xl px-4 py-2.5 text-xs text-amber-200 font-semibold">
                  ⏳ 割り込み予約中：今の曲の評価後、カウント外の割り込み曲「
                  {EMERGENCY_LABELS[pendingEmergency]}」を1曲挟んでから元の軌道へ戻ります。
                </div>
              )}
              {activeEmergency !== "none" && (
                <div className="bg-rose-950/80 border border-rose-500 rounded-xl px-4 py-2.5 text-xs text-rose-200 font-semibold">
                  🚨 割り込み対応曲を再生中（3曲カウント外：{EMERGENCY_LABELS[activeEmergency]}
                  ）※この曲の次は自動で本来のISO軌道に戻ります。
                </div>
              )}

              {/* ISO 3曲ステップ進捗バー ＆ 運営用タイマー */}
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-amber-300">
                    {currentScenario.label} ｜ {WHO_CONFIG[who].label} ×{" "}
                    {MOOD_CONFIG[mood].label}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    {activeEmergency !== "none" ? (
                      <span className="px-2.5 py-1 rounded-lg bg-rose-900/80 text-rose-200 font-bold">
                        🚨 割り込み対応（カウント外）
                      </span>
                    ) : (
                      <span className="px-2.5 py-1 rounded-lg bg-slate-800 text-slate-300 font-mono">
                        ISO Step {isoStep} / {ISO_STEPS}
                      </span>
                    )}
                    <span className="px-2.5 py-1 rounded-lg bg-emerald-900/80 text-emerald-300 font-bold">
                      通常評価: {ratedCount} / {ISO_STEPS}曲
                    </span>
                  </div>
                </div>

                {/* 運営用 30秒 / 1分30秒タイマー */}
                <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs">
                  <div className="flex items-center gap-2 font-mono">
                    <span className="text-slate-400">⏱ 経過時間:</span>
                    <span
                      className={`font-bold text-sm ${
                        elapsedSec >= 90
                          ? "text-emerald-400"
                          : elapsedSec >= 30
                          ? "text-sky-400"
                          : "text-white"
                      }`}
                    >
                      {formatSec(elapsedSec)}
                    </span>
                    <span className="text-[10px] text-slate-500">
                      (合図OK: 0:30〜 / 1番目安: 1:30)
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => setTimerRunning((v) => !v)}
                      className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-white font-semibold"
                    >
                      {timerRunning ? "⏸ 停止" : "▶ 計測"}
                    </button>
                    <button
                      onClick={() => {
                        setTimerRunning(false);
                        setElapsedSec(0);
                      }}
                      className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300"
                    >
                      ↺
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
                    <div className="text-[10px] text-slate-500">
                      BPM:{Math.round(calculation.startBpmCenter)}
                    </div>
                  </div>
                  <div className="bg-amber-500/10 p-2 rounded-xl border border-amber-500/40">
                    <div className="text-[10px] text-amber-300">
                      {activeEmergency !== "none"
                        ? "ターゲット (ハード抽出)"
                        : `ターゲット (ISO ${isoStep}/${ISO_STEPS})`}
                    </div>
                    <div className="font-bold text-white">
                      V:{calculation.targetV.toFixed(2)} E:
                      {calculation.targetE.toFixed(2)}
                    </div>
                    <div className="text-[10px] text-amber-200">
                      BPM:{Math.round(calculation.targetBpmCenter)} ({bpmBandLabel}:{" "}
                      {Math.round(calculation.targetBpmMin)}~
                      {Math.round(calculation.targetBpmMax)})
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
                    <div className="text-[10px] text-slate-500">
                      BPM:{Math.round(calculation.goalBpm)}
                    </div>
                  </div>
                </div>

                <div className="text-[11px] text-slate-400 bg-slate-950/70 border border-slate-800/80 rounded-lg px-3 py-1.5 flex items-center justify-between gap-2">
                  <span>Step 3 採用枠（上位2枠）:</span>
                  <span className="text-sky-300 font-semibold">
                    {calculation.appliedShiftLabel}
                  </span>
                </div>
              </div>

              {/* 楽曲プレイヤー ＆ 5段階評価エリア */}
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
                {activeItem ? (
                  <>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-xs text-emerald-400 font-semibold">
                          NOW PLAYING - {playedInSetCount}曲目（
                          {activeEmergency !== "none"
                            ? "🚨 割り込み対応・カウント外"
                            : `ISO Step ${isoStep}`}
                          {" / "}
                          {activeEmergency !== "none"
                            ? "ハードフィルター抽出"
                            : `スコア: ${activeItem.total.toFixed(
                                2
                              )} / ${MAX_SCORE.toFixed(2)}`}
                          ）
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
                        key={`${playedInSetCount}-${activeItem.track.spotifyId}`}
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

                    {/* 5段階評価 ＋ 既知/未知 2択 ＋ 自由記述メモ ／ 3曲完了後はセット最終評価 */}
                    <div className="pt-3 border-t border-slate-800 space-y-3">
                      {!isTracksComplete ? (
                        <>
                          {/* ① 5段階適合度評価 */}
                          <div className="flex items-center justify-between">
                            <span className="text-xs text-slate-300 font-semibold">
                              ① この曲の評価（状況・空気感に合っていたか：1〜5）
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

                          {/* ② 既知／未知（知名度バイアス検証用） */}
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between">
                              <span className="text-xs text-slate-300 font-semibold">
                                ② この曲を知っていましたか？（必須）
                              </span>
                              {familiarity !== null && (
                                <span className="text-xs text-amber-300 font-bold">
                                  {familiarity === "known"
                                    ? "既知（知っている）"
                                    : "未知（知らない）"}
                                </span>
                              )}
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                              <button
                                onClick={() => setFamiliarity("known")}
                                className={`py-2.5 rounded-xl text-xs font-bold border transition ${
                                  familiarity === "known"
                                    ? "bg-amber-500 border-white text-slate-950"
                                    : "bg-slate-950 border-slate-700 text-slate-300 hover:border-amber-400"
                                }`}
                              >
                                🎵 既知（知っている曲）
                              </button>
                              <button
                                onClick={() => setFamiliarity("unknown")}
                                className={`py-2.5 rounded-xl text-xs font-bold border transition ${
                                  familiarity === "unknown"
                                    ? "bg-indigo-500 border-white text-white"
                                    : "bg-slate-950 border-slate-700 text-slate-300 hover:border-indigo-400"
                                }`}
                              >
                                ❓ 未知（知らない曲）
                              </button>
                            </div>
                          </div>

                          <input
                            type="text"
                            value={memo}
                            onChange={(e) => setMemo(e.target.value)}
                            placeholder="自由記述メモ（評価1・2・5の理由や任意コメント）"
                            className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2.5 text-xs focus:outline-none focus:border-cyan-400"
                          />

                          <div className="grid grid-cols-3 gap-2">
                            <button
                              disabled={
                                saving || rating === null || familiarity === null
                              }
                              onClick={() => recordAndAdvance("EVAL")}
                              className="col-span-2 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-800 disabled:text-slate-500 text-white font-bold text-sm transition"
                            >
                              {saving
                                ? "記録中..."
                                : rating === null || familiarity === null
                                ? "評価(1~5)と既知/未知を選択してください"
                                : pendingEmergency !== "none"
                                ? "評価を記録して割り込み対応曲へ ➔"
                                : willCompleteTracksAfterThisEval
                                ? "評価を記録して最終評価へ ➔"
                                : activeEmergency !== "none"
                                ? "評価を記録して本来の軌道へ復帰 ➔"
                                : "評価を記録して次の曲へ ➔"}
                            </button>
                            <button
                              disabled={saving}
                              onClick={() => recordAndAdvance("SKIP")}
                              className="py-3 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-xs text-slate-300 font-semibold"
                            >
                              ⏭ 評価不能スキップ
                            </button>
                          </div>
                        </>
                      ) : (
                        <div className="bg-cyan-950/40 border border-cyan-500/50 rounded-xl p-4 space-y-3">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-cyan-300">
                              🏁 セット最終評価：最終的に目標の気分に近づけたか（1〜5）
                            </span>
                            {finalRating !== null && (
                              <span className="text-xs text-white font-bold">
                                {FINAL_RATING_LABELS[finalRating]}
                              </span>
                            )}
                          </div>

                          <div className="grid grid-cols-5 gap-2">
                            {[1, 2, 3, 4, 5].map((num) => (
                              <button
                                key={num}
                                onClick={() => setFinalRating(num)}
                                className={`py-3 rounded-xl font-bold text-lg border transition ${
                                  finalRating === num
                                    ? "bg-cyan-400 border-white text-slate-950 scale-[1.02]"
                                    : "bg-slate-950 border-slate-700 text-slate-300 hover:border-cyan-400"
                                }`}
                              >
                                {num}
                              </button>
                            ))}
                          </div>

                          <input
                            type="text"
                            value={finalMemo}
                            onChange={(e) => setFinalMemo(e.target.value)}
                            placeholder="セット全体の感想・メモ（任意）"
                            className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2.5 text-xs focus:outline-none focus:border-cyan-400"
                          />

                          <button
                            disabled={saving || finalRating === null || finalSaved}
                            onClick={recordFinalEvaluation}
                            className="w-full py-3.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:bg-slate-800 disabled:text-slate-500 text-white font-bold text-sm transition"
                          >
                            {saving
                              ? "記録中..."
                              : "✅ 最終評価を記録して1セット終了へ進む"}
                          </button>
                        </div>
                      )}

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
                    拡張A：緊急割り込み（優先度：①眠気 ＞ ②急ブレーキ ＞ ③疲労）
                  </h3>
                  <div className="grid grid-cols-3 gap-2 text-xs">
                    <button
                      onClick={() => triggerEmergency("drowsy")}
                      className="py-2 rounded-lg bg-rose-950 hover:bg-rose-900 border border-rose-600 text-rose-200 font-bold"
                    >
                      ⚠️ 眠気(1位)
                    </button>
                    <button
                      onClick={() => triggerEmergency("brake")}
                      className="py-2 rounded-lg bg-amber-950 hover:bg-amber-900 border border-amber-600 text-amber-200 font-bold"
                    >
                      🛑 急ブレーキ
                    </button>
                    <button
                      onClick={() => triggerEmergency("fatigue")}
                      className="py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-200 font-bold"
                    >
                      ☕ 疲労(音声のみ)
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
                    拡張B：環境コンディション変更（有効ゲート＆上位2枠適用）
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
                      <option value="clear">☀️ 晴れ・曇り (標準)</option>
                      <option value="rain">🌧️ 雨</option>
                      <option value="snow">🌨️ 雪</option>
                      <option value="heavy">⛈️ 吹雪・豪雨</option>
                    </select>
                    <select
                      value={season}
                      onChange={(e) => setSeason(e.target.value as SeasonKey)}
                      className="bg-slate-950 border border-slate-700 rounded-lg p-2"
                    >
                      <option value="normal">🍃 春・秋・冬 (補正なし)</option>
                      <option value="summer">🌻 夏 (晴天のみ有効)</option>
                    </select>
                    <select
                      value={location}
                      onChange={(e) =>
                        setLocation(e.target.value as LocationKey)
                      }
                      className="bg-slate-950 border border-slate-700 rounded-lg p-2"
                    >
                      <option value="normal">🏙️ 市街地・通常</option>
                      <option value="sea">🏖️ 海辺 (朝・昼晴天のみ / Party)</option>
                      <option value="scenic">
                        🌅 見晴らしのいい道 (朝・昼晴天のみ)
                      </option>
                      <option value="mountain">⛰️ 山道 (常時有効 / Focus)</option>
                    </select>
                    <select
                      value={drive}
                      onChange={(e) => setDrive(e.target.value as DriveKey)}
                      className="col-span-2 bg-slate-950 border border-slate-700 rounded-lg p-2"
                    >
                      <option value="normal">🚗 通常走行</option>
                      <option value="jam">🚦 混雑</option>
                      <option value="highway">
                        🛣️ 高速道路 (BPM110±10固定 / ±0.10揺らぎ)
                      </option>
                    </select>
                  </div>
                </div>

                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-2">
                  <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider">
                    次曲候補 TOP 5（{calculation.filterStatusNote}）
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
                            {activeEmergency !== "none"
                              ? "抽出済"
                              : `${item.total.toFixed(2)}pt`}
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>

                {/* 途中計算式パネル（タブ切り替え：スコア計算 / コンテキスト計算） */}
                {activeItem && (
                  <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800">
                        <button
                          onClick={() => setCalcTab("score")}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
                            calcTab === "score"
                              ? "bg-cyan-600 text-white"
                              : "text-slate-400 hover:text-slate-200"
                          }`}
                        >
                          🧮 スコア計算
                        </button>
                        <button
                          onClick={() => setCalcTab("context")}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
                            calcTab === "context"
                              ? "bg-sky-600 text-white"
                              : "text-slate-400 hover:text-slate-200"
                          }`}
                        >
                          🧭 コンテキスト計算
                        </button>
                      </div>
                      <span className="text-[11px] font-mono text-slate-400 truncate max-w-[140px]">
                        {calcTab === "score"
                          ? activeItem.track.title
                          : `ISO ${isoStep}/${ISO_STEPS}`}
                      </span>
                    </div>

                    {/* タブ1：4軸・9点満点スコアリング計算式 */}
                    {calcTab === "score" ? (
                      <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 font-mono text-[11px] space-y-1.5 text-slate-300">
                        {activeEmergency !== "none" ? (
                          <div className="text-rose-300 font-bold py-1">
                            ※Step 0 緊急割り込み中：通常スコア計算を行わず、ハードフィルター（
                            {EMERGENCY_LABELS[activeEmergency]}
                            ）からランダム抽出しています。
                          </div>
                        ) : (
                          <>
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
                                {activeItem.breakdown.bpmDiff === 0 ? (
                                  <>
                                    BPM: 曲{Math.round(activeItem.track.bpm)}{" "}
                                    ({bpmBandLabel}:{" "}
                                    {Math.round(calculation.targetBpmMin)}~
                                    {Math.round(calculation.targetBpmMax)}
                                    範囲内) → 1.0 × 2.0
                                  </>
                                ) : (
                                  <>
                                    BPM: 曲{Math.round(activeItem.track.bpm)}{" "}
                                    ({bpmBandLabel}:{" "}
                                    {Math.round(calculation.targetBpmMin)}~
                                    {Math.round(calculation.targetBpmMax)}から
                                    {activeItem.track.bpm <
                                    calculation.rawBpmMin
                                      ? "-"
                                      : "+"}
                                    {Number(
                                      activeItem.breakdown.bpmDiff.toFixed(1)
                                    )}
                                    ) → (1 -{" "}
                                    {Number(
                                      activeItem.breakdown.bpmDiff.toFixed(1)
                                    )}
                                    /60) × 2.0
                                  </>
                                )}
                              </span>
                              <span className="text-amber-300 font-bold shrink-0">
                                = {activeItem.breakdown.sbpm.toFixed(2)}
                              </span>
                            </div>

                            <div className="flex justify-between gap-2">
                              <span className="text-slate-400">
                                Vibe: [{activeItem.track.vibe || "-"}] vs [
                                {calculation.targetVibeLabel}] (
                                {calculation.vibeSourceNote}・重み1.0)
                              </span>
                              <span className="text-emerald-300 font-bold shrink-0">
                                = +{activeItem.breakdown.svibe.toFixed(1)}
                              </span>
                            </div>

                            <div className="border-t border-slate-800 pt-1.5 mt-1.5 flex justify-between items-center text-xs">
                              <span className="text-slate-200 font-bold">
                                合計スコア (4軸・9点満点)
                              </span>
                              <span className="text-emerald-400 font-extrabold">
                                {activeItem.total.toFixed(2)} /{" "}
                                {MAX_SCORE.toFixed(2)} pt
                              </span>
                            </div>
                          </>
                        )}
                      </div>
                    ) : (
                      /* タブ2：コンテキスト処理の途中計算式（Step 2 → Step 3 → Step 4） */
                      <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 font-mono text-[11px] space-y-2.5 text-slate-300">
                        <div>
                          <div className="text-[10px] text-sky-400 font-bold mb-0.5">
                            Step 2. 時間帯ベース ({TIME_CONFIG[time].label})
                          </div>
                          <div className="text-slate-200">
                            ベース値: V = {calculation.baseV.toFixed(2)} / E ={" "}
                            {calculation.baseE.toFixed(2)} / BPM中心:{" "}
                            {calculation.baseBpmCenter}
                          </div>
                        </div>

                        <div className="border-t border-slate-800 pt-2">
                          <div className="text-[10px] text-sky-400 font-bold mb-1.5">
                            Step 3. 有効ゲート ＆ 優先順位 (①走行＞②天気＞③ロケ＞④季節)
                          </div>
                          <div className="space-y-1.5">
                            {calculation.gateLogs.map((g) => (
                              <div
                                key={g.priority}
                                className="flex flex-wrap items-center justify-between gap-1 text-[10px] bg-slate-900/70 px-2 py-1 rounded-lg"
                              >
                                <div className="flex items-center gap-1.5">
                                  <span
                                    className={`inline-block px-1.5 py-0.5 rounded font-bold ${
                                      g.status === "adopted"
                                        ? "bg-emerald-900/80 text-emerald-300"
                                        : g.status === "dropped"
                                        ? "bg-amber-900/70 text-amber-300"
                                        : "bg-slate-800 text-slate-500"
                                    }`}
                                  >
                                    {g.status === "adopted"
                                      ? "採用"
                                      : g.status === "dropped"
                                      ? "3位以下"
                                      : "無効"}
                                  </span>
                                  <span className="text-slate-200 font-bold">
                                    {g.priority}.{g.label}
                                  </span>
                                  <span className="text-slate-500">
                                    ({g.reason})
                                  </span>
                                </div>
                                {g.status === "adopted" && (
                                  <span className="text-emerald-300 font-bold shrink-0">
                                    {g.detail}
                                  </span>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>

                        <div className="border-t border-slate-800 pt-2 space-y-0.5">
                          <div className="text-[10px] text-sky-400 font-bold">
                            出発点（初期 Clamp 0.20~0.90）
                          </div>
                          {calculation.locationZoneNote && (
                            <div className="text-[10px] text-amber-200">
                              ※{calculation.locationZoneNote}
                            </div>
                          )}
                          <div>
                            V ={" "}
                            <span className="text-white font-bold">
                              {calculation.startV.toFixed(2)}
                            </span>{" "}
                            / E ={" "}
                            <span className="text-white font-bold">
                              {calculation.startE.toFixed(2)}
                            </span>{" "}
                            / BPM中心:{" "}
                            <span className="text-white font-bold">
                              {Math.round(calculation.startBpmCenter)}
                            </span>
                          </div>
                        </div>

                        <div className="border-t border-slate-800 pt-2 space-y-0.5">
                          <div className="text-[10px] text-amber-300 font-bold">
                            Step 4. ISO線形補間 ({isoStep}/{ISO_STEPS}) ＆ Who壁
                          </div>
                          {activeEmergency !== "none" ? (
                            <div className="text-rose-300 font-bold">
                              ※Step 0 緊急割り込み中（ハードフィルター抽出・ISO一時停止）
                            </div>
                          ) : (
                            <>
                              <div>
                                V: {calculation.startV.toFixed(2)} + (
                                {calculation.goalV.toFixed(2)} -{" "}
                                {calculation.startV.toFixed(2)}) × {isoStep}/
                                {ISO_STEPS} = {calculation.interpV.toFixed(2)}
                                {calculation.hasForceHighway
                                  ? ` (揺らぎ${fmtSigned(
                                      calculation.highwayJitter.v
                                    )})`
                                  : ""}{" "}
                                →{" "}
                                <span className="text-amber-300 font-bold">
                                  {calculation.targetV.toFixed(2)}
                                </span>
                              </div>
                              <div>
                                E: {calculation.startE.toFixed(2)} + (
                                {calculation.goalE.toFixed(2)} -{" "}
                                {calculation.startE.toFixed(2)}) × {isoStep}/
                                {ISO_STEPS} = {calculation.interpE.toFixed(2)}
                                {calculation.hasForceHighway
                                  ? ` (揺らぎ${fmtSigned(
                                      calculation.highwayJitter.e
                                    )})`
                                  : ""}{" "}
                                →{" "}
                                <span className="text-amber-300 font-bold">
                                  {calculation.targetE.toFixed(2)}
                                </span>
                              </div>
                              <div className="text-slate-400">
                                BPM目標: {targetBpmDisplay}
                                {calculation.hasForceHighway
                                  ? " [高速道路強制固定]"
                                  : ""}
                                {calculation.isClipped
                                  ? " / Who壁クリッピング発動"
                                  : ""}
                              </div>
                            </>
                          )}
                        </div>
                      </div>
                    )}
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
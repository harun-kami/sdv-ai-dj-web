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
type Phase = "setup" | "running" | "finished";

type EnvState = {
  time: TimeKey;
  weather: WeatherKey;
  season: SeasonKey;
  location: LocationKey;
  drive: DriveKey;
};

type StartOverride = {
  v: number;
  e: number;
  bpm: number;
  note: string;
};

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

type ScoredTrack = {
  track: Track;
  total: number;
  breakdown: {
    sv: number;
    se: number;
    sbpm: number;
    svibe: number;
    bpmDiff: number;
  };
};

// 改修仕様書 準拠：必須30カラム（★1〜3がGoogleフォーム後結合キー）
type LogEntry = {
  session_id: string;
  scenario_num: number;
  track_order: number;
  timestamp: string;
  scenario_id: string;
  event_type: "TRACK" | "INTERRUPT" | "SKIP";
  who: WhoKey;
  mood: MoodKey;
  time_of_day: TimeKey;
  weather: WeatherKey;
  season: SeasonKey;
  location: LocationKey;
  drive_mode: DriveKey;
  emergency: EmergencyKey;
  iso_step: number;
  target_valence: number | "";
  target_energy: number | "";
  target_bpm_center: number | "";
  target_bpm_min: number | "";
  target_bpm_max: number | "";
  target_vibe: string;
  track_id: number;
  track_title: string;
  track_artist: string;
  track_valence: number;
  track_energy: number;
  track_bpm: number;
  track_vibe: string;
  total_score: number | "";
  spotify_id: string;
};

const CSV_COLUMNS: (keyof LogEntry)[] = [
  "session_id",
  "scenario_num",
  "track_order",
  "timestamp",
  "scenario_id",
  "event_type",
  "who",
  "mood",
  "time_of_day",
  "weather",
  "season",
  "location",
  "drive_mode",
  "emergency",
  "iso_step",
  "target_valence",
  "target_energy",
  "target_bpm_center",
  "target_bpm_min",
  "target_bpm_max",
  "target_vibe",
  "track_id",
  "track_title",
  "track_artist",
  "track_valence",
  "track_energy",
  "track_bpm",
  "track_vibe",
  "total_score",
  "spotify_id",
];

const ISO_STEPS = 3;
const MAX_SCORE = 9.0;
const TOTAL_EXPERIMENT_TRACKS = 17;
const SESSION_ID_REGEX = /^(YS|SS|KS|TS)[0-9]{2}$/;

const SESSION_PREFIX_OPTIONS = [
  { prefix: "YS", owner: "やまさき" },
  { prefix: "SS", owner: "さかもと" },
  { prefix: "KS", owner: "かみたに" },
  { prefix: "TS", owner: "テスト" },
] as const;

// ==========================================
// 実験シナリオ定義（v20・新5シナリオ・計17曲）
// ==========================================
type ScenarioPreset = {
  scenarioNum: number;
  id: string;
  label: string;
  expectedTracks: number;
  videoLabel: string;
  cueNote?: string;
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
    scenarioNum: 1,
    id: "control_A",
    label: "シナリオ1：対照群（基準）",
    expectedTracks: 3,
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
    scenarioNum: 2,
    id: "exp1_B",
    label: "シナリオ2：デバフ回復",
    expectedTracks: 3,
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
    scenarioNum: 3,
    id: "exp2_C_brake",
    label: "シナリオ3：緊急・安全",
    expectedTracks: 4,
    videoLabel: "動画C：昼 × 曇り × 市街地（※1:08時点で急ブレーキ発生・計4曲）",
    cueNote:
      "動画開始 1:08 で「🛑 急ブレーキ」を押下 → 2曲目に鎮静曲（INTERRUPT）を挟み、3〜4曲目でISO再開",
    recommendedWho: "friend",
    recommendedMood: "party",
    time: "noon",
    weather: "clear",
    season: "normal",
    location: "normal",
    drive: "normal",
  },
  {
    scenarioNum: 4,
    id: "exp3_D_clip",
    label: "シナリオ4：UI矛盾・壁",
    expectedTracks: 3,
    videoLabel: "動画D：夜 × 晴れ × 市街地",
    cueNote:
      "パートナー上限壁（V≦0.78 / E≦0.80 / BPM<145）で3軸クリッピング発動（操作不要）",
    recommendedWho: "partner",
    recommendedMood: "party",
    time: "night",
    weather: "clear",
    season: "normal",
    location: "normal",
    drive: "normal",
  },
  {
    scenarioNum: 5,
    id: "exp4_E_loc",
    label: "シナリオ5：環境変化・Zero-UI",
    expectedTracks: 4,
    videoLabel:
      "動画E：昼 × 晴れ × 市街地 → 海辺（※1:37時点で海辺突入・計4曲）",
    cueNote:
      "動画開始 1:37 で「🏖️ 海辺突入（リルート）」を押下 → 2〜4曲目が海辺（ISO 1/3〜3/3）に切替",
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
// ★システム設計図_v20.xlsx 準拠マスタデータ（4軸・9点満点モデル）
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
    label: "ひとり/制限なし",
    vRange: [0.0, 1.0],
    eRange: [0.0, 1.0],
    bpmClipRange: [0, 300],
    bpmFilter: () => true,
    desc: "フィルターなし（好み最優先）",
  },
  partner: {
    label: "パートナー",
    vRange: [0.25, 0.78],
    eRange: [0.2, 0.8],
    bpmClipRange: [0, 144],
    bpmFilter: (b) => b < 145,
    desc: "V:0.25~0.78 / E:0.20~0.80 / BPM<145",
  },
  friend: {
    label: "友人",
    vRange: [0.4, 1.0],
    eRange: [0.35, 1.0],
    bpmClipRange: [101, 300],
    bpmFilter: (b) => b > 100,
    desc: "V:0.40~1.00 / E:0.35~1.00 / BPM>100",
  },
  family: {
    label: "グループ・家族",
    vRange: [0.35, 0.9],
    eRange: [0.25, 0.92],
    bpmClipRange: [75, 180],
    bpmFilter: (b) => b >= 75 && b <= 180,
    desc: "V:0.35~0.90 / E:0.25~0.92 / BPM:75~180",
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

const EMERGENCY_LABELS: Record<Exclude<EmergencyKey, "none">, string> = {
  drowsy: "眠気・注意散漫対応（ハード抽出：E>0.80 / BPM>140）",
  brake: "急ブレーキ対応（ハード抽出：E<0.50 / BPM<100 / Chill）",
};

const clamp = (val: number, min: number, max: number) =>
  Math.min(max, Math.max(min, val));

const fmtSigned = (n: number) => `${n >= 0 ? "+" : ""}${n.toFixed(2)}`;

const rollJitter = () => ({
  v: Math.random() < 0.5 ? 0.1 : -0.1,
  e: Math.random() < 0.5 ? 0.1 : -0.1,
});

const envEquals = (a: EnvState, b: EnvState) =>
  a.time === b.time &&
  a.weather === b.weather &&
  a.season === b.season &&
  a.location === b.location &&
  a.drive === b.drive;

// 日本時間（JST / UTC+9）生成ユーティリティ
function getJstParts(date = new Date()) {
  const jst = new Date(date.getTime() + 9 * 60 * 60 * 1000);
  const yyyy = jst.getUTCFullYear();
  const mm = String(jst.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(jst.getUTCDate()).padStart(2, "0");
  const hh = String(jst.getUTCHours()).padStart(2, "0");
  const mi = String(jst.getUTCMinutes()).padStart(2, "0");
  const ss = String(jst.getUTCSeconds()).padStart(2, "0");
  return { yyyy, mm, dd, hh, mi, ss };
}

function formatJstIso(date = new Date()): string {
  const { yyyy, mm, dd, hh, mi, ss } = getJstParts(date);
  return `${yyyy}-${mm}-${dd}T${hh}:${mi}:${ss}+09:00`;
}

function formatJstFileStamp(date = new Date()): string {
  const { yyyy, mm, dd, hh, mi } = getJstParts(date);
  return `${yyyy}-${mm}-${dd}_${hh}${mi}`;
}

function incrementSessionId(id: string): string {
  const m = id.match(/^(YS|SS|KS|TS)([0-9]{2})$/);
  if (!m) return id;
  const nextNum = Math.min(99, parseInt(m[2], 10) + 1);
  return `${m[1]}${String(nextNum).padStart(2, "0")}`;
}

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

function csvEscape(val: string | number | boolean | null | undefined): string {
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
// Step 2 & Step 3 評価（スタート値と採用要因の抽出）
// ==========================================
function evaluateEnvironment(env: EnvState) {
  const { time, weather, season, location, drive } = env;
  const baseV = TIME_CONFIG[time].v;
  const baseE = TIME_CONFIG[time].e;
  const baseBpmCenter = TIME_CONFIG[time].bpmCenter;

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
      reason: "標準状態のためスルー",
      detail: "-",
    });
  }

  // ③ ロケーション（海辺・見晴らしは朝/昼かつ晴れ/曇りのみ有効、山道は常時有効）
  const isScenicVisible =
    (time === "morning" || time === "noon") && weather === "clear";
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
          : "標準状態のためスルー",
      detail: "-",
    });
  }

  const sortedValid = [...validFactors].sort((a, b) => a.priority - b.priority);
  const appliedFactors = sortedValid.slice(0, 2);
  const droppedFactors = sortedValid.slice(2);

  const formatFactorDetail = (f: ContextFactor) => {
    if (f.forceHighway) return "BPM110(±10%:99~121)固定 / V・E毎曲±0.10揺らぎ";
    if (f.kind === "zone" && f.zoneV && f.zoneE) {
      return `ターゲット帯 V:${f.zoneV[0].toFixed(2)}~${f.zoneV[1].toFixed(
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

  let otherShiftV = 0.0;
  let otherShiftE = 0.0;
  let locationZone: ContextFactor | null = null;
  let priorityBpm = baseBpmCenter;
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
      priorityBpm =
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

    locationZoneNote = `${locationZone.label}実質ターゲット帯 V[${effVMin.toFixed(
      2
    )}~${effVMax.toFixed(2)}] E[${effEMin.toFixed(2)}~${effEMax.toFixed(
      2
    )}] → ${vInZone ? "V維持" : "V中心移動"} / ${eInZone ? "E維持" : "E中心移動"}`;
  }

  const appliedShiftLabel =
    appliedFactors.length > 0
      ? appliedFactors.map((f) => f.label).join(" + ")
      : "なし（時間帯ベースのみ）";

  // 初期スタート値 Clamp：0.20〜0.90（v20準拠）
  const autoStartV = clamp(preClampStartV, 0.2, 0.9);
  const autoStartE = clamp(preClampStartE, 0.2, 0.9);

  return {
    baseV,
    baseE,
    baseBpmCenter,
    otherShiftV,
    otherShiftE,
    locationZone,
    locationZoneNote,
    gateLogs,
    appliedShiftLabel,
    hasForceHighway,
    locationVibe,
    autoStartV,
    autoStartE,
    priorityBpm,
  };
}

// ==========================================
// 途中環境変化リルート算出（アルゴリズム設計・実行フロー ルール①②準拠）
// ==========================================
function computeRerouteStart(params: {
  oldEnv: EnvState;
  newEnv: EnvState;
  who: WhoKey;
  mood: MoodKey;
  currentTargetV: number;
  currentTargetE: number;
  currentTargetBpm: number;
  inMaintainPhase: boolean;
}): StartOverride | null {
  const {
    oldEnv,
    newEnv,
    who,
    mood,
    currentTargetV,
    currentTargetE,
    currentTargetBpm,
    inMaintainPhase,
  } = params;

  if (oldEnv.time !== newEnv.time) {
    return null;
  }

  const oldEval = evaluateEnvironment(oldEnv);
  const newEval = evaluateEnvironment(newEnv);
  const whoRule = WHO_CONFIG[who];
  const moodRule = MOOD_CONFIG[mood];

  let nextStartV = currentTargetV;
  let nextStartE = currentTargetE;
  const notes: string[] = [];

  const deltaV = newEval.otherShiftV - oldEval.otherShiftV;
  const deltaE = newEval.otherShiftE - oldEval.otherShiftE;

  if (deltaV !== 0 || deltaE !== 0) {
    if (mood === "auto") {
      nextStartV = newEval.baseV + newEval.otherShiftV;
      nextStartE = newEval.baseE + newEval.otherShiftE;
      notes.push("おまかせシフト再計算");
    } else {
      const goalV = clamp(
        moodRule.v ?? nextStartV,
        whoRule.vRange[0],
        whoRule.vRange[1]
      );
      const goalE = clamp(
        moodRule.e ?? nextStartE,
        whoRule.eRange[0],
        whoRule.eRange[1]
      );
      const isShiftReleased =
        Math.abs(newEval.otherShiftV) < Math.abs(oldEval.otherShiftV) ||
        Math.abs(newEval.otherShiftE) < Math.abs(oldEval.otherShiftE);

      if (inMaintainPhase && isShiftReleased) {
        nextStartV = goalV;
        nextStartE = goalE;
        notes.push("維持フェーズ中・ゴール値維持");
      } else {
        let candV = currentTargetV + deltaV;
        let candE = currentTargetE + deltaE;
        if (isShiftReleased) {
          if (
            (currentTargetV <= goalV && candV > goalV) ||
            (currentTargetV >= goalV && candV < goalV)
          ) {
            candV = goalV;
          }
          if (
            (currentTargetE <= goalE && candE > goalE) ||
            (currentTargetE >= goalE && candE < goalE)
          ) {
            candE = goalE;
          }
        }
        nextStartV = candV;
        nextStartE = candE;
        notes.push(
          `差分リルート(V:${fmtSigned(deltaV)} / E:${fmtSigned(deltaE)})`
        );
      }
    }
  }

  const oldLocLabel = oldEval.locationZone?.label ?? null;
  const newLocLabel = newEval.locationZone?.label ?? null;

  if (
    newEval.locationZone &&
    newEval.locationZone.zoneV &&
    newEval.locationZone.zoneE
  ) {
    if (newLocLabel !== oldLocLabel || deltaV !== 0 || deltaE !== 0) {
      const effVMin = newEval.locationZone.zoneV[0] + newEval.otherShiftV;
      const effVMax = newEval.locationZone.zoneV[1] + newEval.otherShiftV;
      const effVCenter = (effVMin + effVMax) / 2;

      const effEMin = newEval.locationZone.zoneE[0] + newEval.otherShiftE;
      const effEMax = newEval.locationZone.zoneE[1] + newEval.otherShiftE;
      const effECenter = (effEMin + effEMax) / 2;

      const vIn = nextStartV >= effVMin && nextStartV <= effVMax;
      const eIn = nextStartE >= effEMin && nextStartE <= effEMax;

      if (!vIn) nextStartV = effVCenter;
      if (!eIn) nextStartE = effECenter;
      notes.push(`${newEval.locationZone.label}実質ターゲット帯リルート`);
    }
  } else if (oldLocLabel && !newLocLabel) {
    if (mood === "auto") {
      nextStartV = newEval.autoStartV;
      nextStartE = newEval.autoStartE;
      notes.push("ロケーション離脱→通常環境へ復帰");
    } else {
      notes.push("ロケーション離脱→現在地維持でゴール継続");
    }
  }

  const nextStartBpm =
    newEval.priorityBpm !== oldEval.priorityBpm
      ? newEval.priorityBpm
      : Math.round(currentTargetBpm);

  return {
    v: clamp(nextStartV, 0.0, 1.0),
    e: clamp(nextStartE, 0.0, 1.0),
    bpm: nextStartBpm,
    note: notes.join(" / ") || "副コンテキストリルート",
  };
}

// ==========================================
// ★システム設計図_v20.xlsx 完全準拠：
// Step 0〜4 ターゲット算出 & 4軸9点満点スコアリング
// ==========================================
function computeTargetsAndRanked(params: {
  tracks: Track[];
  who: WhoKey;
  mood: MoodKey;
  env: EnvState;
  emergency: EmergencyKey;
  isoStep: number;
  highwayJitter: { v: number; e: number };
  excludeIds: string[];
  startOverride?: StartOverride | null;
}) {
  const {
    tracks,
    who,
    mood,
    env,
    emergency,
    isoStep,
    highwayJitter,
    excludeIds,
    startOverride = null,
  } = params;

  const envEval = evaluateEnvironment(env);

  const startV = startOverride ? startOverride.v : envEval.autoStartV;
  const startE = startOverride ? startOverride.e : envEval.autoStartE;
  const startBpmCenter = startOverride
    ? startOverride.bpm
    : envEval.priorityBpm;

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

  const ratio = Math.min(1.0, isoStep / ISO_STEPS);
  const interpV = startV + (goalV - startV) * ratio;
  const interpE = startE + (goalE - startE) * ratio;
  const interpBpm = startBpmCenter + (goalBpm - startBpmCenter) * ratio;

  const preClipTargetV = envEval.hasForceHighway
    ? clamp(interpV + highwayJitter.v, 0.0, 1.0)
    : interpV;
  const preClipTargetE = envEval.hasForceHighway
    ? clamp(interpE + highwayJitter.e, 0.0, 1.0)
    : interpE;

  let targetV = clamp(preClipTargetV, whoRule.vRange[0], whoRule.vRange[1]);
  let targetE = clamp(preClipTargetE, whoRule.eRange[0], whoRule.eRange[1]);

  // BPM：通常は比率 ±15%、高速道路は中心110・比率 ±10%（99〜121）強制固定
  let targetBpmCenter = Math.round(
    clamp(
      envEval.hasForceHighway ? 110 : interpBpm,
      whoRule.bpmClipRange[0],
      whoRule.bpmClipRange[1]
    )
  );
  let bpmTolerance = envEval.hasForceHighway
    ? targetBpmCenter * 0.1
    : targetBpmCenter * 0.15;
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

  let targetVibe: string | null = envEval.locationVibe ?? moodRule.vibe ?? null;

  // Step 0：最優先・例外/安全処理（ハードフィルター抽出）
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
    targetV = startV; // Valence不問
    targetE = 0.35;
    targetBpmCenter = 80;
    bpmTolerance = 20;
    rawBpmMin = 50;
    rawBpmMax = 100;
    targetBpmMin = 50;
    targetBpmMax = 100;
    targetVibe = "Chill";

    const strict = tracks.filter(
      (t) =>
        t.energy < 0.5 &&
        t.bpm < 100 &&
        t.vibe.toLowerCase() === "chill"
    );
    const relaxed = tracks.filter((t) => t.energy < 0.5 && t.bpm < 100);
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

  const scoreTrack = (t: Track): ScoredTrack => {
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

  const ranked =
    isEmergencyHardFilter && filteredPool.length !== tracks.length
      ? pool.map(scoreTrack).slice(0, 5)
      : pool
          .map(scoreTrack)
          .sort((a, b) => b.total - a.total)
          .slice(0, 5);

  return {
    baseV: envEval.baseV,
    baseE: envEval.baseE,
    baseBpmCenter: envEval.baseBpmCenter,
    otherShiftV: envEval.otherShiftV,
    otherShiftE: envEval.otherShiftE,
    locationZoneNote: envEval.locationZoneNote,
    gateLogs: envEval.gateLogs,
    startOverrideNote: startOverride?.note ?? "",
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
    hasForceHighway: envEval.hasForceHighway,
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
        : envEval.locationVibe
        ? "ロケーション優先上書き"
        : moodRule.vibe
        ? "Mood設定"
        : "指定なし",
    appliedShiftLabel: envEval.appliedShiftLabel,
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
  const [sessionId, setSessionId] = useState<string>("YS01");
  const activeSessionIdRef = useRef<string>("YS01");
  const [scenarioId, setScenarioId] = useState<string>(INITIAL_SCENARIOS[0].id);
  const [showResearcherPanel, setShowResearcherPanel] = useState<boolean>(true);
  const [calcTab, setCalcTab] = useState<"score" | "context">("score");

  // 2タップUI
  const [who, setWho] = useState<WhoKey>("alone");
  const [mood, setMood] = useState<MoodKey>("refresh");

  // 現在曲の環境（activeEnv）と、次曲へ反映する予約環境（pendingEnv）
  const [activeEnv, setActiveEnv] = useState<EnvState>({
    time: "noon",
    weather: "clear",
    season: "normal",
    location: "normal",
    drive: "normal",
  });
  const [pendingEnv, setPendingEnv] = useState<EnvState>({
    time: "noon",
    weather: "clear",
    season: "normal",
    location: "normal",
    drive: "normal",
  });
  const [startOverride, setStartOverride] = useState<StartOverride | null>(
    null
  );
  const [isReroutedTrack, setIsReroutedTrack] = useState<boolean>(false);

  // 高速道路時の1曲ごとのランダム揺らぎ（±0.10）
  const [highwayJitter, setHighwayJitter] = useState<{ v: number; e: number }>({
    v: 0.1,
    e: 0.1,
  });

  // 事前説明音声再生管理（.wav用）
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isIntroPlaying, setIsIntroPlaying] = useState<boolean>(false);

  // 割り込み制御ステート（音声オフ・通知バナーのみ）
  const alertTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [pendingEmergency, setPendingEmergency] =
    useState<EmergencyKey>("none");
  const [activeEmergency, setActiveEmergency] = useState<EmergencyKey>("none");
  const [alertMessage, setAlertMessage] = useState<string | null>(null);

  // 進行ステート（playedIdsは同一セッション内で全シナリオ横断で保持）
  const [currentTrackId, setCurrentTrackId] = useState<string | null>(null);
  const [isoStep, setIsoStep] = useState<number>(1);
  const [ratedCount, setRatedCount] = useState<number>(0);
  const [trackOrder, setTrackOrder] = useState<number>(1);
  const [playedIds, setPlayedIds] = useState<string[]>([]);

  // 運営用タイマー
  const [elapsedSec, setElapsedSec] = useState<number>(0);
  const [timerRunning, setTimerRunning] = useState<boolean>(false);

  // ログ（1セッション単位で独立管理）
  const [sessionLogs, setSessionLogs] = useState<LogEntry[]>([]);
  const [completedScenarios, setCompletedScenarios] = useState<string[]>([]);
  const [csvExportedThisSession, setCsvExportedThisSession] =
    useState<boolean>(false);
  const [saving, setSaving] = useState(false);
  const [feedbackStatus, setFeedbackStatus] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  const normalizedSessionId = sessionId.trim().toUpperCase();
  const isSessionIdValid = SESSION_ID_REGEX.test(normalizedSessionId);

  const clearAlertTimer = () => {
    if (alertTimerRef.current) {
      clearTimeout(alertTimerRef.current);
      alertTimerRef.current = null;
    }
  };

  const stopCurrentAudio = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      audioRef.current = null;
    }
    setIsIntroPlaying(false);
  };

  useEffect(() => {
    return () => {
      stopCurrentAudio();
      clearAlertTimer();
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

  // 同一セッション内ではWho/Mood変更時もplayedIdsをリセットしない（17曲重複防止）
  const updateTwoTap = (nextWho: WhoKey, nextMood: MoodKey) => {
    setWho(nextWho);
    setMood(nextMood);
  };

  const applyScenario = (preset: ScenarioPreset) => {
    clearAlertTimer();
    const nextEnv: EnvState = {
      time: preset.time,
      weather: preset.weather,
      season: preset.season,
      location: preset.location,
      drive: preset.drive,
    };
    setScenarioId(preset.id);
    setActiveEnv(nextEnv);
    setPendingEnv(nextEnv);
    setStartOverride(null);
    setIsReroutedTrack(false);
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

  const applySessionPrefix = (prefix: string) => {
    const digits = sessionId.replace(/[^0-9]/g, "").slice(0, 2) || "01";
    setSessionId(`${prefix}${digits.padStart(2, "0")}`);
  };

  // 現在セッションの除外対象ID（playedIds ＋ 記録済ログのtrack_idの和集合で二重ガード）
  const sessionExcludedIds = useMemo(() => {
    const loggedTrackIds = new Set(
      sessionLogs
        .filter((l) => l.session_id === normalizedSessionId)
        .map((l) => l.track_id)
    );
    const loggedInternalIds = tracks
      .filter((t) => loggedTrackIds.has(t.trackId))
      .map((t) => t.id);
    return Array.from(new Set([...playedIds, ...loggedInternalIds]));
  }, [playedIds, sessionLogs, normalizedSessionId, tracks]);

  const calculation = useMemo(
    () =>
      computeTargetsAndRanked({
        tracks,
        who,
        mood,
        env: activeEnv,
        emergency: activeEmergency,
        isoStep,
        highwayJitter,
        excludeIds: sessionExcludedIds,
        startOverride,
      }),
    [
      tracks,
      who,
      mood,
      activeEnv,
      activeEmergency,
      isoStep,
      highwayJitter,
      sessionExcludedIds,
      startOverride,
    ]
  );

  const activeItem = useMemo(() => {
    if (!currentTrackId) return null;
    const found = tracks.find((t) => t.id === currentTrackId);
    if (!found) return null;
    return calculation.scoreTrack(found);
  }, [currentTrackId, tracks, calculation]);

  const hasPendingEnvChange = !envEquals(activeEnv, pendingEnv);

  const pickNextRandomTrack = (opts: {
    nextEnv: EnvState;
    nextStep: number;
    nextEmergency: EmergencyKey;
    currentPlayedIds: string[];
    nextJitter: { v: number; e: number };
    nextOverride: StartOverride | null;
  }) => {
    const res = computeTargetsAndRanked({
      tracks,
      who,
      mood,
      env: opts.nextEnv,
      emergency: opts.nextEmergency,
      isoStep: opts.nextStep,
      highwayJitter: opts.nextJitter,
      excludeIds: opts.currentPlayedIds,
      startOverride: opts.nextOverride,
    });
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

  // Step.0 緊急割り込み予約（音声は別画面の動画側で再生するためUI側は音声オフ）
  const triggerEmergency = (type: "brake" | "drowsy" | "fatigue") => {
    if (pendingEmergency === "drowsy" && type !== "drowsy") {
      setFeedbackStatus({
        type: "error",
        message:
          "※最優先の「眠気・注意散漫」が予約中のため、低優先度の割り込みは抑止されました。",
      });
      return;
    }

    const noticeMap = {
      brake:
        "急ブレーキを検知しました。次の曲から鎮静曲（E<0.50 / BPM<100 / Chill）へ切り替えます。",
      drowsy:
        "眠気・ふらつきを検知しました。次の曲から覚醒曲（E>0.80 / BPM>140）へ切り替えます。",
      fatigue:
        "疲労蓄積（長時間運転）を検知しました。曲調変更は行わず現在の選曲を維持します。",
    };

    if (type !== "fatigue") {
      setPendingEmergency(type);
    }
    setAlertMessage(noticeMap[type]);
    clearAlertTimer();
    alertTimerRef.current = setTimeout(() => {
      setAlertMessage(null);
      alertTimerRef.current = null;
    }, 3500);
  };

  // ワンタップ海辺突入（シナリオ5：1:37用）
  const triggerSeaEntry = () => {
    setPendingEnv((prev) => ({ ...prev, location: "sea" }));
    setAlertMessage(
      "🏖️ 海辺エリア突入を予約しました。今の曲のあと、海辺（V:0.75~0.95 / E:0.80~1.00 / BPM:155 / Party）でISO 1/3からリルートします。"
    );
    clearAlertTimer();
    alertTimerRef.current = setTimeout(() => {
      setAlertMessage(null);
      alertTimerRef.current = null;
    }, 3500);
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
          participant_id: entry.session_id,
          scenario_id: `${entry.scenario_num}_${entry.scenario_id}`,
          rating: null,
          feedback: null,
          memo: `order:${entry.track_order}|${entry.event_type}|jst:${entry.timestamp}`,
          who: entry.who,
          mood: entry.mood,
          time_of_day: entry.time_of_day,
          weather: entry.weather,
          season: entry.season,
          location: entry.location,
          drive_mode: entry.drive_mode,
          emergency: entry.emergency,
          iso_step: entry.iso_step,
          target_valence:
            entry.target_valence === "" ? null : entry.target_valence,
          target_energy:
            entry.target_energy === "" ? null : entry.target_energy,
          target_bpm_min:
            entry.target_bpm_min === "" ? null : entry.target_bpm_min,
          target_bpm_max:
            entry.target_bpm_max === "" ? null : entry.target_bpm_max,
          target_vibe: entry.target_vibe || null,
          track_title: entry.track_title,
          track_artist: entry.track_artist,
          track_valence: entry.track_valence,
          track_energy: entry.track_energy,
          track_bpm: entry.track_bpm,
          track_vibe: entry.track_vibe,
          total_score: entry.total_score === "" ? null : entry.total_score,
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

  const currentScenario =
    scenarios.find((s) => s.id === scenarioId) || scenarios[0];

  const willFinishScenarioAfterPlay =
    pendingEmergency === "none" &&
    !hasPendingEnvChange &&
    (activeEmergency !== "none"
      ? ratedCount >= ISO_STEPS
      : ratedCount + 1 >= ISO_STEPS);

  const recordAndAdvance = async (action: "ADVANCE" | "SKIP") => {
    if (!activeItem || saving) return;

    setSaving(true);
    setFeedbackStatus(null);
    setTimerRunning(false);

    const isEmergencyTrack = activeEmergency !== "none";
    const eventType: LogEntry["event_type"] =
      action === "SKIP"
        ? "SKIP"
        : isEmergencyTrack
        ? "INTERRUPT"
        : "TRACK";

    // ハードフィルター抽出曲（INTERRUPT）は通常スコア計算を行わないため、
    // ターゲット数値とtotal_scoreを空欄にして平均値汚染を防ぐ
    const entry: LogEntry = {
      session_id: normalizedSessionId || "YS01",
      scenario_num: currentScenario.scenarioNum,
      track_order: trackOrder,
      timestamp: formatJstIso(),
      scenario_id: currentScenario.id,
      event_type: eventType,
      who,
      mood,
      time_of_day: activeEnv.time,
      weather: activeEnv.weather,
      season: activeEnv.season,
      location: activeEnv.location,
      drive_mode: activeEnv.drive,
      emergency: activeEmergency,
      iso_step: isEmergencyTrack ? 0 : isoStep,
      target_valence: isEmergencyTrack
        ? ""
        : Number(calculation.targetV.toFixed(3)),
      target_energy: isEmergencyTrack
        ? ""
        : Number(calculation.targetE.toFixed(3)),
      target_bpm_center: isEmergencyTrack
        ? ""
        : Math.round(calculation.targetBpmCenter),
      target_bpm_min: isEmergencyTrack
        ? ""
        : Math.round(calculation.targetBpmMin),
      target_bpm_max: isEmergencyTrack
        ? ""
        : Math.round(calculation.targetBpmMax),
      target_vibe:
        activeEmergency === "drowsy"
          ? ""
          : activeEmergency === "brake"
          ? "Chill"
          : calculation.targetVibeLabel,
      track_id: activeItem.track.trackId,
      track_title: activeItem.track.title,
      track_artist: activeItem.track.artist,
      track_valence: activeItem.track.valence,
      track_energy: activeItem.track.energy,
      track_bpm: activeItem.track.bpm,
      track_vibe: activeItem.track.vibe,
      total_score: isEmergencyTrack
        ? ""
        : Number(activeItem.total.toFixed(2)),
      spotify_id: activeItem.track.spotifyId ?? "",
    };

    // 現在の曲も確実に除外リストへ含めた上で次曲を選出する
    const nextExcludeIds = Array.from(
      new Set([...sessionExcludedIds, activeItem.track.id])
    );

    setSessionLogs((prev) => [...prev, entry]);
    setCsvExportedThisSession(false);
    const dbWarning = await postToSupabase(entry);

    const nextJitter = rollJitter();
    setHighwayJitter(nextJitter);

    if (action === "ADVANCE") {
      const nextRatedCount = isEmergencyTrack ? ratedCount : ratedCount + 1;

      // ① 緊急割り込み予約あり → 次曲にカウント外（INTERRUPT）を1曲挟む
      if (pendingEmergency !== "none") {
        const nextEmergency = pendingEmergency;
        const resumeStep = Math.min(ISO_STEPS, nextRatedCount + 1);
        setPendingEmergency("none");
        setRatedCount(nextRatedCount);

        const nextTrack = pickNextRandomTrack({
          nextEnv: activeEnv,
          nextStep: resumeStep,
          nextEmergency,
          currentPlayedIds: nextExcludeIds,
          nextJitter,
          nextOverride: startOverride,
        });
        if (nextTrack) {
          setPlayedIds((prev) =>
            Array.from(new Set([...prev, activeItem.track.id, nextTrack.id]))
          );
          setCurrentTrackId(nextTrack.id);
          setIsoStep(resumeStep);
          setActiveEmergency(nextEmergency);
          setTrackOrder((o) => o + 1);
          setElapsedSec(0);
        }

        setFeedbackStatus({
          type: dbWarning ? "error" : "success",
          message: `曲順#${trackOrder}を記録 → 🚨 割り込み対応曲（曲順#${
            trackOrder + 1
          } / INTERRUPT）へ切り替えました ${dbWarning}`,
        });
        setSaving(false);
        return;
      }

      // ② 環境変化予約あり → 次曲からリルート（ISO 1/3 開始）
      if (hasPendingEnvChange) {
        const nextOverride = computeRerouteStart({
          oldEnv: activeEnv,
          newEnv: pendingEnv,
          who,
          mood,
          currentTargetV: calculation.targetV,
          currentTargetE: calculation.targetE,
          currentTargetBpm: calculation.targetBpmCenter,
          inMaintainPhase: nextRatedCount >= ISO_STEPS,
        });

        const nextTrack = pickNextRandomTrack({
          nextEnv: pendingEnv,
          nextStep: 1,
          nextEmergency: "none",
          currentPlayedIds: nextExcludeIds,
          nextJitter,
          nextOverride,
        });

        setActiveEnv(pendingEnv);
        setStartOverride(nextOverride);
        setIsReroutedTrack(true);
        setRatedCount(0);
        setIsoStep(1);
        setActiveEmergency("none");

        if (nextTrack) {
          setPlayedIds((prev) =>
            Array.from(new Set([...prev, activeItem.track.id, nextTrack.id]))
          );
          setCurrentTrackId(nextTrack.id);
          setTrackOrder((o) => o + 1);
          setElapsedSec(0);
        }

        setFeedbackStatus({
          type: dbWarning ? "error" : "success",
          message: `曲順#${trackOrder}を記録 → 🧭 環境変化リルート（曲順#${
            trackOrder + 1
          } / ISO 1/3）を開始しました ${dbWarning}`,
        });
        setSaving(false);
        return;
      }

      // ③ シナリオ規定曲数完了（ISO 3/3 消化）
      if (nextRatedCount >= ISO_STEPS) {
        setPlayedIds((prev) =>
          Array.from(new Set([...prev, activeItem.track.id]))
        );
        setRatedCount(nextRatedCount);
        setActiveEmergency("none");
        setCompletedScenarios((prev) =>
          prev.includes(currentScenario.id)
            ? prev
            : [...prev, currentScenario.id]
        );
        clearAlertTimer();
        setAlertMessage(null);
        setSaving(false);
        setPhase("finished");
        return;
      }

      // ④ 通常遷移
      const nextStep = Math.min(ISO_STEPS, nextRatedCount + 1);
      setRatedCount(nextRatedCount);

      const nextTrack = pickNextRandomTrack({
        nextEnv: activeEnv,
        nextStep,
        nextEmergency: "none",
        currentPlayedIds: nextExcludeIds,
        nextJitter,
        nextOverride: startOverride,
      });

      if (nextTrack) {
        setPlayedIds((prev) =>
          Array.from(new Set([...prev, activeItem.track.id, nextTrack.id]))
        );
        setCurrentTrackId(nextTrack.id);
        setIsoStep(nextStep);
        setActiveEmergency("none");
        setTrackOrder((o) => o + 1);
        setElapsedSec(0);
      }

      const statusMsg = isEmergencyTrack
        ? `割り込み曲（#${trackOrder}）を記録 → 本来のISO軌道（#${
            trackOrder + 1
          } / Step ${nextStep}/${ISO_STEPS}）へ復帰しました`
        : `曲順#${trackOrder}を記録 → 次の曲（#${
            trackOrder + 1
          } / ISO Step ${nextStep}/${ISO_STEPS}）へ進みました`;

      setFeedbackStatus({
        type: dbWarning ? "error" : "success",
        message: `${statusMsg} ${dbWarning}`,
      });
      setSaving(false);
      return;
    }

    // SKIP（曲変更：track_order・isoStepは維持して別候補を再選出）
    let nextEmergency: EmergencyKey = activeEmergency;
    let statusMsg = "";

    if (pendingEmergency !== "none") {
      nextEmergency = pendingEmergency;
      setPendingEmergency("none");
      statusMsg = "スキップを記録 → 🚨 割り込み対応曲へ切り替えました";
    } else if (activeEmergency !== "none") {
      statusMsg = "スキップを記録 → 割り込み対応曲の別候補を選出しました";
    } else {
      statusMsg = `スキップを記録 → ISO Step ${isoStep} の別候補を再選出しました（曲順#${trackOrder}維持）`;
    }

    const nextTrack = pickNextRandomTrack({
      nextEnv: activeEnv,
      nextStep: isoStep,
      nextEmergency,
      currentPlayedIds: nextExcludeIds,
      nextJitter,
      nextOverride: startOverride,
    });
    if (nextTrack) {
      setPlayedIds((prev) =>
        Array.from(new Set([...prev, activeItem.track.id, nextTrack.id]))
      );
      setCurrentTrackId(nextTrack.id);
      setActiveEmergency(nextEmergency);
      setElapsedSec(0);
    }

    setFeedbackStatus({
      type: dbWarning ? "error" : "success",
      message: `${statusMsg} ${dbWarning}`,
    });
    setSaving(false);
  };

  const handleManualPickFromTop5 = (trackId: string) => {
    setCurrentTrackId(trackId);
    setPlayedIds((prev) => (prev.includes(trackId) ? prev : [...prev, trackId]));
    setElapsedSec(0);
  };

  // 本採用ログ（TRACK / INTERRUPT のみ・現在セッションIDに限定して累積混入を防止）
  const currentSessionPlayLogs = useMemo(
    () =>
      sessionLogs.filter(
        (l) =>
          l.session_id === normalizedSessionId &&
          (l.event_type === "TRACK" || l.event_type === "INTERRUPT")
      ),
    [sessionLogs, normalizedSessionId]
  );

  const otherSessionLogsCount = useMemo(
    () =>
      sessionLogs.filter((l) => l.session_id !== normalizedSessionId).length,
    [sessionLogs, normalizedSessionId]
  );

  const exportLogsToCsv = (rowsToExport: LogEntry[], suffix = "") => {
    if (rowsToExport.length === 0) return;
    const rows = [
      CSV_COLUMNS.join(","),
      ...rowsToExport.map((row) =>
        CSV_COLUMNS.map((col) => csvEscape(row[col])).join(",")
      ),
    ];
    const bom = "\uFEFF";
    const blob = new Blob([bom + rows.join("\r\n")], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `sdv_log_${
      normalizedSessionId || "YS01"
    }_${formatJstFileStamp()}${suffix}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    if (suffix === "") {
      setCsvExportedThisSession(true);
    }
  };

  const startExperiment = () => {
    if (!isSessionIdValid) return;

    // セッションIDが変わっていれば再生済み履歴をリセット、同一セッションなら全シナリオ横断で維持
    const isNewSession = activeSessionIdRef.current !== normalizedSessionId;
    activeSessionIdRef.current = normalizedSessionId;

    const keptLogs = sessionLogs.filter(
      (l) =>
        l.session_id === normalizedSessionId &&
        l.scenario_num !== currentScenario.scenarioNum
    );
    setSessionLogs(keptLogs);
    setCompletedScenarios((prev) =>
      isNewSession ? [] : prev.filter((id) => id !== currentScenario.id)
    );

    const basePlayedIds = isNewSession ? [] : playedIds;
    const loggedTrackIds = new Set(keptLogs.map((l) => l.track_id));
    const loggedInternalIds = tracks
      .filter((t) => loggedTrackIds.has(t.trackId))
      .map((t) => t.id);
    const effectiveExcludeIds = Array.from(
      new Set([...basePlayedIds, ...loggedInternalIds])
    );

    stopCurrentAudio();
    clearAlertTimer();
    const firstJitter = rollJitter();
    setHighwayJitter(firstJitter);
    setPendingEnv(activeEnv);
    setStartOverride(null);
    setIsReroutedTrack(false);

    const firstTrack = pickNextRandomTrack({
      nextEnv: activeEnv,
      nextStep: 1,
      nextEmergency: "none",
      currentPlayedIds: effectiveExcludeIds,
      nextJitter: firstJitter,
      nextOverride: null,
    });
    if (!firstTrack) return;

    setPlayedIds(Array.from(new Set([...effectiveExcludeIds, firstTrack.id])));
    setCurrentTrackId(firstTrack.id);
    setIsoStep(1);
    setRatedCount(0);
    setTrackOrder(1);
    setActiveEmergency("none");
    setPendingEmergency("none");
    setAlertMessage(null);
    setElapsedSec(0);
    setTimerRunning(false);
    setFeedbackStatus(null);
    setPhase("running");
  };

  const goToNextUnfinishedScenario = () => {
    const next = scenarios.find((s) => !completedScenarios.includes(s.id));
    if (next) {
      applyScenario(next);
    }
    setPhase("setup");
  };

  // 1セッション終了後の完全クリア（次のセッションへ進む）
  const finishAndStartNextSession = (autoIncrement: boolean) => {
    if (
      currentSessionPlayLogs.length > 0 &&
      !csvExportedThisSession &&
      !window.confirm(
        `セッション ${normalizedSessionId} のCSVをまだダウンロードしていません。\nログをクリアして次のセッションへ進みますか？`
      )
    ) {
      return;
    }
    const nextId = autoIncrement
      ? incrementSessionId(normalizedSessionId)
      : normalizedSessionId;
    activeSessionIdRef.current = nextId;
    setSessionId(nextId);
    setSessionLogs([]);
    setCompletedScenarios([]);
    setPlayedIds([]);
    setCsvExportedThisSession(false);
    applyScenario(scenarios[0]);
    setPhase("setup");
  };

  const uriCount = useMemo(
    () => tracks.filter((t) => t.spotifyId).length,
    [tracks]
  );

  const bpmBandLabel = calculation.hasForceHighway ? "±10%" : "±15%";
  const targetBpmDisplay = `${Math.round(
    calculation.targetBpmCenter
  )} (${bpmBandLabel}: ${Math.round(calculation.targetBpmMin)}~${Math.round(
    calculation.targetBpmMax
  )})`;

  const allScenariosDone = completedScenarios.length >= scenarios.length;

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 p-3 md:p-6">
      <div className="max-w-6xl mx-auto space-y-4 md:space-y-5">
        {/* ヘッダー */}
        <header className="flex flex-wrap items-center justify-between border-b border-slate-800 pb-4 gap-3">
          <div>
            <h1 className="text-lg md:text-2xl font-bold text-white">
              状況適応型車載BGMシステム 実験コンソール（v20）
            </h1>
            <p className="text-xs text-slate-400 mt-1">
              {loading
                ? "DB読込中..."
                : `DB: ${tracks.length}曲 (URI:${uriCount}) | セッションID: ${
                    normalizedSessionId || "未入力"
                  } | 記録済: ${
                    currentSessionPlayLogs.length
                  }/${TOTAL_EXPERIMENT_TRACKS}行 | 重複除外済: ${
                    sessionExcludedIds.length
                  }曲 | 完了: ${completedScenarios.length}/${
                    scenarios.length
                  }シナリオ`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => exportLogsToCsv(currentSessionPlayLogs)}
              disabled={currentSessionPlayLogs.length === 0}
              className="px-3 py-1.5 rounded-lg text-xs font-bold bg-emerald-700 hover:bg-emerald-600 disabled:bg-slate-800 disabled:text-slate-500 text-white"
            >
              📥 CSV出力 ({currentSessionPlayLogs.length}/
              {TOTAL_EXPERIMENT_TRACKS}行)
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
                    clearAlertTimer();
                    setAlertMessage(null);
                    setTimerRunning(false);
                    setPhase("finished");
                  }}
                  className="px-3 py-1.5 rounded-lg text-xs font-bold bg-rose-700 hover:bg-rose-600 text-white"
                >
                  シナリオ中断
                </button>
              </>
            )}
          </div>
        </header>

        {/* ====================================================
            PHASE 1: 実験セットアップ
           ==================================================== */}
        {phase === "setup" && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <section className="lg:col-span-6 bg-slate-900 border border-slate-800 rounded-2xl p-4 md:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-amber-400 uppercase tracking-wider">
                  STEP 1. セッションID ＆ シナリオ選択（新5本・計17曲）
                </h2>
                <button
                  onClick={shuffleScenarios}
                  className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-slate-800 hover:bg-slate-700 border border-slate-700 text-amber-300"
                >
                  🎲 順序シャッフル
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

              {/* セッションID入力（YS/SS/KS/TS + 数字2桁） */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs text-slate-300 font-semibold">
                    セッションID（Googleフォーム照合キー）
                  </label>
                  {(sessionLogs.length > 0 || playedIds.length > 0) && (
                    <button
                      onClick={() => finishAndStartNextSession(false)}
                      className="text-[11px] text-rose-400 hover:text-rose-300 underline"
                    >
                      ログ・再生履歴をクリア
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-4 gap-1.5">
                  {SESSION_PREFIX_OPTIONS.map((opt) => (
                    <button
                      key={opt.prefix}
                      onClick={() => applySessionPrefix(opt.prefix)}
                      className={`py-1.5 px-1 rounded-lg text-center border transition ${
                        normalizedSessionId.startsWith(opt.prefix)
                          ? "bg-cyan-600 border-cyan-400 text-white"
                          : "bg-slate-950 border-slate-700 text-slate-300 hover:border-slate-500"
                      }`}
                    >
                      <div className="text-xs font-bold font-mono">
                        {opt.prefix}
                      </div>
                      <div className="text-[10px] opacity-80">{opt.owner}</div>
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={sessionId}
                    onChange={(e) => setSessionId(e.target.value.toUpperCase())}
                    maxLength={4}
                    className={`flex-1 bg-slate-950 border rounded-xl px-3 py-2 text-base font-mono font-bold text-white focus:outline-none ${
                      isSessionIdValid
                        ? "border-slate-700 focus:border-cyan-400"
                        : "border-rose-500"
                    }`}
                    placeholder="例: YS01"
                  />
                  <span
                    className={`text-xs font-bold px-2.5 py-2 rounded-xl ${
                      isSessionIdValid
                        ? "bg-emerald-950 text-emerald-300 border border-emerald-700/60"
                        : "bg-rose-950 text-rose-300 border border-rose-700/60"
                    }`}
                  >
                    {isSessionIdValid ? "形式OK" : "形式エラー"}
                  </span>
                </div>

                {!isSessionIdValid && (
                  <p className="text-[11px] text-rose-400">
                    ※ YS / SS / KS / TS のいずれか＋数字2桁（例：YS01, KS12,
                    TS01）で入力してください。
                  </p>
                )}

                {otherSessionLogsCount > 0 && (
                  <div className="bg-amber-950/60 border border-amber-600/70 rounded-xl px-3 py-2 text-[11px] text-amber-200 flex items-center justify-between gap-2">
                    <span>
                      別セッションのログ（{otherSessionLogsCount}
                      件）が残っています。開始時に自動クリアされます。
                    </span>
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <label className="text-xs text-slate-400 block">
                  実施するシナリオ（選ぶと環境条件・指定UIが自動セットされます）
                </label>
                {scenarios.map((sc, idx) => {
                  const isDone = completedScenarios.includes(sc.id);
                  const countInLogs = currentSessionPlayLogs.filter(
                    (l) => l.scenario_num === sc.scenarioNum
                  ).length;
                  return (
                    <button
                      key={sc.id}
                      onClick={() => applyScenario(sc)}
                      className={`w-full p-3 rounded-xl text-left border transition ${
                        scenarioId === sc.id
                          ? "bg-amber-500/15 border-amber-400 text-white"
                          : isDone
                          ? "bg-emerald-950/30 border-emerald-800/70 text-slate-300 hover:border-emerald-600"
                          : "bg-slate-950 border-slate-800 text-slate-400 hover:border-slate-700"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="font-bold text-sm">
                          <span className="text-slate-500 mr-1.5">
                            [{idx + 1}番目]
                          </span>
                          {sc.label}
                          <span className="ml-1.5 text-[11px] font-mono text-slate-400">
                            ({sc.expectedTracks}曲)
                          </span>
                        </div>
                        {isDone && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-800 text-emerald-200 shrink-0">
                            ✅ 完了 ({countInLogs}行)
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-300 mt-0.5">
                        {sc.videoLabel}
                      </div>
                      <div className="text-[11px] text-amber-300/90 mt-0.5">
                        指定UI：【{WHO_CONFIG[sc.recommendedWho].label}】＋【
                        {MOOD_CONFIG[sc.recommendedMood].label}】
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>

            <section className="lg:col-span-6 bg-slate-900 border border-slate-800 rounded-2xl p-4 md:p-5 space-y-5 flex flex-col justify-between">
              <div className="space-y-5">
                <h2 className="text-sm font-bold text-sky-400 uppercase tracking-wider">
                  STEP 2. 2タップUI確認（運営による設定固定）
                </h2>

                <div>
                  <label className="text-xs text-slate-400 block mb-2">
                    ① 同乗者の構成（Who：絶対フィルター壁）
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
                    ② 目標の気分（Mood：ゴール値）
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

                {currentScenario.cueNote && (
                  <div className="bg-amber-950/50 border border-amber-600/60 rounded-xl p-3 text-xs text-amber-200">
                    <span className="font-bold">🎬 運営操作メモ：</span>
                    {currentScenario.cueNote}
                  </div>
                )}

                <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 text-[11px] text-slate-400 space-y-1">
                  <div className="font-bold text-slate-300">
                    📋 運用メモ（Googleフォーム分離・重複除外ON）
                  </div>
                  <div>
                    ・同一セッション内の全5シナリオ（17曲）を通して、同じ曲が重複再生されない仕様です。
                  </div>
                  <div>
                    ・結合キー：
                    <span className="font-mono text-cyan-300">
                      session_id × scenario_num × track_order
                    </span>
                    （1セッション＝17行・UTF-8 BOM付）
                  </div>
                </div>
              </div>

              <button
                onClick={startExperiment}
                disabled={loading || tracks.length === 0 || !isSessionIdValid}
                className="w-full py-4 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:bg-slate-800 disabled:text-slate-500 text-white font-bold text-base transition"
              >
                {!isSessionIdValid
                  ? "セッションIDを正しい形式で入力してください"
                  : `▶ ${currentScenario.label} を開始する（1曲目を選曲）`}
              </button>
            </section>
          </div>
        )}

        {/* ====================================================
            PHASE 2: 実験実行画面（ワンタップ進行）
           ==================================================== */}
        {phase === "running" && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <section
              className={
                showResearcherPanel
                  ? "lg:col-span-7 space-y-4"
                  : "lg:col-span-12 max-w-3xl mx-auto w-full space-y-4"
              }
            >
              {alertMessage && (
                <div className="bg-rose-950 border-2 border-rose-500 rounded-2xl p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-rose-300 uppercase tracking-widest">
                      🚨 イベント予約を受け付けました（UI音声オフ）
                    </span>
                    <button
                      onClick={() => {
                        clearAlertTimer();
                        setAlertMessage(null);
                      }}
                      className="text-xs text-rose-200 underline"
                    >
                      閉じる
                    </button>
                  </div>
                  <p className="text-sm font-bold text-white">{alertMessage}</p>
                </div>
              )}

              {pendingEmergency !== "none" && !alertMessage && (
                <div className="bg-amber-950/80 border border-amber-500 rounded-xl px-4 py-2.5 text-xs text-amber-200 font-semibold">
                  ⏳ 割り込み予約中：次曲で「{EMERGENCY_LABELS[pendingEmergency]}
                  」（event_type: INTERRUPT）を1曲挟み、その後元のISO軌道へ戻ります。
                </div>
              )}

              {hasPendingEnvChange && !alertMessage && (
                <div className="bg-sky-950/80 border border-sky-500 rounded-xl px-4 py-2.5 text-xs text-sky-200 font-semibold">
                  🔄 環境変化予約中：次曲から新環境でリルート（ISO 1/3〜3/3）を開始します。
                </div>
              )}

              {activeEmergency !== "none" && (
                <div className="bg-rose-950/80 border border-rose-500 rounded-xl px-4 py-2.5 text-xs text-rose-200 font-semibold">
                  🚨 割り込み対応曲を再生中（INTERRUPT / iso_step: 0）：
                  {EMERGENCY_LABELS[activeEmergency]}
                </div>
              )}

              {/* ISO 進捗バー ＆ 運営用タイマー */}
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-amber-300">
                    {currentScenario.label} ｜ {WHO_CONFIG[who].label} ×{" "}
                    {MOOD_CONFIG[mood].label}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="px-2 py-0.5 rounded-lg bg-cyan-900/70 text-cyan-200 font-mono font-bold">
                      {normalizedSessionId} / S{currentScenario.scenarioNum}-#
                      {trackOrder}
                    </span>
                    {activeEmergency !== "none" ? (
                      <span className="px-2 py-0.5 rounded-lg bg-rose-900/80 text-rose-200 font-bold">
                        🚨 INTERRUPT
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-lg bg-slate-800 text-slate-300 font-mono">
                        {isReroutedTrack ? "リルート " : ""}ISO {isoStep}/
                        {ISO_STEPS}
                      </span>
                    )}
                    <span className="px-2 py-0.5 rounded-lg bg-emerald-900/80 text-emerald-300 font-bold">
                      累計: {currentSessionPlayLogs.length}/
                      {TOTAL_EXPERIMENT_TRACKS}
                    </span>
                  </div>
                </div>

                {currentScenario.cueNote && (
                  <div className="text-[11px] bg-amber-950/40 border border-amber-700/50 rounded-lg px-3 py-1.5 text-amber-200">
                    🎬 {currentScenario.cueNote}
                  </div>
                )}

                {/* 運営用タイマー */}
                <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs">
                  <div className="flex items-center gap-2 font-mono">
                    <span className="text-slate-400">⏱ 経過:</span>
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
                      (早切り: 0:30〜 / 1番: 1:30)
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
                    <div className="text-[10px] text-slate-400">スタート値</div>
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
                      {activeEmergency === "brake"
                        ? "V:不問 E:<0.50"
                        : activeEmergency === "drowsy"
                        ? "V:不問 E:>0.80"
                        : `V:${calculation.targetV.toFixed(2)} E:${calculation.targetE.toFixed(2)}`}
                    </div>
                    <div className="text-[10px] text-amber-200">
                      {activeEmergency === "brake"
                        ? "BPM:<100 / Chill"
                        : activeEmergency === "drowsy"
                        ? "BPM:>140 / Vibe:不問"
                        : `BPM:${Math.round(calculation.targetBpmCenter)} (${bpmBandLabel}: ${Math.round(calculation.targetBpmMin)}~${Math.round(calculation.targetBpmMax)})`}
                    </div>
                  </div>
                  <div className="bg-slate-950 p-2 rounded-xl border border-slate-800">
                    <div className="text-[10px] text-slate-400">
                      ゴール値{calculation.isClipped ? " (壁制限)" : ""}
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

              {/* 楽曲プレイヤー ＆ ワンタップ進行エリア */}
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 md:p-5 space-y-4">
                {activeItem ? (
                  <>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-xs text-emerald-400 font-semibold">
                          NOW PLAYING - 曲順 #{trackOrder}（
                          {activeEmergency !== "none"
                            ? "🚨 割り込み対応・INTERRUPT"
                            : `${
                                isReroutedTrack ? "リルート " : ""
                              }ISO ${isoStep}/${ISO_STEPS}`}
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
                          ID:{activeItem.track.trackId} | V:
                          {activeItem.track.valence.toFixed(2)} / E:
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
                        key={`${trackOrder}-${activeItem.track.spotifyId}`}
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

                    {/* ワンタップ進行ボタン（評価入力なし・Googleフォーム分離） */}
                    <div className="pt-3 border-t border-slate-800 space-y-3">
                      <div className="grid grid-cols-3 gap-2">
                        <button
                          disabled={saving}
                          onClick={() => recordAndAdvance("ADVANCE")}
                          className="col-span-2 py-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-800 disabled:text-slate-500 text-white font-bold text-sm transition"
                        >
                          {saving
                            ? "記録中..."
                            : pendingEmergency !== "none"
                            ? "次へ（記録して割り込み曲へ）➔"
                            : hasPendingEnvChange
                            ? "次へ（記録して環境変化リルートへ）➔"
                            : willFinishScenarioAfterPlay
                            ? "✅ ログ記録してこのシナリオを完了"
                            : activeEmergency !== "none"
                            ? "次へ（記録して本来のISO軌道へ復帰）➔"
                            : `次へ（ログ記録して #${trackOrder + 1}曲目へ）➔`}
                        </button>
                        <button
                          disabled={saving}
                          onClick={() => recordAndAdvance("SKIP")}
                          className="py-4 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-xs text-slate-300 font-semibold"
                        >
                          ⏭ 曲変更スキップ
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
                    拡張A：緊急割り込み（①眠気 ＞ ②急ブレーキ ＞ ③疲労／音声オフ）
                  </h3>
                  <div className="grid grid-cols-3 gap-2 text-xs">
                    <button
                      onClick={() => triggerEmergency("drowsy")}
                      className="py-2.5 rounded-lg bg-rose-950 hover:bg-rose-900 border border-rose-600 text-rose-200 font-bold"
                    >
                      ⚠️ 眠気(1位)
                    </button>
                    <button
                      onClick={() => triggerEmergency("brake")}
                      className="py-2.5 rounded-lg bg-amber-950 hover:bg-amber-900 border border-amber-600 text-amber-200 font-bold"
                    >
                      🛑 急ブレーキ
                    </button>
                    <button
                      onClick={() => triggerEmergency("fatigue")}
                      className="py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-200 font-bold"
                    >
                      ☕ 疲労(維持)
                    </button>
                  </div>
                  {pendingEmergency !== "none" && (
                    <button
                      onClick={() => {
                        clearAlertTimer();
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
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-bold text-emerald-400 uppercase tracking-wider">
                      拡張B：環境コンディション変更（次曲リルート予約）
                    </h3>
                    {hasPendingEnvChange && (
                      <span className="px-2 py-0.5 rounded bg-sky-900 text-sky-200 text-[10px] font-bold">
                        予約中
                      </span>
                    )}
                  </div>

                  <button
                    onClick={triggerSeaEntry}
                    disabled={pendingEnv.location === "sea"}
                    className="w-full py-2.5 rounded-xl bg-sky-900/70 hover:bg-sky-800 disabled:bg-slate-800 disabled:text-slate-500 border border-sky-500/70 text-sky-100 font-bold text-xs transition"
                  >
                    {pendingEnv.location === "sea"
                      ? "✅ 海辺エリア選択済（次曲から海辺リルート）"
                      : "🏖️ 海辺エリアへ突入（シナリオ5・1:37用ワンタップ）"}
                  </button>

                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <select
                      value={pendingEnv.time}
                      onChange={(e) =>
                        setPendingEnv((prev) => ({
                          ...prev,
                          time: e.target.value as TimeKey,
                        }))
                      }
                      className="bg-slate-950 border border-slate-700 rounded-lg p-2"
                    >
                      {(Object.keys(TIME_CONFIG) as TimeKey[]).map((k) => (
                        <option key={k} value={k}>
                          {TIME_CONFIG[k].label}
                        </option>
                      ))}
                    </select>
                    <select
                      value={pendingEnv.weather}
                      onChange={(e) =>
                        setPendingEnv((prev) => ({
                          ...prev,
                          weather: e.target.value as WeatherKey,
                        }))
                      }
                      className="bg-slate-950 border border-slate-700 rounded-lg p-2"
                    >
                      <option value="clear">☀️ 晴れ・曇り (標準)</option>
                      <option value="rain">🌧️ 雨</option>
                      <option value="snow">🌨️ 雪</option>
                      <option value="heavy">⛈️ 吹雪・豪雨</option>
                    </select>
                    <select
                      value={pendingEnv.season}
                      onChange={(e) =>
                        setPendingEnv((prev) => ({
                          ...prev,
                          season: e.target.value as SeasonKey,
                        }))
                      }
                      className="bg-slate-950 border border-slate-700 rounded-lg p-2"
                    >
                      <option value="normal">🍃 春・秋・冬 (標準)</option>
                      <option value="summer">🌻 夏 (晴天のみ有効)</option>
                    </select>
                    <select
                      value={pendingEnv.location}
                      onChange={(e) =>
                        setPendingEnv((prev) => ({
                          ...prev,
                          location: e.target.value as LocationKey,
                        }))
                      }
                      className="bg-slate-950 border border-slate-700 rounded-lg p-2"
                    >
                      <option value="normal">🏙️ 市街地・通常</option>
                      <option value="sea">🏖️ 海辺 (朝・昼晴天 / Party)</option>
                      <option value="scenic">
                        🌅 見晴らしのいい道 (朝・昼晴天)
                      </option>
                      <option value="mountain">⛰️ 山道 (常時有効 / Focus)</option>
                    </select>
                    <select
                      value={pendingEnv.drive}
                      onChange={(e) =>
                        setPendingEnv((prev) => ({
                          ...prev,
                          drive: e.target.value as DriveKey,
                        }))
                      }
                      className="col-span-2 bg-slate-950 border border-slate-700 rounded-lg p-2"
                    >
                      <option value="normal">🚗 通常走行</option>
                      <option value="jam">🚦 混雑</option>
                      <option value="highway">
                        🛣️ 高速道路 (BPM110±10%:99~121固定 / ±0.10揺らぎ)
                      </option>
                    </select>
                  </div>

                  {hasPendingEnvChange && (
                    <button
                      onClick={() => setPendingEnv(activeEnv)}
                      className="w-full text-[11px] text-slate-400 hover:text-white underline"
                    >
                      環境変更の予約を取り消す
                    </button>
                  )}
                </div>

                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-2">
                  <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider">
                    現在条件の候補 TOP 5（{calculation.filterStatusNote}）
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

                {/* 途中計算式パネル */}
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

                    {calcTab === "score" ? (
                      <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 font-mono text-[11px] space-y-1.5 text-slate-300">
                        {activeEmergency !== "none" ? (
                          <div className="text-rose-300 font-bold py-1">
                            ※Step 0 例外/安全処理中：通常スコア計算を行わず、ハードフィルター（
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
                                {calculation.vibeSourceNote}・加点1.0)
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
                      <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 font-mono text-[11px] space-y-2.5 text-slate-300">
                        <div>
                          <div className="text-[10px] text-sky-400 font-bold mb-0.5">
                            Step 2. 時間帯ベース (
                            {TIME_CONFIG[activeEnv.time].label})
                          </div>
                          <div className="text-slate-200">
                            ベース値: V = {calculation.baseV.toFixed(2)} / E ={" "}
                            {calculation.baseE.toFixed(2)} / BPM中心:{" "}
                            {calculation.baseBpmCenter}
                          </div>
                        </div>

                        <div className="border-t border-slate-800 pt-2">
                          <div className="text-[10px] text-sky-400 font-bold mb-1.5">
                            Step 3. 有効ゲート ＆ 優先順位
                            (①走行＞②天気＞③ロケ＞④季節)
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
                            スタート値（
                            {calculation.startOverrideNote
                              ? `リルート 0.00~1.00 Clamp：${calculation.startOverrideNote}`
                              : "初期 Clamp 0.20~0.90"}
                            ）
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
                              ※Step 0 例外/安全処理中（ハードフィルター抽出・ISO一時停止）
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
                                BPMターゲット: {targetBpmDisplay}
                                {calculation.hasForceHighway
                                  ? " [高速道路±10%固定]"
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
            PHASE 3: シナリオ／セッション完了画面
           ==================================================== */}
        {phase === "finished" && (
          <div className="max-w-lg mx-auto bg-slate-900 border border-slate-800 rounded-2xl p-6 md:p-8 text-center space-y-5">
            <div className="text-4xl">{allScenariosDone ? "🎉" : "✅"}</div>
            <h2 className="text-2xl font-bold text-white">
              {allScenariosDone
                ? `全5シナリオ完了（${normalizedSessionId}）`
                : `${currentScenario.label} 完了`}
            </h2>
            <div className="text-sm text-slate-300 space-y-1">
              <p>
                セッションID：
                <b className="font-mono text-cyan-300">{normalizedSessionId}</b>
              </p>
              <p>
                完了シナリオ：
                <b>
                  {completedScenarios.length} / {scenarios.length}
                </b>
                 ｜ 出力対象ログ：
                <b className="text-emerald-400">
                  {currentSessionPlayLogs.length} / {TOTAL_EXPERIMENT_TRACKS}行
                </b>
              </p>
            </div>

            <div className="space-y-2.5">
              {!allScenariosDone && (
                <button
                  onClick={goToNextUnfinishedScenario}
                  className="w-full py-3.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-bold transition"
                >
                  次の未実施シナリオの準備画面へ進む ➔
                </button>
              )}

              <button
                onClick={() => exportLogsToCsv(currentSessionPlayLogs)}
                disabled={currentSessionPlayLogs.length === 0}
                className="w-full py-3.5 rounded-xl bg-emerald-700 hover:bg-emerald-600 disabled:bg-slate-800 text-white font-bold text-sm transition"
              >
                📥 ① 選曲ログCSVをダウンロード ({currentSessionPlayLogs.length}
                行・JST・BOM付)
              </button>

              {allScenariosDone && (
                <button
                  onClick={() => finishAndStartNextSession(true)}
                  className={`w-full py-3.5 rounded-xl font-bold text-sm transition ${
                    csvExportedThisSession
                      ? "bg-cyan-600 hover:bg-cyan-500 text-white"
                      : "bg-slate-800 hover:bg-slate-700 text-amber-300 border border-amber-600/60"
                  }`}
                >
                  🔄 ② ログをクリアして次のセッション（
                  {incrementSessionId(normalizedSessionId)}）へ進む
                </button>
              )}

              <button
                onClick={() => setPhase("setup")}
                className="w-full py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold transition"
              >
                セットアップ画面へ戻る
              </button>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
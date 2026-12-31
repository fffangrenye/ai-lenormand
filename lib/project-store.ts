"use client";

import { LenormandCard, lenormandCards } from "./lenormand-cards";
import { DeepFollowUpResult, DeepReadingResult, assertDeepFollowUpResult, assertDeepReadingResult } from "./deep-reading-result";
import { InterpretationSource, getRuleEngineFeatureFlags, resolveInterpretationSource, spreadSizeForSpreadType } from "./reading-source";
import { getPasswordResetRedirectUrl, getPublicSiteUrl } from "./site-config";
import { FREE_DEEP_READING_LIMIT } from "./reading-quota";
import { projectMemoryLimit } from "./project-memory";
import { paidLocalSiteEnabled, paidOnlineSiteEnabled, paidSiteEnabled, getPaidSiteSession, logoutPaidSite, PaidSiteError, paidSiteRequest, paidSiteQuota, paidReadingForSite, paidFollowUpsForSite, stablePaidRequestKey, completePaidRequestKey } from "./paid-local/site-bridge";
import { isReadingSafetyCode } from "./paid-local/reading-safety";
import type { PaidReading } from "./paid-local/types";
export { FREE_DEEP_READING_LIMIT } from "./reading-quota";

export type AuthSession = {
  email: string;
  userId?: string;
  accessToken?: string;
  refreshToken?: string;
  expiresAt?: number;
};

export type DeepProject = {
  id: string;
  userEmail: string;
  title: string;
  background: string;
  memorySummary: string;
  createdAt: string;
  updatedAt: string;
  lastOpenedAt: string;
};

export type SpreadType = import("./deep-spreads").DeepSpreadId;

export type ReadingStatus = "drawing" | "generating" | "completed" | "failed" | "quota_limited";

export type DeepReading = {
  id: string;
  userEmail: string;
  projectId: string;
  question: string;
  spreadType: SpreadType;
  status: ReadingStatus;
  coreConclusion: string;
  interpretation: string;
  timeWindow: string | null;
  uncertainty: string;
  failureReason?: string | null;
  interpretationSource: InterpretationSource;
  ruleEngineVersion?: string | null;
  ruleEngineSchemaVersion?: string | null;
  ruleEngineResult?: unknown;
  generationErrorCode?: string | null;
  generationModel?: string | null;
  legacyRestored?:boolean;
  createdAt: string;
  completedAt: string | null;
};

export type DeepReadingCard = {
  id: string;
  readingId: string;
  cardNumber: number;
  cardSlug: string;
  position: string;
  nameEn: string;
  nameZh: string;
};

export type ReadingWithCards = DeepReading & {
  grandVersion?: string;
  grandComparison?: import("./paid-local/types").PaidResult;
  cards: DeepReadingCard[];
  choices?: string[];
};

export type FollowUpMessage = {
  id: string;
  userEmail: string;
  projectId: string;
  readingId: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
};

export type DeepQuota = {
  used: number;
  limit: number;
  remaining: number;
  resetLabel: string;
};

const SUPABASE_REQUEST_TIMEOUT_MS = 15_000;

type DailyQuotaKind = "deep_reading" | "follow_up";

type DailyQuotaEvent = {
  id: string;
  userEmail: string;
  kind: DailyQuotaKind;
  sourceId: string;
  dateKey: string;
  createdAt: string;
};

const SESSION_KEY = "ai-lenormand:auth-session";
const PROJECTS_KEY = "ai-lenormand:deep-projects";
const READINGS_KEY = "ai-lenormand:deep-readings";
const READING_CARDS_KEY = "ai-lenormand:deep-reading-cards";
const FOLLOW_UP_MESSAGES_KEY = "ai-lenormand:deep-follow-up-messages";
const DAILY_QUOTA_EVENTS_KEY = "ai-lenormand:daily-quota-events";
export const FREE_FOLLOW_UP_LIMIT = 1;
const FOLLOW_UP_FAILURE_MESSAGE = "这次追问暂时没有生成成功。你的问题已经保留，可以稍后再问一次。";
const FOLLOW_UP_QUOTA_MESSAGE = "这次解读的 1 次免费 AI 追问已经用完。";
const DUPLICATE_SUBMIT_WINDOW_MS = 10 * 60 * 1000;
const AI_PROJECT_BACKGROUND_LIMIT = 500;
const AI_PROJECT_MEMORY_LIMIT = 700;
const AI_RECENT_READING_LIMIT = 1;
const AI_RECENT_MESSAGE_LIMIT = 2;
const AI_RECENT_TEXT_LIMIT = 260;

export class QuotaExceededError extends Error {
  constructor(message = "今日 AI 解读额度已用完") {
    super(message);
    this.name = "QuotaExceededError";
  }
}

type ApiErrorPayload = {
  code?: string;
  message?: string;
  error?: string;
  reason?: string;
  quota?: unknown;
};

type SourceResolutionPayload = {
  source?: InterpretationSource;
  eligible?: boolean;
  reason?: string;
};

type RuleEngineTrialAccessPayload = {
  allowed?: boolean;
  enabled?: boolean;
  reason?: string;
};

type RuleEngineApiResult = DeepReadingResult & {
  interpretation_source?: "rule_engine";
  rule_engine_version?: string | null;
  rule_engine_schema_version?: string | null;
  rule_engine_result?: unknown;
};

async function readApiErrorPayload(response: Response): Promise<ApiErrorPayload> {
  return (await response.json().catch(() => ({}))) as ApiErrorPayload;
}

function getFriendlyAiFailureMessage(payload: ApiErrorPayload) {
  if (payload.code === "QUOTA_EXCEEDED") {
    return "今日 AI 解读额度已用完";
  }

  if (
    payload.code === "AI_PROVIDER_BALANCE_INSUFFICIENT" ||
    payload.code === "AI_PROVIDER_RATE_LIMITED" ||
    payload.code === "AI_GENERATION_FAILED"
  ) {
    return "AI 服务暂时不可用，请复制prompt后移步其他AI";
  }

  return "AI 服务暂时不可用，请复制prompt后移步其他AI";
}

function canUseStorage() {
  return typeof window !== "undefined" && Boolean(window.localStorage);
}

function now() {
  return new Date().toISOString();
}

function getBeijingDateKey(value: string | Date = new Date()) {
  const date = typeof value === "string" ? new Date(value) : value;
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(date);
}

function emptyQuota(limit: number): DeepQuota {
  return {
    used: 0,
    limit,
    remaining: 0,
    resetLabel: "北京时间 00:00"
  };
}

function newId() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function normalizeProject(project: DeepProject): DeepProject {
  return {
    ...project,
    memorySummary: project.memorySummary ?? ""
  };
}

function normalizeReading(reading: DeepReading): DeepReading {
  return {
    ...reading,
    interpretationSource: reading.interpretationSource ?? "ai",
    ruleEngineVersion: reading.ruleEngineVersion ?? null,
    ruleEngineSchemaVersion: reading.ruleEngineSchemaVersion ?? null,
    ruleEngineResult: reading.ruleEngineResult ?? null,
    generationErrorCode: reading.generationErrorCode ?? null,
    failureReason: reading.failureReason ?? null
  };
}

function readAllProjects(): DeepProject[] {
  if (!canUseStorage()) return [];

  try {
    const raw = window.localStorage.getItem(PROJECTS_KEY);
    return raw ? (JSON.parse(raw) as DeepProject[]).map(normalizeProject) : [];
  } catch {
    return [];
  }
}

function readAllReadings(): DeepReading[] {
  if (!canUseStorage()) return [];

  try {
    const raw = window.localStorage.getItem(READINGS_KEY);
    return raw ? (JSON.parse(raw) as DeepReading[]).map(normalizeReading) : [];
  } catch {
    return [];
  }
}

function writeAllReadings(readings: DeepReading[]) {
  if (!canUseStorage()) return;
  window.localStorage.setItem(READINGS_KEY, JSON.stringify(readings));
}

function readAllReadingCards(): DeepReadingCard[] {
  if (!canUseStorage()) return [];

  try {
    const raw = window.localStorage.getItem(READING_CARDS_KEY);
    return raw ? (JSON.parse(raw) as DeepReadingCard[]) : [];
  } catch {
    return [];
  }
}

function writeAllReadingCards(cards: DeepReadingCard[]) {
  if (!canUseStorage()) return;
  window.localStorage.setItem(READING_CARDS_KEY, JSON.stringify(cards));
}

function readAllFollowUpMessages(): FollowUpMessage[] {
  if (!canUseStorage()) return [];

  try {
    const raw = window.localStorage.getItem(FOLLOW_UP_MESSAGES_KEY);
    return raw ? (JSON.parse(raw) as FollowUpMessage[]) : [];
  } catch {
    return [];
  }
}

function writeAllFollowUpMessages(messages: FollowUpMessage[]) {
  if (!canUseStorage()) return;
  window.localStorage.setItem(FOLLOW_UP_MESSAGES_KEY, JSON.stringify(messages));
}

function getSupabaseBrowserConfig() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !anonKey) {
    throw new Error("Supabase 登录还没有配置。请先设置 NEXT_PUBLIC_SUPABASE_URL 和 NEXT_PUBLIC_SUPABASE_ANON_KEY。");
  }

  return { url: url.replace(/\/$/, ""), anonKey };
}

function canUseRemoteStore() {
  const session = getSession();
  return Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY && session?.accessToken && session.userId);
}

function isSessionExpiring(session: AuthSession) {
  return Boolean(session.expiresAt && Date.now() > session.expiresAt - 60_000);
}

class SupabaseAuthError extends Error {
  constructor(message: string, readonly code: string, readonly status: number) { super(message); }
}

const expiredSessionCodes = new Set([
  "refresh_token_not_found", "refresh_token_already_used", "session_expired",
  "session_not_found", "user_not_found", "user_banned"
]);
const refreshes = new Map<string, Promise<AuthSession>>();
const signedOut = () => new PaidSiteError("UNAUTHORIZED", "请先登录你的 Flora 账号。", 401);
const authUnavailable = () => new PaidSiteError("AUTH_UNAVAILABLE", "暂时无法恢复登录，请检查网络后重试。", 503);

export function refreshSupabaseAuthSession(session: AuthSession): Promise<AuthSession> {
  const key = session.userId || "";
  const pending = refreshes.get(key);
  const currentSession = () => {
    const current = getSession();
    if (!current?.accessToken) throw signedOut();
    if (current.userId !== session.userId) throw new PaidSiteError("ACCOUNT_CHANGED", "登录账号已变更，请重新打开当前页面。", 409);
    return current;
  };
  const sameCredentials = (current: AuthSession) =>
    current.accessToken === session.accessToken && current.refreshToken === session.refreshToken;
  const refresh = async () => {
    const current = currentSession();
    // Another tab may have rotated the credentials while this tab waited.
    if (!sameCredentials(current)) return current;
    if (!current.refreshToken) {
      signOut();
      throw signedOut();
    }
    try {
      const payload = await requestSupabaseAuth("/auth/v1/token?grant_type=refresh_token", {
        refresh_token: current.refreshToken
      });
      const latest = currentSession();
      if (!sameCredentials(latest)) return latest;
      const user = payload.user as { id?: unknown } | undefined;
      if (user?.id !== current.userId || typeof payload.access_token !== "string" || !payload.access_token ||
        typeof payload.refresh_token !== "string" || !payload.refresh_token) throw authUnavailable();
      return saveSupabaseAuthSession(payload, current.email);
    } catch (error) {
      const latest = currentSession();
      if (!sameCredentials(latest)) return latest;
      if (error instanceof SupabaseAuthError && error.status < 500 && error.status !== 429 && expiredSessionCodes.has(error.code)) {
        signOut();
        throw signedOut();
      }
      throw authUnavailable();
    }
  };
  if (pending) return pending.then(currentSession);
  const locks = window.navigator?.locks;
  const request = Promise.resolve(locks ? locks.request("flora:supabase-session:" + key, refresh) : refresh())
    .finally(() => refreshes.delete(key));
  refreshes.set(key, request);
  return request;
}

export async function getValidSession() {
  const session = getSession();

  if (!session?.accessToken) {
    throw signedOut();
  }

  if (!isSessionExpiring(session)) {
    return session;
  }

  return refreshSupabaseAuthSession(session);
}

async function supabaseRest<T>(path: string, init?: RequestInit): Promise<T> {
  let session = await getValidSession();
  const { url, anonKey } = getSupabaseBrowserConfig();

  async function requestWithSession(activeSession: AuthSession) {
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), SUPABASE_REQUEST_TIMEOUT_MS);

    try {
      return await fetch(`${url}/rest/v1${path}`, {
        ...init,
        signal: controller.signal,
        headers: {
          apikey: anonKey,
          Authorization: `Bearer ${activeSession.accessToken}`,
          "Content-Type": "application/json",
          ...(init?.headers ?? {})
        }
      });
    } finally {
      window.clearTimeout(timeoutId);
    }
  }

  let response = await requestWithSession(session);

  if (response.status === 401) {
    session = await refreshSupabaseAuthSession(session);
    response = await requestWithSession(session);
  }

  if (!response.ok) {
    if (response.status === 401) {
      throw authUnavailable();
    }

    const message = await response.text().catch(() => "");
    throw new Error(`Supabase request failed: ${response.status} ${message.slice(0, 300)}`);
  }

  if (response.status === 204) return null as T;
  return (await response.json()) as T;
}

async function requestSupabaseAuth(path: string, body: Record<string, unknown>) {
  const { url, anonKey } = getSupabaseBrowserConfig();
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), SUPABASE_REQUEST_TIMEOUT_MS);

  let response: Response;
  try {
    response = await fetch(`${url}${path}`, {
      method: "POST",
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        apikey: anonKey
      },
      body: JSON.stringify(body)
    });
  } finally {
    window.clearTimeout(timeoutId);
  }

  const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    const message =
      typeof payload.msg === "string"
        ? payload.msg
        : typeof payload.message === "string"
          ? payload.message
          : typeof payload.error_description === "string"
            ? payload.error_description
            : "Supabase 登录失败。";
    const code = typeof payload.error_code === "string" ? payload.error_code : typeof payload.code === "string" ? payload.code : "";
    throw new SupabaseAuthError(message, code, response.status);
  }

  return payload;
}

async function updateSupabaseUser(accessToken: string, body: Record<string, unknown>) {
  const { url, anonKey } = getSupabaseBrowserConfig();
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), SUPABASE_REQUEST_TIMEOUT_MS);

  let response: Response;
  try {
    response = await fetch(`${url}/auth/v1/user`, {
      method: "PUT",
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
        apikey: anonKey
      },
      body: JSON.stringify(body)
    });
  } finally {
    window.clearTimeout(timeoutId);
  }

  const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    const message =
      typeof payload.msg === "string"
        ? payload.msg
        : typeof payload.message === "string"
          ? payload.message
          : typeof payload.error_description === "string"
            ? payload.error_description
            : "密码修改失败，请稍后再试。";
    throw new Error(message);
  }

  return payload;
}

async function getSupabaseAuthUser(accessToken: string) {
  const { url, anonKey } = getSupabaseBrowserConfig();
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), SUPABASE_REQUEST_TIMEOUT_MS);

  let response: Response;
  try {
    response = await fetch(`${url}/auth/v1/user`, {
      method: "GET",
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        apikey: anonKey
      }
    });
  } finally {
    window.clearTimeout(timeoutId);
  }

  const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    const message =
      typeof payload.msg === "string"
        ? payload.msg
        : typeof payload.message === "string"
          ? payload.message
          : typeof payload.error_description === "string"
            ? payload.error_description
            : "找回密码链接已失效，请重新发送邮件。";
    throw new Error(message);
  }

  return payload;
}

type RemoteProjectRow = {
  id: string;
  user_id: string;
  title: string;
  background: string | null;
  memory_summary: string | null;
  created_at: string;
  updated_at: string;
  last_opened_at: string;
};

type RemoteReadingRow = {
  id: string;
  user_id: string;
  project_id: string;
  question: string;
  spread_type: SpreadType;
  status: ReadingStatus;
  core_conclusion: string | null;
  interpretation: string | null;
  time_window: string | null;
  uncertainty: string | null;
  failure_reason?: string | null;
  interpretation_source?: InterpretationSource | null;
  rule_engine_version?: string | null;
  rule_engine_schema_version?: string | null;
  rule_engine_result?: unknown;
  generation_error_code?: string | null;
  created_at: string;
  completed_at: string | null;
};

type RemoteReadingCardRow = {
  id: string;
  reading_id: string;
  card_number: number;
  card_slug: string;
  position: string;
  name_en: string;
  name_zh: string;
};

type RemoteFollowUpMessageRow = {
  id: string;
  user_id: string;
  project_id: string;
  reading_id: string;
  role: "user" | "assistant";
  content: string;
  created_at: string;
};

function mapRemoteProject(row: RemoteProjectRow): DeepProject {
  const session = getSession();
  return {
    id: row.id,
    userEmail: session?.email ?? "",
    title: row.title,
    background: row.background ?? "",
    memorySummary: row.memory_summary ?? "",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastOpenedAt: row.last_opened_at
  };
}

function mapRemoteReading(row: RemoteReadingRow): DeepReading {
  const session = getSession();
  return normalizeReading({
    id: row.id,
    userEmail: session?.email ?? "",
    projectId: row.project_id,
    question: row.question,
    spreadType: row.spread_type,
    status: row.status,
    coreConclusion: row.core_conclusion ?? "",
    interpretation: row.interpretation ?? "",
    timeWindow: row.time_window,
    uncertainty: row.uncertainty ?? "",
    failureReason: row.failure_reason ?? null,
    interpretationSource: row.interpretation_source ?? "ai",
    ruleEngineVersion: row.rule_engine_version ?? null,
    ruleEngineSchemaVersion: row.rule_engine_schema_version ?? null,
    ruleEngineResult: row.rule_engine_result ?? null,
    generationErrorCode: row.generation_error_code ?? null,
    createdAt: row.created_at,
    completedAt: row.completed_at
  });
}

function mapRemoteReadingCard(row: RemoteReadingCardRow): DeepReadingCard {
  return {
    id: row.id,
    readingId: row.reading_id,
    cardNumber: row.card_number,
    cardSlug: row.card_slug,
    position: row.position,
    nameEn: row.name_en,
    nameZh: row.name_zh
  };
}

function mapRemoteFollowUpMessage(row: RemoteFollowUpMessageRow): FollowUpMessage {
  const session = getSession();
  return {
    id: row.id,
    userEmail: session?.email ?? "",
    projectId: row.project_id,
    readingId: row.reading_id,
    role: row.role,
    content: row.content,
    createdAt: row.created_at
  };
}

export function saveSupabaseAuthSession(payload: Record<string, unknown>, fallbackEmail: string) {
  const user = payload.user && typeof payload.user === "object" ? (payload.user as Record<string, unknown>) : null;
  const accessToken = typeof payload.access_token === "string" ? payload.access_token : "";
  const refreshToken = typeof payload.refresh_token === "string" ? payload.refresh_token : "";
  const expiresIn = typeof payload.expires_in === "number" ? payload.expires_in : 3600;
  const email = typeof user?.email === "string" ? user.email : fallbackEmail;
  const userId = typeof user?.id === "string" ? user.id : "";

  if (!accessToken || !userId) {
    throw new Error("账号已创建，请先按 Supabase 邮件要求完成确认后再登录。");
  }

  const session: AuthSession = {
    email: email.trim().toLowerCase(),
    userId,
    accessToken,
    refreshToken,
    expiresAt: Date.now() + expiresIn * 1000
  };

  if (canUseStorage()) {
    window.localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  }

  return session;
}

async function syncUserProfile(session: AuthSession) {
  if (!session.userId || !session.accessToken) return;

  try {
    await supabaseRest<null>("/user_profiles?on_conflict=user_id", {
      method: "POST",
      headers: {
        Prefer: "resolution=merge-duplicates"
      },
      body: JSON.stringify({
        user_id: session.userId,
        email: session.email,
        last_seen_at: now()
      })
    });
  } catch {
    // Profile sync is for admin analytics; login should still work if analytics is unavailable.
  }
}

function readAllDailyQuotaEvents(): DailyQuotaEvent[] {
  if (!canUseStorage()) return [];

  try {
    const raw = window.localStorage.getItem(DAILY_QUOTA_EVENTS_KEY);
    return raw ? (JSON.parse(raw) as DailyQuotaEvent[]) : [];
  } catch {
    return [];
  }
}

function writeAllDailyQuotaEvents(events: DailyQuotaEvent[]) {
  if (!canUseStorage()) return;
  window.localStorage.setItem(DAILY_QUOTA_EVENTS_KEY, JSON.stringify(events));
}

function recordDailyQuotaEvent(input: { userEmail: string; kind: DailyQuotaKind; sourceId: string }) {
  const events = readAllDailyQuotaEvents();
  const dateKey = getBeijingDateKey();
  const exists = events.some(
    (event) => event.userEmail === input.userEmail && event.kind === input.kind && event.sourceId === input.sourceId && event.dateKey === dateKey
  );

  if (exists) return;

  writeAllDailyQuotaEvents([
    ...events,
    {
      id: newId(),
      userEmail: input.userEmail,
      kind: input.kind,
      sourceId: input.sourceId,
      dateKey,
      createdAt: now()
    }
  ]);
}

function syncDailyQuotaEventsFromVisibleHistory(userEmail: string) {
  const todayKey = getBeijingDateKey();
  const events = readAllDailyQuotaEvents();
  const existingKeys = new Set(events.map((event) => `${event.userEmail}:${event.kind}:${event.sourceId}:${event.dateKey}`));
  const nextEvents = [...events];

  readAllReadings()
    .filter(
      (reading) =>
        reading.userEmail === userEmail &&
        reading.interpretationSource !== "rule_engine" &&
        reading.status === "completed" &&
        reading.completedAt &&
        getBeijingDateKey(reading.completedAt) === todayKey
    )
    .forEach((reading) => {
      const key = `${userEmail}:deep_reading:${reading.id}:${todayKey}`;
      if (existingKeys.has(key)) return;

      existingKeys.add(key);
      nextEvents.push({
        id: newId(),
        userEmail,
        kind: "deep_reading",
        sourceId: reading.id,
        dateKey: todayKey,
        createdAt: reading.completedAt ?? now()
      });
    });

  readAllFollowUpMessages()
    .filter(
      (message) =>
        message.userEmail === userEmail &&
        message.role === "assistant" &&
        message.content !== FOLLOW_UP_FAILURE_MESSAGE &&
        getBeijingDateKey(message.createdAt) === todayKey
    )
    .forEach((message) => {
      const key = `${userEmail}:follow_up:${message.id}:${todayKey}`;
      if (existingKeys.has(key)) return;

      existingKeys.add(key);
      nextEvents.push({
        id: newId(),
        userEmail,
        kind: "follow_up",
        sourceId: message.id,
        dateKey: todayKey,
        createdAt: message.createdAt
      });
    });

  if (nextEvents.length !== events.length) {
    writeAllDailyQuotaEvents(nextEvents);
  }
}

function writeAllProjects(projects: DeepProject[]) {
  if (!canUseStorage()) return;
  window.localStorage.setItem(PROJECTS_KEY, JSON.stringify(projects));
}

export async function loadDeepReadingQuota(): Promise<DeepQuota> {
  if (paidSiteEnabled) return paidSiteQuota();
  const response = await fetch("/api/deep-reading/quota", {
    headers: await authHeaders(),
    cache: "no-store"
  });
  if (!response.ok) throw new Error("暂时无法读取今日额度，请稍后重试。");
  return response.json() as Promise<DeepQuota>;
}

export function getDeepReadingQuota(): DeepQuota {
  const session = getSession();
  if (!session) return emptyQuota(FREE_DEEP_READING_LIMIT);
  if (hasUnlimitedAiAccess(session)) {
    return {
      used: 0,
      limit: 999,
      remaining: 999,
      resetLabel: "管理员无限额度"
    };
  }

  syncDailyQuotaEventsFromVisibleHistory(session.email);
  const todayKey = getBeijingDateKey();
  const ledgerUsed = readAllDailyQuotaEvents().filter(
    (event) => event.userEmail === session.email && event.kind === "deep_reading" && event.dateKey === todayKey
  );
  const visibleCompletedUsed = readAllReadings().filter(
    (reading) =>
      reading.userEmail === session.email &&
      reading.interpretationSource !== "rule_engine" &&
      reading.status === "completed" &&
      reading.completedAt &&
      getBeijingDateKey(reading.completedAt) === todayKey
  );
  const used = Math.min(Math.max(ledgerUsed.length, visibleCompletedUsed.length), FREE_DEEP_READING_LIMIT);
  return {
    used,
    limit: FREE_DEEP_READING_LIMIT,
    remaining: Math.max(FREE_DEEP_READING_LIMIT - used, 0),
    resetLabel: "北京时间 00:00"
  };
}

export function getFollowUpQuota(readingId: string): DeepQuota {
  if (paidSiteEnabled) return { used: 0, limit: 2, remaining: 2, resetLabel: "每次解读" };
  const session = getSession();
  if (!session) return emptyQuota(FREE_FOLLOW_UP_LIMIT);
  if (hasUnlimitedAiAccess(session)) {
    return {
      used: 0,
      limit: 999,
      remaining: 999,
      resetLabel: "管理员无限额度"
    };
  }

  const visibleSuccessfulUsed = readAllFollowUpMessages().filter(
    (message) =>
      message.userEmail === session.email &&
      message.readingId === readingId &&
      message.role === "assistant" &&
      message.content !== FOLLOW_UP_FAILURE_MESSAGE
  ).length;
  const used = Math.min(visibleSuccessfulUsed, FREE_FOLLOW_UP_LIMIT);
  return {
    used,
    limit: FREE_FOLLOW_UP_LIMIT,
    remaining: Math.max(FREE_FOLLOW_UP_LIMIT - used, 0),
    resetLabel: "北京时间 00:00"
  };
}

export function getSession(): AuthSession | null {
  if (paidLocalSiteEnabled) return getPaidSiteSession();
  if (!canUseStorage()) return null;

  try {
    const raw = window.localStorage.getItem(SESSION_KEY);
    const session = raw ? (JSON.parse(raw) as AuthSession) : null;
    if (!session?.email || !session.userId || !session.accessToken) return null;
    return session;
  } catch {
    return null;
  }
}

export function hasUnlimitedAiAccess(session = getSession()) {
  // Admin quota exemptions are enforced server-side from ADMIN_EMAILS.
  return false;
}

export async function signIn(email: string, password: string) {
  const normalizedEmail = email.trim().toLowerCase();
  const payload = await requestSupabaseAuth("/auth/v1/token?grant_type=password", {
    email: normalizedEmail,
    password
  });
  const session = saveSupabaseAuthSession(payload, normalizedEmail);
  if (!paidOnlineSiteEnabled) await syncUserProfile(session);
  return session;
}

export async function signUp(email: string, password: string) {
  const normalizedEmail = email.trim().toLowerCase();
  const payload = await requestSupabaseAuth("/auth/v1/signup", {
    email: normalizedEmail,
    password
  });
  const session = saveSupabaseAuthSession(payload, normalizedEmail);
  if (!paidOnlineSiteEnabled) await syncUserProfile(session);
  return session;
}

export async function requestPasswordResetCode(email: string) {
  const normalizedEmail = email.trim().toLowerCase();
  const currentOrigin = typeof window !== "undefined" ? window.location.origin : undefined;
  const redirectTo = getPasswordResetRedirectUrl(currentOrigin);
  const path = `/auth/v1/recover?redirect_to=${encodeURIComponent(redirectTo)}`;

  await requestSupabaseAuth(path, {
    email: normalizedEmail,
    redirect_to: redirectTo
  });
}

export async function resetPasswordWithRecoveryCode(email: string, code: string, password: string) {
  const normalizedEmail = email.trim().toLowerCase();
  const token = code.trim();

  const payload = await requestSupabaseAuth("/auth/v1/verify", {
    email: normalizedEmail,
    token,
    type: "recovery"
  });
  const session = saveSupabaseAuthSession(payload, normalizedEmail);

  if (!session.accessToken) {
    throw new Error("验证码已通过，但恢复登录状态无效，请重新发送验证码。");
  }

  await updateSupabaseUser(session.accessToken, { password });
  if (!paidOnlineSiteEnabled) await syncUserProfile(session);
  return session;
}

export async function resetPasswordWithRecoverySession(accessToken: string, refreshToken: string, expiresIn: number, password: string) {
  await updateSupabaseUser(accessToken, { password });

  const user = await getSupabaseAuthUser(accessToken);
  const session = saveSupabaseAuthSession(
    {
      access_token: accessToken,
      refresh_token: refreshToken,
      expires_in: expiresIn,
      user
    },
    typeof user.email === "string" ? user.email : ""
  );
  if (!paidOnlineSiteEnabled) await syncUserProfile(session);
  return session;
}

export async function completePasswordReset(input: {
  password: string;
  accessToken?: string;
  refreshToken?: string;
  expiresIn?: number;
  tokenHash?: string;
}) {
  const response = await fetch("/api/auth/reset-password", {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify(input)
  });

  const payload = (await response.json().catch(() => ({}))) as {
    error?: string;
    session?: Record<string, unknown>;
  };

  if (!response.ok || !payload.session) {
    throw new Error(payload.error ?? "密码修改失败，请稍后再试。");
  }

  const sessionPayload = payload.session;
  const user = sessionPayload.user && typeof sessionPayload.user === "object" ? (sessionPayload.user as Record<string, unknown>) : null;
  const session = saveSupabaseAuthSession(sessionPayload, typeof user?.email === "string" ? user.email : "");
  if (!paidOnlineSiteEnabled) await syncUserProfile(session);
  return session;
}

export function signOut() {
  if (paidLocalSiteEnabled) { logoutPaidSite(); return; }
  if (canUseStorage()) {
    window.localStorage.removeItem(SESSION_KEY);
  }
}

export function getProjects() {
  const session = getSession();
  if (!session) return [];

  return readAllProjects()
    .filter((project) => project.userEmail === session.email)
    .sort((a, b) => Date.parse(b.lastOpenedAt) - Date.parse(a.lastOpenedAt));
}

export async function loadProjects() {
  if (paidSiteEnabled) return paidSiteRequest<DeepProject[]>("projects");
  if (!canUseRemoteStore()) return getProjects();

  const rows = await supabaseRest<RemoteProjectRow[]>("/deep_projects?select=*&order=last_opened_at.desc");
  return rows.map(mapRemoteProject);
}

export function getProject(projectId: string) {
  const session = getSession();
  if (!session) return null;

  return readAllProjects().find((project) => project.id === projectId && project.userEmail === session.email) ?? null;
}

export async function loadProject(projectId: string) {
  if (paidSiteEnabled) return paidSiteRequest<DeepProject>(`projects/${encodeURIComponent(projectId)}`);
  if (!canUseRemoteStore()) return getProject(projectId);

  const rows = await supabaseRest<RemoteProjectRow[]>(`/deep_projects?select=*&id=eq.${encodeURIComponent(projectId)}&limit=1`);
  return rows[0] ? mapRemoteProject(rows[0]) : null;
}

export function createProject(input: { title: string; background?: string; memorySummary?: string }) {
  const session = getSession();
  if (!session) throw new Error("Not signed in");

  const timestamp = now();
  const project: DeepProject = {
    id: newId(),
    userEmail: session.email,
    title: input.title.trim().slice(0, 100),
    background: (input.background ?? "").trim(),
    memorySummary: (input.memorySummary ?? "").trim().slice(0, projectMemoryLimit),
    createdAt: timestamp,
    updatedAt: timestamp,
    lastOpenedAt: timestamp
  };

  writeAllProjects([project, ...readAllProjects()]);
  return project;
}

export async function saveProject(input: { title: string; background?: string; memorySummary?: string }) {
  if (paidSiteEnabled) return paidSiteRequest<DeepProject>("projects", input);
  if (!canUseRemoteStore()) return createProject(input);

  const session = getSession();
  if (!session?.userId) throw new Error("Not signed in");

  const timestamp = now();
  const rows = await supabaseRest<RemoteProjectRow[]>("/deep_projects?select=*", {
    method: "POST",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify({
      user_id: session.userId,
      title: input.title.trim().slice(0, 100),
      background: (input.background ?? "").trim(),
      memory_summary: (input.memorySummary ?? "").trim().slice(0, projectMemoryLimit),
      created_at: timestamp,
      updated_at: timestamp,
      last_opened_at: timestamp
    })
  });

  return mapRemoteProject(rows[0]);
}

export function updateProject(projectId: string, input: { title?: string; background?: string; memorySummary?: string }): DeepProject | null {
  const session = getSession();
  if (!session) throw new Error("Not signed in");

  const projects = readAllProjects();
  let updatedProject: DeepProject | null = null;
  const updatedProjects = projects.map((project) => {
    if (project.id !== projectId || project.userEmail !== session.email) return project;

    updatedProject = {
      ...project,
      title: input.title === undefined ? project.title : input.title.trim().slice(0, 100),
      background: input.background === undefined ? project.background : input.background.trim(),
      memorySummary: input.memorySummary === undefined ? project.memorySummary : input.memorySummary.trim().slice(0, projectMemoryLimit),
      updatedAt: now()
    };

    return updatedProject;
  });

  writeAllProjects(updatedProjects);
  return updatedProject;
}

export async function saveProjectUpdate(projectId: string, input: { title?: string; background?: string; memorySummary?: string }): Promise<DeepProject | null> {
  if (paidSiteEnabled) return paidSiteRequest<DeepProject>("project-update", { projectId, ...input });
  if (!canUseRemoteStore()) return updateProject(projectId, input);

  const patch: Record<string, string> = {
    updated_at: now()
  };
  if (input.title !== undefined) patch.title = input.title.trim().slice(0, 100);
  if (input.background !== undefined) patch.background = input.background.trim();
  if (input.memorySummary !== undefined) patch.memory_summary = input.memorySummary.trim().slice(0, projectMemoryLimit);

  const rows = await supabaseRest<RemoteProjectRow[]>(`/deep_projects?id=eq.${encodeURIComponent(projectId)}&select=*`, {
    method: "PATCH",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify(patch)
  });

  return rows[0] ? mapRemoteProject(rows[0]) : null;
}

export function touchProject(projectId: string) {
  const session = getSession();
  if (!session) return;

  const timestamp = now();
  writeAllProjects(
    readAllProjects().map((project) =>
      project.id === projectId && project.userEmail === session.email ? { ...project, lastOpenedAt: timestamp } : project
    )
  );
}

export async function saveProjectTouch(projectId: string) {
  if (paidSiteEnabled) { await paidSiteRequest("project-touch", { projectId }); return; }
  if (!canUseRemoteStore()) {
    touchProject(projectId);
    return;
  }

  await supabaseRest<null>(`/deep_projects?id=eq.${encodeURIComponent(projectId)}`, {
    method: "PATCH",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify({ last_opened_at: now() })
  });
}

export function deleteProject(projectId: string) {
  const session = getSession();
  if (!session) throw new Error("Not signed in");

  const ownedReadingIds = readAllReadings()
    .filter((reading) => reading.projectId === projectId && reading.userEmail === session.email)
    .map((reading) => reading.id);

  writeAllProjects(readAllProjects().filter((project) => project.id !== projectId || project.userEmail !== session.email));
  writeAllReadings(readAllReadings().filter((reading) => reading.projectId !== projectId || reading.userEmail !== session.email));
  writeAllReadingCards(readAllReadingCards().filter((card) => !ownedReadingIds.includes(card.readingId)));
  writeAllFollowUpMessages(readAllFollowUpMessages().filter((message) => message.projectId !== projectId || message.userEmail !== session.email));
  return getProjects()[0] ?? null;
}

export async function removeProject(projectId: string) {
  if (paidSiteEnabled) {
    await paidSiteRequest("project-remove", { projectId });
    return (await loadProjects())[0] ?? null;
  }
  if (!canUseRemoteStore()) return deleteProject(projectId);

  await supabaseRest<null>(`/deep_projects?id=eq.${encodeURIComponent(projectId)}`, {
    method: "DELETE",
    headers: { Prefer: "return=minimal" }
  });

  const projects = await loadProjects();
  return projects[0] ?? null;
}

function spreadPositions(spreadType: SpreadType) {
  if (spreadType === "three_card") return ["起点", "核心发展", "趋势落点"];
  return ["起点", "推进", "核心主题", "转折", "最终倾向"];
}

function drawUniqueCards(count: number): LenormandCard[] {
  const deck = [...lenormandCards];

  for (let index = deck.length - 1; index > 0; index -= 1) {
    const randomIndex = Math.floor(Math.random() * (index + 1));
    [deck[index], deck[randomIndex]] = [deck[randomIndex], deck[index]];
  }

  return deck.slice(0, count);
}

export function getReadings(projectId: string): ReadingWithCards[] {
  const session = getSession();
  if (!session) return [];

  const cards = readAllReadingCards();
  return readAllReadings()
    .filter((reading) => reading.userEmail === session.email && reading.projectId === projectId)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .map((reading) => ({
      ...reading,
      cards: cards.filter((card) => card.readingId === reading.id).sort((a, b) => a.cardNumber - b.cardNumber)
    }));
}

function normalizeQuestion(value: string) {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

async function assertNotDuplicateReading(input: { projectId: string; spreadType: SpreadType; question: string }) {
  const session = getSession();
  if (!session) return;

  const normalizedQuestion = normalizeQuestion(input.question);
  if (!normalizedQuestion) return;

  const readings = canUseRemoteStore() ? await loadReadings(input.projectId) : getReadings(input.projectId);
  const duplicate = readings.find(
    (reading) =>
      reading.userEmail === session.email &&
      reading.projectId === input.projectId &&
      reading.spreadType === input.spreadType &&
      normalizeQuestion(reading.question) === normalizedQuestion &&
      Date.now() - Date.parse(reading.createdAt) < DUPLICATE_SUBMIT_WINDOW_MS
  );

  if (duplicate) {
    throw new Error("这个问题刚刚已经提交过了，先看看刚抽出的牌面，避免重复消耗解读次数。");
  }
}

async function assertNotDuplicateFollowUp(input: { readingId: string; content: string }) {
  const session = getSession();
  if (!session) return;

  const normalizedContent = normalizeQuestion(input.content);
  if (!normalizedContent) return;

  const messages = await loadFollowUpMessages(input.readingId);
  const duplicate = messages.find(
    (message) =>
      message.userEmail === session.email &&
      message.readingId === input.readingId &&
      message.role === "user" &&
      normalizeQuestion(message.content) === normalizedContent &&
      Date.now() - Date.parse(message.createdAt) < DUPLICATE_SUBMIT_WINDOW_MS
  );

  if (duplicate) {
    throw new Error("这个追问刚刚已经提交过了，先等等当前回复，避免重复消耗 AI 次数。");
  }
}

function getSuccessfulFollowUpCount(messages: FollowUpMessage[]) {
  return messages.filter((message) => message.role === "assistant" && message.content !== FOLLOW_UP_FAILURE_MESSAGE).length;
}

function trimForAi(value: string, limit: number) {
  const normalized = value.trim().replace(/\s+/g, " ");
  return normalized.length > limit ? `${normalized.slice(0, limit)}...` : normalized;
}

export async function loadReadings(projectId: string): Promise<ReadingWithCards[]> {
  if (paidSiteEnabled) return (await paidSiteRequest<PaidReading[]>(`projects/${encodeURIComponent(projectId)}/readings`)).map((reading) => paidReadingForSite(reading));
  if (!canUseRemoteStore()) return getReadings(projectId);

  const readingRows = await supabaseRest<RemoteReadingRow[]>(
    `/deep_readings?select=*&project_id=eq.${encodeURIComponent(projectId)}&order=created_at.desc`
  );
  if (!readingRows.length) return [];

  const readingIds = readingRows.map((reading) => reading.id);
  const cardRows = await supabaseRest<RemoteReadingCardRow[]>(
    `/deep_reading_cards?select=*&reading_id=in.(${readingIds.join(",")})&order=card_number.asc`
  );

  return readingRows.map((readingRow) => ({
    ...mapRemoteReading(readingRow),
    cards: cardRows.filter((card) => card.reading_id === readingRow.id).map(mapRemoteReadingCard)
  }));
}

export async function loadReadingsPage(projectId: string, cursor = ""): Promise<{items: ReadingWithCards[]; nextCursor: string | null}> {
  if (!paidOnlineSiteEnabled) return {items: await loadReadings(projectId), nextCursor: null};
  const page = await paidSiteRequest<import("./paid-local/types").PaidReadingPage>(`projects/${encodeURIComponent(projectId)}/reading-page${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`);
  return { items: page.items.map(reading => paidReadingForSite(reading)), nextCursor: page.nextCursor };
}

export function getFollowUpMessages(readingId: string): FollowUpMessage[] {
  const session = getSession();
  if (!session) return [];

  return readAllFollowUpMessages()
    .filter((message) => message.userEmail === session.email && message.readingId === readingId)
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
}

export async function loadFollowUpMessages(readingId: string): Promise<FollowUpMessage[]> {
  if (paidSiteEnabled) return paidFollowUpsForSite(await paidSiteRequest<PaidReading>(`readings/${encodeURIComponent(readingId)}`));
  if (!canUseRemoteStore()) return getFollowUpMessages(readingId);

  const rows = await supabaseRest<RemoteFollowUpMessageRow[]>(
    `/deep_follow_up_messages?select=*&reading_id=eq.${encodeURIComponent(readingId)}&order=created_at.asc`
  );
  return rows.map(mapRemoteFollowUpMessage);
}

function getReadingWithCards(readingId: string): ReadingWithCards | null {
  const session = getSession();
  if (!session) return null;

  const reading = readAllReadings().find((item) => item.id === readingId && item.userEmail === session.email);
  if (!reading) return null;

  return {
    ...reading,
    cards: readAllReadingCards().filter((card) => card.readingId === reading.id).sort((a, b) => a.cardNumber - b.cardNumber)
  };
}

async function loadReadingWithCards(readingId: string): Promise<ReadingWithCards | null> {
  if (!canUseRemoteStore()) return getReadingWithCards(readingId);

  const readingRows = await supabaseRest<RemoteReadingRow[]>(`/deep_readings?select=*&id=eq.${encodeURIComponent(readingId)}&limit=1`);
  if (!readingRows[0]) return null;

  const cardRows = await supabaseRest<RemoteReadingCardRow[]>(
    `/deep_reading_cards?select=*&reading_id=eq.${encodeURIComponent(readingId)}&order=card_number.asc`
  );

  return {
    ...mapRemoteReading(readingRows[0]),
    cards: cardRows.map(mapRemoteReadingCard)
  };
}

function updateReadingStatus(readingId: string, status: ReadingStatus) {
  writeAllReadings(readAllReadings().map((reading) => (reading.id === readingId ? { ...reading, status } : reading)));
}

async function saveReadingStatus(readingId: string, status: ReadingStatus) {
  if (!canUseRemoteStore()) {
    updateReadingStatus(readingId, status);
    return;
  }

  await supabaseRest<null>(`/deep_readings?id=eq.${encodeURIComponent(readingId)}`, {
    method: "PATCH",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify({ status })
  });
}

function completeReading(readingId: string, result: DeepReadingResult) {
  const completedAt = now();
  const completedReading = readAllReadings().find((reading) => reading.id === readingId);

  writeAllReadings(
    readAllReadings().map((reading) =>
      reading.id === readingId
        ? {
            ...reading,
            status: "completed",
            coreConclusion: result.core_conclusion,
            interpretation: result.interpretation,
            timeWindow: result.time_window,
            uncertainty: result.uncertainty,
            failureReason: null,
            interpretationSource: result.interpretation_source ?? reading.interpretationSource,
            ruleEngineVersion: result.rule_engine_version ?? reading.ruleEngineVersion ?? null,
            ruleEngineSchemaVersion: result.rule_engine_schema_version ?? reading.ruleEngineSchemaVersion ?? null,
            ruleEngineResult: result.rule_engine_result ?? reading.ruleEngineResult ?? null,
            generationErrorCode: null,
            completedAt
          }
        : reading
    )
  );

  if (completedReading && completedReading.interpretationSource !== "rule_engine") {
    recordDailyQuotaEvent({
      userEmail: completedReading.userEmail,
      kind: "deep_reading",
      sourceId: readingId
    });
  }
}

async function saveCompletedReading(readingId: string, result: DeepReadingResult) {
  if (!canUseRemoteStore()) {
    completeReading(readingId, result);
    return;
  }

  const completedReading = await loadReadingWithCards(readingId);

  await supabaseRest<null>(`/deep_readings?id=eq.${encodeURIComponent(readingId)}`, {
    method: "PATCH",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify({
      status: "completed",
      core_conclusion: result.core_conclusion,
      interpretation: result.interpretation,
      time_window: result.time_window,
      uncertainty: result.uncertainty,
      failure_reason: null,
      interpretation_source: result.interpretation_source ?? completedReading?.interpretationSource ?? "ai",
      rule_engine_version: result.rule_engine_version ?? null,
      rule_engine_schema_version: result.rule_engine_schema_version ?? null,
      rule_engine_result: result.rule_engine_result ?? null,
      generation_error_code: null,
      completed_at: now()
    })
  });

  if (completedReading && completedReading.interpretationSource !== "rule_engine") {
    recordDailyQuotaEvent({
      userEmail: completedReading.userEmail,
      kind: "deep_reading",
      sourceId: readingId
    });
  }
}

async function authHeaders(): Promise<HeadersInit> {
  const session = await getValidSession();
  return { Authorization: `Bearer ${session.accessToken}` };
}

async function resolveReadingSourceForCreation(spreadType: SpreadType, explicitSource?: InterpretationSource): Promise<InterpretationSource> {
  if (!canUseRemoteStore()) {
    return resolveInterpretationSource({
      flags: getRuleEngineFeatureFlags(),
      spreadSize: spreadSizeForSpreadType(spreadType),
      explicitSource
    }).source;
  }

  try {
    const response = await fetch("/api/deep-reading/source", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(await authHeaders())
      },
      body: JSON.stringify({ spreadType, explicitSource })
    });
    if (!response.ok) return "ai";
    const payload = (await response.json()) as SourceResolutionPayload;
    return payload.source === "rule_engine" ? "rule_engine" : "ai";
  } catch {
    return "ai";
  }
}

export async function getRuleEngineOwnerTrialAccess() {
  if (paidSiteEnabled) return { allowed: false, enabled: false, reason: "local_paid_preview" };
  if (!canUseRemoteStore()) return { allowed: false, enabled: false, reason: "local_store" };

  try {
    const response = await fetch("/api/deep-reading/rule-engine/trial-access", {
      method: "GET",
      headers: await authHeaders()
    });
    if (!response.ok) return { allowed: false, enabled: false, reason: "request_failed" };
    const payload = (await response.json()) as RuleEngineTrialAccessPayload;
    return {
      allowed: payload.allowed === true,
      enabled: payload.enabled === true,
      reason: typeof payload.reason === "string" ? payload.reason : "unknown"
    };
  } catch {
    return { allowed: false, enabled: false, reason: "request_failed" };
  }
}

function failReading(readingId: string, failureReason?: string, generationErrorCode?: string) {
  writeAllReadings(
    readAllReadings().map((reading) =>
      reading.id === readingId
        ? { ...reading, status: "failed", failureReason: failureReason ?? reading.failureReason ?? null, generationErrorCode: generationErrorCode ?? reading.generationErrorCode ?? null }
        : reading
    )
  );
}

async function saveFailedReading(readingId: string, failureReason?: string, generationErrorCode?: string) {
  if (!canUseRemoteStore()) {
    failReading(readingId, failureReason, generationErrorCode);
    return;
  }

  await supabaseRest<null>(`/deep_readings?id=eq.${encodeURIComponent(readingId)}`, {
    method: "PATCH",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify({ status: "failed", ...(failureReason ? { failure_reason: failureReason } : {}), ...(generationErrorCode ? { generation_error_code: generationErrorCode } : {}) })
  });
}

function limitReadingToCardsOnly(readingId: string) {
  updateReadingStatus(readingId, "quota_limited");
}

async function saveLimitedReading(readingId: string) {
  await saveReadingStatus(readingId, "quota_limited");
}

async function buildGenerationPayload(readingId: string) {
  const reading = await loadReadingWithCards(readingId);
  if (!reading) throw new Error("Reading not found");

  const project = await loadProject(reading.projectId);
  if (!project) throw new Error("Project not found");

  const projectReadings = await loadReadings(reading.projectId);
  const recentReadings = projectReadings
    .filter((item) => item.id !== reading.id && item.status === "completed")
    .slice(0, AI_RECENT_READING_LIMIT)
    .map((item) => ({
      createdAt: item.createdAt,
      question: trimForAi(item.question, AI_RECENT_TEXT_LIMIT),
      spreadType: item.spreadType,
      cards: item.cards,
      coreConclusion: trimForAi(item.coreConclusion, AI_RECENT_TEXT_LIMIT)
    }));

  const allProjectMessages = canUseRemoteStore()
    ? await supabaseRest<RemoteFollowUpMessageRow[]>(
        `/deep_follow_up_messages?select=*&project_id=eq.${encodeURIComponent(reading.projectId)}&order=created_at.desc&limit=${AI_RECENT_MESSAGE_LIMIT}`
      ).then((rows) => rows.reverse().map(mapRemoteFollowUpMessage))
    : readAllFollowUpMessages().filter((message) => message.userEmail === reading.userEmail && message.projectId === reading.projectId);

  const recentProjectMessages = allProjectMessages
    .filter((message) => message.userEmail === reading.userEmail && message.projectId === reading.projectId)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .slice(0, AI_RECENT_MESSAGE_LIMIT)
    .reverse()
    .map((message) => {
      const sourceReading = getReadingWithCards(message.readingId);
      return {
        createdAt: message.createdAt,
        readingQuestion: sourceReading?.question ? trimForAi(sourceReading.question, AI_RECENT_TEXT_LIMIT) : "Unknown reading",
        role: message.role,
        content: trimForAi(message.content, AI_RECENT_TEXT_LIMIT)
      };
    });

  return {
    currentDate: new Date().toISOString().slice(0, 10),
    project: {
      title: project.title,
      background: trimForAi(project.background, AI_PROJECT_BACKGROUND_LIMIT),
      memorySummary: trimForAi(project.memorySummary, AI_PROJECT_MEMORY_LIMIT)
    },
    reading: {
      id: reading.id,
      question: reading.question,
      spreadType: reading.spreadType,
      interpretationSource: reading.interpretationSource
    },
    cards: reading.cards,
    recentReadings,
    recentProjectMessages
  };
}

export function createReading(input: { projectId: string; spreadType: SpreadType; question: string }) {
  const session = getSession();
  if (!session) throw new Error("Not signed in");

  const project = getProject(input.projectId);
  if (!project) throw new Error("Project not found");

  const timestamp = now();
  const reading: DeepReading = {
    id: newId(),
    userEmail: session.email,
    projectId: input.projectId,
    question: input.question.trim().slice(0, 300),
    spreadType: input.spreadType,
    status: "drawing",
    coreConclusion: "",
    interpretation: "",
    timeWindow: null,
    uncertainty: "",
    failureReason: null,
    interpretationSource: "ai",
    ruleEngineVersion: null,
    ruleEngineSchemaVersion: null,
    ruleEngineResult: null,
    generationErrorCode: null,
    createdAt: timestamp,
    completedAt: null
  };

  writeAllReadings([...readAllReadings(), reading]);

  const positions = spreadPositions(input.spreadType);
  const drawnCards = drawUniqueCards(input.spreadType === "three_card" ? 3 : 5).map((card, index) => ({
    id: newId(),
    readingId: reading.id,
    cardNumber: index + 1,
    cardSlug: card.slug,
    position: positions[index],
    nameEn: card.nameEn,
    nameZh: card.nameZh
  }));

  writeAllReadingCards([...readAllReadingCards(), ...drawnCards]);

  touchProject(input.projectId);

  return {
    ...reading,
    cards: drawnCards
  };
}

export async function saveReading(input: { projectId: string; spreadType: SpreadType; question: string; explicitSource?: InterpretationSource }) {
  if (paidSiteEnabled) {
    const scope = `draw:${input.projectId}:${input.spreadType}:${input.question.trim()}`;
    const reading = await paidSiteRequest<PaidReading>("draw", { projectId: input.projectId, spread: input.spreadType, question: input.question, requestKey: stablePaidRequestKey(scope) });
    completePaidRequestKey(scope);
    return paidReadingForSite(reading);
  }
  await assertNotDuplicateReading(input);

  if (!canUseRemoteStore()) return createReading(input);

  const session = getSession();
  if (!session?.userId) throw new Error("Not signed in");

  const project = await loadProject(input.projectId);
  if (!project) throw new Error("Project not found");

  const interpretationSource = await resolveReadingSourceForCreation(input.spreadType, input.explicitSource);
  const timestamp = now();
  const reading: DeepReading = {
    id: newId(),
    userEmail: session.email,
    projectId: input.projectId,
    question: input.question.trim().slice(0, 300),
    spreadType: input.spreadType,
    status: "drawing",
    coreConclusion: "",
    interpretation: "",
    timeWindow: null,
    uncertainty: "",
    failureReason: null,
    interpretationSource,
    ruleEngineVersion: null,
    ruleEngineSchemaVersion: null,
    ruleEngineResult: null,
    generationErrorCode: null,
    createdAt: timestamp,
    completedAt: null
  };

  await supabaseRest<RemoteReadingRow[]>("/deep_readings?select=*", {
    method: "POST",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify({
      id: reading.id,
      user_id: session.userId,
      project_id: input.projectId,
      question: reading.question,
      spread_type: input.spreadType,
      status: "drawing",
      core_conclusion: "",
      interpretation: "",
      uncertainty: "",
      failure_reason: null,
      interpretation_source: interpretationSource,
      rule_engine_version: null,
      rule_engine_schema_version: null,
      rule_engine_result: null,
      generation_error_code: null,
      created_at: timestamp
    })
  });

  const positions = spreadPositions(input.spreadType);
  const drawnCards = drawUniqueCards(input.spreadType === "three_card" ? 3 : 5).map((card, index) => ({
    id: newId(),
    readingId: reading.id,
    cardNumber: index + 1,
    cardSlug: card.slug,
    position: positions[index],
    nameEn: card.nameEn,
    nameZh: card.nameZh
  }));

  await supabaseRest<RemoteReadingCardRow[]>("/deep_reading_cards?select=*", {
    method: "POST",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify(
      drawnCards.map((card) => ({
        id: card.id,
        reading_id: card.readingId,
        card_number: card.cardNumber,
        card_slug: card.cardSlug,
        position: card.position,
        name_en: card.nameEn,
        name_zh: card.nameZh
      }))
    )
  });
  await saveProjectTouch(input.projectId);

  return {
    ...reading,
    cards: drawnCards
  };
}

export async function generateDeepReading(readingId: string, options?: { confirmReveal: true }) {
  if (paidSiteEnabled) { await paidSiteRequest<PaidReading>("unlock", { readingId, ...options }); return; }
  const existingReading = await loadReadingWithCards(readingId);
  if (!existingReading || existingReading.status !== "drawing") return;

  await saveReadingStatus(readingId, "generating");

  try {
    const payload = await buildGenerationPayload(readingId);
    if (existingReading.interpretationSource === "rule_engine") {
      const response = await fetch("/api/deep-reading/rule-engine", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(await authHeaders())
        },
        body: JSON.stringify(payload)
      });

      if (response.status === 401) {
        throw new Error("请重新登录后再生成规则解读。");
      }
      if (!response.ok) {
        const payload = await readApiErrorPayload(response);
        await saveFailedReading(readingId, payload.reason, payload.code);
        throw new Error(payload.message ?? "规则解读暂时没有生成成功。");
      }

      const result = assertDeepReadingResult((await response.json()) as RuleEngineApiResult);
      await saveCompletedReading(readingId, result);
      return;
    }

    const response = await fetch("/api/deep-reading", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(await authHeaders())
      },
      body: JSON.stringify(payload)
    });

    if (response.status === 401) {
      throw new Error("请重新登录后再生成 AI 解读。");
    }
    if (!response.ok) {
      const payload = await readApiErrorPayload(response);
      if (payload.code === "QUOTA_EXCEEDED") {
        await saveLimitedReading(readingId);
        throw new QuotaExceededError(getFriendlyAiFailureMessage(payload));
      }
      await saveFailedReading(readingId, payload.reason);
      throw new Error(getFriendlyAiFailureMessage(payload));
    }

    const result = assertDeepReadingResult(await response.json());
    await saveCompletedReading(readingId, { ...result, interpretation_source: "ai" });
  } catch (error) {
    if (error instanceof Error && error.name !== "QuotaExceededError") {
      await saveFailedReading(readingId);
    }
    throw error;
  }
}

async function buildFollowUpPayload(readingId: string) {
  const reading = await loadReadingWithCards(readingId);
  if (!reading) throw new Error("Reading not found");
  if (reading.status !== "completed") throw new Error("Reading is not completed");

  const project = await loadProject(reading.projectId);
  if (!project) throw new Error("Project not found");

  return {
    currentDate: new Date().toISOString().slice(0, 10),
    project: {
      title: project.title,
      background: project.background,
      memorySummary: project.memorySummary
    },
    reading: {
      id: reading.id,
      question: reading.question,
      spreadType: reading.spreadType,
      coreConclusion: reading.coreConclusion,
      interpretation: reading.interpretation,
      timeWindow: reading.timeWindow,
      uncertainty: reading.uncertainty,
      interpretationSource: reading.interpretationSource,
      ruleEngineSummary: reading.ruleEngineResult
    },
    cards: reading.cards,
    messages: (await loadFollowUpMessages(readingId)).map((message) => ({
      role: message.role,
      content: message.content,
      createdAt: message.createdAt
    }))
  };
}

export async function sendFollowUpMessage(input: { readingId: string; content: string }) {
  if (paidSiteEnabled) {
    // Preserve per-tab retry keys without writing the question into browser storage.
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input.content.trim()));
    const key = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
    const scope = `follow:${input.readingId}:${key}`;
    try {
      const reading = await paidSiteRequest<PaidReading>("follow-up", { readingId: input.readingId, question: input.content, requestKey: stablePaidRequestKey(scope) });
      return paidFollowUpsForSite(reading).filter((item) => item.role === "assistant").slice(-1)[0];
    } catch (error) {
      if (error instanceof PaidSiteError && isReadingSafetyCode(error.code)) completePaidRequestKey(scope);
      throw error;
    }
  }
  const session = getSession();
  if (!session) throw new Error("Not signed in");

  const reading = await loadReadingWithCards(input.readingId);
  if (!reading) throw new Error("Reading not found");
  if (reading.status !== "completed") throw new Error("Reading is not completed");

  const trimmed = input.content.trim().slice(0, 500);
  if (!trimmed) throw new Error("Message is empty");

  await assertNotDuplicateFollowUp({ readingId: reading.id, content: trimmed });
  const existingMessages = await loadFollowUpMessages(reading.id);
  if (!hasUnlimitedAiAccess(session) && getSuccessfulFollowUpCount(existingMessages) >= FREE_FOLLOW_UP_LIMIT) {
    throw new QuotaExceededError(FOLLOW_UP_QUOTA_MESSAGE);
  }

  const userMessage: FollowUpMessage = {
    id: newId(),
    userEmail: session.email,
    projectId: reading.projectId,
    readingId: reading.id,
    role: "user",
    content: trimmed,
    createdAt: now()
  };

  if (canUseRemoteStore()) {
    await supabaseRest<RemoteFollowUpMessageRow[]>("/deep_follow_up_messages?select=*", {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({
        id: userMessage.id,
        user_id: session.userId,
        project_id: userMessage.projectId,
        reading_id: userMessage.readingId,
        role: userMessage.role,
        content: userMessage.content,
        created_at: userMessage.createdAt
      })
    });
    await saveProjectTouch(reading.projectId);
  } else {
    writeAllFollowUpMessages([...readAllFollowUpMessages(), userMessage]);
    touchProject(reading.projectId);
  }

  try {
    const payload = await buildFollowUpPayload(reading.id);
    const response = await fetch("/api/deep-reading/follow-up", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(await authHeaders())
      },
      body: JSON.stringify(payload)
    });

    if (response.status === 401) {
      throw new Error("请重新登录后再追问。");
    }
    if (!response.ok) {
      const payload = await readApiErrorPayload(response);
      if (payload.code === "QUOTA_EXCEEDED") {
        throw new QuotaExceededError(getFriendlyAiFailureMessage(payload));
      }
      throw new Error(getFriendlyAiFailureMessage(payload));
    }

    const result: DeepFollowUpResult = assertDeepFollowUpResult(await response.json());
    const assistantMessage: FollowUpMessage = {
      id: newId(),
      userEmail: session.email,
      projectId: reading.projectId,
      readingId: reading.id,
      role: "assistant",
      content: result.answer,
      createdAt: now()
    };

    if (canUseRemoteStore()) {
      await supabaseRest<RemoteFollowUpMessageRow[]>("/deep_follow_up_messages?select=*", {
        method: "POST",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({
          id: assistantMessage.id,
          user_id: session.userId,
          project_id: assistantMessage.projectId,
          reading_id: assistantMessage.readingId,
          role: assistantMessage.role,
          content: assistantMessage.content,
          created_at: assistantMessage.createdAt
        })
      });
      recordDailyQuotaEvent({
        userEmail: session.email,
        kind: "follow_up",
        sourceId: assistantMessage.id
      });
    } else {
      writeAllFollowUpMessages([...readAllFollowUpMessages(), assistantMessage]);
      recordDailyQuotaEvent({
        userEmail: session.email,
        kind: "follow_up",
        sourceId: assistantMessage.id
      });
    }
    return assistantMessage;
  } catch (error) {
    if (error instanceof Error && error.name === "QuotaExceededError") {
      throw error;
    }

    const fallbackMessage: FollowUpMessage = {
      id: newId(),
      userEmail: session.email,
      projectId: reading.projectId,
      readingId: reading.id,
      role: "assistant",
      content: FOLLOW_UP_FAILURE_MESSAGE,
      createdAt: now()
    };

    if (canUseRemoteStore()) {
      await supabaseRest<RemoteFollowUpMessageRow[]>("/deep_follow_up_messages?select=*", {
        method: "POST",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({
          id: fallbackMessage.id,
          user_id: session.userId,
          project_id: fallbackMessage.projectId,
          reading_id: fallbackMessage.readingId,
          role: fallbackMessage.role,
          content: fallbackMessage.content,
          created_at: fallbackMessage.createdAt
        })
      });
    } else {
      writeAllFollowUpMessages([...readAllFollowUpMessages(), fallbackMessage]);
    }
    throw error;
  }
}

export function formatProjectDate(value: string) {
  const date = new Date(value);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  const time = date.toLocaleTimeString("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  });

  if (date.toDateString() === today.toDateString()) return `今天 ${time}`;
  if (date.toDateString() === yesterday.toDateString()) return `昨天 ${time}`;

  return `${date.getMonth() + 1}月${date.getDate()}日 ${time}`;
}

function formatPromptCards(cards: DeepReadingCard[]) {
  return cards.map((card) => `${card.position}：${card.cardNumber}. ${card.nameEn} / ${card.nameZh}`).join("\n");
}

function formatPromptMessages(messages: FollowUpMessage[]) {
  if (!messages.length) return "暂无";
  return messages
    .slice(-6)
    .map((message) => `${message.role === "user" ? "用户" : "AI"}：${message.content}`)
    .join("\n");
}

export async function buildExternalReadingPrompt(readingId: string, includeRecentContext = true) {
  if (paidSiteEnabled) throw new Error("付费解读预览不提供内部 Prompt。");
  const reading = await loadReadingWithCards(readingId);
  if (!reading) throw new Error("Reading not found");

  const project = await loadProject(reading.projectId);
  if (!project) throw new Error("Project not found");

  const recentReadings = (await loadReadings(reading.projectId))
    .filter((item) => item.id !== reading.id && item.status === "completed")
    .slice(0, 3);
  const messages = await loadFollowUpMessages(reading.id);

  const recentContext =
    includeRecentContext && recentReadings.length
    ? recentReadings
        .map(
          (item, index) =>
            `近${index + 1}次问题：${item.question}\n牌面：\n${formatPromptCards(item.cards)}\n结论：${item.coreConclusion || "暂无"}`
        )
        .join("\n\n")
    : "暂无";

  return `You are a professional Lenormand Reader for Flora Lenormand Deep Reading.

Core rules:
- You must answer in Simplified Chinese only. Do not output English unless it is a Lenormand card name.
- Combination first, individual meanings second.
- This is Lenormand, not Tarot.
- Always answer the user's current question first.
- Never invent missing project history or real-world facts.
- Reality facts explicitly provided by the user have priority over divination.
- For three_card, read 1+2, 2+3, then 1+2+3 as a continuous development.
- For five_card_linear, Card 3 is the core theme. Read 1+2, 2+3, 3+4, 4+5, then the whole five-card process.
- Do not mechanically explain each card as an encyclopedia entry.
- Fox is not automatically cheating. Snake is not automatically a third party. Ring is not automatically marriage.
- Avoid absolute predictions. Give clear but probabilistic conclusions.
- If the cards do not support a clear time window, say so directly.
- This reading is for entertainment and self-reflection only. It is not psychological, medical, legal, financial, or other professional advice.

Answer format:
1. 核心结论
2. 组合解读
3. 时间与不确定性
4. 给我的温柔提醒

CURRENT DATE:
${new Date().toISOString().slice(0, 10)}

PROJECT:
${project.title}

PROJECT BACKGROUND:
${project.background || "None"}

PROJECT MEMORY:
${project.memorySummary || "None"}

CURRENT QUESTION:
${reading.question}

READING ID:
${reading.id}

SPREAD TYPE:
${reading.spreadType}

CARDS IN ORDER:
${formatPromptCards(reading.cards)}

CURRENT CONVERSATION:
${formatPromptMessages(messages)}

RELEVANT PREVIOUS READINGS:
${recentContext}`;
}

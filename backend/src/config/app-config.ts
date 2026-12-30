import { z } from 'zod';

export const APP_CONFIG = Symbol('APP_CONFIG');

export interface LlmConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface FacebookConfig {
  pageId: string;
  pageAccessToken: string;
}

export interface MetaAppConfig {
  appId: string;
  appSecret: string;
}

export interface ThreadsConfig {
  userId: string;
  longLivedToken: string;
}

export interface AppConfig {
  port: number;
  appPublicUrl: string;
  publicBaseUrl?: string | null;
  corsOrigin: string;
  timezone: string;
  databaseUrl: string;
  mezon: {
    botId: string;
    token: string;
    host: string;
    port: string;
    listenChannelIds: string[];
    commandPrefix: string;
  };
  llm: LlmConfig | null;
  facebook?: FacebookConfig | null;
  metaApp?: MetaAppConfig | null;
  threads?: ThreadsConfig | null;
  tokenEncryptionKey?: string | null;
}

const mezonId = z.string().regex(/^\d{15,20}$/, 'must be a numeric Mezon ID');
const mezonIdList = z
  .string()
  .transform((value) => value.split(/[\s,]+/).filter(Boolean))
  .pipe(z.array(mezonId));

const envSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  APP_PUBLIC_URL: z.string().url('must be a valid URL').default('http://localhost:5173'),
  PUBLIC_BASE_URL: z.string().url('must be a valid URL').optional(),
  VERCEL_URL: z.string().optional(),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
  TIMEZONE: z
    .string()
    .refine(isTimezone, 'must be a valid IANA timezone')
    .default('Asia/Ho_Chi_Minh'),
  DATABASE_URL: z
    .string()
    .min(1)
    .default('postgresql://postgres:postgres@localhost:5432/mezon_x_sync?schema=public'),
  MEZON_BOT_ID: mezonId.optional(),
  MEZON_TOKEN: z.string().default(''),
  MEZON_HOST: z.string().default('gw.mezon.ai'),
  MEZON_PORT: z.string().regex(/^\d+$/, 'must be numeric').default('443'),
  MEZON_LISTEN_CHANNEL_IDS: mezonIdList.optional(),
  MEZON_COMMAND_PREFIX: z.string().default('!post'),
  MEZON_LLM_BASE_URL: z.string().url('must be a valid URL').optional(),
  MEZON_LLM_API_KEY: z.string().optional(),
  MEZON_LLM_MODEL: z.string().optional(),
  LLM_BASE_URL: z.string().url('must be a valid URL').optional(),
  LLM_API_KEY: z.string().optional(),
  LLM_MODEL: z.string().optional(),
  FB_PAGE_ID: z.string().optional(),
  FB_PAGE_ACCESS_TOKEN: z.string().optional(),
  META_APP_ID: z.string().optional(),
  META_APP_SECRET: z.string().optional(),
  FB_APP_ID: z.string().optional(),
  FB_APP_SECRET: z.string().optional(),
  THREADS_USER_ID: z.string().optional(),
  THREADS_LONG_LIVED_TOKEN: z.string().optional(),
  TOKEN_ENCRYPTION_KEY: z
    .string()
    .min(16, 'must be at least 16 characters')
    .optional(),
});

type EnvValues = z.infer<typeof envSchema>;

export function loadAppConfig(env: NodeJS.ProcessEnv): AppConfig {
  const provided = Object.fromEntries(
    Object.entries(env)
      .map(([name, value]) => [name, value?.trim()])
      .filter(([, value]) => value),
  );

  const result = envSchema.safeParse(provided);
  if (!result.success) {
    const problems = result.error.issues.map(
      (issue) => `${issue.path.join('.')}: ${issue.message}`,
    );
    throw new Error(`Invalid environment variables:\n- ${problems.join('\n- ')}`);
  }

  const values = result.data;

  const appPublicUrl = values.APP_PUBLIC_URL.replace(/\/+$/, '');
  const vercelHttpsUrl = values.VERCEL_URL
    ? values.VERCEL_URL.startsWith('http')
      ? values.VERCEL_URL.replace(/\/+$/, '')
      : `https://${values.VERCEL_URL.replace(/\/+$/, '')}`
    : null;
  const resolvedPublicBaseUrl =
    (values.PUBLIC_BASE_URL ? values.PUBLIC_BASE_URL.replace(/\/+$/, '') : null) ??
    vercelHttpsUrl ??
    (appPublicUrl.startsWith('https://') ? appPublicUrl : null);

  return {
    port: values.PORT,
    appPublicUrl,
    publicBaseUrl: resolvedPublicBaseUrl,
    corsOrigin: values.CORS_ORIGIN,
    timezone: values.TIMEZONE,
    databaseUrl: values.DATABASE_URL,
    mezon: {
      botId: values.MEZON_BOT_ID ?? '',
      token: values.MEZON_TOKEN,
      host: values.MEZON_HOST,
      port: values.MEZON_PORT,
      listenChannelIds: values.MEZON_LISTEN_CHANNEL_IDS ?? [],
      commandPrefix: values.MEZON_COMMAND_PREFIX,
    },
    llm: readLlmConfig(values),
    facebook: readFacebookConfig(values),
    metaApp: readMetaAppConfig(values),
    threads: readThreadsConfig(values),
    tokenEncryptionKey: values.TOKEN_ENCRYPTION_KEY ?? null,
  };
}

const DEFAULT_MEZON_LLM_BASE_URL = 'https://llm.mrdnd.dev';
const DEFAULT_MEZON_LLM_MODEL = 'claude-haiku-5-5';

function readLlmConfig(values: EnvValues): LlmConfig | null {
  const hasMezonKey = Boolean(values.MEZON_LLM_API_KEY);
  const baseUrl =
    values.MEZON_LLM_BASE_URL ??
    values.LLM_BASE_URL ??
    (hasMezonKey ? DEFAULT_MEZON_LLM_BASE_URL : undefined);
  const apiKey = values.MEZON_LLM_API_KEY ?? values.LLM_API_KEY;
  const model =
    values.MEZON_LLM_MODEL ??
    values.LLM_MODEL ??
    (hasMezonKey ? DEFAULT_MEZON_LLM_MODEL : undefined);

  if (baseUrl && apiKey && model) {
    return { baseUrl: baseUrl.replace(/(?:\/v1)?\/*$/, ''), apiKey, model };
  }
  if (baseUrl || apiKey || model) {
    throw new Error(
      'LLM_BASE_URL, LLM_API_KEY, and LLM_MODEL must all be set or all left empty',
    );
  }
  return null;
}

function readFacebookConfig(values: EnvValues): FacebookConfig | null {
  const { FB_PAGE_ID: pageId, FB_PAGE_ACCESS_TOKEN: pageAccessToken } = values;
  if (pageId && pageAccessToken) {
    return { pageId, pageAccessToken };
  }
  if (pageId || pageAccessToken) {
    throw new Error('FB_PAGE_ID and FB_PAGE_ACCESS_TOKEN must both be set or both left empty');
  }
  return null;
}

function readMetaAppConfig(values: EnvValues): MetaAppConfig | null {
  const appId = values.META_APP_ID ?? values.FB_APP_ID;
  const appSecret = values.META_APP_SECRET ?? values.FB_APP_SECRET;
  if (appId && appSecret) {
    return { appId, appSecret };
  }
  if (appId || appSecret) {
    throw new Error(
      'META_APP_ID (or FB_APP_ID) and META_APP_SECRET (or FB_APP_SECRET) must both be set or both left empty',
    );
  }
  return null;
}

function readThreadsConfig(values: EnvValues): ThreadsConfig | null {
  const { THREADS_USER_ID: userId, THREADS_LONG_LIVED_TOKEN: longLivedToken } = values;
  if (userId && longLivedToken) {
    return { userId, longLivedToken };
  }
  if (userId || longLivedToken) {
    throw new Error(
      'THREADS_USER_ID and THREADS_LONG_LIVED_TOKEN must both be set or both left empty',
    );
  }
  return null;
}

function isTimezone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

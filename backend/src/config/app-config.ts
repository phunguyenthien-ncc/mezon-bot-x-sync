import { z } from 'zod';

export const APP_CONFIG = Symbol('APP_CONFIG');

export interface LlmConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface AppConfig {
  port: number;
  appPublicUrl: string;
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
}

const mezonId = z.string().regex(/^\d{15,20}$/, 'must be a numeric Mezon ID');
const mezonIdList = z
  .string()
  .transform((value) => value.split(/[\s,]+/).filter(Boolean))
  .pipe(z.array(mezonId));

const envSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  APP_PUBLIC_URL: z.string().url('must be a valid URL').default('http://localhost:5173'),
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
  LLM_BASE_URL: z.string().url('must be a valid URL').optional(),
  LLM_API_KEY: z.string().optional(),
  LLM_MODEL: z.string().optional(),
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

  return {
    port: values.PORT,
    appPublicUrl: values.APP_PUBLIC_URL.replace(/\/+$/, ''),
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
  };
}

function readLlmConfig(values: EnvValues): LlmConfig | null {
  const { LLM_BASE_URL: baseUrl, LLM_API_KEY: apiKey, LLM_MODEL: model } = values;
  if (baseUrl && apiKey && model) {
    return { baseUrl: baseUrl.replace(/(?:\/v1)?\/*$/, ''), apiKey, model };
  }
  if (baseUrl || apiKey || model) {
    throw new Error('LLM_BASE_URL, LLM_API_KEY, and LLM_MODEL must all be set or all left empty');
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

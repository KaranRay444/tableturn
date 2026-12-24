export interface Config {
  port: number;
  databaseUrl: string | null;
  jwtSecret: string;
  jwtExpiresIn: string;
  razorpay: {
    keyId: string | null;
    keySecret: string | null;
    webhookSecret: string | null;
  };
  seedDemo: boolean;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return {
    port: Number(env.PORT ?? 4000),
    databaseUrl: env.DATABASE_URL || null,
    jwtSecret: env.JWT_SECRET || 'dev-only-secret-change-me',
    jwtExpiresIn: env.JWT_EXPIRES_IN || '12h',
    razorpay: {
      keyId: env.RAZORPAY_KEY_ID || null,
      keySecret: env.RAZORPAY_KEY_SECRET || null,
      webhookSecret: env.RAZORPAY_WEBHOOK_SECRET || null,
    },
    seedDemo: env.SEED_DEMO !== 'false',
  };
}

export function paymentsConfigured(config: Config): boolean {
  return Boolean(config.razorpay.keyId && config.razorpay.keySecret);
}

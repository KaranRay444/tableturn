export interface Config {
  port: number;
  nodeEnv: string;
  databaseUrl: string | null;
  jwtSecret: string;
  jwtExpiresIn: string;
  razorpay: {
    keyId: string | null;
    keySecret: string | null;
    webhookSecret: string | null;
  };
  seedDemo: boolean;
  /** Super-admin (owner) login, env-only. Null = owner dashboard login disabled. */
  ownerEmail: string | null;
  ownerPassword: string | null;
}

export const DEV_JWT_SECRET = 'dev-only-secret-change-me';

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const nodeEnv = env.NODE_ENV || 'development';
  const jwtSecret = env.JWT_SECRET || DEV_JWT_SECRET;
  // Fail fast in production: staff tokens signed with the public dev secret
  // would let anyone forge an admin login. Better to refuse to boot than
  // to run wide open. Set JWT_SECRET (long random value) in the host env.
  if (nodeEnv === 'production' && (jwtSecret === DEV_JWT_SECRET || jwtSecret.length < 16)) {
    throw new Error(
      'JWT_SECRET is missing or too weak for production. ' +
        'Set JWT_SECRET to a long random value (32+ characters) in the environment and redeploy.',
    );
  }
  return {
    port: Number(env.PORT ?? 4000),
    nodeEnv,
    databaseUrl: env.DATABASE_URL || null,
    jwtSecret,
    jwtExpiresIn: env.JWT_EXPIRES_IN || '12h',
    razorpay: {
      keyId: env.RAZORPAY_KEY_ID || null,
      keySecret: env.RAZORPAY_KEY_SECRET || null,
      webhookSecret: env.RAZORPAY_WEBHOOK_SECRET || null,
    },
    seedDemo: env.SEED_DEMO !== 'false',
    ownerEmail: env.OWNER_EMAIL ? env.OWNER_EMAIL.toLowerCase() : null,
    ownerPassword: env.OWNER_PASSWORD || null,
  };
}

export function paymentsConfigured(config: Config): boolean {
  return Boolean(config.razorpay.keyId && config.razorpay.keySecret);
}

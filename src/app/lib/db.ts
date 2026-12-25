import { PrismaClient } from '../../generated/client'
import { Pool } from 'pg'
import { PrismaPg } from '@prisma/adapter-pg'
import fs from 'fs'
import path from 'path'
import { hasSurveyExtendedFieldsInRuntime } from './surveySignaturesDb'
import { hasRequisitionExtendedFieldsInRuntime } from './requisitionSignaturesDb'

const originalEmitWarning = process.emitWarning;
process.emitWarning = function(warning: string | Error, ...args: unknown[]) {
  if (typeof warning === 'string' && warning.includes('Calling client.query() when the client is already executing a query')) {
    return;
  }
  if (typeof warning !== 'string' && warning?.message && warning.message.includes('Calling client.query() when the client is already executing a query')) {
    return;
  }
  return Reflect.apply(originalEmitWarning as (...a: unknown[]) => void, process, [warning, ...args]);
};

const prismaClientSingleton = () => {
  let dbUrl = process.env.DATABASE_URL;
  if (!dbUrl) {
    try {
      const envPath = path.join(process.cwd(), '.env');
      const envFile = fs.readFileSync(envPath, 'utf-8');
      const match = envFile.match(/DATABASE_URL="?([^"\n]+)"?/);
      if (match) dbUrl = match[1];
    } catch {
      console.warn("Failed to load DATABASE_URL from .env file");
    }
  }
  const pool = new Pool({ 
    connectionString: dbUrl || undefined,
    max: 10, // Keep combined pool sizes (db 10 + teraDb 4 + paymentRequests 3 = 17) safely within pooler limits
    idleTimeoutMillis: 15000, // Recycle idle sockets before PgBouncer/NAT drops them silently
    connectionTimeoutMillis: 30000, // Match pool_timeout=30s so concurrent bursts can queue cleanly without premature 10s aborts
    query_timeout: 20000, // Evict half-open/stalled sockets at 20s (< connectionTimeoutMillis) so queued waiters get a fresh client
    maxLifetimeSeconds: 300, // Periodically rotate pooled connections every 5 minutes
    keepAlive: true,
    keepAliveInitialDelayMillis: 5000,
    allowExitOnIdle: true,
  })

  // Prevent unhandled errors on idle clients from terminating the connection or app
  pool.on('error', (err) => {
    // Supabase pgBouncer terminates idle connections periodically, which is expected
    if (err.message.includes('Connection terminated') || err.message.includes('timeout') || err.message.includes('closed')) {
      return;
    }
    console.warn('Unexpected error on idle client (primary db pool):', err.message)
  })

  const adapter = new PrismaPg(pool, { disposeExternalPool: true })
  const client = new PrismaClient({
    adapter,
    log: ['error', 'warn'],
  })
  return client
}

export function isTransientDbError(error: unknown): boolean {
  const msg = (error instanceof Error ? error.message : String(error ?? '')).toLowerCase();
  const code = typeof (error as { code?: unknown })?.code === 'string'
    ? ((error as { code: string }).code).toLowerCase()
    : '';
  return (
    msg.includes('timeout exceeded when trying to connect') ||
    msg.includes('connection terminated') ||
    msg.includes('query read timeout') ||
    msg.includes('connection closed') ||
    msg.includes('server has closed the connection') ||
    msg.includes("can't reach database server") ||
    msg.includes('econnreset') ||
    msg.includes('etimedout') ||
    msg.includes('sockettimeout') ||
    msg.includes('too many clients') ||
    msg.includes('toomanyconnections') ||
    code === 'econnreset' ||
    code === 'etimedout' ||
    code === '53300' ||
    code === 'p1001' ||
    code === 'p1002' ||
    code === 'p2024'
  );
}

export async function withDbRetry<T>(
  operation: () => Promise<T>,
  options?: { maxAttempts?: number; baseDelayMs?: number }
): Promise<T> {
  const maxAttempts = options?.maxAttempts ?? 3;
  const baseDelayMs = options?.baseDelayMs ?? 300;
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await operation();
    } catch (err) {
      lastError = err;
      if (attempt >= maxAttempts || !isTransientDbError(err)) {
        throw err;
      }
      const jitter = Math.floor(Math.random() * 120);
      await new Promise((resolve) => setTimeout(resolve, baseDelayMs * attempt + jitter));
    }
  }

  throw lastError;
}

declare global {
  var prisma_instance_v37: undefined | ReturnType<typeof prismaClientSingleton>
  var prisma_instance_v38: undefined | ReturnType<typeof prismaClientSingleton>
}

if (globalThis.prisma_instance_v37) {
  globalThis.prisma_instance_v37.$disconnect?.().catch(() => {});
  globalThis.prisma_instance_v37 = undefined;
}

const cachedPrisma = globalThis.prisma_instance_v38;
const hasStockModels =
  cachedPrisma &&
  typeof (cachedPrisma as unknown as Record<string, unknown>).stockCategory !== 'undefined';
const hasSolarCleaningModel =
  cachedPrisma &&
  typeof (cachedPrisma as unknown as Record<string, unknown>).solarCleaningInspection !== 'undefined';
const hasSalesCommissionModel =
  cachedPrisma &&
  typeof (cachedPrisma as unknown as Record<string, unknown>).salesCommissionRequest !== 'undefined';
const hasLogisticsModels =
  cachedPrisma &&
  typeof (cachedPrisma as unknown as Record<string, unknown>).logisticsTrip !== 'undefined' &&
  typeof (cachedPrisma as unknown as Record<string, unknown>).logisticsTripStop !== 'undefined';
const hasBankStatementModels =
  cachedPrisma &&
  typeof (cachedPrisma as unknown as Record<string, unknown>).bankStatementBatch !== 'undefined' &&
  typeof (cachedPrisma as unknown as Record<string, unknown>).bankStatementTransaction !== 'undefined';
const isCacheCompatible =
  Boolean(hasStockModels) &&
  Boolean(hasSolarCleaningModel) &&
  Boolean(hasSalesCommissionModel) &&
  Boolean(hasLogisticsModels) &&
  Boolean(hasBankStatementModels) &&
  hasSurveyExtendedFieldsInRuntime(cachedPrisma) &&
  hasRequisitionExtendedFieldsInRuntime(cachedPrisma);

if (cachedPrisma && !isCacheCompatible) {
  cachedPrisma.$disconnect?.().catch(() => {});
}

const prisma = isCacheCompatible ? cachedPrisma! : prismaClientSingleton();

export default prisma

globalThis.prisma_instance_v38 = prisma


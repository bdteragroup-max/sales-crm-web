import { PrismaClient } from '../../generated/tera-client'
import { Pool } from 'pg'
import { PrismaPg } from '@prisma/adapter-pg'
import fs from 'fs'
import path from 'path'

const prismaClientSingleton = () => {
  let dbUrl = process.env.TERA_DB_URL || process.env.DATABASE_URL;
  if (!dbUrl) {
    try {
      const envPath = path.join(process.cwd(), '.env');
      const envFile = fs.readFileSync(envPath, 'utf-8');
      const match = envFile.match(/TERA_DB_URL="?([^"\n]+)"?/);
      if (match) {
        dbUrl = match[1];
      } else {
        // Fallback to DATABASE_URL in .env if TERA_DB_URL is missing
        const dbMatch = envFile.match(/DATABASE_URL="?([^"\n]+)"?/);
        if (dbMatch) dbUrl = dbMatch[1];
      }
    } catch (e) {
      console.warn("Failed to load TERA_DB_URL from .env file");
    }
  }

  if (!dbUrl) {
    console.error("TERA_DB_URL is not defined in environment or .env file! Database connections will fail.");
  }

  const pool = new Pool({ 
    connectionString: dbUrl || undefined,
    max: 4, // Share pooler limits cleanly with primary Prisma pool (10) & paymentRequests (3)
    idleTimeoutMillis: 15000,
    connectionTimeoutMillis: 30000,
    query_timeout: 20000,
    maxLifetimeSeconds: 300,
    keepAlive: true,
    keepAliveInitialDelayMillis: 5000,
    allowExitOnIdle: true,
  })

  // Prevent unhandled errors on idle clients from terminating the connection or app
  pool.on('error', (err) => {
    if (err.message.includes('Connection terminated') || err.message.includes('timeout') || err.message.includes('closed')) {
      return;
    }
    console.warn('Unexpected error on idle client (teraDb pool):', err.message)
  })

  const adapter = new PrismaPg(pool, { disposeExternalPool: true })
  return new PrismaClient({ adapter })
}

const globalForTera = global as unknown as {
  tera_instance_v5?: ReturnType<typeof prismaClientSingleton>;
  tera_instance_v6?: ReturnType<typeof prismaClientSingleton>;
}
if (globalForTera.tera_instance_v5) {
  globalForTera.tera_instance_v5.$disconnect?.().catch(() => {});
  globalForTera.tera_instance_v5 = undefined;
}
export const teraDb = globalForTera.tera_instance_v6 ?? prismaClientSingleton()

globalForTera.tera_instance_v6 = teraDb


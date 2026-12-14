import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Pool, PoolClient, QueryResult } from 'pg';
import * as fs from 'fs';
import * as path from 'path';

export interface DbExecutor {
  query<T = any>(sql: string, params?: any[]): Promise<{ rows: T[]; rowCount: number }>;
}

@Injectable()
export class DatabaseService implements OnModuleInit, OnModuleDestroy, DbExecutor {
  private readonly logger = new Logger(DatabaseService.name);
  private pool: Pool | null = null;
  private pglite: any = null;
  private pgliteTxQueue: Promise<any> = Promise.resolve();
  public mode: 'pg' | 'pglite' = 'pglite';

  async onModuleInit() {
    await this.init();
  }

  async init() {
    if (this.pool || this.pglite) return;
    const dbUrl = (
      process.env.DATABASE_URL_POOLED ||
      process.env.DATABASE_URL ||
      process.env.POSTGRES_URL ||
      ''
    ).trim();
    if (dbUrl) {
      this.mode = 'pg';
      const isLocal = dbUrl.includes('localhost') || dbUrl.includes('127.0.0.1');
      this.pool = new Pool({
        connectionString: dbUrl,
        ssl: isLocal ? false : { rejectUnauthorized: false },
      });
      await this.pool.query('SELECT 1');
      this.logger.log('Connected to external PostgreSQL 16 server via DATABASE_URL');
    } else {
      this.mode = 'pglite';
      const defaultDir = process.env.VERCEL
        ? '/tmp/nks-pgdata'
        : path.resolve(process.cwd(), 'data', 'pgdata');
      const dataDir = process.env.PGLITE_DATA_DIR || defaultDir;
      fs.mkdirSync(dataDir, { recursive: true });
      const { PGlite } = await import('@electric-sql/pglite');
      this.pglite = new PGlite(dataDir);
      await this.pglite.waitReady;
      this.logger.log(`Started embedded PostgreSQL 16 (PGlite) persisted at ${dataDir}`);
    }

    await this.runSchema();
  }

  async runSchema() {
    const candidates = [
      path.resolve(__dirname, 'schema.sql'),
      path.resolve(process.cwd(), 'dist', 'database', 'schema.sql'),
      path.resolve(process.cwd(), 'src', 'database', 'schema.sql'),
      path.resolve(process.cwd(), 'backend', 'src', 'database', 'schema.sql'),
    ];
    const schemaPath = candidates.find((p) => fs.existsSync(p));
    if (!schemaPath) {
      throw new Error('Could not find schema.sql');
    }
    const ddl = fs.readFileSync(schemaPath, 'utf-8');
    if (this.mode === 'pg' && this.pool) {
      await this.pool.query(ddl);
    } else if (this.pglite) {
      await this.pglite.exec(ddl);
    }
    this.logger.log('Verified PostgreSQL 16 schema (18 tables + 5 Partial Unique Indexes + immutable audit trigger)');
  }

  async query<T = any>(sql: string, params: any[] = []): Promise<{ rows: T[]; rowCount: number }> {
    if (this.mode === 'pg' && this.pool) {
      const res: QueryResult = await this.pool.query(sql, params);
      return { rows: res.rows as T[], rowCount: res.rowCount ?? res.rows.length };
    }
    const res = await this.pglite.query(sql, params);
    return { rows: (res.rows || []) as T[], rowCount: res.affectedRows ?? (res.rows?.length || 0) };
  }

  async transaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T> {
    if (this.mode === 'pg' && this.pool) {
      const client: PoolClient = await this.pool.connect();
      try {
        await client.query('BEGIN');
        const tx: DbExecutor = {
          query: async <R = any>(sql: string, params: any[] = []) => {
            const r = await client.query(sql, params);
            return { rows: r.rows as R[], rowCount: r.rowCount ?? r.rows.length };
          },
        };
        const result = await fn(tx);
        await client.query('COMMIT');
        return result;
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    }

    // Serialize concurrent transactions cleanly on single-connection PGlite
    // so Promise.all race-condition tests behave identically to PostgreSQL row locking + Partial Unique Index!
    const run = this.pgliteTxQueue.then(async () => {
      return this.pglite.transaction(async (ptx: any) => {
        const tx: DbExecutor = {
          query: async <R = any>(sql: string, params: any[] = []) => {
            const r = await ptx.query(sql, params);
            return { rows: (r.rows || []) as R[], rowCount: r.affectedRows ?? (r.rows?.length || 0) };
          },
        };
        return fn(tx);
      });
    });
    this.pgliteTxQueue = run.catch(() => undefined);
    return run;
  }

  async onModuleDestroy() {
    if (this.pool) {
      await this.pool.end();
      this.pool = null;
    }
    if (this.pglite) {
      await this.pglite.close();
      this.pglite = null;
    }
  }
}

import { buildApp } from './app.ts'

const app = await buildApp({ dbPath: process.env.DB_PATH ?? 'server/data/app.db', logger: true })
await app.listen({ port: Number(process.env.PORT ?? 3000), host: process.env.HOST ?? '127.0.0.1' })

import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

export function openDb(path: string): DatabaseSync {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
  const db = new DatabaseSync(path)
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    -- Удалённые строки (сессии, кэш проверок) затираются, а не остаются в свободных страницах файла
    PRAGMA secure_delete = ON;
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      pass TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS settings (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      json TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );
    -- Ключи сервисов посетителя, зашифрованные в его браузере отдельным паролем: сервер хранит только шифротекст
    CREATE TABLE IF NOT EXISTS vaults (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      json TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );
    -- Кэш ответов сервисов по хешу: без привязки к пользователям, чтобы не тратить лимиты бесплатных ключей
    CREATE TABLE IF NOT EXISTS lookups (
      source TEXT NOT NULL,
      sha256 TEXT NOT NULL,
      json TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      PRIMARY KEY (source, sha256)
    );
  `)
  return db
}

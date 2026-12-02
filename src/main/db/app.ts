import { join } from 'node:path'
import { app } from 'electron'
import { openDatabase, type Database } from './database'

let database: Database | null = null

/** The app's one database, in the user's data folder. Opened on first use. */
export function appDatabase(): Database {
  database ??= openDatabase(join(app.getPath('userData'), 'mail.sqlite'))
  return database
}

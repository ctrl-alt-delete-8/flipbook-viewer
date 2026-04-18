import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const DATA_DIR = join(process.cwd(), 'data');
mkdirSync(join(DATA_DIR, 'images'), { recursive: true });
mkdirSync(join(DATA_DIR, 'thumbnails'), { recursive: true });

const db = new Database(join(DATA_DIR, 'flipbook.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS notebooks (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    page_ratio TEXT NOT NULL DEFAULT 'A4_portrait',
    import_mode TEXT NOT NULL DEFAULT 'single_page',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS pages (
    id TEXT PRIMARY KEY,
    notebook_id TEXT NOT NULL,
    "order" INTEGER NOT NULL,
    image_path TEXT NOT NULL,
    original_filename TEXT NOT NULL,
    thumbnail_path TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (notebook_id) REFERENCES notebooks(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_pages_notebook ON pages(notebook_id, "order");
`);

// Migrations
try { db.exec(`ALTER TABLE pages ADD COLUMN spread INTEGER NOT NULL DEFAULT 0`); } catch {}
try { db.exec(`ALTER TABLE notebooks ADD COLUMN inner_color TEXT NOT NULL DEFAULT '#f8f6f1'`); } catch {}
try { db.exec(`ALTER TABLE notebooks ADD COLUMN cover_front TEXT`); } catch {}
try { db.exec(`ALTER TABLE notebooks ADD COLUMN cover_back TEXT`); } catch {}
try { db.exec(`ALTER TABLE notebooks ADD COLUMN show_title_on_cover INTEGER NOT NULL DEFAULT 1`); } catch {}
try { db.exec(`ALTER TABLE notebooks ADD COLUMN title_color TEXT NOT NULL DEFAULT '#333333'`); } catch {}
try { db.exec(`ALTER TABLE notebooks ADD COLUMN cover_bg_color TEXT NOT NULL DEFAULT '#e8e4dc'`); } catch {}
try { db.exec(`ALTER TABLE notebooks ADD COLUMN paper_type TEXT NOT NULL DEFAULT 'medium'`); } catch {}
try { db.exec(`ALTER TABLE notebooks ADD COLUMN cover_paper_type TEXT NOT NULL DEFAULT 'medium'`); } catch {}
// Drop the unused simulate_flip column (moved to localStorage global settings)
try { db.exec(`ALTER TABLE notebooks DROP COLUMN simulate_flip`); } catch {}
try { db.exec(`ALTER TABLE notebooks ADD COLUMN cover_fit TEXT NOT NULL DEFAULT 'crop'`); } catch {}
try { db.exec(`ALTER TABLE notebooks ADD COLUMN title_backdrop TEXT NOT NULL DEFAULT 'rgba(0,0,0,0)'`); } catch {}
try { db.exec(`ALTER TABLE notebooks ADD COLUMN blank_inside_covers INTEGER NOT NULL DEFAULT 0`); } catch {}
try { db.exec(`ALTER TABLE notebooks ADD COLUMN rtl INTEGER NOT NULL DEFAULT 0`); } catch {}
try { db.exec(`ALTER TABLE notebooks ADD COLUMN video_bg_color TEXT NOT NULL DEFAULT '#2d3a5c'`); } catch {}
try { db.exec(`ALTER TABLE notebooks ADD COLUMN watermark_text TEXT NOT NULL DEFAULT ''`); } catch {}
try { db.exec(`ALTER TABLE notebooks ADD COLUMN watermark_position TEXT NOT NULL DEFAULT 'bottom-right'`); } catch {}
try { db.exec(`ALTER TABLE notebooks ADD COLUMN title_font_scale REAL NOT NULL DEFAULT 1.0`); } catch {}

// Jobs table for background processing (large PDF imports)
db.exec(`
  CREATE TABLE IF NOT EXISTS jobs (
    id TEXT PRIMARY KEY,
    notebook_id TEXT NOT NULL,
    type TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    progress INTEGER NOT NULL DEFAULT 0,
    total INTEGER NOT NULL DEFAULT 0,
    error TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (notebook_id) REFERENCES notebooks(id) ON DELETE CASCADE
  );
`);

export default db;

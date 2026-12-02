CREATE TABLE subject_roots(
    wid INTEGER PRIMARY KEY REFERENCES workspaces,
    path TEXT NOT NULL UNIQUE,
    device INTEGER NOT NULL,
    inode INTEGER NOT NULL
);
CREATE TABLE disk_files(
    id INTEGER PRIMARY KEY,
    wid INTEGER NOT NULL REFERENCES subject_roots,
    path TEXT NOT NULL,
    device INTEGER,
    inode INTEGER,
    size INTEGER,
    digest TEXT,
    note_id INTEGER UNIQUE REFERENCES notes,
    resource_id INTEGER UNIQUE REFERENCES resources,
    pending INTEGER NOT NULL DEFAULT 0,
    UNIQUE(wid,path)
);
CREATE INDEX disk_identity ON disk_files(wid,device,inode);
CREATE TABLE note_assets(
    note_id INTEGER NOT NULL REFERENCES notes ON DELETE CASCADE,
    file_id INTEGER NOT NULL REFERENCES disk_files,
    PRIMARY KEY(note_id,file_id)
);
CREATE TABLE source_anchors(
    note_id INTEGER PRIMARY KEY REFERENCES notes ON DELETE CASCADE,
    file_id INTEGER NOT NULL REFERENCES disk_files,
    page INTEGER NOT NULL,
    label TEXT NOT NULL,
    region TEXT,
    excerpt TEXT NOT NULL,
    digest TEXT NOT NULL
);
CREATE TABLE subject_resume(
    wid INTEGER PRIMARY KEY REFERENCES workspaces,
    state TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
PRAGMA user_version=4;

import sqlite3 from 'sqlite3';
import { open } from 'sqlite';

async function createDatabase() {
    const db = await open({
        filename: 'chat.db',
        driver: sqlite3.Database
    });

    await db.exec(`
    CREATE TABLE IF NOT EXISTS messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        client_offset TEXT UNIQUE,
        content TEXT,
        user_uuid TEXT,
        FOREIGN KEY(user_uuid) REFERENCES users(uuid)
    );
    `);

    await db.exec(`
        CREATE TABLE IF NOT EXISTS users (
            uuid TEXT PRIMARY KEY,
            username TEXT UNIQUE,
            password TEXT,
            color TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            ip_address TEXT
        );`
    );

    // db.exec(`
    //     CREATE TABLE IF NOT EXISTS user_messages (
    //         id INTEGER PRIMARY KEY AUTOINCREMENT,
    //         user_uuid TEXT,
    //         message_id INTEGER,
    //         FOREIGN KEY(user_uuid) REFERENCES users(uuid),
    //         FOREIGN KEY(message_id) REFERENCES messages(id)
    //     );`
    // );
    return db;
}

export { createDatabase };
// npm modules
import express from 'express';
import { createServer } from 'node:http';
import { Server } from 'socket.io';
import dotenv from 'dotenv'; dotenv.config();
import bcrypt from 'bcrypt';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import cookieParser from 'cookie-parser';
import cookie from 'cookie';
// local modules
import { createDatabase } from './createdb.js';

async function main() {

    let db = await createDatabase();

    const app = express();
    const port = process.env.PORT;
    const server = createServer(app);
    const io = new Server(server, {
        connectionStateRecovery: {}
    });

    const saltRounds = 10;
    const jwtSecret = process.env.JWT_SECRET

    app.use(express.static('public'));
    app.use(express.json());
    app.use(cookieParser());

    app.post('/api/signup/', (req, res) => {
        console.log('Signup endpoint hit');
        const data = req.body;
        console.log(data);

        bcrypt.hash(data.password, saltRounds, async (err, hash) => {
            if (err) {
                console.error('Error hashing password:', err);
                return res.status(500).json({ error: 'Internal server error' });
            }
            const uuid = crypto.randomUUID();
            const color = convertUUIDToHexColor(uuid);
            const ip_address = req.ip;

            try {
                const existingUuid = await db.get(
                    'SELECT uuid FROM users WHERE uuid = ?',
                    [uuid]
                );
                if (existingUuid) {
                    console.error('UUID collision detected. Please try again.');
                    return res.status(500).json({ error: 'Internal server error, UUID collision detected. Please try again.' });
                }
                const existingUsername = await db.get(
                    'SELECT username FROM users WHERE username = ?',
                    [data.username]
                );
                if (existingUsername) {
                    console.error('Username already exists.');
                    return res.status(400).json({ error: 'Username already exists.' });
                }

                await db.run(
                    'INSERT INTO users (uuid, username, password, color, ip_address) VALUES (?, ?, ?, ?, ?)',
                    [uuid, data.username, hash, color, ip_address]
                );
                console.log(`User ${data.username} created with UUID: ${uuid}`);
                const token = jwt.sign(
                    { uuid: uuid, username: data.username },
                    jwtSecret,
                    { expiresIn: '24h' }
                );

                res.cookie('token', token, {
                    httpOnly: true,
                    secure: false,
                    sameSite: 'Lax',
                    maxAge: 24 * 60 * 60 * 1000
                }
                )
                console.log(`JWT token set in cookie, ${token}`);

                return res.status(201).json({ message: 'User created successfully' });

            } catch (dbErr) {
                console.error('Error inserting user into database:', dbErr);
                return res.status(500).json({ error: 'Internal server error' });
            }
        });

    });

    app.post('/api/login/', (req, res) => {
        console.log('Login endpoint hit');
        const data = req.body;
        console.log(data);

        db.get(
            'SELECT uuid, username, password FROM users WHERE username = ?',
            [data.username],
            (err, row) => {
                if (err) {
                    console.error('Database error during login:', err);
                    return res.status(500).json({ error: 'Internal server error' });
                }
                if (!row) {
                    console.log('Username not found');
                    return res.status(400).json({ error: 'Invalid username or password' });
                }

                bcrypt.compare(data.password, row.password, (bcryptErr, result) => {
                    if (bcryptErr) {
                        console.error('Error comparing passwords:', bcryptErr);
                        return res.status(500).json({ error: 'Internal server error' });
                    }
                    if (!result) {
                        console.log('Incorrect password');
                        return res.status(400).json({ error: 'Invalid username or password' });
                    }

                    const token = jwt.sign(
                        { uuid: row.uuid, username: row.username },
                        jwtSecret,
                        { expiresIn: '24h' }
                    );

                    res.cookie('token', token, {
                        httpOnly: true,
                        secure: false,
                        sameSite: 'Lax',
                        maxAge: 24 * 60 * 60 * 1000
                    });

                    console.log(`JWT token set in cookie, ${token}`);

                    return res.status(200).json({ message: 'Login successful' });
                });
            }
        );
    });

    io.on('connection', async (socket) => {
        const cookies = cookie.parse(socket.handshake.headers.cookie || '');
        const token = cookies.token;

        let user = null;
        if (token) {
            try {
                user = jwt.verify(token, jwtSecret);
                // check that user exists in database
                const dbUser = await db.get(
                    'SELECT uuid, username FROM users WHERE uuid = ?',
                    [user.uuid]
                );
                if (!dbUser) {
                    console.log('User from token not found in database');
                    socket.emit('redirect', '/login/');
                    socket.emit('clearCookie', 'token');
                    return;
                }
            } catch (e) {
                console.error('Invalid JWT token');
                socket.emit('redirect', '/login/');
                return;
            }
        } else {
            console.log('No JWT token provided');
            socket.emit('redirect', '/login/');
            return;
        }

        const datetime = new Date().toLocaleString();
        console.log(`[${datetime}] ${user.username} (${user.uuid}) connected`);
        io.emit('user connected', `<b style="color:green">${user.username} has connected</b>`);
        socket.on('disconnect', () => {
            console.log(`[${datetime}] ${user.username} (${user.uuid}) disconnected`);
            io.emit('user disconnected', `<b style="color:red">${user.username} has disconnected</b>`);
        });

        socket.on('chat message', async (msg) => {
            let result;
            try {
                result = await db.run(
                    'INSERT INTO messages (content, user_uuid) VALUES (?, ?)',
                    msg,
                    user.uuid
                );
            }
            catch (error) {
                console.error('Error storing message in database:', error);
            }
            // Get the last inserted ID
            try {
                result = await db.get('SELECT last_insert_rowid() as lastID');
            } catch (error) {
                console.error('Error retrieving last insert ID:', error);
            }
            // Get user name and color
            let userInfo;
            try {
                userInfo = await db.get(
                    'SELECT username, color FROM users WHERE uuid = ?',
                    [user.uuid]
                );
            } catch (error) {
                console.error('Error retrieving user info:', error);
            }
            const formattedMsg = `<span style="color:${userInfo.color}">${userInfo.username}</span>: ${msg}`;

            io.emit('chat message', formattedMsg, result.lastID);
        });

        if (!socket.recovered) {
            // if the connection state recovery was not successful
            try {
                await db.each(
                    `SELECT messages.id, messages.content, users.username, users.color
                     FROM messages
                     JOIN users ON messages.user_uuid = users.uuid
                     WHERE messages.id > ?`,
                    [socket.handshake.auth.serverOffset || 0],
                    (_err, row) => {
                        const formattedMsg = `<span style="color:${row.color}">${row.username}</span>: ${row.content}`;
                        socket.emit('chat message', formattedMsg, row.id);
                    }
                );
            } catch (e) {
                console.error('Error retrieving messages for recovery:', e);
            }
        }
    });

    server.listen(port, '0.0.0.0', () => {
        console.log(`Server is running on http://127.0.0.1:${port}`);
    });
}

function convertUUIDToHexColor(uuid) {
    const hex = uuid.replace(/-/g, '').slice(0, 6);
    return `#${hex}`;
}

main();
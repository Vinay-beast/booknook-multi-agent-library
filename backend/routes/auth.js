const router = require('express').Router();
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const auth = require('../middleware/auth');
const pool = require('../config/database');
const { getAuth } = require('firebase-admin/auth');

const publicFields = 'id, name, email, is_admin, profile_pic, (password IS NOT NULL)::int AS has_password';

function session(user, message = 'Login successful') {
    const token = jwt.sign({ userId: user.id, isAdmin: user.is_admin }, process.env.JWT_SECRET, { expiresIn: '7d' });
    auth.remember(user);
    return { message, token, user };
}
router.post('/register', async (req, res) => {
    try {
        const { name, email, password, phone, bio } = req.body;

        if (typeof name !== 'string' || !name.trim() || typeof email !== 'string' || !email.trim() || typeof password !== 'string') {
            return res.status(400).json({ message: "Name, email, and password are required" });
        }
        if (password.length < 6) {
            return res.status(400).json({ message: "Password must be at least 6 characters long" });
        }

        const hash = await bcrypt.hash(password, 10);
        const [result] = await pool.query(
            `INSERT INTO users (name, email, password, phone, bio) VALUES (?, ?, ?, ?, ?)
             ON CONFLICT (email) DO NOTHING RETURNING ${publicFields}`,
            [name.trim(), email.trim(), hash, phone || null, bio || null]
        );
        if (!result.rows.length) return res.status(400).json({ message: 'User already exists with this email' });
        return res.status(201).json(session(result.rows[0], 'User registered successfully'));

    } catch (err) {
        console.error("Error in registration:", err);
        return res.status(500).json({ message: "Server error during registration" });
    }
});

/**
 * Login user
 */
router.post('/login', async (req, res) => {
    try {
        const { email, password } = req.body;

        if (typeof email !== 'string' || !email.trim() || typeof password !== 'string' || !password) {
            return res.status(400).json({ message: "Email and password are required" });
        }

        const [[row]] = await pool.query(`SELECT ${publicFields}, password FROM users WHERE email = ?`, [email.trim()]);
        if (!row?.password || !await bcrypt.compare(password, row.password)) {
            return res.status(400).json({ message: 'Invalid credentials' });
        }
        const { id, name, email: userEmail, is_admin, profile_pic, has_password } = row;
        return res.json(session({ id, name, email: userEmail, is_admin, profile_pic, has_password }));

    } catch (err) {
        console.error("Error in login:", err);
        return res.status(500).json({ message: "Server error during login" });
    }
});

router.post('/google-login', async (req, res) => {
    const { token } = req.body;

    try {
        const { name, email, picture, email_verified } = await getAuth().verifyIdToken(token);
        if (!email || !email_verified) return res.status(401).json({ message: 'Verified Google email required' });
        const [[existing]] = await pool.query(`SELECT ${publicFields} FROM users WHERE email = ?`, [email]);
        if (existing) return res.json(session(existing));

        // Concurrent first sign-ins must resolve to the same account without replacing its profile.
        const [result] = await pool.query(
            `INSERT INTO users (name, email, profile_pic) VALUES (?, ?, ?)
             ON CONFLICT (email) DO UPDATE SET email = excluded.email RETURNING ${publicFields}`,
            [name || email.split('@')[0], email, picture || null]
        );
        return res.json(session(result.rows[0]));

    } catch (error) {
        console.error("Error with Google login:", error);
        res.status(500).json({ message: 'Authentication failed' });
    }
});

module.exports = router;

const router = require('express').Router();
const multer = require('multer');
const bcrypt = require('bcrypt');
const { getAuth } = require('firebase-admin/auth');
const auth = require('../middleware/auth');
const pool = require('../config/database');
const azureStorageService = require('../config/azureStorage');

const imageTypes = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
const profileFields = `u.id, u.name, u.email, u.phone, u.bio, u.profile_pic, u.is_admin,
    (u.password IS NOT NULL)::int AS has_password`;
const upload = multer({
    storage: multer.memoryStorage(),
    fileFilter: (req, file, cb) => {
        const ok = imageTypes.has(file.mimetype);
        cb(ok ? null : new Error('Only image files are allowed'), ok);
    },
    limits: { fileSize: 10 * 1024 * 1024 }
});

router.get('/profile', auth, async (req, res) => {
    try {
        const [[user]] = await pool.query(
            `SELECT ${profileFields}, COALESCE((
                SELECT json_agg(a ORDER BY a.id DESC) FROM (
                    SELECT id, recipient, street, city, state, zip, label FROM addresses WHERE user_id = u.id
                ) a
            ), '[]') AS addresses FROM users u WHERE u.id = ?`, [req.user.id]
        );
        if (!user) return res.status(404).json({ message: 'User not found' });
        res.json(user);
    } catch (err) {
        console.error('Error fetching profile:', err);
        return res.status(500).json({ message: 'Server error while fetching profile' });
    }
});

// Only supplied fields change. An explicit empty value clears an optional field.
router.put('/profile', auth, upload.single('profile_pic'), async (req, res) => {
    try {
        const body = req.body || {};
        const changes = {};
        for (const key of ['name', 'phone', 'bio']) {
            const value = body[key];
            if (value === undefined) continue;
            if (value !== null && typeof value !== 'string') return res.status(400).json({ message: 'Invalid profile field' });
            changes[key] = value?.trim() || null;
        }
        if (changes.name === null) return res.status(400).json({ message: 'Name is required' });

        const id = req.user.id;
        const picture = body.profile_pic;
        if (req.file) {
            changes.profile_pic = await azureStorageService.uploadProfilePicture(req.file.buffer, req.file.mimetype, id);
        } else if (picture === null || picture === '') {
            changes.profile_pic = null;
        } else if (picture !== undefined) {
            if (typeof picture !== 'string') return res.status(400).json({ message: 'Invalid profile picture' });
            if (/^https?:\/\//i.test(picture) && URL.canParse(picture)) changes.profile_pic = picture;
            else {
                const match = /^data:(image\/\w+);base64,([A-Za-z0-9+/]+={0,2})$/.exec(picture);
                if (!match || !imageTypes.has(match[1])) return res.status(400).json({ message: 'Invalid image data' });
                changes.profile_pic = await azureStorageService.uploadProfilePicture(Buffer.from(match[2], 'base64'), match[1], id);
            }
        }

        const fields = Object.keys(changes).map(key => `${key} = ?`);
        if (!fields.length) return res.status(400).json({ message: 'No profile fields supplied' });
        const [result] = await pool.query(
            `WITH previous AS (SELECT id, profile_pic FROM users WHERE id = ? FOR UPDATE)
             UPDATE users u SET ${fields.join(', ')}, updated_at = now()
             FROM previous WHERE u.id = previous.id
             RETURNING ${profileFields}, previous.profile_pic AS old_pic`,
            [id, ...Object.values(changes)]
        );
        if (!result.rows.length) return res.status(404).json({ message: 'User not found' });
        const { old_pic, ...user } = result.rows[0];
        auth.invalidate(id);
        if (old_pic && user.profile_pic !== old_pic) {
            await azureStorageService.deleteProfilePicture(old_pic, id)
                .catch(() => console.warn('Previous profile picture could not be removed'));
        }
        return res.json(user);
    } catch (err) {
        console.error('Error updating profile:', err);
        return res.status(500).json({ message: 'Server error while updating profile' });
    }
});

router.put('/password', auth, async (req, res) => {
    try {
        const { oldPassword, newPassword, googleToken } = req.body || {};
        if (typeof newPassword !== 'string' || newPassword.length < 6) {
            return res.status(400).json({ message: 'New password must be at least 6 characters' });
        }

        const [rows] = await pool.query('SELECT password FROM users WHERE id = ?', [req.user.id]);
        if (!rows.length) return res.status(404).json({ message: 'User not found' });

        const previous = rows[0].password;
        if (previous === null) {
            const identity = googleToken && await getAuth().verifyIdToken(googleToken).catch(() => null);
            if (!identity?.email_verified || identity.email !== req.user.email ||
                identity.firebase?.sign_in_provider !== 'google.com' || !(identity.auth_time >= Date.now() / 1000 - 300)) {
                return res.status(401).json({ message: 'Sign in again with the same Google account to set a password' });
            }
        } else if (typeof oldPassword !== 'string' || !await bcrypt.compare(oldPassword, previous)) {
            return res.status(400).json({ message: 'Old password is incorrect' });
        }

        const hash = await bcrypt.hash(newPassword, 10);
        const [result] = await pool.query(
            'UPDATE users SET password = ?, updated_at = now() WHERE id = ? AND password IS NOT DISTINCT FROM ?',
            [hash, req.user.id, previous]
        );
        if (!result.affectedRows) return res.status(409).json({ message: 'Password changed. Refresh and try again.' });

        return res.json({ message: 'Password updated' });
    } catch (err) {
        console.error('Error changing password:', err);
        return res.status(500).json({ message: 'Server error while changing password' });
    }
});

module.exports = router;

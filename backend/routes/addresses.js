const router = require('express').Router();
const pool = require('../config/database');
const auth = require('../middleware/auth');

router.get('/', auth, async (req, res, next) => {
  try {
    const [rows] = await pool.query(
      'SELECT id, label, recipient, street, city, state, zip FROM addresses WHERE user_id=? ORDER BY id DESC',
      [req.user.id]
    );
    res.json(rows);
  } catch (e) { next(e); }
});

router.post('/', auth, async (req, res, next) => {
  try {
    const fields = ['label', 'recipient', 'street', 'city', 'state', 'zip'];
    const values = fields.map(key => typeof req.body?.[key] === 'string' ? req.body[key].trim() : '');
    if (values.some(value => !value)) {
      return res.status(400).json({ message: 'All address fields are required' });
    }
    const [r] = await pool.query(
      'INSERT INTO addresses (user_id, label, recipient, street, city, state, zip) VALUES (?,?,?,?,?,?,?)',
      [req.user.id, ...values]
    );
    res.status(201).json({ id: r.insertId });
  } catch (e) { next(e); }
});

router.delete('/:id', auth, async (req, res, next) => {
  try {
    await pool.query('DELETE FROM addresses WHERE id=? AND user_id=?', [req.params.id, req.user.id]);
    res.json({ message: 'deleted' });
  } catch (e) { next(e); }
});

module.exports = router;

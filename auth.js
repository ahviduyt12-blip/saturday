const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { v4: uuidv4 } = require('uuid');
const db = require('../models/db');
const { JWT_SECRET } = require('../middleware/auth');

const REFERRAL_COMMISSION = 50; // ৳50 commission per referral activation

// ===== REGISTER =====
router.post('/register', (req, res) => {
  try {
    const { name, username, phone, email, password, referral } = req.body;
    if (!name || !username || !phone || !email || !password) {
      return res.status(400).json({ message: 'All fields are required' });
    }
    if (password.length < 6) return res.status(400).json({ message: 'Password must be at least 6 characters' });

    // Check duplicates
    const existing = db.prepare('SELECT id FROM users WHERE phone=? OR email=? OR username=?').get(phone, email, username);
    if (existing) return res.status(409).json({ message: 'Phone, email, or username already registered' });

    const hash = bcrypt.hashSync(password, 10);
    const refCode = uuidv4().slice(0, 8).toUpperCase();

    // Check referrer
    let referredBy = null;
    if (referral) {
      const referrer = db.prepare('SELECT id FROM users WHERE referral_code = ?').get(referral.toUpperCase());
      if (referrer) referredBy = referral.toUpperCase();
    }

    const result = db.prepare(`
      INSERT INTO users (name, username, phone, email, password, referral_code, referred_by)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(name, username.toLowerCase(), phone, email, hash, refCode, referredBy);

    const user = db.prepare('SELECT * FROM users WHERE id=?').get(result.lastInsertRowid);
    const token = jwt.sign({ userId: user.id }, JWT_SECRET, { expiresIn: '30d' });

    const safeUser = { id: user.id, name: user.name, username: user.username, phone: user.phone, email: user.email, referralCode: user.referral_code, isActive: !!user.is_active, role: user.role };
    res.json({ token, user: safeUser });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// ===== LOGIN =====
router.post('/login', (req, res) => {
  try {
    const { phone, password } = req.body;
    if (!phone || !password) return res.status(400).json({ message: 'Phone and password required' });

    const user = db.prepare('SELECT * FROM users WHERE phone = ?').get(phone);
    if (!user) return res.status(401).json({ message: 'Invalid phone number or password' });

    const valid = bcrypt.compareSync(password, user.password);
    if (!valid) return res.status(401).json({ message: 'Invalid phone number or password' });

    const token = jwt.sign({ userId: user.id }, JWT_SECRET, { expiresIn: '30d' });
    const safeUser = { id: user.id, name: user.name, username: user.username, phone: user.phone, email: user.email, referralCode: user.referral_code, isActive: !!user.is_active, vipLevel: user.vip_level, role: user.role, balance: user.balance };
    res.json({ token, user: safeUser });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
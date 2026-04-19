const express = require('express');
const router = express.Router();
const db = require('../models/db');
const { authMiddleware } = require('../middleware/auth');

// ===== DASHBOARD =====
router.get('/dashboard', authMiddleware, (req, res) => {
  try {
    const user = db.prepare('SELECT * FROM users WHERE id=?').get(req.user.id);
    const today = new Date().toISOString().split('T')[0];

    const todayEarned = db.prepare(
      `SELECT COALESCE(SUM(amount),0) as total FROM transactions
       WHERE user_id=? AND type='task' AND date(created_at)=?`
    ).get(req.user.id, today);

    const teamCount = db.prepare(
      `SELECT COUNT(*) as cnt FROM users WHERE referred_by=?`
    ).get(user.referral_code);

    const activationPending = db.prepare(
      `SELECT id FROM activations WHERE user_id=? AND status='pending' LIMIT 1`
    ).get(req.user.id);

    res.json({
      balance: user.balance,
      totalEarned: user.total_earned,
      todayEarned: todayEarned.total,
      teamCount: teamCount.cnt,
      vipLevel: user.vip_level,
      isActive: !!user.is_active,
      activationPending: !!activationPending
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// ===== BALANCE =====
router.get('/balance', authMiddleware, (req, res) => {
  try {
    const user = db.prepare('SELECT balance FROM users WHERE id=?').get(req.user.id);
    res.json({ balance: user.balance });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// ===== PROFILE =====
router.get('/profile', authMiddleware, (req, res) => {
  try {
    const user = db.prepare('SELECT * FROM users WHERE id=?').get(req.user.id);
    res.json({
      id: user.id,
      name: user.name,
      username: user.username,
      phone: user.phone,
      email: user.email,
      avatar: user.avatar,
      referralCode: user.referral_code,
      isActive: !!user.is_active,
      vipLevel: user.vip_level,
      balance: user.balance,
      totalEarned: user.total_earned,
      createdAt: user.created_at
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// ===== UPDATE AVATAR =====
router.post('/avatar', authMiddleware, (req, res) => {
  try {
    const { avatar } = req.body;
    if (!avatar) return res.status(400).json({ message: 'Avatar data required' });
    // Limit avatar size to ~500KB base64
    if (avatar.length > 700000) return res.status(400).json({ message: 'Image too large. Max 500KB.' });
    db.prepare('UPDATE users SET avatar=?, updated_at=datetime("now") WHERE id=?').run(avatar, req.user.id);
    res.json({ message: 'Avatar updated successfully' });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// ===== STATUS =====
router.get('/status', authMiddleware, (req, res) => {
  try {
    const user = db.prepare('SELECT is_active FROM users WHERE id=?').get(req.user.id);
    const pending = db.prepare(
      `SELECT id FROM activations WHERE user_id=? AND status='pending' LIMIT 1`
    ).get(req.user.id);
    res.json({ isActive: !!user.is_active, activationPending: !!pending });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// ===== VIP INFO =====
router.get('/vip', authMiddleware, (req, res) => {
  try {
    const user = db.prepare('SELECT vip_level FROM users WHERE id=?').get(req.user.id);
    res.json({ vipLevel: user.vip_level });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// ===== HISTORY =====
router.get('/history', authMiddleware, (req, res) => {
  try {
    const transactions = db.prepare(
      `SELECT * FROM transactions WHERE user_id=? ORDER BY created_at DESC LIMIT 100`
    ).all(req.user.id);

    const withdrawals = db.prepare(
      `SELECT *, 'withdraw' as type FROM withdrawals WHERE user_id=? ORDER BY created_at DESC`
    ).all(req.user.id);

    // Merge and sort
    const history = [
      ...transactions.map(t => ({
        id: t.id,
        type: t.type,
        amount: t.amount,
        description: t.description,
        status: t.status,
        createdAt: t.created_at
      })),
      ...withdrawals.map(w => ({
        id: w.id,
        type: 'withdraw',
        amount: w.amount,
        description: `Withdrawal via ${w.method.toUpperCase()} to ${w.number}`,
        status: w.status,
        createdAt: w.created_at
      }))
    ].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

    res.json({ history });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// ===== TEAM =====
router.get('/team', authMiddleware, (req, res) => {
  try {
    const user = db.prepare('SELECT referral_code FROM users WHERE id=?').get(req.user.id);
    const members = db.prepare(
      `SELECT id, name, phone, is_active, created_at FROM users WHERE referred_by=? ORDER BY created_at DESC`
    ).all(user.referral_code);

    const commission = db.prepare(
      `SELECT COALESCE(SUM(amount),0) as total FROM referral_commissions WHERE referrer_id=?`
    ).get(req.user.id);

    res.json({
      total: members.length,
      active: members.filter(m => m.is_active).length,
      commission: commission.total,
      members: members.map(m => ({
        name: m.name,
        phone: m.phone.replace(/(\d{3})\d{5}(\d{3})/, '$1*****$2'),
        isActive: !!m.is_active,
        joinedAt: m.created_at
      }))
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
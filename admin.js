const express = require('express');
const router = express.Router();
const db = require('../models/db');
const { adminMiddleware } = require('../middleware/auth');

const REFERRAL_COMMISSION = 50;

// ===== DASHBOARD STATS =====
router.get('/stats', adminMiddleware, (req, res) => {
  try {
    const totalUsers = db.prepare('SELECT COUNT(*) as cnt FROM users WHERE role!=?').get('admin').cnt;
    const activeUsers = db.prepare('SELECT COUNT(*) as cnt FROM users WHERE is_active=1 AND role!=?').get('admin').cnt;
    const pendingActivations = db.prepare("SELECT COUNT(*) as cnt FROM activations WHERE status='pending'").get().cnt;
    const pendingWithdrawals = db.prepare("SELECT COUNT(*) as cnt FROM withdrawals WHERE status='pending'").get().cnt;
    const pendingVip = db.prepare("SELECT COUNT(*) as cnt FROM vip_purchases WHERE status='pending'").get().cnt;
    const totalBalance = db.prepare('SELECT COALESCE(SUM(balance),0) as total FROM users WHERE role!=?').get('admin').total;
    const totalWithdrawn = db.prepare("SELECT COALESCE(SUM(amount),0) as total FROM withdrawals WHERE status='completed'").get().total;
    const totalTasks = db.prepare('SELECT COUNT(*) as cnt FROM tasks WHERE is_active=1').get().cnt;

    res.json({
      totalUsers, activeUsers, pendingActivations, pendingWithdrawals,
      pendingVip, totalBalance, totalWithdrawn, totalTasks
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// ===== USERS =====
router.get('/users', adminMiddleware, (req, res) => {
  try {
    const { search, status, page = 1, limit = 20 } = req.query;
    let query = `SELECT id,name,username,phone,email,is_active,vip_level,balance,total_earned,created_at FROM users WHERE role!='admin'`;
    const params = [];
    if (search) { query += ` AND (name LIKE ? OR phone LIKE ? OR username LIKE ?)`; const s = `%${search}%`; params.push(s,s,s); }
    if (status === 'active') { query += ` AND is_active=1`; }
    if (status === 'inactive') { query += ` AND is_active=0`; }
    query += ` ORDER BY created_at DESC LIMIT ? OFFSET ?`;
    params.push(parseInt(limit), (parseInt(page)-1)*parseInt(limit));
    const users = db.prepare(query).all(...params);
    const total = db.prepare(`SELECT COUNT(*) as cnt FROM users WHERE role!='admin'`).get().cnt;
    res.json({ users, total });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.put('/users/:id/toggle-active', adminMiddleware, (req, res) => {
  try {
    const user = db.prepare('SELECT * FROM users WHERE id=?').get(req.params.id);
    if (!user) return res.status(404).json({ message: 'User not found' });
    const newStatus = user.is_active ? 0 : 1;
    db.prepare('UPDATE users SET is_active=?, updated_at=datetime("now") WHERE id=?').run(newStatus, user.id);
    res.json({ message: `User ${newStatus ? 'activated' : 'deactivated'}`, isActive: !!newStatus });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.put('/users/:id/balance', adminMiddleware, (req, res) => {
  try {
    const { amount, type = 'add' } = req.body;
    if (!amount) return res.status(400).json({ message: 'Amount required' });
    const op = type === 'add' ? '+' : '-';
    db.prepare(`UPDATE users SET balance=balance${op}?, updated_at=datetime('now') WHERE id=?`).run(parseFloat(amount), req.params.id);
    db.prepare(`INSERT INTO transactions (user_id,type,amount,description,status) VALUES (?,?,?,?,?)`).run(req.params.id, 'admin', parseFloat(amount), `Admin ${type === 'add' ? 'credit' : 'debit'}: ৳${amount}`, 'completed');
    res.json({ message: `Balance ${type === 'add' ? 'added' : 'deducted'} successfully` });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// ===== ACTIVATIONS =====
router.get('/activations', adminMiddleware, (req, res) => {
  try {
    const { status = 'pending' } = req.query;
    const activations = db.prepare(
      `SELECT a.*, u.name, u.phone, u.username FROM activations a
       JOIN users u ON a.user_id=u.id
       WHERE a.status=? ORDER BY a.created_at DESC`
    ).all(status);
    res.json({ activations });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.put('/activations/:id/approve', adminMiddleware, (req, res) => {
  try {
    const activation = db.prepare('SELECT * FROM activations WHERE id=?').get(req.params.id);
    if (!activation) return res.status(404).json({ message: 'Activation not found' });
    if (activation.status !== 'pending') return res.status(400).json({ message: 'Already processed' });

    // Activate user
    db.prepare('UPDATE users SET is_active=1, activation_pending=0, updated_at=datetime("now") WHERE id=?').run(activation.user_id);
    db.prepare('UPDATE activations SET status="approved", updated_at=datetime("now") WHERE id=?').run(activation.id);

    // Give referral commission if applicable
    const activatedUser = db.prepare('SELECT * FROM users WHERE id=?').get(activation.user_id);
    if (activatedUser.referred_by) {
      const referrer = db.prepare('SELECT * FROM users WHERE referral_code=?').get(activatedUser.referred_by);
      if (referrer) {
        db.prepare('UPDATE users SET balance=balance+?, total_earned=total_earned+? WHERE id=?').run(REFERRAL_COMMISSION, REFERRAL_COMMISSION, referrer.id);
        db.prepare('INSERT INTO referral_commissions (referrer_id, referred_id, amount) VALUES (?,?,?)').run(referrer.id, activation.user_id, REFERRAL_COMMISSION);
        db.prepare('INSERT INTO transactions (user_id,type,amount,description,status) VALUES (?,?,?,?,?)').run(referrer.id, 'referral', REFERRAL_COMMISSION, `Referral commission from ${activatedUser.name}`, 'completed');
      }
    }

    res.json({ message: 'Account activated successfully' });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.put('/activations/:id/reject', adminMiddleware, (req, res) => {
  try {
    const { reason } = req.body;
    const activation = db.prepare('SELECT * FROM activations WHERE id=?').get(req.params.id);
    if (!activation) return res.status(404).json({ message: 'Not found' });
    db.prepare('UPDATE activations SET status="rejected", admin_note=?, updated_at=datetime("now") WHERE id=?').run(reason||'Rejected', activation.id);
    db.prepare('UPDATE users SET activation_pending=0 WHERE id=?').run(activation.user_id);
    res.json({ message: 'Activation rejected' });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// ===== TASKS =====
router.get('/tasks', adminMiddleware, (req, res) => {
  try {
    const tasks = db.prepare('SELECT * FROM tasks ORDER BY created_at DESC').all();
    res.json({ tasks });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.post('/tasks', adminMiddleware, (req, res) => {
  try {
    const { title, description, url, type = 'website', reward, watchSeconds = 60 } = req.body;
    if (!title || !url || !reward) return res.status(400).json({ message: 'Title, URL, and reward are required' });
    const result = db.prepare(
      `INSERT INTO tasks (title, description, url, type, reward, watch_seconds, created_by)
       VALUES (?,?,?,?,?,?,?)`
    ).run(title, description||'', url, type, parseFloat(reward), parseInt(watchSeconds), req.user.id);
    res.json({ message: 'Task created', id: result.lastInsertRowid });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.put('/tasks/:id', adminMiddleware, (req, res) => {
  try {
    const { title, description, url, type, reward, watchSeconds, is_active } = req.body;
    db.prepare(
      `UPDATE tasks SET title=?,description=?,url=?,type=?,reward=?,watch_seconds=?,is_active=? WHERE id=?`
    ).run(title, description, url, type, parseFloat(reward), parseInt(watchSeconds), is_active?1:0, req.params.id);
    res.json({ message: 'Task updated' });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.delete('/tasks/:id', adminMiddleware, (req, res) => {
  try {
    db.prepare('DELETE FROM tasks WHERE id=?').run(req.params.id);
    res.json({ message: 'Task deleted' });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// ===== WITHDRAWALS =====
router.get('/withdrawals', adminMiddleware, (req, res) => {
  try {
    const { status = 'pending' } = req.query;
    const withdrawals = db.prepare(
      `SELECT w.*, u.name, u.phone FROM withdrawals w
       JOIN users u ON w.user_id=u.id
       WHERE w.status=? ORDER BY w.created_at DESC`
    ).all(status);
    res.json({ withdrawals });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.put('/withdrawals/:id/approve', adminMiddleware, (req, res) => {
  try {
    const w = db.prepare('SELECT * FROM withdrawals WHERE id=?').get(req.params.id);
    if (!w) return res.status(404).json({ message: 'Not found' });
    db.prepare('UPDATE withdrawals SET status="completed", updated_at=datetime("now") WHERE id=?').run(w.id);
    db.prepare(`UPDATE transactions SET status='completed' WHERE user_id=? AND type='withdraw' AND status='pending' ORDER BY created_at DESC LIMIT 1`).run(w.user_id);
    res.json({ message: 'Withdrawal approved and marked as paid' });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.put('/withdrawals/:id/reject', adminMiddleware, (req, res) => {
  try {
    const { reason } = req.body;
    const w = db.prepare('SELECT * FROM withdrawals WHERE id=?').get(req.params.id);
    if (!w) return res.status(404).json({ message: 'Not found' });
    // Refund balance
    db.prepare('UPDATE users SET balance=balance+? WHERE id=?').run(w.amount, w.user_id);
    db.prepare('UPDATE withdrawals SET status="rejected", admin_note=?, updated_at=datetime("now") WHERE id=?').run(reason||'Rejected', w.id);
    res.json({ message: 'Withdrawal rejected and balance refunded' });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// ===== VIP PURCHASES =====
router.get('/vip-purchases', adminMiddleware, (req, res) => {
  try {
    const { status = 'pending' } = req.query;
    const purchases = db.prepare(
      `SELECT vp.*, u.name, u.phone FROM vip_purchases vp
       JOIN users u ON vp.user_id=u.id
       WHERE vp.status=? ORDER BY vp.created_at DESC`
    ).all(status);
    res.json({ purchases });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.put('/vip-purchases/:id/approve', adminMiddleware, (req, res) => {
  try {
    const vp = db.prepare('SELECT * FROM vip_purchases WHERE id=?').get(req.params.id);
    if (!vp) return res.status(404).json({ message: 'Not found' });
    // Update user VIP level (keep highest)
    const user = db.prepare('SELECT vip_level FROM users WHERE id=?').get(vp.user_id);
    const newLevel = Math.max(user.vip_level, vp.level);
    db.prepare('UPDATE users SET vip_level=?, updated_at=datetime("now") WHERE id=?').run(newLevel, vp.user_id);
    db.prepare('UPDATE vip_purchases SET status="approved" WHERE id=?').run(vp.id);
    res.json({ message: `VIP ${vp.level} activated for user` });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.put('/vip-purchases/:id/reject', adminMiddleware, (req, res) => {
  try {
    db.prepare('UPDATE vip_purchases SET status="rejected" WHERE id=?').run(req.params.id);
    res.json({ message: 'VIP purchase rejected' });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
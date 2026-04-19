const express = require('express');
const router = express.Router();
const db = require('../models/db');
const { authMiddleware } = require('../middleware/auth');

const REFERRAL_COMMISSION = 50;

// ===== SUBMIT ACTIVATION =====
router.post('/submit', authMiddleware, (req, res) => {
  try {
    const user = db.prepare('SELECT * FROM users WHERE id=?').get(req.user.id);
    if (user.is_active) return res.status(400).json({ message: 'Account already active' });

    const pending = db.prepare(
      `SELECT id FROM activations WHERE user_id=? AND status='pending'`
    ).get(req.user.id);
    if (pending) return res.status(400).json({ message: 'Activation already pending' });

    const { paymentMethod, senderNumber, transactionId } = req.body;
    if (!paymentMethod || !senderNumber || !transactionId) {
      return res.status(400).json({ message: 'All fields required' });
    }

    // Check txn ID not already used
    const txnExists = db.prepare('SELECT id FROM activations WHERE transaction_id=?').get(transactionId);
    if (txnExists) return res.status(400).json({ message: 'Transaction ID already used' });

    db.prepare(
      `INSERT INTO activations (user_id, payment_method, sender_number, transaction_id, amount)
       VALUES (?, ?, ?, ?, 100)`
    ).run(req.user.id, paymentMethod, senderNumber, transactionId);

    db.prepare('UPDATE users SET activation_pending=1 WHERE id=?').run(req.user.id);

    res.json({ message: 'Activation request submitted. Admin will activate within 10–15 minutes.' });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;


// ===== WITHDRAWAL ROUTES (separate export handled in server.js) =====
const withdrawRouter = express.Router();

withdrawRouter.post('/request', authMiddleware, (req, res) => {
  try {
    const { method, number, amount } = req.body;
    const user = db.prepare('SELECT * FROM users WHERE id=?').get(req.user.id);

    if (!user.is_active) return res.status(403).json({ message: 'Account not active' });
    if (!method || !number || !amount) return res.status(400).json({ message: 'All fields required' });
    if (amount < 300) return res.status(400).json({ message: 'Minimum withdrawal is ৳300' });
    if (amount > 1500) return res.status(400).json({ message: 'Maximum withdrawal is ৳1500' });
    if (user.balance < amount) return res.status(400).json({ message: 'Insufficient balance' });

    // Check no pending withdrawal
    const pending = db.prepare(
      `SELECT id FROM withdrawals WHERE user_id=? AND status='pending'`
    ).get(req.user.id);
    if (pending) return res.status(400).json({ message: 'You already have a pending withdrawal' });

    // Deduct balance
    db.prepare('UPDATE users SET balance=balance-? WHERE id=?').run(amount, req.user.id);

    // Create withdrawal
    db.prepare(
      `INSERT INTO withdrawals (user_id, method, number, amount) VALUES (?,?,?,?)`
    ).run(req.user.id, method, number, amount);

    // Log transaction
    db.prepare(
      `INSERT INTO transactions (user_id, type, amount, description, status) VALUES (?,?,?,?,?)`
    ).run(req.user.id, 'withdraw', amount, `Withdrawal via ${method} to ${number}`, 'pending');

    res.json({ message: 'Withdrawal request submitted. You will receive money within 5–7 working days.' });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// ===== VIP ROUTES =====
const vipRouter = express.Router();

vipRouter.post('/purchase', authMiddleware, (req, res) => {
  try {
    const { level, amount, paymentMethod, senderNumber, transactionId } = req.body;
    if (!level || !amount || !paymentMethod || !senderNumber || !transactionId) {
      return res.status(400).json({ message: 'All fields required' });
    }

    const validLevels = { 1: 300, 2: 400, 3: 500, 4: 700 };
    if (!validLevels[level] || validLevels[level] !== amount) {
      return res.status(400).json({ message: 'Invalid VIP level or amount' });
    }

    const txnExists = db.prepare('SELECT id FROM vip_purchases WHERE transaction_id=?').get(transactionId);
    if (txnExists) return res.status(400).json({ message: 'Transaction ID already used' });

    db.prepare(
      `INSERT INTO vip_purchases (user_id, level, amount, payment_method, sender_number, transaction_id)
       VALUES (?,?,?,?,?,?)`
    ).run(req.user.id, level, amount, paymentMethod, senderNumber, transactionId);

    res.json({ message: 'VIP purchase request submitted. Admin will activate within 10–15 minutes.' });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = { activationRouter: router, withdrawRouter, vipRouter };
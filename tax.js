const express = require('express');
const router = express.Router();
const db = require('../models/db');
const { authMiddleware } = require('../middleware/auth');

// Max tasks per VIP level
const MAX_TASKS = { 0: 1, 1: 2, 2: 3, 3: 4, 4: 5 };

// ===== GET TODAY'S TASK =====
router.get('/today', authMiddleware, (req, res) => {
  try {
    const user = db.prepare('SELECT * FROM users WHERE id=?').get(req.user.id);

    if (!user.is_active) {
      return res.json({ accountNotActive: true });
    }

    const today = new Date().toISOString().split('T')[0];
    const maxTasks = MAX_TASKS[user.vip_level] || 1;

    // Count completions today
    const completedToday = db.prepare(
      `SELECT COUNT(*) as cnt FROM task_completions
       WHERE user_id=? AND date(completed_at)=?`
    ).get(req.user.id, today).cnt;

    const earnedToday = db.prepare(
      `SELECT COALESCE(SUM(earned),0) as total FROM task_completions
       WHERE user_id=? AND date(completed_at)=?`
    ).get(req.user.id, today).total;

    if (completedToday >= maxTasks) {
      return res.json({ allCompleted: true, maxTasks, completedToday, earnedToday });
    }

    // Get task not yet done today
    const completedTaskIds = db.prepare(
      `SELECT task_id FROM task_completions WHERE user_id=? AND date(completed_at)=?`
    ).all(req.user.id, today).map(r => r.task_id);

    let task;
    if (completedTaskIds.length > 0) {
      const placeholders = completedTaskIds.map(() => '?').join(',');
      task = db.prepare(
        `SELECT * FROM tasks WHERE is_active=1 AND id NOT IN (${placeholders}) ORDER BY RANDOM() LIMIT 1`
      ).get(...completedTaskIds);
    } else {
      task = db.prepare(
        `SELECT * FROM tasks WHERE is_active=1 ORDER BY RANDOM() LIMIT 1`
      ).get();
    }

    res.json({
      task: task ? {
        _id: task.id,
        title: task.title,
        description: task.description,
        url: task.url,
        type: task.type,
        reward: task.reward,
        watchSeconds: task.watch_seconds
      } : null,
      maxTasks,
      completedToday,
      earnedToday
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// ===== SUBMIT TASK =====
router.post('/submit', authMiddleware, (req, res) => {
  try {
    const { taskId } = req.body;
    if (!taskId) return res.status(400).json({ message: 'Task ID required' });

    const user = db.prepare('SELECT * FROM users WHERE id=?').get(req.user.id);
    if (!user.is_active) return res.status(403).json({ message: 'Account not active' });

    const today = new Date().toISOString().split('T')[0];
    const maxTasks = MAX_TASKS[user.vip_level] || 1;

    // Check daily limit
    const completedToday = db.prepare(
      `SELECT COUNT(*) as cnt FROM task_completions WHERE user_id=? AND date(completed_at)=?`
    ).get(req.user.id, today).cnt;

    if (completedToday >= maxTasks) {
      return res.status(400).json({ message: 'Daily task limit reached' });
    }

    // Check already submitted this task today
    const alreadyDone = db.prepare(
      `SELECT id FROM task_completions WHERE user_id=? AND task_id=? AND date(completed_at)=?`
    ).get(req.user.id, taskId, today);
    if (alreadyDone) return res.status(400).json({ message: 'Task already submitted today' });

    // Get task
    const task = db.prepare('SELECT * FROM tasks WHERE id=? AND is_active=1').get(taskId);
    if (!task) return res.status(404).json({ message: 'Task not found' });

    // Record completion
    db.prepare(
      `INSERT INTO task_completions (user_id, task_id, earned) VALUES (?, ?, ?)`
    ).run(req.user.id, task.id, task.reward);

    // Add to balance
    db.prepare(
      `UPDATE users SET balance=balance+?, total_earned=total_earned+?, updated_at=datetime('now') WHERE id=?`
    ).run(task.reward, task.reward, req.user.id);

    // Record transaction
    db.prepare(
      `INSERT INTO transactions (user_id, type, amount, description, status) VALUES (?,?,?,?,?)`
    ).run(req.user.id, 'task', task.reward, `Completed task: ${task.title}`, 'completed');

    res.json({ earned: task.reward, message: 'Task submitted successfully!' });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
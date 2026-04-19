//===== hack =====
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');

app.use(helmet()); // সব security header অটো

app.use('/api/auth/login', rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  message: { message: 'বেশি চেষ্টা হয়েছে। পরে আবার চেষ্টা করুন।' }
}));
// ===== SATURDAY PLATFORM — EXPRESS SERVER =====
const express = require('express');
const cors = require('cors');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

// ===== MIDDLEWARE =====
app.use(cors());
app.use(express.json({ limit: '5mb' })); // Allow avatar uploads
app.use(express.urlencoded({ extended: true }));

// ===== SERVE FRONTEND =====
app.use(express.static(path.join(__dirname, '..', 'frontend')));

// ===== API ROUTES =====
const authRoutes = require('./routes/auth');
const userRoutes = require('./routes/user');
const taxRoutes = require('./routes/tax');
const adminRoutes = require('./routes/admin');
const { activationRouter, withdrawRouter, vipRouter } = require('./routes/activation');

app.use('/api/auth', authRoutes);
app.use('/api/user', userRoutes);
app.use('/api/tax', taxRoutes);
app.use('/api/activation', activationRouter);
app.use('/api/withdraw', withdrawRouter);
app.use('/api/vip', vipRouter);
app.use('/api/admin', adminRoutes);

// ===== HEALTH CHECK =====
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', platform: 'Saturday', version: '1.0.0' });
});

// ===== SPA FALLBACK =====
app.get('*', (req, res) => {
  // Don't catch API routes
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ message: 'API route not found' });
  }
  res.sendFile(path.join(__dirname, '..', 'frontend', 'index.html'));
});

// ===== ERROR HANDLER =====
app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(500).json({ message: 'Internal server error' });
});

// ===== START SERVER =====
app.listen(PORT, () => {
  console.log(`
  ╔══════════════════════════════════════╗
  ║   🌟 Saturday Platform Running       ║
  ║   http://localhost:${PORT}              ║
  ║                                      ║
  ║   Admin: phone=01718158600           ║
  ║          password=admin123           ║
  ║   Admin Panel: /admin/               ║
  ╚══════════════════════════════════════╝
  `);
});

module.exports = app;
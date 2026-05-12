/**
 * Serves the YogAI site and stores per-user JSON under user_data/<username>/
 * Run: npm install && npm start  →  http://localhost:3000
 */
const path = require('path');
const fs = require('fs').promises;
const crypto = require('crypto');
const express = require('express');
const session = require('express-session');

const PORT = process.env.PORT || 3000;
const ROOT = __dirname;
const USER_DATA = path.join(ROOT, 'user_data');

const DEFAULT_PROFILE = {
  learn: {
    poseCounter: 0,
    targetLabel: 1,
    timeLeft: 10,
    holdAccumulated: 0,
    iterationCounter: 0,
    errorCounter: 0,
    learnComplete: false,
  },
  practice: {
    poseCounter: 0,
    targetLabel: 1,
    timeLeft: 30,
    holdAccumulated: 0,
    iterationCounter: 0,
    errorCounter: 0,
    practiceComplete: false,
  },
};

/** Add missing keys from defaults without overwriting saved values */
function fillDefaults(target, defaults) {
  if (!defaults || typeof defaults !== 'object') return target;
  for (const key of Object.keys(defaults)) {
    if (!(key in target)) {
      target[key] =
        defaults[key] && typeof defaults[key] === 'object' && !Array.isArray(defaults[key])
          ? JSON.parse(JSON.stringify(defaults[key]))
          : defaults[key];
    } else if (
      target[key] &&
      typeof target[key] === 'object' &&
      !Array.isArray(target[key]) &&
      defaults[key] &&
      typeof defaults[key] === 'object' &&
      !Array.isArray(defaults[key])
    ) {
      fillDefaults(target[key], defaults[key]);
    }
  }
  return target;
}

/** Shallow-deep patch: patch values overwrite target (for client updates) */
function applyPatch(target, patch) {
  if (!patch || typeof patch !== 'object') return target;
  for (const key of Object.keys(patch)) {
    const v = patch[key];
    if (
      v &&
      typeof v === 'object' &&
      !Array.isArray(v) &&
      target[key] &&
      typeof target[key] === 'object' &&
      !Array.isArray(target[key])
    ) {
      applyPatch(target[key], v);
    } else {
      target[key] = v;
    }
  }
  return target;
}

function sanitizeUsername(name) {
  if (typeof name !== 'string') return null;
  const t = name.trim();
  if (!/^[a-zA-Z0-9_]{3,32}$/.test(t)) return null;
  return t;
}

function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

function userDir(username) {
  return path.join(USER_DATA, username);
}

async function readJsonSafe(filePath, fallback) {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    return JSON.parse(raw);
  } catch (e) {
    if (e.code === 'ENOENT') {
      if (fallback === undefined || fallback === null) return {};
      return JSON.parse(JSON.stringify(fallback));
    }
    throw e;
  }
}

async function writeJson(filePath, data) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, JSON.stringify(data, null, 2), 'utf8');
}

function requireUser(req, res, next) {
  const u = req.session && req.session.username;
  if (!u) {
    res.status(401).json({ error: 'Not signed in' });
    return;
  }
  req.yogaiUser = u;
  next();
}

const app = express();
app.use(express.json({ limit: '512kb' }));

app.use(
  session({
    name: 'yogai.sid',
    secret: process.env.SESSION_SECRET || 'yogai-dev-change-me-in-production',
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      maxAge: 7 * 24 * 60 * 60 * 1000,
    },
  })
);

app.post('/api/register', async (req, res) => {
  try {
    const username = sanitizeUsername(req.body.username);
    const password = req.body.password;
    if (!username || typeof password !== 'string' || password.length < 6) {
      res.status(400).json({ error: 'Invalid username or password (min 6 chars).' });
      return;
    }
    const dir = userDir(username);
    try {
      await fs.access(dir);
      res.status(409).json({ error: 'Username already taken.' });
      return;
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
    }
    await fs.mkdir(dir, { recursive: true });
    const salt = crypto.randomBytes(16).toString('hex');
    const account = {
      username,
      salt,
      passwordHash: hashPassword(password, salt),
      createdAt: new Date().toISOString(),
    };
    await writeJson(path.join(dir, 'account.json'), account);
    await writeJson(path.join(dir, 'profile.json'), {
      ...JSON.parse(JSON.stringify(DEFAULT_PROFILE)),
      updatedAt: new Date().toISOString(),
    });
    req.session.username = username;
    res.json({ ok: true, username });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Server error' });
  }
});

app.post('/api/login', async (req, res) => {
  try {
    const username = sanitizeUsername(req.body.username);
    const password = req.body.password;
    if (!username || typeof password !== 'string') {
      res.status(400).json({ error: 'Invalid credentials.' });
      return;
    }
    const accountPath = path.join(userDir(username), 'account.json');
    const account = await readJsonSafe(accountPath, null);
    if (!account || !account.salt || !account.passwordHash) {
      res.status(401).json({ error: 'Wrong username or password.' });
      return;
    }
    const h = hashPassword(password, account.salt);
    if (h !== account.passwordHash) {
      res.status(401).json({ error: 'Wrong username or password.' });
      return;
    }
    req.session.username = username;
    res.json({ ok: true, username });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Server error' });
  }
});

app.post('/api/logout', (req, res) => {
  req.session.destroy(() => {
    res.json({ ok: true });
  });
});

app.get('/api/me', (req, res) => {
  if (!req.session.username) {
    res.status(401).json({ error: 'Not signed in' });
    return;
  }
  res.json({ username: req.session.username });
});

app.get('/api/profile', requireUser, async (req, res) => {
  try {
    const profilePath = path.join(userDir(req.yogaiUser), 'profile.json');
    const profile = await readJsonSafe(profilePath, {});
    fillDefaults(profile, DEFAULT_PROFILE);
    res.json(profile);
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Server error' });
  }
});

app.put('/api/profile', requireUser, async (req, res) => {
  try {
    const profilePath = path.join(userDir(req.yogaiUser), 'profile.json');
    let profile = await readJsonSafe(profilePath, {});
    fillDefaults(profile, DEFAULT_PROFILE);
    if (req.body && typeof req.body === 'object') {
      applyPatch(profile, req.body);
    }
    profile.updatedAt = new Date().toISOString();
    await writeJson(profilePath, profile);
    res.json(profile);
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Server error' });
  }
});

app.use(express.static(ROOT));

app.listen(PORT, () => {
  console.log(`YogAI server at http://localhost:${PORT}`);
  console.log(`User data folder: ${USER_DATA}`);
});

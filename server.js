// Rama Emitra Service - Self-Service Print System
// Customer QR upload page + Owner dashboard. No build step.
const express = require('express');
const multer = require('multer');
const QRCode = require('qrcode');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const OWNER_PASSWORD = process.env.OWNER_PASSWORD || 'rama123'; // MUST change in production
const PUBLIC_URL = (process.env.PUBLIC_URL || '').replace(/\/$/, '');
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');
const ORDERS_FILE = path.join(DATA_DIR, 'orders.json');

const DEFAULT_SETTINGS = {
  shopName: 'Rama Emitra Service',
  upiId: process.env.UPI_ID || 'yourshop@upi',
  rates: { bw: 10, colour: 20, photoSheet: 50, passportSheet: 100, idCard: 100, resume: 50 }
};

function readJSON(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}
function writeJSON(file, data) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, file);
}

let settings = Object.assign({}, DEFAULT_SETTINGS, readJSON(SETTINGS_FILE, {}));
settings.rates = Object.assign({}, DEFAULT_SETTINGS.rates, settings.rates || {});
if (process.env.UPI_ID && !readJSON(SETTINGS_FILE, {}).upiId) settings.upiId = process.env.UPI_ID;

let store = readJSON(ORDERS_FILE, { nextToken: 101, orders: [] });
if (!Array.isArray(store.orders)) store = { nextToken: 101, orders: [] };
const saveStore = () => writeJSON(ORDERS_FILE, store);
const saveSettings = () => writeJSON(SETTINGS_FILE, settings);

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));

// ---------- Owner auth (in-memory sessions) ----------
const sessions = new Set();
function parseCookies(req) {
  const out = {};
  (req.headers.cookie || '').split(';').forEach(p => {
    const i = p.indexOf('=');
    if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim());
  });
  return out;
}
function isOwner(req) {
  const t = parseCookies(req).owner_session || req.headers['x-owner-session'];
  return !!t && sessions.has(t);
}
function requireOwner(req, res, next) {
  if (!isOwner(req)) return res.status(401).json({ error: 'Owner login zaroori hai' });
  next();
}
app.post('/api/owner/login', (req, res) => {
  if (!req.body || req.body.password !== OWNER_PASSWORD)
    return res.status(401).json({ error: 'Galat password' });
  const token = crypto.randomBytes(24).toString('hex');
  sessions.add(token);
  res.setHeader('Set-Cookie',
    `owner_session=${token}; HttpOnly; Path=/; Max-Age=${60 * 60 * 12}; SameSite=Lax`);
  res.json({ ok: true });
});
app.post('/api/owner/logout', (req, res) => {
  sessions.delete(parseCookies(req).owner_session);
  res.setHeader('Set-Cookie', 'owner_session=; HttpOnly; Path=/; Max-Age=0');
  res.json({ ok: true });
});
app.get('/api/owner/me', (req, res) => res.json({ owner: isOwner(req) }));

// ---------- Public settings ----------
app.get('/api/settings', (req, res) => res.json(settings));

// ---------- File upload ----------
const ALLOWED = {
  'application/pdf': '.pdf', 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp'
};
const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    filename: (req, file, cb) =>
      cb(null, crypto.randomBytes(16).toString('hex') + (ALLOWED[file.mimetype] || ''))
  }),
  limits: { fileSize: 20 * 1024 * 1024, files: 10 },
  fileFilter: (req, file, cb) => {
    if (ALLOWED[file.mimetype]) cb(null, true);
    else cb(new Error('Sirf PDF ya photo (JPG/PNG) chalegi'));
  }
});

// ---------- Bill math (server-side, authoritative) ----------
// item: {category, colorMode, pages, copies, qty, charge}
// categories: document | photo_sheet | passport_sheet | id_card | resume
function itemAmount(item, rates) {
  const copies = Math.max(1, Math.min(100, parseInt(item.copies) || 1));
  const qty = Math.max(1, Math.min(100, parseInt(item.qty) || 1));
  const pages = Math.max(1, Math.min(1000, parseInt(item.pages) || 1));
  switch (item.category) {
    case 'document':
      return (item.colorMode === 'colour' ? rates.colour : rates.bw) * pages * copies;
    case 'photo_sheet': return rates.photoSheet * qty;       // ₹50 ki 8 photo sheet
    case 'passport_sheet': return rates.passportSheet * qty; // A4 sheet
    case 'id_card': return item.charge === false ? 0 : rates.idCard * qty;
    case 'resume': return rates.resume * qty;
    default: return 0;
  }
}

// ---------- Customer order ----------
app.post('/api/orders', (req, res) => {
  upload.array('files', 10)(req, res, err => {
    if (err) return res.status(400).json({ error: err.message });
    try {
      const files = req.files || [];
      let items = [];
      try { items = JSON.parse(req.body.items || '[]'); } catch { items = []; }
      if (!Array.isArray(items) || items.length === 0) {
        files.forEach(f => fs.unlink(f.path, () => {}));
        return res.status(400).json({ error: 'Order me kuch nahi hai' });
      }
      // Attach uploaded files to items in order (resume items have no file)
      let fi = 0;
      const orderItems = items.map(it => {
        const clean = {
          category: String(it.category || 'document'),
          colorMode: it.colorMode === 'colour' ? 'colour' : 'bw',
          pages: Math.max(1, parseInt(it.pages) || 1),
          copies: Math.max(1, parseInt(it.copies) || 1),
          qty: Math.max(1, parseInt(it.qty) || 1),
          charge: it.charge !== false,
          label: String(it.label || '').slice(0, 80),
          file: null
        };
        if (clean.category !== 'resume' && fi < files.length) {
          const f = files[fi++];
          clean.file = {
            storedName: f.filename,
            originalName: f.originalname.slice(0, 120),
            mime: f.mimetype, size: f.size
          };
        }
        clean.amount = itemAmount(clean, settings.rates);
        return clean;
      });
      // Delete any unattached extra files
      files.slice(fi).forEach(f => fs.unlink(f.path, () => {}));

      const total = orderItems.reduce((s, i) => s + i.amount, 0);
      const token = 'RE-P' + store.nextToken++;
      let resumeData = null;
      try { resumeData = req.body.resumeData ? JSON.parse(req.body.resumeData) : null; } catch {}
      const order = {
        id: crypto.randomBytes(8).toString('hex'),
        token,
        createdAt: new Date().toISOString(),
        customerName: String(req.body.customerName || '').slice(0, 60),
        mobile: String(req.body.mobile || '').replace(/[^\d+]/g, '').slice(0, 15),
        paymentMode: req.body.paymentMode === 'upi' ? 'upi' : 'counter',
        paymentStatus: 'pending', // UPI bhi counter par confirm hoga
        status: 'new', // new | approved | printed | cancelled
        pdfPassword: String(req.body.pdfPassword || '').slice(0, 100) || null,
        resumeData,
        items: orderItems,
        total
      };
      store.orders.push(order);
      saveStore();
      res.json({ ok: true, token, total, paymentMode: order.paymentMode, upiId: settings.upiId });
    } catch (e) {
      res.status(500).json({ error: 'Order save nahi hua, dobara try karein' });
    }
  });
});

// ---------- Owner APIs ----------
app.get('/api/owner/orders', requireOwner, (req, res) => {
  res.json({ orders: store.orders.slice().reverse() });
});

function deleteOrderFiles(order) {
  order.items.forEach(it => {
    if (it.file) fs.unlink(path.join(UPLOAD_DIR, path.basename(it.file.storedName)), () => {});
    it.file = null;
  });
  order.pdfPassword = null;
}

app.post('/api/owner/orders/:id/status', requireOwner, (req, res) => {
  const order = store.orders.find(o => o.id === req.params.id);
  if (!order) return res.status(404).json({ error: 'Order nahi mila' });
  const { status, paymentStatus } = req.body || {};
  if (['new', 'approved', 'printed', 'cancelled'].includes(status)) {
    order.status = status;
    if (status === 'printed' || status === 'cancelled') deleteOrderFiles(order);
  }
  if (['pending', 'paid'].includes(paymentStatus)) order.paymentStatus = paymentStatus;
  saveStore();
  res.json({ ok: true, order });
});

app.get('/api/owner/orders/:id/files/:idx', requireOwner, (req, res) => {
  const order = store.orders.find(o => o.id === req.params.id);
  const item = order && order.items[parseInt(req.params.idx)];
  if (!item || !item.file) return res.status(404).send('File nahi mili (print ke baad delete ho jati hai)');
  const filePath = path.join(UPLOAD_DIR, path.basename(item.file.storedName));
  if (!fs.existsSync(filePath)) return res.status(404).send('File nahi mili');
  res.setHeader('Content-Type', item.file.mime);
  res.setHeader('Content-Disposition',
    `inline; filename="${item.file.originalName.replace(/"/g, '')}"`);
  fs.createReadStream(filePath).pipe(res);
});

app.put('/api/owner/settings', requireOwner, (req, res) => {
  const b = req.body || {};
  if (b.shopName) settings.shopName = String(b.shopName).slice(0, 80);
  if (typeof b.upiId === 'string') settings.upiId = b.upiId.slice(0, 80);
  if (b.rates) {
    for (const k of Object.keys(DEFAULT_SETTINGS.rates)) {
      const v = Number(b.rates[k]);
      if (Number.isFinite(v) && v >= 0 && v <= 100000) settings.rates[k] = v;
    }
  }
  saveSettings();
  res.json({ ok: true, settings });
});

app.get('/api/owner/daybook.csv', requireOwner, (req, res) => {
  const today = new Date().toISOString().slice(0, 10);
  const rows = [['Token', 'Time', 'Customer', 'Mobile', 'Items', 'Total', 'PaymentMode', 'PaymentStatus', 'Status']];
  store.orders.filter(o => o.createdAt.slice(0, 10) === today).forEach(o => {
    rows.push([o.token, o.createdAt, o.customerName, o.mobile,
      o.items.map(i => i.label || i.category).join(' + '), o.total,
      o.paymentMode, o.paymentStatus, o.status]);
  });
  const csv = rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', `attachment; filename="daybook-${today}.csv"`);
  res.send(csv);
});

app.get('/api/owner/qr.png', requireOwner, async (req, res) => {
  const url = PUBLIC_URL || `${req.protocol}://${req.get('host')}`;
  try {
    const png = await QRCode.toBuffer(url, { width: 600, margin: 2 });
    res.setHeader('Content-Type', 'image/png');
    res.send(png);
  } catch { res.status(500).send('QR nahi bana'); }
});
app.get('/api/owner/public-url', requireOwner, (req, res) => {
  res.json({ url: PUBLIC_URL || `${req.protocol}://${req.get('host')}` });
});

// ---------- Pages ----------
app.use(express.static(path.join(__dirname, 'public'), { index: false }));
app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));
app.get('/owner', (req, res) => res.sendFile(path.join(__dirname, 'public', 'owner.html')));
app.get('/owner/qr', (req, res) => res.sendFile(path.join(__dirname, 'public', 'qr.html')));
app.use((req, res) => res.status(404).send('Page nahi mila'));

app.listen(PORT, () => {
  console.log(`${settings.shopName} print system chal raha hai: http://localhost:${PORT}`);
  if (OWNER_PASSWORD === 'rama123')
    console.log('WARNING: OWNER_PASSWORD default hai (rama123) - hosting par zaroor badlein!');
});

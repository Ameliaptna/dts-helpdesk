console.log('SERVER DTS HELPDESK MULAI DIJALANKAN');
require('dotenv').config();
require('dns').setDefaultResultOrder('ipv4first');
const express = require('express');
const session = require('express-session');
const nodemailer = require('nodemailer');
const Database = require('better-sqlite3');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const https = require('https');
const app = express();
const PORT = process.env.PORT || 3000;
const dataDir = path.join(__dirname, 'data');
const uploadDir = path.join(__dirname, 'public', 'uploads');
fs.mkdirSync(dataDir, { recursive: true }); fs.mkdirSync(uploadDir, { recursive: true });
const db = new Database(path.join(dataDir, 'helpdesk.sqlite'));
db.pragma('journal_mode = WAL');
db.exec(`
CREATE TABLE IF NOT EXISTS tickets (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 ticket_no TEXT UNIQUE,
 customer_name TEXT NOT NULL,
 company_name TEXT NOT NULL,
 category TEXT NOT NULL,
 urgency TEXT NOT NULL,
 email TEXT NOT NULL,
 title TEXT NOT NULL,
 description TEXT NOT NULL,
 help_needed TEXT DEFAULT '',
 attachment TEXT,
 status TEXT NOT NULL DEFAULT 'Open',
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS activities (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 ticket_id INTEGER NOT NULL,
 actor TEXT NOT NULL,
 message TEXT NOT NULL,
 created_at TEXT NOT NULL,
 FOREIGN KEY(ticket_id) REFERENCES tickets(id) ON DELETE CASCADE
);
`);
// =====================================
// DATABASE CUSTOMER
// =====================================

db.exec(`
CREATE TABLE IF NOT EXISTS customer_users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  company TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  phone TEXT DEFAULT '',
  password_hash TEXT NOT NULL,
  avatar TEXT DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
`);

// CEK KOLOM DATABASE ACTIVITIES
const activityColumns = db.prepare(
  "PRAGMA table_info(activities)"
).all();

// TAMBAHKAN KOLOM ATTACHMENT JIKA BELUM ADA
if (!activityColumns.some(column => column.name === 'attachment')) {
  db.exec("ALTER TABLE activities ADD COLUMN attachment TEXT");
}

// DATABASE CHAT DTS HELPDESK
db.exec(`
CREATE TABLE IF NOT EXISTS chats (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_type TEXT NOT NULL CHECK(chat_type IN ('general', 'ticket')),
  ticket_id INTEGER,
  visitor_session_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Open',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY(ticket_id) REFERENCES tickets(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS chat_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_id INTEGER NOT NULL,
  sender_type TEXT NOT NULL CHECK(sender_type IN ('customer', 'it')),
  sender_name TEXT NOT NULL,
  message TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY(chat_id) REFERENCES chats(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_chat_messages_chat_id
ON chat_messages(chat_id);
`);
// =====================================
// PENANDA PESAN CHAT SUDAH DIBACA IT
// =====================================

const chatMessageColumns = db.prepare(
  "PRAGMA table_info(chat_messages)"
).all();

if (!chatMessageColumns.some(column => column.name === 'is_read')) {
  db.exec(`
    ALTER TABLE chat_messages
    ADD COLUMN is_read INTEGER NOT NULL DEFAULT 0
  `);
}
// TAMBAHKAN KOLOM ATTACHMENT UNTUK CHAT
const chatAttachmentColumns = db.prepare(
  "PRAGMA table_info(chat_messages)"
).all();

if (!chatAttachmentColumns.some(column => column.name === 'attachment')) {
  db.exec(`
    ALTER TABLE chat_messages
    ADD COLUMN attachment TEXT
  `);
}

if (!chatAttachmentColumns.some(column => column.name === 'is_deleted')) {
  db.exec(`
    ALTER TABLE chat_messages
    ADD COLUMN is_deleted INTEGER NOT NULL DEFAULT 0
  `);
}

if (!chatAttachmentColumns.some(column => column.name === 'deleted_at')) {
  db.exec(`
    ALTER TABLE chat_messages
    ADD COLUMN deleted_at TEXT
  `);
}

if (!chatAttachmentColumns.some(column => column.name === 'deleted_by')) {
  db.exec(`
    ALTER TABLE chat_messages
    ADD COLUMN deleted_by TEXT
  `);
}

db.exec(`
  CREATE INDEX IF NOT EXISTS idx_chat_messages_unread
  ON chat_messages(chat_id, sender_type, is_read);
`);
const now = () =>
  new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Jakarta' }).replace(' ', 'T') + '+07:00';
const stamp = () => new Date().toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });

async function generateDTSAIReply(chatId) {
  if (!openai) {
    throw new Error('OPENAI_API_KEY belum dikonfigurasi');
  }

  const history = db.prepare(`
    SELECT sender_type, message
    FROM chat_messages
    WHERE chat_id = ?
    ORDER BY id DESC
    LIMIT 12
  `).all(chatId).reverse();

  const input = history.map(item => ({
    role: item.sender_type === 'customer' ? 'user' : 'assistant',
    content: item.message
  }));

  const response = await openai.responses.create({
    model: process.env.OPENAI_MODEL || 'gpt-5.5',

    instructions: `
      Anda adalah DTS AI Assistant, asisten resmi Helpdesk DTS.

      Jawab menggunakan bahasa Indonesia yang sopan,
      jelas, dan praktis.

      Bantu pelanggan mengatasi masalah IT.
      Berikan panduan langkah demi langkah.
      Jangan meminta password, OTP, atau API key.

      Jika masalah membutuhkan bantuan langsung IT Support,
      atau Anda tidak yakin dengan solusinya,
      gunakan format [ESCALATE].

      Jika masih bisa dibantu AI, gunakan format [AI].
    `,

    input,
    max_output_tokens: 450
  });

  return response.output_text?.trim() ||
    '[ESCALATE] Maaf, saya akan meneruskan percakapan ini ke IT Support.';
}

const ticketCount = db.prepare('SELECT COUNT(*) AS n FROM tickets').get().n;

if (!ticketCount) {
  const insert = db.prepare(`
    INSERT INTO tickets (
      ticket_no, customer_name, company_name, category,
      urgency, email, title, description, help_needed,
      status, created_at, updated_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const id = insert.run(
    'HD-2026-0143',
    'Dwi Setiyo Andono',
    'PT DTS',
    'Technical Inquiry',
    'High',
    'ainy@ptdts.co.id',
    'Technical Inquiry & Error Report: Remote PC Connection to Host Server with u.trust Anchor PCIe HSM',
    'I am writing to seek technical assistance regarding the configuration for connecting a remote client PC to a host server that has a Utimaco PCIe HSM installed.\n\nModel: u.trust Anchor 7.3.0.3 PCIe\nSerial Number: CS841544',
    'Panduan teknis untuk konfigurasi koneksi remote PC ke host server dengan perangkat Utimaco PCIe HSM',
    'Analysis',
    now(),
    now()
  ).lastInsertRowid;

  db.prepare(`
    INSERT INTO activities (ticket_id, actor, message, created_at)
    VALUES (?, ?, ?, ?)
  `).run(
    id,
    'Sistem',
    'Tiket berhasil dibuat dan menunggu pemeriksaan Admin.',
    now()
  );
}


// =====================================
// NORMALISASI STATUS TIKET SATU KALI
// =====================================

// Penanda agar pemindahan Execution ke Analysis
// hanya dilakukan satu kali.
db.exec(`
  CREATE TABLE IF NOT EXISTS system_migrations (
    migration_key TEXT PRIMARY KEY,
    executed_at TEXT NOT NULL
  );
`);

const migrationKey = 'execution_to_analysis_once';

const migrationDone = db.prepare(`
  SELECT migration_key
  FROM system_migrations
  WHERE migration_key = ?
`).get(migrationKey);

if (!migrationDone) {
  const migrateExecution = db.transaction(() => {

    // Pindahkan semua tiket Execution ke Analysis
    db.prepare(`
      UPDATE tickets
      SET status = 'Analysis',
          updated_at = ?
      WHERE LOWER(TRIM(status)) IN ('execution', 'eksekusi')
    `).run(now());

    // Simpan penanda bahwa pemindahan sudah dilakukan
    db.prepare(`
      INSERT INTO system_migrations (migration_key, executed_at)
      VALUES (?, ?)
    `).run(migrationKey, now());

  });

  migrateExecution();

  console.log('Migrasi Execution ke Analysis berhasil dilakukan satu kali.');
} else {
  console.log('Migrasi Execution ke Analysis sudah pernah dilakukan.');
}

app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(session({ secret: process.env.SESSION_SECRET || 'please-change-this-session-secret', resave: false, saveUninitialized: false, cookie: { httpOnly: true, sameSite: 'lax', maxAge: 8*60*60*1000 } }));
app.use(express.static(path.join(__dirname, 'public')));

const MAX_TOTAL_SIZE = 5 * 1024 * 1024; // Maksimal total 5 MB

const storage = multer.diskStorage({
  destination: uploadDir,
  filename: (req, file, cb) => {
    cb(
      null,
      `${Date.now()}-${crypto.randomBytes(5).toString('hex')}${path.extname(file.originalname).slice(0, 12)}`
    );
  }
});

const upload = multer({
  storage,
  limits: {
    fileSize: 5 * 1024 * 1024,
    files: 10
  },
  fileFilter: (req, file, cb) => {
    const ok = /\.(png|jpe?g|pdf|docx?|xlsx?|txt|zip)$/i.test(file.originalname);

    if (!ok) {
      return cb(new Error('Format lampiran tidak didukung.'));
    }

    cb(null, true);
  }
});

// Middleware upload multiple file
const uploadAttachments = (req, res, next) => {
  upload.array('attachment', 10)(req, res, (err) => {
    if (err) {
      return res.status(400).json({
        error: err.code === 'LIMIT_FILE_SIZE'
          ? 'Ukuran file melebihi batas maksimal.'
          : err.code === 'LIMIT_FILE_COUNT'
            ? 'Maksimal 10 file yang dapat diupload.'
            : err.message
      });
    }

    next();
  });
};

function mailer() {
 if (!process.env.SMTP_USER || !process.env.SMTP_PASS) return null;
 return nodemailer.createTransport({ host: process.env.SMTP_HOST || 'smtp.gmail.com', port: Number(process.env.SMTP_PORT || 465), secure: String(process.env.SMTP_SECURE || 'true') === 'true', auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } });
}


async function notify(email, subject, text, attachments = [], html = null) {
  console.log('PROSES NOTIFIKASI EMAIL:', {
    penerimaAda: !!email,
    smtpUserAda: !!process.env.SMTP_USER,
    smtpPassAda: !!process.env.SMTP_PASS
  });

  const transport = mailer();

  if (!transport) {
    console.log('EMAIL TIDAK DIKIRIM: konfigurasi SMTP belum lengkap');
    return;
  }

  if (!email) {
    console.log('EMAIL TIDAK DIKIRIM: alamat penerima kosong');
    return;
  }

  try {
    await transport.sendMail({
      from: process.env.MAIL_FROM || process.env.SMTP_USER,
      to: email,
      subject,
      text,
      ...(html ? { html } : {}),
      attachments
    });

    console.log('Email berhasil dikirim ke:', email);
  } catch (e) {
    console.error('Email gagal dikirim:', e.message);
  }
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[char]);
}

function notifyInBackground(...args) {
  setImmediate(() => {
    notify(...args).catch(error => {
      console.error('Notifikasi gagal:', error);
    });
  });
}

function ticketNo() {
  for (let attempt = 0; attempt < 10; attempt++) {
    const randomCode = crypto
      .randomBytes(4)
      .toString('hex')
      .toUpperCase();

    const ticketNumber = `HD-${randomCode}`;

    const exists = db.prepare(
      'SELECT 1 FROM tickets WHERE ticket_no = ?'
    ).get(ticketNumber);

    if (!exists) {
      return ticketNumber;
    }
  }

  throw new Error('Gagal membuat nomor tiket unik.');
}
function ticketWithActivity(row) { if (!row) return null; return { ...row, activities: db.prepare('SELECT actor,message,created_at,attachment FROM activities WHERE ticket_id=? ORDER BY id ASC').all(row.id) }; }
const getTicket = db.prepare('SELECT * FROM tickets WHERE ticket_no=?');
app.get('/api/health', (req,res) => res.json({ ok: true, database: 'connected' }));

async function verifyRecaptchaToken(token) {
  if (!token || !process.env.RECAPTCHA_SECRET_KEY) {
    return false;
  }

  const postData = new URLSearchParams({
    secret: process.env.RECAPTCHA_SECRET_KEY,
    response: token
  }).toString();

  return new Promise((resolve, reject) => {
    const request = https.request(
      'https://www.google.com/recaptcha/api/siteverify',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'Content-Length': Buffer.byteLength(postData)
        },
        timeout: 15000
      },
      response => {
        let data = '';

        response.setEncoding('utf8');

        response.on('data', chunk => {
          data += chunk;
        });

        response.on('end', () => {
          try {
            const result = JSON.parse(data);
            resolve(result.success === true);
          } catch (error) {
            reject(error);
          }
        });
      }
    );

    request.on('timeout', () => {
      request.destroy(new Error('Koneksi ke Google timeout.'));
    });

    request.on('error', reject);

    request.write(postData);
    request.end();
  });
}

// ROUTE VERIFIKASI CAPTCHA
app.post('/api/verify-captcha', async (req, res) => {
  try {
    const token = req.body['g-recaptcha-response'];

    if (!token) {
      return res.status(400).json({
        error: 'Silakan centang CAPTCHA terlebih dahulu.'
      });
    }

    const valid = await verifyRecaptchaToken(token);

    if (!valid) {
      return res.status(403).json({
        error: 'Verifikasi CAPTCHA gagal. Silakan coba kembali.'
      });
    }

    req.session.captchaVerifiedAt = Date.now();

    req.session.save(err => {
      if (err) {
        console.error('Gagal menyimpan session CAPTCHA:', err);

        return res.status(500).json({
          error: 'Gagal menyimpan verifikasi CAPTCHA.'
        });
      }

      res.json({
        success: true,
        message: 'CAPTCHA berhasil diverifikasi.'
      });
    });

  } catch (error) {
    console.error('Gagal memverifikasi CAPTCHA:', error);

    res.status(500).json({
      error: 'Verifikasi keamanan gagal. Silakan coba lagi.'
    });
  }
});

// MIDDLEWARE PEMERIKSAAN SESSION CAPTCHA
function requireCaptchaSession(req, res, next) {
  const verifiedAt = req.session.captchaVerifiedAt;

  if (
    !verifiedAt ||
    Date.now() - verifiedAt > 30 * 60 * 1000
  ) {
    return res.status(403).json({
      error: 'Sesi CAPTCHA sudah berakhir. Silakan verifikasi kembali.'
    });
  }

  next();
}


app.post('/api/tickets', requireCaptchaSession, uploadAttachments, async (req,res) => {
  console.log('1. ROUTE TIKET DIMULAI');
 try {
  console.log('2. MULAI SIMPAN TIKET');
  const { customer_name, company_name, category, urgency, email, title, description, help_needed } = req.body;
  if (![customer_name,company_name,category,urgency,email,title,description].every(v => String(v || '').trim())) return res.status(400).json({ error: 'Mohon lengkapi semua kolom wajib.' });
  
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  console.log('3. TIKET SELESAI DISIMPAN, MENGIRIM RESPONS');
  return res.status(400).json({
    error: 'Format email tidak valid.'
  });
}

  const created = now(), no = ticketNo();
  const files = req.files || [];

const attachmentData = files.map(file => ({
  filename: file.filename,
  originalname: file.originalname,
  path: `/uploads/${file.filename}`,
  size: file.size
}));
  const result = db.prepare(`INSERT INTO tickets (ticket_no,customer_name,company_name,category,urgency,email,title,description,help_needed,attachment,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(no,customer_name.trim(),company_name.trim(),category,urgency,email.trim(),title.trim(),description.trim(),help_needed || '',attachmentData.length ? JSON.stringify(attachmentData) : null,'Analysis',created,created);
  db.prepare('INSERT INTO activities (ticket_id,actor,message,created_at) VALUES (?,?,?,?)').run(result.lastInsertRowid,'Sistem','Tiket berhasil dibuat. Laporan telah diterima dan menunggu Admin.',created);
  const chatResult = db.prepare(`
  INSERT INTO chats
  (chat_type, ticket_id, visitor_session_id, status, created_at, updated_at)
  VALUES ('ticket', ?, ?, 'Open', ?, ?)
`).run(result.lastInsertRowid, getVisitorId(req), created, created);

db.prepare(`
  INSERT INTO chat_messages
  (chat_id, sender_type, sender_name, message, created_at)
  VALUES (?, 'customer', ?, ?, ?)
`).run(
  chatResult.lastInsertRowid,
  customer_name.trim(),
  `Keluhan baru: ${title.trim()}\n\n${description.trim()}${help_needed ? '\n\nBantuan yang dibutuhkan:\n' + help_needed.trim() : ''}`,
  created
);

// =====================================
// EMAIL KONFIRMASI TIKET KE CUSTOMER
// =====================================

const customerHelpdeskUrl = process.env.APP_BASE_URL
  ? `${process.env.APP_BASE_URL.replace(/\/+$/, '')}/#tracking`
  : null;

const customerSafeTicketNo = escapeHtml(no);
const customerSafeName = escapeHtml(customer_name.trim());
const customerSafeCompany = escapeHtml(company_name.trim());
const customerSafeCategory = escapeHtml(category);
const customerSafeUrgency = escapeHtml(urgency);
const customerSafeTitle = escapeHtml(title.trim());

const customerEmailText = `Dear ${customer_name.trim()},

Your IT support ticket has been successfully created and received by DTS Helpdesk.

Ticket Number: ${no}
Customer Name: ${customer_name.trim()}
Company: ${company_name.trim()}
Category: ${category}
Priority: ${urgency}
Issue Title: ${title.trim()}
Status: Analysis (Waiting for Review)

You can also chat directly with the IT Support team after verifying your ticket on the Ticket Tracking page.

Track your ticket here:
${customerHelpdeskUrl || 'Please open the DTS Helpdesk portal.'}

Thank you.

Best regards,
DTS Helpdesk
IT Customer Support
PT Data Teknologi Semesta

This email was sent automatically by the DTS Helpdesk system. Please do not reply directly to this email.`;

const customerEmailHtml = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>DTS Helpdesk Ticket Confirmation</title>
</head>
<body style="margin:0;padding:0;background-color:#f4f5f7;font-family:Arial,Helvetica,sans-serif;color:#172b4d;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0"
    style="background-color:#f4f5f7;padding:35px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellspacing="0" cellpadding="0"
          style="width:100%;max-width:600px;background:#ffffff;border-radius:8px;overflow:hidden;">

          <tr>
            <td style="background:#0747a6;padding:24px 32px;color:#ffffff;">
              <div style="font-size:22px;font-weight:bold;">DTS Helpdesk</div>
              <div style="font-size:13px;margin-top:6px;color:#dfe8ff;">
                Ticket Confirmation
              </div>
            </td>
          </tr>

          <tr>
            <td style="padding:32px;">
              <div style="font-size:19px;font-weight:bold;line-height:1.5;color:#172b4d;margin-bottom:24px;">
                Ticket Successfully Created
              </div>

              <p style="font-size:14px;line-height:1.8;margin:0 0 16px;">
                Dear ${customerSafeName},
              </p>

              <p style="font-size:14px;line-height:1.8;margin:0 0 22px;">
                Your IT support report has been received and recorded in the DTS Helpdesk system.
              </p>

              <table role="presentation" width="100%" cellspacing="0" cellpadding="0"
                style="background:#f4f5f7;border-left:4px solid #0747a6;margin:0 0 24px;">
                <tr>
                  <td style="padding:18px;font-size:14px;line-height:1.9;">
                    <div style="font-size:12px;color:#6b778c;font-weight:bold;margin-bottom:5px;">
                      TICKET NUMBER
                    </div>

                    <div style="font-size:20px;font-weight:bold;color:#0747a6;margin-bottom:14px;">
                      ${customerSafeTicketNo}
                    </div>

                    <div><strong>Customer Name:</strong> ${customerSafeName}</div>
                    <div><strong>Company:</strong> ${customerSafeCompany}</div>
                    <div><strong>Category:</strong> ${customerSafeCategory}</div>
                    <div><strong>Priority:</strong> ${customerSafeUrgency}</div>
                    <div><strong>Issue Title:</strong> ${customerSafeTitle}</div>
                    <div><strong>Status:</strong> Analysis (Waiting for Review)</div>
                  </td>
                </tr>
              </table>

              <p style="font-size:14px;line-height:1.8;margin:0 0 14px;">
                Use your ticket number to track the progress of your request on the Ticket Tracking page.
              </p>

              <p style="font-size:14px;line-height:1.8;margin:0 0 22px;">
                Once your ticket is verified, you can also chat directly with the IT Support team from there.
              </p>

              ${customerHelpdeskUrl ? `
              <table role="presentation" cellspacing="0" cellpadding="0" style="margin:0 0 26px;">
                <tr>
                  <td align="center" bgcolor="#0747a6" style="border-radius:5px;">
                    <a href="${escapeHtml(customerHelpdeskUrl)}"
                      style="display:inline-block;padding:13px 24px;color:#ffffff;text-decoration:none;font-size:14px;font-weight:bold;">
                      Track Ticket &amp; Chat with IT
                    </a>
                  </td>
                </tr>
              </table>
              ` : `
              <p style="font-size:14px;color:#0747a6;font-weight:bold;margin:0 0 26px;">
                Open the Ticket Tracking page on DTS Helpdesk to track your ticket and chat with IT Support.
              </p>
              `}

              <p style="font-size:14px;line-height:1.8;margin:0 0 20px;">
                Thank you for contacting DTS Helpdesk.
              </p>

              <p style="font-size:14px;line-height:1.8;margin:0;">
                Best regards,<br><br>
                <strong>DTS Helpdesk</strong><br>
                IT Customer Support<br>
                PT Data Teknologi Semesta
              </p>
            </td>
          </tr>

          <tr>
            <td style="background:#f4f5f7;padding:18px 32px;text-align:center;color:#6b778c;font-size:11px;line-height:1.6;">
              This email was sent automatically by the DTS Helpdesk system. Please do not reply directly to this email.
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>
`;

notifyInBackground(
  email,
  `[DTS HELPDESK] TICKET CONFIRMATION - ${no}`,
  customerEmailText,
  [],
  customerEmailHtml
);

// =====================================
// NOTIFIKASI EMAIL KE TIM DTS
// =====================================

const helpdeskUrl = process.env.APP_BASE_URL
  ? `${process.env.APP_BASE_URL.replace(/\/+$/, '')}/#login`
  : null;

const safeTicketNo = escapeHtml(no);
const safeUrgency = escapeHtml(urgency);

const priorityStyles = {
  low: {
    background: '#dcfce7',
    color: '#15803d',
    border: '#86efac'
  },
  medium: {
    background: '#fef3c7',
    color: '#b45309',
    border: '#fcd34d'
  },
  high: {
    background: '#fee2e2',
    color: '#dc2626',
    border: '#fca5a5'
  },
  critical: {
    background: '#991b1b',
    color: '#ffffff',
    border: '#7f1d1d'
  }
};

const priorityStyle =
  priorityStyles[String(urgency).trim().toLowerCase()] ||
  priorityStyles.medium;

const emailText = `DTS Helpdesk

NEW TICKET NOTIFICATION

Dear IT Support Team,

A new support ticket has been submitted through DTS Helpdesk.
Ticket Number
${no}
Priority
${String(urgency).trim().toUpperCase()}

Please log in to the IT Dashboard to view the ticket.
${helpdeskUrl || 'Open IT Dashboard'}

Best regards,

DTS Helpdesk`;

const emailHtml = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>NEW TICKET NOTIFICATION</title>
</head>

<body style="margin:0;padding:0;background-color:#f4f5f7;font-family:Arial,Helvetica,sans-serif;color:#172b4d;">

  <table role="presentation" width="100%" cellspacing="0" cellpadding="0"
    style="background-color:#f4f5f7;padding:35px 12px;">
    <tr>
      <td align="center">

        <table role="presentation" width="600" cellspacing="0" cellpadding="0"
          style="width:100%;max-width:600px;background:#ffffff;border-radius:8px;overflow:hidden;">

          <tr>
            <td style="background:#0747a6;padding:24px 32px;color:#ffffff;">
              <div style="font-size:22px;font-weight:bold;">
                DTS Helpdesk
              </div>
              <div style="font-size:13px;margin-top:6px;color:#dfe8ff;">
                NEW TICKET NOTIFICATION
              </div>
            </td>
          </tr>

          <tr>
            <td style="padding:32px;">

              <p style="font-size:14px;line-height:1.8;margin:0 0 20px;">
                Dear IT Support Team,
              </p>

              <p style="font-size:14px;line-height:1.8;margin:0 0 22px;">
                A new support ticket has been submitted through DTS Helpdesk.
              </p>

              <table role="presentation" width="100%" cellspacing="0" cellpadding="0"
                style="background:#f4f5f7;border-left:4px solid #0747a6;margin:0 0 24px;">
                <tr>
                  <td style="padding:20px;font-size:14px;line-height:1.8;">

                    <div style="font-size:12px;color:#6b778c;font-weight:bold;margin-bottom:4px;">
                      Ticket Number
                    </div>
                    <div style="font-size:18px;font-weight:bold;color:#0747a6;margin-bottom:16px;">
                      ${safeTicketNo}
                    </div>

                    <div style="font-size:12px;color:#6b778c;font-weight:bold;margin-bottom:6px;">
                      Priority
                    </div>
                    <div style="
                      display:inline-block;
                      padding:6px 16px;
                      border-radius:5px;
                      background:${priorityStyle.background};
                      color:${priorityStyle.color};
                      border:1px solid ${priorityStyle.border};
                      font-size:13px;
                      font-weight:bold;
                    ">
                      ${safeUrgency.toUpperCase()}
                    </div>

                  </td>
                </tr>
              </table>

              <p style="font-size:14px;line-height:1.8;margin:0 0 18px;">
                Please log in to the IT Dashboard to view the ticket.
              </p>

              ${helpdeskUrl ? `
              <table role="presentation" cellspacing="0" cellpadding="0" style="margin:0 0 24px;">
                <tr>
                  <td align="center" bgcolor="#0747a6" style="border-radius:5px;">
                    <a href="${escapeHtml(helpdeskUrl)}"
                      style="display:inline-block;padding:12px 22px;color:#ffffff;text-decoration:none;font-size:14px;font-weight:bold;">
                      Open IT Dashboard
                    </a>
                  </td>
                </tr>
              </table>
              ` : `
              <p style="font-size:14px;font-weight:bold;color:#0747a6;margin:0 0 24px;">
                Open IT Dashboard
              </p>
              `}

              <p style="font-size:14px;line-height:1.8;margin:0;">
                Best regards,<br><br>
                <strong>DTS Helpdesk</strong>
              </p>

            </td>
          </tr>

        </table>

      </td>
    </tr>
  </table>

</body>
</html>
`;

notifyInBackground(
  process.env.IT_NOTIFICATION_EMAIL,
  `[DTS HELPDESK] NEW TICKET NOTIFICATION - ${no}`,
  emailText,
  [],
  emailHtml
);


req.session.captchaVerifiedAt = null;
  res.status(201).json({
  ticket_no: no,
  message: 'Keluhan berhasil dikirim.',

  attachment: attachmentData.length
    ? attachmentData[0].path
    : null,

  attachment_name: attachmentData.length
    ? attachmentData[0].originalname
    : null,

  attachments: attachmentData
});
 } catch(e) { console.error(e); res.status(500).json({ error: 'Keluhan belum berhasil disimpan. Silakan coba lagi.' }); }
});
// =====================================
// VERIFIKASI TRACKING TIKET CUSTOMER
// NOMOR TIKET + EMAIL
// =====================================

app.post('/api/tickets/verify', (req, res) => {
  try {
    const ticketNo = String(req.body.ticket_no || '')
      .trim()
      .toUpperCase();

    const email = String(req.body.email || '')
      .trim()
      .toLowerCase();

    if (!ticketNo || !email) {
      return res.status(400).json({
        error: 'Nomor tiket dan email wajib diisi.'
      });
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({
        error: 'Format email tidak valid.'
      });
    }

    const ticket = db.prepare(`
      SELECT *
      FROM tickets
      WHERE UPPER(TRIM(ticket_no)) = ?
        AND LOWER(TRIM(email)) = ?
    `).get(ticketNo, email);

    if (!ticket) {
      return res.status(403).json({
        error: 'Nomor tiket atau email tidak sesuai.'
      });
    }

    // Kirim detail tiket hanya jika nomor tiket dan email cocok
    return res.json(ticketWithActivity(ticket));

  } catch (error) {
    console.error('Verifikasi tracking tiket gagal:', error);

    return res.status(500).json({
      error: 'Terjadi kesalahan saat memverifikasi tiket.'
    });
  }
});

// =====================================
// LUPA NOMOR TIKET (CARI BERDASARKAN EMAIL)
// =====================================

app.post('/api/tickets/lookup', (req, res) => {
  try {
    const email = String(req.body.email || '')
      .trim()
      .toLowerCase();

    if (!email) {
      return res.status(400).json({
        error: 'Registered email is required.'
      });
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({
        error: 'Invalid email format.'
      });
    }

    const tickets = db.prepare(`
      SELECT ticket_no, title, status, created_at
      FROM tickets
      WHERE LOWER(TRIM(email)) = ?
      ORDER BY id DESC
    `).all(email);

    if (!tickets.length) {
      return res.status(404).json({
        error: 'No ticket found for this email address.'
      });
    }

    return res.status(200).json({
      ok: true,
      tickets
    });
  } catch (error) {
    console.error('Lookup nomor tiket gagal:', error);

    return res.status(500).json({
      error: 'Failed to look up ticket number.'
    });
  }
});
app.post('/api/login', async (req, res) => {
  const { email, password } = req.body;
  
  const adminEmail = process.env.ADMIN_EMAIL; 
  const adminPassword = process.env.ADMIN_PASSWORD;

  if (!adminEmail || !adminPassword) {
    return res.status(500).json({ error: 'Konfigurasi admin di server (.env) belum diatur.' });
  }

  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanAdminEmail = adminEmail.trim().toLowerCase();

  if (cleanEmail !== cleanAdminEmail || String(password || '') !== adminPassword) {
    return res.status(401).json({ error: 'Invalid email or password.' });
  }

  req.session.isIT = true; 
  req.session.email = cleanEmail; 
  return res.json({ ok: true, email: cleanEmail });
});

// =====================================
// CUSTOMER AUTHENTICATION
// =====================================

function requireCustomer(req, res, next) {
  if (!req.session.customerUserId) {
    return res.status(401).json({
      error: 'Silakan login sebagai Customer.'
    });
  }

  next();
}
// =====================================
// IT AUTHENTICATION
// =====================================

function requireIT(req, res, next) {
  if (!req.session || req.session.isIT !== true) {
    return res.status(401).json({
      error: 'Silakan login sebagai IT Support terlebih dahulu.'
    });
  }

  next();
}

// HASH PASSWORD MENGGUNAKAN SCRYPT
function hashCustomerPassword(password) {
  return new Promise((resolve, reject) => {
    const salt = crypto.randomBytes(16).toString('hex');

    crypto.scrypt(password, salt, 64, (err, key) => {
      if (err) return reject(err);

      resolve(salt + ':' + key.toString('hex'));
    });
  });
}

// VERIFIKASI PASSWORD
function verifyCustomerPassword(password, storedHash) {
  return new Promise(resolve => {
    try {
      const [salt, hash] = storedHash.split(':');
      const expected = Buffer.from(hash, 'hex');

      crypto.scrypt(password, salt, 64, (err, key) => {
        if (err) return resolve(false);

        resolve(
          expected.length === key.length &&
          crypto.timingSafeEqual(expected, key)
        );
      });
    } catch {
      resolve(false);
    }
  });
}

// REGISTER
app.post('/api/customer/register', async (req, res) => {
  try {
    const name = String(req.body.name || '').trim();
    const company = String(req.body.company || '').trim();
    const email = String(req.body.email || '').trim().toLowerCase();
    const phone = String(req.body.phone || '').trim();
    const password = String(req.body.password || '');

    if (!name || !company ||
        !/^\S+@\S+\.\S+$/.test(email) ||
        password.length < 8) {
      return res.status(400).json({
        error: 'Data tidak lengkap atau password kurang dari 8 karakter.'
      });
    }

    const passwordHash = await hashCustomerPassword(password);

    db.prepare(`
      INSERT INTO customer_users
      (name, company, email, phone, password_hash, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(name, company, email, phone, passwordHash, now(), now());

    res.json({ ok: true });

  } catch (err) {
    if (String(err.code).includes('CONSTRAINT')) {
      return res.status(409).json({
        error: 'Email sudah terdaftar.'
      });
    }

    console.error(err);
    res.status(500).json({
      error: 'Gagal membuat akun Customer.'
    });
  }
});

// LOGIN
app.post('/api/customer/login', async (req, res) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');

    const user = db.prepare(`
      SELECT * FROM customer_users
      WHERE email = ? COLLATE NOCASE
    `).get(email);

    if (!user || !(await verifyCustomerPassword(
      password,
      user.password_hash
    ))) {
      return res.status(401).json({
        error: 'Email atau password salah.'
      });
    }

    req.session.customerUserId = user.id;
    req.session.customerEmail = user.email;

    res.json({ ok: true });

  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Login gagal.' });
  }
});

// CEK SESSION CUSTOMER
app.get('/api/customer/me', (req, res) => {
  res.json({
    authenticated: !!req.session.customerUserId
  });
});

// AMBIL PROFIL
app.get('/api/customer/profile', requireCustomer, (req, res) => {
  const user = db.prepare(`
    SELECT name, company, email, phone, avatar
    FROM customer_users
    WHERE id = ?
  `).get(req.session.customerUserId);

  if (!user) {
    return res.status(404).json({
      error: 'Akun tidak ditemukan.'
    });
  }

  res.json(user);
});

// EDIT PROFIL
app.patch('/api/customer/profile', requireCustomer, (req, res) => {
  const name = String(req.body.name || '').trim();
  const company = String(req.body.company || '').trim();
  const phone = String(req.body.phone || '').trim();

  if (!name || !company) {
    return res.status(400).json({
      error: 'Nama dan perusahaan wajib diisi.'
    });
  }

  let avatar = null;

  if (req.body.avatar !== undefined) {
    avatar = String(req.body.avatar);

    if (
      !/^data:image\/(png|jpeg|webp);base64,/.test(avatar) ||
      avatar.length > 1400000
    ) {
      return res.status(400).json({
        error: 'Foto tidak valid atau terlalu besar.'
      });
    }
  }

  if (avatar !== null) {
    db.prepare(`
      UPDATE customer_users
      SET name = ?, company = ?, phone = ?, avatar = ?, updated_at = ?
      WHERE id = ?
    `).run(name, company, phone, avatar, now(), req.session.customerUserId);
  } else {
    db.prepare(`
      UPDATE customer_users
      SET name = ?, company = ?, phone = ?, updated_at = ?
      WHERE id = ?
    `).run(name, company, phone, now(), req.session.customerUserId);
  }

  res.json({ ok: true });
});

// RIWAYAT TIKET
app.get('/api/customer/tickets', requireCustomer, (req, res) => {
  const user = db.prepare(`
    SELECT email FROM customer_users WHERE id = ?
  `).get(req.session.customerUserId);

  if (!user) {
    return res.status(404).json({ error: 'Akun tidak ditemukan.' });
  }

  const tickets = db.prepare(`
    SELECT ticket_no, title, category, urgency,
           status, created_at, description
    FROM tickets
    WHERE LOWER(TRIM(email)) = LOWER(TRIM(?))
    ORDER BY id DESC
  `).all(user.email);

  res.json({ tickets });
});

// UBAH PASSWORD
app.post('/api/customer/password', requireCustomer, async (req, res) => {
  try {
    const currentPassword = String(req.body.currentPassword || '');
    const newPassword = String(req.body.newPassword || '');

    if (newPassword.length < 8) {
      return res.status(400).json({
        error: 'Password baru minimal 8 karakter.'
      });
    }

    const user = db.prepare(`
      SELECT password_hash
      FROM customer_users
      WHERE id = ?
    `).get(req.session.customerUserId);

    if (!user || !(await verifyCustomerPassword(
      currentPassword,
      user.password_hash
    ))) {
      return res.status(401).json({
        error: 'Password lama salah.'
      });
    }

    const passwordHash = await hashCustomerPassword(newPassword);

    db.prepare(`
      UPDATE customer_users
      SET password_hash = ?, updated_at = ?
      WHERE id = ?
    `).run(passwordHash, now(), req.session.customerUserId);

    res.json({ ok: true });

  } catch (err) {
    console.error(err);
    res.status(500).json({
      error: 'Gagal mengubah password.'
    });
  }
});

// LOGOUT CUSTOMER
app.post('/api/customer/logout', (req, res) => {
  delete req.session.customerUserId;
  delete req.session.customerEmail;

  req.session.save(err => {
    if (err) {
      return res.status(500).json({
        error: 'Gagal logout.'
      });
    }

    res.json({ ok: true });
  });
});

// =====================================
// PENGAMAN CHAT TIKET PADA ENDPOINT LAMA
// =====================================

app.use('/api/chat/messages', (req, res, next) => {
  const ticketNo = String(
    req.query.ticket_no || req.body.ticket_no || ''
  ).trim();

  if (ticketNo) {
    return res.status(403).json({
      error: 'Chat tiket harus menggunakan verifikasi kepemilikan tiket.'
    });
  }

  next();
});

// =====================================
// API CHAT CUSTOMER DTS HELPDESK
// =====================================
// =====================================
// CHATBOT OTOMATIS DTS HELPDESK
// =====================================

function getGeneralChatBotReply(message) {
  const text = String(message || '').toLowerCase().trim();
  console.log('PESAN CHAT MASUK:', JSON.stringify(text));

  // SAPAAN
  if (/\b(halo|hai|hi|hello|selamat pagi|selamat siang|selamat sore|selamat malam)\b/i.test(text)) {
    return 'Halo! 👋 Selamat datang di DTS Helpdesk. Ada yang bisa kami bantu hari ini? Silakan ceritakan kendala atau pertanyaan Anda.';
  }
// PERTANYAAN SPESIFIK TENTANG PEMBUATAN KELUHAN
if (
  /(captcha|verifikasi gagal|gagal mengirim|keluhan tidak terkirim|upload gagal|lampiran gagal|file tidak bisa diupload|formulir error|tombol kirim tidak berfungsi|keluhan tidak tersimpan)/i.test(text)
) {
  return 'Terima kasih telah menghubungi DTS Helpdesk. 😊 Silakan coba kembali membuat keluhan melalui menu "Buat Keluhan". Jika masih mengalami kendala, sampaikan detailnya melalui formulir keluhan agar dapat ditindaklanjuti oleh Tim IT Support.';
}
  // CARA MEMBUAT KELUHAN
  if (/\b(buat keluhan|lapor keluhan|buat laporan|lapor masalah|cara melapor|cara membuat keluhan|pengaduan)\b/i.test(text)) {
    return 'Untuk membuat keluhan IT, silakan pilih menu "Buat Keluhan" pada website DTS Helpdesk. Lakukan verifikasi CAPTCHA terlebih dahulu, kemudian isi informasi customer dan detail masalah Anda. Setelah laporan dikirim, sistem akan memberikan nomor tiket.';
  }

  // CEK STATUS TIKET
  if (/\b(cek tiket|cek status|tracking|lacak tiket|status tiket|nomor tiket|progres tiket|progress tiket)\b/i.test(text)) {
    return 'Untuk memeriksa perkembangan laporan, silakan buka menu "Tracking Keluhan" dan masukkan nomor tiket Anda. Sistem akan menampilkan status serta riwayat penanganan oleh Tim IT.';
  }

  // MASALAH JARINGAN
  if (/\b(wifi|wi-fi|internet|jaringan|network|koneksi|lan|tidak bisa konek|tidak terhubung)\b/i.test(text)) {
    return 'Untuk kendala jaringan, silakan periksa apakah kabel LAN atau Wi-Fi sudah terhubung, lalu coba sambungkan kembali. Jika masih bermasalah, silakan buat laporan melalui menu "Buat Keluhan" dengan kategori Network agar Tim IT dapat melakukan pemeriksaan lebih lanjut.';
  }

  // HARDWARE
  if (/\b(laptop|komputer|pc|monitor|keyboard|mouse|printer|hardware|perangkat|scanner)\b/i.test(text)) {
    return 'Untuk kendala perangkat seperti laptop, komputer, monitor, keyboard, atau printer, silakan jelaskan gejala masalahnya. Anda juga dapat membuat laporan melalui menu "Buat Keluhan" dengan kategori Hardware agar Tim IT dapat membantu.';
  }

  // SOFTWARE DAN AKSES AKUN
  if (/\b(software|aplikasi|install|instal|program|password|akun|account|login|akses|permission|izin akses)\b/i.test(text)) {
    return 'Untuk kendala aplikasi, instalasi software, akun, atau hak akses, silakan sampaikan nama aplikasi atau sistem yang bermasalah. Jika membutuhkan bantuan lebih lanjut, buat laporan melalui menu "Buat Keluhan" dengan kategori Software atau Account & Access.';
  }
  

  // CARA CHAT TIM IT YANG SUDAH MEMPUNYAI TIKET
  if (
    text.includes('cara chat dengan tim it yang sudah mempunyai tiket') ||
    text.includes('cara chat dengan tim it yang sudah memiliki tiket')
  ) {
    return 'Jika Anda sudah mempunyai tiket keluhan, silakan buka menu Tracking Keluhan, masukkan nomor tiket dan email yang terdaftar, kemudian lakukan verifikasi. Setelah berhasil, Anda dapat menggunakan fitur Chat dengan Tim IT untuk berkomunikasi langsung mengenai tiket tersebut.';
  }

  // KONSULTASI SEBELUM MEMBUAT TIKET
  if (
    text.includes('konsultasi sebelum membuat tiket') ||
    text.includes('consultasi sebelum membuat tiket') ||
    text.includes('consultasi sebelum buat tiket')
  ) {
    return 'Tentu, Anda dapat berkonsultasi terlebih dahulu sebelum membuat tiket. Silakan ceritakan kendala IT yang sedang dialami, seperti masalah jaringan, perangkat komputer, aplikasi, atau akses akun. Kami akan memberikan arahan awal dan membantu menentukan apakah kendala tersebut perlu dibuatkan tiket keluhan.';
  }
    // CHAT TIM IT UNTUK CUSTOMER YANG SUDAH MEMILIKI TIKET
  if (
    text.includes('tim it') &&
    text.includes('tiket') &&
    text.includes('chat')
  ) {
    return 'Jika Anda sudah mempunyai tiket keluhan, silakan buka menu Tracking Keluhan, masukkan nomor tiket dan email yang terdaftar, kemudian lakukan verifikasi. Setelah berhasil, pilih fitur Chat dengan Tim IT untuk berkomunikasi langsung mengenai tiket Anda.';
  }

  // CHAT UMUM DENGAN TIM IT
  if (
    text.includes('chat') &&
    text.includes('tim it')
  ) {
    return 'Untuk menghubungi Tim IT Support, silakan sampaikan kendala atau pertanyaan Anda melalui fitur Chat Umum ini. Tim IT akan membantu menindaklanjuti pertanyaan Anda apabila diperlukan.';
  }

  // KONSULTASI SEBELUM MEMBUAT TIKET
  if (
    text.includes('konsultasi sebelum') ||
    text.includes('consultasi sebelum')
  ) {
    return 'Tentu, Anda dapat berkonsultasi terlebih dahulu sebelum membuat tiket. Silakan ceritakan kendala IT yang sedang dialami. Kami akan memberikan arahan awal sebelum Anda membuat tiket keluhan.';
  }
  // TERIMA KASIH
  if (/\b(terima kasih|makasih|thanks|thank you)\b/i.test(text)) {
    return 'Sama-sama! 😊 Terima kasih telah menghubungi DTS Helpdesk. Jika ada kendala IT lainnya, kami siap membantu.';
  }

  // BANTUAN IT
  if (/\b(bantuan it|bantuan|help|support|butuh bantuan|hubungi it|hubungi admin|teknisi)\b/i.test(text)) {
    return 'Tentu, kami siap membantu. Silakan ceritakan kendala IT yang sedang Anda alami, misalnya masalah jaringan, komputer, aplikasi, atau akses akun. Jika membutuhkan penanganan langsung, Anda dapat membuat laporan melalui menu "Buat Keluhan".';
  }
  // CARA CHAT TIM IT UNTUK CUSTOMER YANG SUDAH MEMILIKI TIKET
  if (
    text.includes('cara chat tim it yang sudah membuat tiket') ||
    text.includes('cara chat tim it yang sudah mempunyai tiket') ||
    text.includes('chat tim it yang sudah membuat tiket')
  ) {
    return 'Jika Anda sudah memiliki tiket keluhan, silakan buka menu Tracking Keluhan dan masukkan nomor tiket serta email yang terdaftar. Setelah verifikasi berhasil, Anda dapat membuka fitur Chat dengan Tim IT untuk menyampaikan pertanyaan atau informasi tambahan terkait tiket Anda. Tim IT akan membalas melalui ruang chat tersebut.';
  }
    // CHAT TIM IT UNTUK CUSTOMER YANG SUDAH PUNYA TIKET
  if (
    text.includes('tim it') &&
    text.includes('tiket') &&
    (text.includes('chat') || text.includes('mempunyai') || text.includes('memiliki'))
  ) {
    return 'Jika Anda sudah mempunyai tiket keluhan, silakan buka menu Tracking Keluhan, masukkan nomor tiket dan email yang terdaftar, kemudian lakukan verifikasi. Setelah berhasil, pilih fitur Chat dengan Tim IT untuk berkomunikasi langsung mengenai tiket Anda.';
  }
  // PERTANYAAN IT YANG BELUM DIKENALI BOT
if (/\b(error|bug|sistem|server|database|database|website|email|outlook|sap|erp|aplikasi|jaringan|internet|komputer|laptop|printer|software|hardware|akses|akun|login|data|file|instalasi|integrasi|gangguan|kendala|crash|hang|down|lemot|lambat|gagal|tidak bisa|tidak dapat|bermasalah)\b/i.test(text)) {
  return 'Terima kasih telah menghubungi DTS Helpdesk. 😊 Untuk kendala tersebut, silakan buat laporan melalui menu "Buat Keluhan" agar dapat dicatat dan ditangani oleh Tim IT Support.';
}

// PESAN TIDAK JELAS ATAU SPAM
return 'Mohon jelaskan kembali kendala atau pertanyaan Anda dengan lebih rinci agar kami dapat memberikan arahan yang sesuai.';
}

function getVisitorId(req) {
  if (!req.session.chatVisitorId) {
    req.session.chatVisitorId = crypto.randomBytes(24).toString('hex');
  }
  return req.session.chatVisitorId;
}

function getChatContext(req) {
  const ticketNo = String(req.query.ticket_no || req.body.ticket_no || '').trim();

  if (ticketNo) {
    const ticket = getTicket.get(ticketNo.toUpperCase());
    if (!ticket) return { error: 'Nomor tiket tidak ditemukan.' };

    return {
      chatType: 'ticket',
      ticketId: ticket.id
    };
  }

  return {
    chatType: 'general',
    ticketId: null
  };
}
// Mengambil riwayat chat milik customer yang sedang membuka website
app.get('/api/chat/messages', (req, res) => {
  const context = getChatContext(req);
  if (context.error) {
    return res.status(404).json({ error: context.error });
  }

  const visitorId = getVisitorId(req);

  const chat = db.prepare(`
    SELECT * FROM chats
    WHERE visitor_session_id = ?
      AND chat_type = ?
      AND ticket_id IS ?
    ORDER BY id DESC
    LIMIT 1
  `).get(visitorId, context.chatType, context.ticketId);

  if (!chat) {
    return res.json({ chat_id: null, messages: [] });
  }

  // Tandai pesan IT sebagai sudah dibaca Customer
db.prepare(`
  UPDATE chat_messages
  SET is_read = 1
  WHERE chat_id = ?
    AND sender_type = 'it'
    AND is_read = 0
`).run(chat.id);

// Ambil riwayat chat beserta status baca
const messages = db.prepare(`
  SELECT
    id,
    sender_type,
    sender_name,
    message,
    attachment,
    created_at,
    is_read
  FROM chat_messages
  WHERE chat_id = ?
  ORDER BY id ASC
`).all(chat.id);

  res.json({ chat_id: chat.id, messages });
});

// Customer mengirim pesan
app.post('/api/chat/messages', uploadAttachments, async (req, res) => {
  const message = String(req.body.message || '').trim();
  const files = req.files || [];

const attachmentData = files.map(file => ({
  filename: file.filename,
  name: file.originalname,
  path: `/uploads/${file.filename}`,
  size: file.size
}));

  if (!message) {
    return res.status(400).json({ error: 'Pesan tidak boleh kosong.' });
  }

  if (message.length > 2000) {
    return res.status(400).json({ error: 'Pesan maksimal 2.000 karakter.' });
  }

  const context = getChatContext(req);
  if (context.error) {
    return res.status(404).json({ error: context.error });
  }

  const visitorId = getVisitorId(req);
  const created = now();

  let chat = db.prepare(`
  SELECT * FROM chats
  WHERE visitor_session_id = ?
    AND chat_type = ?
    AND ticket_id IS ?
  ORDER BY id DESC
  LIMIT 1
`).get(visitorId, context.chatType, context.ticketId);

if (!chat) {
  const result = db.prepare(`
    INSERT INTO chats (
      chat_type,
      ticket_id,
      visitor_session_id,
      status,
      created_at,
      updated_at
    )
    VALUES (?, ?, ?, 'Open', ?, ?)
  `).run(
    context.chatType,
    context.ticketId,
    visitorId,
    created,
    created
  );

  chat = db.prepare(
    'SELECT * FROM chats WHERE id = ?'
  ).get(result.lastInsertRowid);
}

  const attachmentJson = attachmentData.length
    ? JSON.stringify(attachmentData)
    : null;

  const result = db.prepare(`
    INSERT INTO chat_messages
    (chat_id, sender_type, sender_name, message, attachment, created_at)
    VALUES (?, 'customer', 'Customer', ?, ?, ?)
  `).run(chat.id, message, attachmentJson, created);
  // =====================================
// BALASAN OTOMATIS DTS HELPDESK BOT
// Hanya untuk Chat Umum
// =====================================

let botMessage = null;
let needsITSupport = false;

if (context.chatType === 'general') {
  const botReply = getGeneralChatBotReply(message);

  needsITSupport =
    botReply.includes('diteruskan kepada Tim IT Support') ||
    botReply.includes('akan ditindaklanjuti oleh Tim IT Support') ||
    botReply.includes('Tim IT akan segera membalas');
  const botCreated = now();

  const botResult = db.prepare(`
    INSERT INTO chat_messages
    (chat_id, sender_type, sender_name, message, created_at)
    VALUES (?, 'it', 'DTS Helpdesk Bot', ?, ?)
  `).run(chat.id, botReply, botCreated);

  db.prepare('UPDATE chats SET updated_at = ? WHERE id = ?')
    .run(botCreated, chat.id);

  botMessage = {
    id: botResult.lastInsertRowid,
    sender_type: 'it',
    sender_name: 'DTS Helpdesk Bot',
    message: botReply,
    created_at: botCreated
  };
  // =====================================
// NOTIFIKASI EMAIL CHAT UMUM KE TIM IT
// =====================================

if (needsITSupport) {
  await notify(
    process.env.IT_NOTIFICATION_EMAIL,
    'Notifikasi Chat Umum - Membutuhkan Bantuan Tim IT',
    `Yth. Tim IT DTS,

Terdapat percakapan Chat Umum dari customer yang membutuhkan tindak lanjut langsung oleh Tim IT.

INFORMASI CHAT

ID Percakapan : ${chat.id}
Waktu         : ${stamp()}
Pesan Customer:
${message}

Balasan Bot:
${botReply}

TINDAKAN SELANJUTNYA

Mohon Tim IT membuka Dashboard DTS Helpdesk, kemudian masuk ke menu Chat Umum untuk membaca dan membalas percakapan customer.

Hormat kami,

DTS Helpdesk
IT Customer Support & Ticket Management`
  );
}
}


res.status(201).json({
  ok: true,
  chat_id: chat.id,
  message: {
    id: result.lastInsertRowid,
    sender_type: 'customer',
    sender_name: 'Customer',
    message,
    attachment: attachmentData.length
      ? JSON.stringify(attachmentData)
      : null,
    created_at: created
  }
});
});


// =====================================
// API CHAT UNTUK IT SUPPORT
// =====================================

// Daftar semua percakapan customer

app.get('/api/it/chats', requireIT, (req, res) => {
  const chats = db.prepare(`
    SELECT
      c.id,
      c.chat_type,
      c.ticket_id,
      c.status,
      c.created_at,
      c.updated_at,
      t.ticket_no,
      t.title AS ticket_title,
      t.customer_name,
      t.company_name,
      t.email,
(
  SELECT COUNT(*)
  FROM chat_messages
  WHERE chat_id = c.id
    AND sender_type = 'customer'
    AND is_read = 0
) AS unread_count,
      (
        SELECT message
        FROM chat_messages
        WHERE chat_id = c.id
        ORDER BY id DESC
        LIMIT 1
      ) AS last_message,

      (
        SELECT sender_type
        FROM chat_messages
        WHERE chat_id = c.id
        ORDER BY id DESC
        LIMIT 1
      ) AS last_sender

    FROM chats c
    LEFT JOIN tickets t ON t.id = c.ticket_id

    ORDER BY c.updated_at DESC
  `).all();

  res.json(chats);
});


// IT mengambil isi percakapan
app.get('/api/it/chats/:chatId/messages', requireIT, (req, res) => {
  const chatId = Number(req.params.chatId);

  if (!Number.isInteger(chatId) || chatId < 1) {
    return res.status(400).json({ error: 'ID chat tidak valid.' });
  }

  const chat = db.prepare(`
  SELECT
    c.*,
    t.ticket_no,
    t.title AS ticket_title,
    t.customer_name,
    t.company_name,
    t.email,
    t.status AS ticket_status
  FROM chats c
  LEFT JOIN tickets t ON t.id = c.ticket_id
  WHERE c.id = ?
`).get(chatId);
console.log('=== CEK PROFIL CHAT IT ===');
console.log({
  chat_id: chat?.id,
  chat_type: chat?.chat_type,
  ticket_id: chat?.ticket_id,
  ticket_no: chat?.ticket_no,
  customer_name: chat?.customer_name,
  company_name: chat?.company_name,
  email: chat?.email
});
console.log('==========================');

  if (!chat) {
    return res.status(404).json({ error: 'Percakapan tidak ditemukan.' });
  }
    // Tandai pesan customer sebagai sudah dibaca IT
db.prepare(`
  UPDATE chat_messages
  SET is_read = 1
  WHERE chat_id = ?
    AND sender_type = 'customer'
    AND is_read = 0
`).run(chatId);


// Ambil riwayat pesan termasuk status penghapusan
const messages = db.prepare(`
  SELECT
    id,
    sender_type,
    sender_name,
    message,
    attachment,
    created_at,
    is_read,
    is_deleted,
    deleted_at
  FROM chat_messages
  WHERE chat_id = ?
  ORDER BY id ASC
`).all(chatId);


  res.json({ chat, messages });
});
// IT MENANDAI CHAT SUDAH DIBACA
app.post('/api/it/chats/:chatId/read', requireIT, (req, res) => {
  try {
    const chatId = Number(req.params.chatId);

    if (!Number.isInteger(chatId) || chatId < 1) {
      return res.status(400).json({
        error: 'ID chat tidak valid.'
      });
    }

    db.prepare(`
      UPDATE chat_messages
      SET is_read = 1
      WHERE chat_id = ?
        AND sender_type = 'customer'
        AND is_read = 0
    `).run(chatId);

    res.json({ success: true });

  } catch (error) {
    console.error('Gagal menandai chat sudah dibaca:', error);

    res.status(500).json({
      error: 'Gagal memperbarui status pesan.'
    });
  }
});

// IT membalas pesan customer
app.post(
  '/api/it/chats/:chatId/messages',
  requireIT,
  uploadAttachments,
  (req, res) => {
  const chatId = Number(req.params.chatId);
  const message = String(req.body.message || '').trim();
  const files = req.files || [];

const attachmentData = files.map(file => ({
  filename: file.filename,
  name: file.originalname,
  path: `/uploads/${file.filename}`,
  size: file.size
}));

  if (!Number.isInteger(chatId) || chatId < 1) {
    return res.status(400).json({ error: 'ID chat tidak valid.' });
  }

  if (!message) {
    return res.status(400).json({ error: 'Pesan tidak boleh kosong.' });
  }

  if (message.length > 2000) {
    return res.status(400).json({ error: 'Pesan maksimal 2.000 karakter.' });
  }

  const chat = db.prepare('SELECT * FROM chats WHERE id = ?').get(chatId);

  if (!chat) {
    return res.status(404).json({ error: 'Percakapan tidak ditemukan.' });
  }

  const created = now();

  const result = db.prepare(`
    INSERT INTO chat_messages
    (chat_id, sender_type, sender_name, message, created_at)
    VALUES (?, 'it', ?, ?, ?)
  `).run(
    chatId,
    req.session.email || 'IT Support',
    message,
    created
  );

  db.prepare('UPDATE chats SET updated_at = ? WHERE id = ?')
    .run(created, chatId);

  res.status(201).json({
    ok: true,
    message: {
      attachment: attachmentData.length
  ? JSON.stringify(attachmentData)
  : null,
      id: result.lastInsertRowid,
      sender_type: 'it',
      sender_name: req.session.email || 'IT Support',
      message,
      created_at: created
    }
  });
});
// =====================================
// API STATISTIK TIKET DASHBOARD IT
// =====================================
// =====================================
// API STATISTIK CHAT BELUM DIBACA IT
// =====================================

app.get('/api/it/chats/unread-stats', requireIT, (req, res) => {
  
  try {
    const stats = db.prepare(`
      SELECT
        c.chat_type,
        COUNT(DISTINCT c.id) AS total
      FROM chats c
      WHERE EXISTS (
        SELECT 1
        FROM chat_messages m
        WHERE m.chat_id = c.id
          AND m.sender_type = 'customer'
          AND m.is_read = 0
      )
      GROUP BY c.chat_type
    `).all();

    const result = {
      general: 0,
      ticket: 0
    };

    stats.forEach(row => {
      if (row.chat_type === 'general') {
        result.general = row.total;
      }

      if (row.chat_type === 'ticket') {
        result.ticket = row.total;
      }
    });
const unreadDetails = db.prepare(`
  SELECT
    c.id AS chat_id,
    c.ticket_id,
    t.ticket_no,
    t.status AS ticket_status,
    m.id AS message_id,
    m.message,
    m.is_read
  FROM chats c
  JOIN chat_messages m ON m.chat_id = c.id
  LEFT JOIN tickets t ON t.id = c.ticket_id
  WHERE m.sender_type = 'customer'
    AND m.is_read = 0
`).all();

console.log('DETAIL PESAN BELUM DIBACA:', unreadDetails);
    res.json(result);

  } catch (error) {
    console.error('Gagal mengambil statistik chat belum dibaca:', error);

    res.status(500).json({
      error: 'Gagal mengambil statistik chat belum dibaca.'
    });
  }
});

app.get('/api/it/tickets/stats', requireIT, (req, res) => {
  try {
    const rows = db.prepare(`
      SELECT
        TRIM(status) AS status,
        COUNT(*) AS total
      FROM tickets
      GROUP BY TRIM(status)
    `).all();

    const stats = {
  Analysis: 0,
  Execution: 0,
  Closed: 0
};

    rows.forEach(row => {
      const status = String(row.status || '').trim().toLowerCase();

      if (status === 'analysis' || status === 'analisis') {
        stats.Analysis += row.total;
      } else if (status === 'execution' || status === 'eksekusi') {
        stats.Execution += row.total;
      } else if (status === 'closed' || status === 'selesai') {
        stats.Closed += row.total;
      }
    });

    console.log('DATA STATUS TIKET:', rows);
    console.log('HASIL STATISTIK:', stats);
const analysisDetails = db.prepare(`
  SELECT id, ticket_no, status, title
  FROM tickets
  WHERE LOWER(TRIM(status)) IN ('analysis', 'analisis')
  ORDER BY id
`).all();

console.log('DAFTAR SEMUA TIKET ANALYSIS:', analysisDetails);
console.log('JUMLAH TIKET ANALYSIS:', analysisDetails.length);
    res.json(stats);

  } catch (error) {
    console.error('Gagal mengambil statistik tiket:', error);

    res.status(500).json({
      error: 'Gagal mengambil statistik tiket.'
    });
  }
});

app.get('/api/it/tickets', requireIT, (req,res) => {
 const { status, q } = req.query; let sql = 'SELECT * FROM tickets WHERE 1=1', params=[];
 if (status && ['Analysis','Execution','Closed'].includes(status)) { sql += ' AND status=?'; params.push(status); }
 if (q) { sql += ' AND (ticket_no LIKE ? OR title LIKE ? OR customer_name LIKE ?)'; params.push(`%${q}%`,`%${q}%`,`%${q}%`); }
 sql += " ORDER BY CASE status WHEN 'Analysis' THEN 1 WHEN 'Execution' THEN 2 WHEN 'Closed' THEN 3 ELSE 4 END, updated_at DESC";
 const tickets = db.prepare(sql).all(...params);
res.json(tickets);
});

// =====================================
// JUMLAH PESAN CUSTOMER BELUM DIBACA
// BERDASARKAN TIKET
// =====================================

app.get('/api/it/tickets/unread-counts', requireIT, (req, res) => {
  try {
    const counts = db.prepare(`
      SELECT
        c.ticket_id,
        COUNT(m.id) AS unread_count
      FROM chats c
      INNER JOIN chat_messages m
        ON m.chat_id = c.id
      WHERE c.chat_type = 'ticket'
        AND m.sender_type = 'customer'
        AND m.is_read = 0
      GROUP BY c.ticket_id
    `).all();

    res.json(counts);

  } catch (error) {
    console.error('Gagal mengambil jumlah pesan belum dibaca:', error);

    res.status(500).json({
      error: 'Gagal mengambil jumlah pesan belum dibaca.'
    });
  }
});
app.get('/api/it/tickets/:ticketNo', requireIT, (req,res) => { const row = getTicket.get(req.params.ticketNo); if (!row) return res.status(404).json({error:'Tiket tidak ditemukan.'}); res.json(ticketWithActivity(row)); });

app.post('/api/it/tickets/:ticketNo/reply', requireIT, uploadAttachments, async (req, res) => {
  try {
    const message = String(req.body.message || '').trim();
    const row = getTicket.get(req.params.ticketNo);
    const files = req.files || [];

    if (!row) {
  return res.status(404).json({ error: 'Tiket tidak ditemukan.' });
}

if (String(row.status || '').toLowerCase() === 'closed') {
  return res.status(400).json({
    error: 'Tiket sudah Closed. Balasan tidak dapat dikirim.'
  });
}

    // Pesan kosong diperbolehkan jika ada lampiran
    if (!message && files.length === 0) {
      return res.status(400).json({
        error: 'Tulis pesan atau pilih lampiran terlebih dahulu.'
      });
    }

    const created = now();

    // Cari percakapan customer berdasarkan tiket
    let chat = db.prepare(`
      SELECT *
      FROM chats
      WHERE chat_type = 'ticket'
        AND ticket_id = ?
      ORDER BY id DESC
      LIMIT 1
    `).get(row.id);

    let existingItBytes = 0;
    if (chat) {
      const prevItRows = db.prepare(`
        SELECT attachment
        FROM chat_messages
        WHERE chat_id = ?
          AND sender_type = 'it'
          AND attachment IS NOT NULL
      `).all(chat.id);

      for (const prevRow of prevItRows) {
        try {
          const parsed = JSON.parse(prevRow.attachment);
          if (Array.isArray(parsed)) {
            for (const item of parsed) {
              existingItBytes += Number(item.size) || 0;
            }
          }
        } catch (_) {}
      }
    }

    const incomingItBytes = files.reduce((sum, f) => sum + (Number(f.size) || 0), 0);
    if (existingItBytes + incomingItBytes > MAX_TOTAL_SIZE) {
      files.forEach(f => fs.unlink(f.path, () => {}));
      return res.status(400).json({
        error: 'Total size of all IT attachments on this ticket is up to 5 MB.'
      });
    }

    // Buat percakapan jika belum tersedia
    if (!chat) {
      const result = db.prepare(`
        INSERT INTO chats (
          chat_type,
          ticket_id,
          visitor_session_id,
          status,
          created_at,
          updated_at
        )
        VALUES ('ticket', ?, ?, 'Open', ?, ?)
      `).run(
        row.id,
        `ticket-${row.id}`,
        created,
        created
      );

      chat = db.prepare(
        'SELECT * FROM chats WHERE id = ?'
      ).get(result.lastInsertRowid);
    }

    // Data lampiran untuk pesan chat tiket
const attachmentData = files.map(file => ({
  filename: file.filename,
  name: file.originalname,
  path: `/uploads/${file.filename}`,
  size: file.size
}));

// Simpan balasan IT beserta lampiran ke percakapan customer
db.prepare(`
  INSERT INTO chat_messages (
    chat_id,
    sender_type,
    sender_name,
    message,
    attachment,
    created_at
  )
  VALUES (?, 'it', ?, ?, ?, ?)
`).run(
  chat.id,
  req.session.email || 'IT Support',
  message,
  attachmentData.length ? JSON.stringify(attachmentData) : null,
  created
);
    // Perbarui waktu percakapan
    db.prepare(`
      UPDATE chats
      SET updated_at = ?
      WHERE id = ?
    `).run(created, chat.id);
    



    // Jika ada lampiran, tetap simpan sebagai aktivitas tiket
    if (files.length) {
      const attachment = JSON.stringify(
        files.map(file => ({
          name: file.originalname,
          path: `/uploads/${file.filename}`
        }))
      );

      db.prepare(`
        INSERT INTO activities (
          ticket_id, actor, message, created_at, attachment
        )
        VALUES (?, ?, ?, ?, ?)
      `).run(
        row.id,
        req.session.email || 'IT Support',
        message,
        created,
        attachment
      );
    }

    


// =====================================
// SIMPLE EMAIL NOTIFICATION TO CUSTOMER
// =====================================

const ticketHelpdeskUrl = process.env.APP_BASE_URL
  ? `${process.env.APP_BASE_URL.replace(/\/+$/, '')}/#tracking`
  : null;

const safeTicketNo = escapeHtml(row.ticket_no);
const safeCustomerName = escapeHtml(row.customer_name);

const emailText = `Dear ${row.customer_name},

There is a new reply to your support ticket.

Ticket Number: ${row.ticket_no}

Please log in to DTS Helpdesk to view the update.

${ticketHelpdeskUrl || 'Please visit DTS Helpdesk and open Ticket Tracking.'}

Best regards,
DTS Helpdesk Team`;

const emailHtml = `
<!DOCTYPE html>
<html lang="en">
<body style="margin:0;padding:30px 12px;background:#f4f5f7;font-family:Arial,sans-serif;color:#172b4d;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0">
<tr><td align="center">
<table role="presentation" width="600" cellspacing="0" cellpadding="0"
style="max-width:600px;width:100%;background:#ffffff;border-radius:8px;overflow:hidden;">

<tr>
<td style="background:#0747a6;padding:24px 30px;color:#ffffff;">
<div style="font-size:22px;font-weight:bold;">DTS Helpdesk</div>
<div style="font-size:13px;margin-top:5px;color:#dfe8ff;">New Reply Notification</div>
</td>
</tr>

<tr>
<td style="padding:30px;">
<p>Dear ${safeCustomerName},</p>

<p style="font-size:14px;line-height:1.8;">
There is a new reply to your support ticket.
</p>

<p style="font-size:14px;">
<strong>Ticket Number:</strong> ${safeTicketNo}
</p>

<p style="font-size:14px;line-height:1.8;">
Please log in to DTS Helpdesk to view the update.
</p>

${ticketHelpdeskUrl ? `
<a href="${escapeHtml(ticketHelpdeskUrl)}"
style="display:inline-block;background:#0747a6;padding:13px 24px;border-radius:5px;color:#ffffff;text-decoration:none;font-size:14px;font-weight:bold;">
Track Your Ticket
</a>
` : ''}

<p style="font-size:14px;line-height:1.8;margin-top:25px;">
Best regards,<br>
<strong>DTS Helpdesk Team</strong>
</p>
</td>
</tr>

<tr>
<td style="background:#f4f5f7;padding:16px;text-align:center;color:#6b778c;font-size:11px;">
This is an automated notification. Please do not reply directly to this email.
</td>
</tr>

</table>
</td></tr>
</table>
</body>
</html>
`;

if (String(row.status || '').toLowerCase() !== 'closed') {
  notifyInBackground(
    row.email,
    `[DTS HELPDESK] NEW REPLY - ${row.ticket_no}`,
    emailText,
    [],
    emailHtml
  );
}
// KIRIM RESPONS SUKSES KE BROWSER
return res.status(201).json({
  ok: true,
  sender_name: req.session.email || 'IT Support',
  message: message,
  attachment: attachmentData.length
    ? JSON.stringify(attachmentData)
    : null,
  created_at: created
});
  } catch (error) {
    console.error('Gagal mengirim balasan IT:', error);

    res.status(500).json({
      error: 'Balasan gagal dikirim.'
    });
  }
});

app.patch('/api/it/tickets/:ticketNo/status', requireIT, async (req, res) => {
  try {
    const row = getTicket.get(req.params.ticketNo);

    if (!row) {
      return res.status(404).json({
        error: 'Tiket tidak ditemukan.'
      });
    }

    const status = req.body.status;

    const allowedStatus = [
  'Analysis',
  'Closed'
];

    if (!allowedStatus.includes(status)) {
      return res.status(400).json({
        error: 'Status tidak valid.'
      });
    }

    // Cegah email dikirim jika status tidak berubah
    if (row.status === status) {
      return res.json(ticketWithActivity(row));
    }

    const created = now();
    const oldStatus = row.status;
    // Update status tiket
    db.prepare(
      'UPDATE tickets SET status=?, updated_at=? WHERE id=?'
    ).run(status, created, row.id);

    // Pesan berdasarkan status baru
    const statusMessages = {
      Analysis: {
        title: 'Keluhan Anda Sedang Dianalisis',
        description: `Laporan keluhan Anda dengan nomor tiket ${row.ticket_no} saat ini sedang dalam tahap analisis oleh Tim IT.

Tim IT sedang melakukan pemeriksaan untuk mengidentifikasi penyebab permasalahan dan menentukan langkah penanganan yang tepat.

Kami akan memberikan informasi lebih lanjut apabila terdapat perkembangan pada proses penanganan laporan Anda.`
      },

      Closed: {
        title: 'Penanganan Keluhan Telah Selesai',
        description: `Kami informasikan bahwa proses penanganan keluhan Anda dengan nomor tiket ${row.ticket_no} telah selesai dilakukan oleh Tim IT.

Terima kasih atas kerja sama dan kesabaran Anda selama proses penanganan berlangsung.

Apabila Anda masih mengalami kendala atau terdapat permasalahan lain, silakan menyampaikan laporan kembali melalui DTS Helpdesk.`
      },

      Open: {
        title: 'Status Tiket Diperbarui',
        description: `Status laporan Anda dengan nomor tiket ${row.ticket_no} telah dikembalikan menjadi Open.

Tim IT akan melakukan tindak lanjut terhadap laporan tersebut.`
      }
    };

    const info = statusMessages[status];

    // Catat aktivitas pada riwayat tiket
    const activityMessage =
      `Status tiket berubah dari ${oldStatus} menjadi ${status}.`;

    db.prepare(
      'INSERT INTO activities (ticket_id, actor, message, created_at) VALUES (?, ?, ?, ?)'
    ).run(
      row.id,
      req.session.email || 'IT Support',
      activityMessage,
      created
    );

    // Kirim email otomatis kepada customer
const trackingUrl = process.env.APP_BASE_URL
  ? `${process.env.APP_BASE_URL.replace(/\/+$/, '')}/#tracking`
  : null;

const emailSubject = status === 'Closed'
  ? `[DTS HELPDESK] TICKET CLOSED - ${row.ticket_no}`
  : `DTS Helpdesk - ${info.title} (${row.ticket_no})`;

const emailText = status === 'Closed'
  ? `Hello ${row.customer_name},

Your ticket has been successfully closed.

TICKET INFORMATION
Ticket Number : ${row.ticket_no}
Ticket Title  : ${row.title}
Status        : CLOSED

You can view your closed ticket details by clicking the Track Your Ticket button in this email.

If your ticket information is not updated, please refresh the page and try again.

Thank you.

DTS IT Support Team

This is an automated email. Please do not reply.`
  : `Yth. Bapak/Ibu ${row.customer_name},

Kami informasikan bahwa terdapat pembaruan status pada laporan keluhan IT Anda.

Nomor Tiket: ${row.ticket_no}
Judul Keluhan: ${row.title}
Status Sebelumnya: ${oldStatus}
Status Saat Ini: ${status}

${info.description}

Terima kasih.

DTS IT Support Team`;

const emailHtml = status === 'Closed'
  ? `
    <div style="background:#eaf3ff;padding:30px;font-family:Arial,sans-serif;">
      <div style="max-width:600px;margin:auto;background:#ffffff;border-radius:10px;overflow:hidden;">
        <div style="background:#0d6efd;color:#ffffff;padding:25px;text-align:center;">
          <h2 style="margin:0;">DTS HELPDESK</h2>
          <p style="margin:8px 0 0;">Ticket Status Notification</p>
        </div>

        <div style="padding:30px;color:#333333;">
          <h2>Hello ${escapeHtml(row.customer_name)},</h2>

          <p>Your ticket has been successfully closed.</p>

          <div style="background:#f4f7fb;padding:18px;border-radius:8px;">
            <p><strong>Ticket Number:</strong> ${escapeHtml(row.ticket_no)}</p>
            <p><strong>Ticket Title:</strong> ${escapeHtml(row.title)}</p>
            <p><strong>Status:</strong>
              <span style="color:#198754;font-weight:bold;">CLOSED</span>
            </p>
          </div>

          <p>You can view your closed ticket details by clicking the button below.</p>

          ${
            trackingUrl
              ? `<div style="text-align:center;margin:30px 0;">
                  <a href="${escapeHtml(trackingUrl)}"
                    style="background:#0d6efd;color:#ffffff;padding:14px 25px;
                    text-decoration:none;border-radius:6px;font-weight:bold;
                    display:inline-block;">
                    Track Your Ticket
                  </a>
                </div>`
              : `<p>Please open the DTS Helpdesk portal and go to Ticket Tracking.</p>`
          }

          <p>If your ticket information is not updated, please refresh the page and try again.</p>

          <p>Thank you.<br><strong>DTS IT Support Team</strong></p>
        </div>

        <div style="background:#0d6efd;color:#ffffff;text-align:center;padding:15px;font-size:12px;">
          DTS Helpdesk | Automated Email Notification
        </div>
      </div>
    </div>
  `
  : undefined;

notifyInBackground(
  row.email,
  emailSubject,
  emailText,
  [],
  emailHtml
);

    res.json(ticketWithActivity(getTicket.get(row.ticket_no)));

  } catch (e) {
    console.error('Gagal memperbarui status:', e);

    res.status(500).json({
      error: 'Gagal memperbarui status tiket.'
    });
  }
});

// =============================================
// FITUR BARU: CHAT CUSTOMER BERDASARKAN TIKET
// =============================================

// Memeriksa akses customer terhadap tiket
function requireVerifiedTicketChat(req, res, next) {
  const access = req.session.verifiedTicketChat;

  if (!access || !access.ticketId || !access.verifiedAt) {
    return res.status(403).json({
      error: 'Silakan verifikasi nomor tiket dan email terlebih dahulu.'
    });
  }

  // Masa berlaku verifikasi 30 menit
  if (Date.now() - access.verifiedAt > 30 * 60 * 1000) {
    delete req.session.verifiedTicketChat;

    return res.status(403).json({
      error: 'Verifikasi telah berakhir. Silakan verifikasi kembali.'
    });
  }

  next();
}


// 1. VERIFIKASI NOMOR TIKET DAN EMAIL CUSTOMER
console.log('ROUTE CUSTOMER TICKET CHAT VERIFY DIMUAT');
app.post('/api/customer-ticket-chat/verify', (req, res) => {
  try {
    const ticketNo = String(req.body.ticket_no || '')
      .trim()
      .toUpperCase();

    const email = String(req.body.email || '')
      .trim()
      .toLowerCase();

    if (!ticketNo || !email) {
      return res.status(400).json({
        error: 'Nomor tiket dan email wajib diisi.'
      });
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({
        error: 'Format email tidak valid.'
      });
    }

    const ticket = getTicket.get(ticketNo);

    // Pesan dibuat sama agar tidak membocorkan keberadaan tiket
    if (
      !ticket ||
      String(ticket.email).trim().toLowerCase() !== email
    ) {
      return res.status(403).json({
        error: 'Nomor tiket atau email tidak sesuai.'
      });
    }

    // Simpan hak akses tiket ke session customer
    req.session.verifiedTicketChat = {
      ticketId: ticket.id,
      ticketNo: ticket.ticket_no,
      verifiedAt: Date.now()
    };

    req.session.save(err => {
      if (err) {
        console.error('Gagal menyimpan verifikasi chat:', err);

        return res.status(500).json({
          error: 'Gagal menyimpan verifikasi. Silakan coba lagi.'
        });
      }

      res.json({
  success: true,
  message: 'Verifikasi berhasil.',
  ticket: {
    ticket_no: ticket.ticket_no,
    customer_name: ticket.customer_name,
    title: ticket.title,
    status: ticket.status,
    chat_closed: String(ticket.status || '').trim().toLowerCase() === 'closed'
  }
});
    });

  } catch (error) {
    console.error('Verifikasi Chat Customer:', error);

    res.status(500).json({
      error: 'Terjadi kesalahan saat verifikasi.'
    });
  }
});



// 2. CUSTOMER MEMBACA RIWAYAT CHAT TIKET
app.get(
  '/api/customer-ticket-chat/messages',
  requireVerifiedTicketChat,
  (req, res) => {
    try {
      const access = req.session.verifiedTicketChat;

      // Cari chat berdasarkan tiket, bukan session browser
      const chat = db.prepare(`
        SELECT *
        FROM chats
        WHERE chat_type = 'ticket'
          AND ticket_id = ?
        ORDER BY id DESC
        LIMIT 1
      `).get(access.ticketId);

            if (!chat) {
        return res.json({
          chat_id: null,
          messages: []
        });
      }

      // Tandai pesan IT sebagai sudah dibaca Customer
      db.prepare(`
        UPDATE chat_messages
        SET is_read = 1
        WHERE chat_id = ?
          AND sender_type = 'it'
          AND is_read = 0
      `).run(chat.id);

      // Ambil riwayat chat beserta status baca & status hapus
      const messages = db.prepare(`
        SELECT
  id,
  sender_type,
  sender_name,
  message,
  attachment,
  created_at,
  is_read,
  is_deleted,
  deleted_at,
  deleted_by
FROM chat_messages
        WHERE chat_id = ?
        ORDER BY id ASC
      `).all(chat.id);

      res.json({
        chat_id: chat.id,
        messages
      });

    } catch (error) {
      console.error('Membaca Chat Customer:', error);

      res.status(500).json({
        error: 'Gagal mengambil riwayat chat.'
      });
    }
  }
);

// 3. CUSTOMER MENGIRIM PESAN KE IT SUPPORT
app.post(
  '/api/customer-ticket-chat/messages',
  requireVerifiedTicketChat,
  uploadAttachments,
  async (req, res) => {
    try {
      const access = req.session.verifiedTicketChat;
      const message = String(req.body.message || '').trim();
      const files = req.files || [];
      const totalSize = files.reduce((sum, f) => sum + f.size, 0);

      if (totalSize > MAX_TOTAL_SIZE) {
        files.forEach(f => fs.unlink(f.path, () => {}));
        return res.status(400).json({
          error: 'Total ukuran lampiran maksimal 5 MB.'
        });
      }

      console.log('=== DEBUG ANALYSIS CHAT ===');
console.log('Ticket:', access.ticketNo);
console.log('Message:', JSON.stringify(message));
console.log('Jumlah file:', files.length);
console.log('File diterima:', files.map(file => ({
  name: file.originalname,
  filename: file.filename,
  size: file.size
})));
console.log('===========================');

      // Cari percakapan berdasarkan tiket terlebih dahulu untuk cek total kuota 5 MB
      let chat = db.prepare(`
        SELECT *
        FROM chats
        WHERE chat_type = 'ticket'
          AND ticket_id = ?
        ORDER BY id DESC
        LIMIT 1
      `).get(access.ticketId);

      let existingBytes = 0;
      if (chat) {
        const prevRows = db.prepare(`
        SELECT attachment
        FROM chat_messages
        WHERE chat_id = ?
          AND sender_type = 'customer'
          AND COALESCE(is_deleted, 0) = 0
          AND attachment IS NOT NULL
      `).all(chat.id);

        for (const row of prevRows) {
          try {
            const parsed = JSON.parse(row.attachment);
            if (Array.isArray(parsed)) {
              for (const item of parsed) {
                existingBytes += Number(item.size) || 0;
              }
            }
          } catch (_) {}
        }
      }

      const incomingBytes = files.reduce((sum, f) => sum + (Number(f.size) || 0), 0);

      if (files.length > 0 && existingBytes + incomingBytes > MAX_TOTAL_SIZE) {
        files.forEach(f => fs.unlink(f.path, () => {}));
        return res.status(400).json({
          error: 'Total size of all attachments on this ticket is up to 5 MB.'
        });
      }
      // Data lampiran yang akan disimpan ke database
      const attachmentData = files.map(file => ({
        filename: file.filename,
        name: file.originalname,
        path: `/uploads/${file.filename}`,
        size: file.size
      }));

      
    // Pesan boleh kosong jika ada lampiran
    if (!message && files.length === 0) {
      return res.status(400).json({
        error: 'Tulis pesan atau pilih lampiran terlebih dahulu.'
      });
    }

    if (message.length > 2000) {
      return res.status(400).json({
        error: 'Pesan maksimal 2.000 karakter.'
      });
    }


      // Memastikan tiket masih tersedia
const ticket = db.prepare(
  'SELECT * FROM tickets WHERE id = ?'
).get(access.ticketId);

if (!ticket) {
  return res.status(404).json({
    error: 'Tiket tidak ditemukan.'
  });
}

// BLOKIR CHAT JIKA TIKET SUDAH CLOSED
if (String(ticket.status || '').trim().toLowerCase() === 'closed') {
  files.forEach(file => fs.unlink(file.path, () => {}));

  return res.status(403).json({
    error: 'This ticket is already Closed. If you need further assistance, please create a new ticket through the Create Complaint menu.',
    code: 'TICKET_CLOSED'
  });
}
      const visitorId = getVisitorId(req);
      const created = now();

      // Cari percakapan berdasarkan tiket (jika belum ditemukan pada pengecekan kuota sebelumnya)
      if (!chat) {
        chat = db.prepare(`
          SELECT *
          FROM chats
          WHERE chat_type = 'ticket'
            AND ticket_id = ?
          ORDER BY id DESC
          LIMIT 1
        `).get(access.ticketId);
      }

      // Buat percakapan jika belum tersedia
      if (!chat) {
        const chatResult = db.prepare(`
          INSERT INTO chats (
            chat_type,
            ticket_id,
            visitor_session_id,
            status,
            created_at,
            updated_at
          )
          VALUES ('ticket', ?, ?, 'Open', ?, ?)
        `).run(
          access.ticketId,
          visitorId,
          created,
          created
        );

        chat = db.prepare(
          'SELECT * FROM chats WHERE id = ?'
        ).get(chatResult.lastInsertRowid);
      }

      // Simpan pesan Customer dan lampirannya
      const result = db.prepare(`
        INSERT INTO chat_messages (
          chat_id,
          sender_type,
          sender_name,
          message,
          attachment,
          created_at
        )
        VALUES (?, 'customer', ?, ?, ?, ?)
      `).run(
        chat.id,
        ticket.customer_name,
        message,
        attachmentData.length
          ? JSON.stringify(attachmentData)
          : null,
        created
      );

      // Perbarui waktu percakapan
      db.prepare(`
        UPDATE chats
        SET updated_at = ?
        WHERE id = ?
      `).run(created, chat.id);


// =====================================
// CUSTOMER CHAT MESSAGE EMAIL NOTIFICATION TO IT
// =====================================

const helpdeskUrl = process.env.APP_BASE_URL
  ? process.env.APP_BASE_URL.replace(/\/+$/, '')
  : null;

const safeChatTicketNo = escapeHtml(ticket.ticket_no);

const emailText = `Dear IT Support Team,

A new customer message has been received through DTS Helpdesk.

Ticket Number: ${ticket.ticket_no}

Please open the IT Dashboard and sign in to read and reply to the customer's message.

${helpdeskUrl || 'Please open the DTS Helpdesk website and sign in to the IT Dashboard.'}

Best regards,
DTS Helpdesk
IT Customer Support
PT Data Teknologi Semesta

This is an automated notification from DTS Helpdesk.`;

const emailHtml = `
<!DOCTYPE html>
<html lang="en">
<body style="margin:0;padding:30px 12px;background:#f4f5f7;font-family:Arial,sans-serif;color:#172b4d;">

<table role="presentation" width="100%" cellspacing="0" cellpadding="0">
<tr>
<td align="center">

<table role="presentation" width="600" cellspacing="0" cellpadding="0"
style="max-width:600px;width:100%;background:#ffffff;border-radius:8px;overflow:hidden;">

<tr>
<td style="background:#0747a6;padding:24px 30px;color:#ffffff;">
<div style="font-size:22px;font-weight:bold;">DTS Helpdesk</div>
<div style="font-size:13px;margin-top:5px;color:#dfe8ff;">
New Customer Message Notification
</div>
</td>
</tr>

<tr>
<td style="padding:30px;">

<p style="font-size:14px;line-height:1.7;">
Dear IT Support Team,
</p>

<p style="font-size:14px;line-height:1.7;">
A <strong>new customer message</strong> has been received through DTS Helpdesk.
</p>

<div style="background:#f4f5f7;border-left:4px solid #0747a6;padding:15px;margin:20px 0;">
<div style="font-size:13px;color:#6b778c;">Ticket Number</div>
<div style="font-size:17px;color:#0747a6;font-weight:bold;">
${safeChatTicketNo}
</div>
</div>

<p style="font-size:14px;line-height:1.7;">
Please open the IT Dashboard and sign in to read and reply to the customer's message.
</p>

${helpdeskUrl ? `
<table role="presentation" cellspacing="0" cellpadding="0" style="margin:24px 0;">
<tr>
<td bgcolor="#0747a6" style="border-radius:5px;">
<a href="${escapeHtml(helpdeskUrl)}"
style="display:inline-block;padding:13px 24px;color:#ffffff;text-decoration:none;font-size:14px;font-weight:bold;">
Open IT Dashboard
</a>
</td>
</tr>
</table>
` : `
<p style="font-size:14px;line-height:1.7;">
Please open the DTS Helpdesk website and sign in to the IT Dashboard.
</p>
`}

<p style="font-size:14px;line-height:1.7;">
Thank you for your attention and prompt action.
</p>

<p style="font-size:14px;line-height:1.7;">
Best regards,<br>
<strong>DTS Helpdesk</strong><br>
IT Customer Support<br>
PT Data Teknologi Semesta
</p>

</td>
</tr>

<tr>
<td style="background:#f4f5f7;padding:16px;text-align:center;color:#6b778c;font-size:11px;">
This is an automated notification from DTS Helpdesk.
</td>
</tr>

</table>
</td>
</tr>
</table>

</body>
</html>
`;

notifyInBackground(
  process.env.IT_NOTIFICATION_EMAIL,
  `[DTS HELPDESK] PESAN BARU - ${ticket.ticket_no}`,
  emailText,
  [],
  emailHtml
);

      // Kirim respons berhasil ke browser
      res.status(201).json({
        ok: true,
        chat_id: chat.id,
        message: {
          id: result.lastInsertRowid,
          sender_type: 'customer',
          sender_name: ticket.customer_name,
          message,
          attachment: attachmentData.length
            ? JSON.stringify(attachmentData)
            : null,
          created_at: created
        }
      });

    } catch (error) {
      console.error('Mengirim Chat Customer:', error);

      res.status(500).json({
        error: 'Pesan gagal dikirim.'
      });
    }
  }
);

// Soft delete pesan chat tiket oleh customer
app.delete(
  '/api/customer-ticket-chat/messages/:messageId',
  requireVerifiedTicketChat,
  (req, res) => {
    try {
      const access = req.session.verifiedTicketChat;
      const messageId = Number(req.params.messageId);

      if (!Number.isInteger(messageId) || messageId < 1) {
        return res.status(400).json({
          error: 'ID pesan tidak valid.'
        });
      }

      // Pastikan pesan milik customer dan tiket yang sudah diverifikasi
      const msg = db.prepare(`
        SELECT m.id
        FROM chat_messages m
        INNER JOIN chats c ON c.id = m.chat_id
        WHERE m.id = ?
          AND m.sender_type = 'customer'
          AND c.chat_type = 'ticket'
          AND c.ticket_id = ?
          AND COALESCE(m.is_deleted, 0) = 0
      `).get(messageId, access.ticketId);

      if (!msg) {
        return res.status(404).json({
          error: 'Pesan tidak ditemukan.'
        });
      }

      // Catat waktu penghapusan
      const deletedAt = now();

      // Tandai pesan sebagai terhapus tanpa menghilangkan data
      db.prepare(`
  UPDATE chat_messages
  SET is_deleted = 1,
      deleted_at = ?,
      deleted_by = 'customer'
  WHERE id = ?
`).run(deletedAt, messageId);

      return res.json({
  ok: true,
  id: messageId,
  is_deleted: 1,
  deleted_at: deletedAt,
  deleted_by: 'customer'
});

    } catch (error) {
      console.error('Gagal menghapus pesan chat customer:', error);

      return res.status(500).json({
        error: 'Gagal menghapus pesan.'
      });
    }
  }
);


// Soft delete pesan chat tiket oleh IT Support (data tetap di database)
app.delete(
  '/api/it/chats/messages/:messageId',
  requireIT,
  (req, res) => {
    try {
      const messageId = Number(req.params.messageId);

      if (!Number.isInteger(messageId) || messageId < 1) {
        return res.status(400).json({
          error: 'ID pesan tidak valid.'
        });
      }

      // Pastikan pesan berasal dari chat tiket dan belum dihapus
      const msg = db.prepare(`
        SELECT m.id
        FROM chat_messages m
        INNER JOIN chats c ON c.id = m.chat_id
        WHERE m.id = ?
          AND m.sender_type = 'it'
          AND c.chat_type = 'ticket'
          AND COALESCE(m.is_deleted, 0) = 0
      `).get(messageId);

      if (!msg) {
        return res.status(404).json({
          error: 'Pesan tidak ditemukan.'
        });
      }

      const deletedAt = now();

      db.prepare(`
        UPDATE chat_messages
        SET is_deleted = 1,
            deleted_at = ?,
            deleted_by = 'it'
        WHERE id = ?
      `).run(deletedAt, messageId);

      return res.json({
        ok: true,
        id: messageId,
        is_deleted: 1,
        deleted_at: deletedAt,
        deleted_by: 'it'
      });

    } catch (error) {
      console.error('Gagal menghapus pesan chat IT:', error);

      return res.status(500).json({
        error: 'Gagal menghapus pesan.'
      });
    }
  }
);


app.listen(PORT, () => {
  console.log(`DTS Helpdesk berjalan di http://localhost:${PORT}`);
});

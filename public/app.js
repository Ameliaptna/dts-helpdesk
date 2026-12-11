console.log("APP JS BERHASIL DIJALANKAN");

// VARIABEL CHAT CUSTOMER
let customerTicketChatId = null;
let customerTicketChatRefresh = null;
let customerTicketChatLoading = false;
let customerChatAttachments = [];
let customerSentAttachmentBytes = 0;
let customerTicketChatClosed = false;
function resetCustomerTicketChatState() {
  customerTicketChatId = null;
  customerSentAttachmentBytes = 0;
  customerChatAttachments = [];
  updateCustomerChatAttachments();
  renderCustomerChatAttachments();
}

// FUNGSI SELECTOR
const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];

// ELEMENT LAMPIRAN CHAT CUSTOMER
const customerChatAttachmentInput = $('#ticket-chat-attachment');
const customerChatAttachmentList = $('#ticket-chat-attachment-list');
// =====================================
// MULTIPLE FILE UPLOAD
// =====================================

const attachmentInput = $('#attachment-input');
const attachmentList = $('#attachment-list');

const MAX_FILES = 10;
const MAX_TOTAL_SIZE = 5 * 1024 * 1024;

let selectedAttachments = [];

function updateAttachmentInput() {
  const dataTransfer = new DataTransfer();

  selectedAttachments.forEach(file => {
    dataTransfer.items.add(file);
  });

  attachmentInput.files = dataTransfer.files;
}

function renderAttachments() {
  attachmentList.innerHTML = '';

  selectedAttachments.forEach((file, index) => {
    const item = document.createElement('div');
    const name = document.createElement('a');
    const removeButton = document.createElement('button');

    // Buat link untuk melihat file
    const fileURL = URL.createObjectURL(file);

    name.textContent = file.name;
    name.href = fileURL;
    name.target = '_blank';
    name.rel = 'noopener noreferrer';
    name.title = 'Klik untuk melihat file';

    removeButton.type = 'button';
    removeButton.textContent = 'Hapus';

    removeButton.addEventListener('click', () => {
      URL.revokeObjectURL(fileURL);
      selectedAttachments.splice(index, 1);
      updateAttachmentInput();
      renderAttachments();
    });

    item.append(name, removeButton);
    attachmentList.appendChild(item);
  });

  const total = selectedAttachments.reduce(
    (sum, file) => sum + file.size, 0
  );

  const info = document.createElement('p');
  info.textContent =
  `Total: ${(total / 1024 / 1024).toFixed(2)} MB / 5 MB`;
  attachmentList.appendChild(info);
}

attachmentInput.addEventListener('change', () => {
  const newFiles = Array.from(attachmentInput.files);

  newFiles.forEach(file => {
    const alreadyAdded = selectedAttachments.some(existing =>
      existing.name === file.name &&
      existing.size === file.size &&
      existing.lastModified === file.lastModified
    );

    if (alreadyAdded) return;

    if (selectedAttachments.length >= MAX_FILES) {
      toast('Maksimal 10 file.');
      return;
    }

    const total = selectedAttachments.reduce(
      (sum, existing) => sum + existing.size, 0
    );

    if (total + file.size > MAX_TOTAL_SIZE) {
      toast('Total ukuran seluruh lampiran maksimal 5 MB.');
      return;
    }

    selectedAttachments.push(file);
  });

  updateAttachmentInput();
  renderAttachments();
});


let currentStatus = 'Analysis';
let currentPage = 1;
const TICKETS_PER_PAGE = 10;
let selectedTicket = null;
let searchTimer;
let ticketChatRefreshInterval = null;

function stopTicketChatRefresh() {
  if (ticketChatRefreshInterval) {
    clearInterval(ticketChatRefreshInterval);
    ticketChatRefreshInterval = null;
  }
}
// =====================================
// REFRESH CHAT TIKET IT
// =====================================
function startTicketChatRefresh() {
  stopTicketChatRefresh();

  ticketChatRefreshInterval = setInterval(() => {
    const historyEl = $('#ticket-chat-history');

    if (
      isAnalysis &&
      historyEl &&
      document.querySelector('#page-dashboard')?.classList.contains('active') &&
      !document.hidden
    ) {
      refreshTicketChatOnly();
    }
  }, 3000);
}
// =====================================
// MEMUAT STATISTIK CHAT CUSTOMER BELUM DIBACA
// =====================================

async function loadChatUnreadStats() {
  try {
    const res = await fetch('/api/it/chats/unread-stats');

    if (res.status === 401) return;

    if (!res.ok) {
      throw new Error('Gagal mengambil statistik chat');
    }

    const stats = await res.json();

    const customerElement = $('#stat-chat-customer');

    if (customerElement) {
      customerElement.textContent = stats.ticket ?? 0;
    }

  } catch (error) {
    console.error('Gagal memuat statistik chat:', error);
  }
}

// =====================================
// MEMUAT STATISTIK TIKET DASHBOARD
// =====================================

async function loadTicketStats() {
  try {
    const res = await fetch('/api/it/tickets/stats');

    if (res.status === 401) {
      location.hash = '#login';
      return;
    }

    if (!res.ok) {
      throw new Error('Gagal mengambil statistik tiket');
    }

    const stats = await res.json();

    $('#stat-analysis').textContent = stats.Analysis ?? 0;
    $('#stat-closed').textContent = stats.Closed ?? 0;

  } catch (error) {
    console.error('Gagal memuat statistik tiket:', error);
  }
}


let captchaVerified = false;

// =====================================
// VERIFIKASI CAPTCHA
// =====================================

const verifyButton = $('#verify-captcha-btn');
verifyButton.hidden = true;

// CAPTCHA berhasil dicentang
window.onCaptchaChecked = function (response) {
  verifyButton.hidden = !response;
  showMessage($('#captcha-message'), '');
};

// CAPTCHA kedaluwarsa
window.onCaptchaExpired = function () {
  verifyButton.hidden = true;
  captchaVerified = false;
};

// Tombol Lanjutkan diklik
verifyButton.addEventListener('click', async () => {
  const response = grecaptcha.getResponse();
  const msg = $('#captcha-message');

  if (!response) {
    verifyButton.hidden = true;
    showMessage(
      msg,
      'Silakan centang CAPTCHA terlebih dahulu.',
      true
    );
    return;
  }

  verifyButton.disabled = true;
  verifyButton.textContent = 'Verifying...';

  try {
    const res = await fetch('/api/verify-captcha', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        'g-recaptcha-response': response
      })
    });

    const data = await res.json();

    if (!res.ok) {
      throw new Error(
        data.error || 'Verifikasi CAPTCHA gagal.'
      );
    }

    captchaVerified = true;

    showMessage(msg, 'Verifikasi berhasil!');

    location.hash = '#keluhan';

  } catch (error) {
    captchaVerified = false;

    showMessage(msg, error.message, true);

    grecaptcha.reset();
    verifyButton.hidden = true;

  } finally {
    verifyButton.disabled = false;
    verifyButton.textContent = 'Lanjutkan';
  }
});
const fmt = value => {
  if (!value) return '—';
  const d = new Date(value);
  return isNaN(d)
    ? value
    : d.toLocaleString('id-ID', {
        timeZone: 'Asia/Jakarta',
        dateStyle: 'medium',
        timeStyle: 'short'
      }) + ' WIB';
};
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// =====================================
// PRIORITY BADGE
// =====================================

function renderPriority(priority) {
  const value = String(priority || '').trim();
  const normalized = value.toLowerCase();

  const allowed = ['low', 'medium', 'high', 'critical'];

  if (!allowed.includes(normalized)) {
    return `<span class="priority-badge">${esc(value || '—')}</span>`;
  }

  return `
    <span class="priority-badge priority-${normalized}">
      ${esc(value)}
    </span>
  `;
}

function toast(msg) { const el = $('#toast'); el.textContent = msg; el.style.display = 'block'; setTimeout(() => el.style.display = 'none', 3200) }
function showMessage(el, msg, error = false) { el.textContent = msg; el.className = 'message' + (error ? ' error' : '') }

function navigate() {
  let page = (location.hash || '#beranda').slice(1);

  if (![
  'beranda',
  'keluhan',
  'verifikasi',
  'tracking',
  'customer',
  'login',
  'dashboard',
  'success'
].includes(page)) {
  page = 'beranda';
}

  // Keluhan hanya boleh dibuka setelah CAPTCHA berhasil
  if (page === 'keluhan' && !captchaVerified) {
    page = 'verifikasi';
    location.hash = '#verifikasi';
  }

  // Nonaktifkan semua halaman terlebih dahulu
  $$('.page').forEach(p => p.classList.remove('active'));

  const target = $(`#page-${page}`);
  if (target) target.classList.add('active');

  // CHAT UMUM HANYA BOLEH MUNCUL DI BERANDA
  const chatWidget = $('#chat-widget');
  const chatWindow = $('#chat-window');

  if (chatWidget) {
    chatWidget.style.display = page === 'beranda' ? '' : 'none';
  }

  if (chatWindow && page !== 'beranda') {
    chatWindow.hidden = true;

    if (window.chatRefreshInterval) {
      clearInterval(window.chatRefreshInterval);
      window.chatRefreshInterval = null;
    }
  }
  $$('.topbar nav a').forEach(a => {
    a.classList.toggle('active', a.dataset.page === page);
  });

  if (page === 'dashboard') loadDashboard();
if (page === 'login') checkSession();
if (page === 'customer') loadCustomerPortal();

  window.scrollTo(0, 0);
}

window.addEventListener('hashchange', navigate);
navigate();


$('#ticket-form').addEventListener('submit', async e => {
  e.preventDefault();

  const form = e.currentTarget;
  const button = form.querySelector('button[type=submit]');
  const msg = $('#form-message');

  button.disabled = true;
button.textContent = 'Submitting...';
showMessage(msg, '');

  try {


    const formData = new FormData(form);

    const res = await fetch('/api/tickets', {
      method: 'POST',
      body: formData
    });

    const data = await res.json();

    console.log('Data tiket:', data);
    console.log(
      'Semua file lampiran:',
      form.querySelector('[name="attachment[]"]')?.files
    );
    if (!res.ok) {
  throw new Error(data.error || 'Failed to submit ticket.');
    }

    $('#success-number').textContent = data.ticket_no;

    
$('#success-info').innerHTML = `
  <div class="info-row">
    <strong>Customer Name:</strong>
    <span class="info-value">${esc(form.customer_name.value)}</span>
  </div>

  <div class="info-row">
    <strong>Company Name:</strong>
    <span class="info-value">${esc(form.company_name.value)}</span>
  </div>

  <div class="info-row">
    <strong>Category:</strong>
    <span class="info-value">${esc(form.category.value)}</span>
  </div>

  <div class="info-row">
    <strong>Priority:</strong>
    <span class="info-value">${esc(form.urgency.value)}</span>
  </div>

  <div class="info-row">
    <strong>Issue Title:</strong>
    <span class="info-value">${esc(form.title.value)}</span>
  </div>

  <div class="info-row info-row-long">
    <strong>Issue Description:</strong>
    <span class="info-value">${esc(form.description.value)}</span>
  </div>

  <div class="info-row info-row-long">
    <strong>Assistance Required:</strong>
    <span class="info-value">${esc(form.elements.namedItem('help_needed')?.value || '-')}</span>
  </div>

  <div class="info-row">
    <strong>Email Address:</strong>
    <span class="info-value">${esc(form.email.value)}</span>
  </div>

  <div class="info-row">
    <strong>Ticket Status:</strong>
    <span class="info-value">Open</span>
  </div>

  <div class="info-row">
    <strong>Attachments:</strong>
    <span class="info-value">${data.attachments && data.attachments.length
      ? data.attachments.map(file => `<div><a href="${esc(file.path)}" target="_blank" rel="noopener noreferrer">${esc(file.originalname)}</a></div>`).join('')
      : 'No attachments'}</span>
  </div>
`;
    form.reset();
    selectedAttachments = [];
    updateAttachmentInput();
    renderAttachments();
    location.hash = '#success';

  } catch (err) {
    showMessage(msg, err.message, true);

    // Izinkan pengguna melakukan verifikasi ulang
    captchaVerified = false;

    if (typeof grecaptcha !== 'undefined') {
      grecaptcha.reset();
    }
  } finally {
    button.disabled = false;
    button.textContent = 'Kirim Laporan';
  }
});



$('#tracking-form').addEventListener('submit', async e => {
  e.preventDefault();

  const formData = new FormData(e.currentTarget);

  const no = String(formData.get('ticket_no') || '').trim();
  const email = String(formData.get('email') || '')
    .trim()
    .toLowerCase();

  const msg = $('#tracking-message');
  const out = $('#tracking-result');
  const chatBox = $('#customer-ticket-chat');

  out.innerHTML = '';
  chatBox.hidden = true;

  showMessage(msg, 'Memverifikasi nomor tiket dan email...');

  try {
    // VERIFIKASI TRACKING TIKET
    const res = await fetch('/api/tickets/verify', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        ticket_no: no,
        email: email
      })
    });

    const t = await res.json();

    if (!res.ok) {
      throw new Error(
        t.error || 'Nomor tiket atau email tidak sesuai.'
      );
    }

    // VERIFIKASI AKSES CHAT OTOMATIS
    const chatRes = await fetch(
      '/api/customer-ticket-chat/verify',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          ticket_no: no,
          email: email
        })
      }
    );

    const chatData = await chatRes.json();

    if (!chatRes.ok) {
      throw new Error(
        chatData.error || 'Gagal membuka akses chat.'
      );
    }

    // TAMPILKAN DETAIL TIKET
    showMessage(msg, '');
    out.innerHTML = trackingMarkup(t);

    const loginCard = $('#tracking-login-card');

    if (loginCard) {
      loginCard.hidden = true;
    }

    // LANGSUNG BUKA PANEL CHAT
    chatBox.hidden = false;

    const ticketNoInput = $('#ticket-chat-ticket-no');
    const ticketEmailInput = $('#ticket-chat-email');
    const verification = $('#ticket-chat-verification');
    const conversation = $('#ticket-chat-conversation');

    if (ticketNoInput) {
      ticketNoInput.value = t.ticket_no;
    }

    if (ticketEmailInput) {
      ticketEmailInput.value = email;
    }

    // Tidak perlu login/verifikasi chat lagi
    if (verification) {
      verification.hidden = true;
    }

    if (conversation) {
      conversation.hidden = false;
    }

    $('#ticket-chat-ticket-info').textContent =
      `${t.ticket_no} · ${t.title || ''}`;

    stopCustomerTicketChatRefresh();
    resetCustomerTicketChatState();

    showMessage($('#ticket-chat-verify-message'), '');
    showMessage($('#ticket-chat-message'), '');

    // Langsung muat percakapan
    await loadCustomerTicketMessages();
    startCustomerTicketChatRefresh();
  } catch (err) {
    out.innerHTML = '';
    chatBox.hidden = true;

    const loginCard = $('#tracking-login-card');

    if (loginCard) {
      loginCard.hidden = false;
    }

    showMessage(msg, err.message, true);

  }
});

// =====================================
// FITUR LUPA NOMOR TIKET (DELEGATION)
// =====================================

async function handleForgotTicketLookup() {
  const forgotTicketEmail = document.querySelector('#forgot-ticket-email');
  const forgotTicketSubmit = document.querySelector('#forgot-ticket-submit');
  const forgotTicketMessage = document.querySelector('#forgot-ticket-message');
  const forgotTicketResults = document.querySelector('#forgot-ticket-results');

  if (!forgotTicketEmail || !forgotTicketSubmit || !forgotTicketMessage || !forgotTicketResults) {
    return;
  }

  const email = forgotTicketEmail.value.trim().toLowerCase();
  forgotTicketResults.innerHTML = '';

  if (!email) {
    showMessage(forgotTicketMessage, 'Please enter your registered email.', true);
    return;
  }

  forgotTicketSubmit.disabled = true;
  forgotTicketSubmit.textContent = 'Searching...';
  showMessage(forgotTicketMessage, '');

  try {
    const res = await fetch('/api/tickets/lookup', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ email })
    });

    const data = await res.json();

    if (!res.ok) {
      throw new Error(data.error || 'Failed to find ticket number.');
    }

    const list = Array.isArray(data.tickets) ? data.tickets : [];
    showMessage(forgotTicketMessage, 'Ticket found. Copy the ticket number below to log in/track:');

    forgotTicketResults.innerHTML = list.map(item => `
      <div style="display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 12px; margin-top: 8px; border: 1px solid #cbd5e1; border-radius: 6px; background: #ffffff;">
        <div style="flex: 1 1 auto; min-width: 0; text-align: left;">
          <div style="font-size: 14px; font-weight: 700; color: #0f172a; word-break: break-word;">
            ${esc(item.ticket_no)}
          </div>
          <div style="font-size: 12px; color: #64748b; margin-top: 2px; word-break: break-word;">
            ${esc(item.title || '-')} (${esc(item.status || '-')})
          </div>
        </div>
        <button
          type="button"
          class="btn copy-found-ticket-btn"
          data-ticket="${esc(item.ticket_no)}"
          data-email="${esc(email)}"
          style="width: auto; min-width: 72px; padding: 6px 12px; font-size: 12px; flex: 0 0 auto;"
        >
          Copy
        </button>
      </div>
    `).join('');
  } catch (err) {
    showMessage(forgotTicketMessage, err.message, true);
  } finally {
    forgotTicketSubmit.disabled = false;
    forgotTicketSubmit.textContent = 'Find Ticket';
  }
}

document.addEventListener('click', async e => {
  const toggleBtn = e.target.closest('#forgot-ticket-toggle');
  if (toggleBtn) {
    const verifyView = document.querySelector('#tracking-verify-view');
    const panel = document.querySelector('#forgot-ticket-panel');
    const emailInput = document.querySelector('#forgot-ticket-email');

    if (verifyView) verifyView.hidden = true;
    if (panel) {
      panel.hidden = false;
      if (emailInput) {
        const mainEmail = document.querySelector('#tracking-form input[name="email"]')?.value.trim();
        if (mainEmail && !emailInput.value.trim()) {
          emailInput.value = mainEmail;
        }
        emailInput.focus();
      }
    }
    return;
  }

  const backBtn = e.target.closest('#forgot-ticket-back');
  if (backBtn) {
    const verifyView = document.querySelector('#tracking-verify-view');
    const panel = document.querySelector('#forgot-ticket-panel');
    if (panel) panel.hidden = true;
    if (verifyView) verifyView.hidden = false;
    return;
  }

  const submitBtn = e.target.closest('#forgot-ticket-submit');
  if (submitBtn) {
    await handleForgotTicketLookup();
    return;
  }

  const copyBtn = e.target.closest('.copy-found-ticket-btn');
  if (copyBtn) {
    const ticketNo = copyBtn.dataset.ticket || '';
    const ticketEmail = copyBtn.dataset.email || '';

    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(ticketNo);
      }
    } catch (_) {}

    const ticketInput = document.querySelector('#tracking-form input[name="ticket_no"]');
    const emailInput = document.querySelector('#tracking-form input[name="email"]');
    const verifyView = document.querySelector('#tracking-verify-view');
    const forgotPanel = document.querySelector('#forgot-ticket-panel');

    if (ticketInput) ticketInput.value = ticketNo;
    if (emailInput) emailInput.value = ticketEmail;
    if (forgotPanel) forgotPanel.hidden = true;
    if (verifyView) verifyView.hidden = false;

    copyBtn.textContent = 'Copied!';
    showMessage(
      document.querySelector('#tracking-message'),
      `Ticket number ${ticketNo} copied! Click "Verify and Track Ticket" to continue.`
    );
  }
});

document.addEventListener('keydown', e => {
  if (e.key === 'Enter' && e.target && e.target.id === 'forgot-ticket-email') {
    e.preventDefault();
    handleForgotTicketLookup();
  }
});

function trackingMarkup(t) {
  const attachments = (() => {
    try {
      return t.attachment ? JSON.parse(t.attachment) : [];
    } catch (error) {
      return [];
    }
  })();

  const attachmentHtml = attachments.length
    ? `
      <div class="info-row">
        <b>Attachments:</b>
        <div>
          ${attachments.map(file => `
            <div style="margin-bottom:8px;">
              <a href="${esc(file.path)}"
                 target="_blank"
                 rel="noopener">
                ${esc(file.originalname || 'View attachment')}
              </a>
            </div>
          `).join('')}
        </div>
      </div>
    `
    : `
      <div class="info-row">
        <b>Attachments:</b>
        <span>No attachments.</span>
      </div>
    `;

  return `
    <div class="tracking-summary">
      <div>YOUR TICKET NUMBER</div>
      <h2>${esc(t.ticket_no)}</h2>
      <p>
        Save this ticket number to monitor the progress of your request
      </p>
    </div>

    <div class="white-panel">
      <h3>Issue Information</h3>

      <div class="info-row">
        <b>Issue Title:</b>
        <span>${esc(t.title || '-')}</span>
      </div>

      <div class="description">
        <div class="description-item">
          <b>Issue Description:</b>
          <div class="description-text">${esc(t.description || 'No issue description provided.')}</div>
        </div>

        <div class="description-item">
          <b>Assistance Required:</b>
          <div class="description-text">${esc(t.help_needed || 'No assistance requested.')}</div>
        </div>
      </div>

      <div class="info-row">
        <b>Category:</b>
        <span>${esc(t.category || '-')}</span>
      </div>

      <div class="info-row">
        <b>Reporter:</b>
        <span>${esc(t.customer_name || '-')}</span>
      </div>

      <div class="info-row">
        <b>Ticket Status:</b>
        <b>${esc(t.status || '-')}</b>
      </div>

      ${attachmentHtml}
    </div>

    <div class="white-panel">
      <h3>Handling History</h3>

      ${(() => {
        const stages = [
          {
            key: 'Open',
            title: 'Open',
            description: 'Ticket has been received and is awaiting review by the IT Team.'
          },
          {
            key: 'Analysis',
            title: 'Analysis',
            description: 'The IT Team is analyzing the issue and identifying the root cause.'
          },
          {
            key: 'Closed',
            title: 'Closed',
            description: 'Issue handling has been completed by the IT Team.'
          }
        ];

        const activities = Array.isArray(t.activities)
          ? t.activities
          : [];

        const normalizeStatus = value => {
          const status = String(value || '').trim().toLowerCase();

          if (status === 'open') return 'Open';
          if (status === 'analysis' || status === 'analisis') return 'Analysis';
          if (status === 'closed' || status === 'selesai') return 'Closed';

          return 'Open';
        };

        const currentStatus = normalizeStatus(t.status);
        const currentIndex = stages.findIndex(
          stage => stage.key === currentStatus
        );

        const statusHistory = activities
          .map(activity => {
            const match = String(activity.message || '').match(
              /menjadi\s+(Open|Analysis|Analisis|Execution|Eksekusi|Closed|Selesai)\s*\.?/i
            );

            if (!match) return null;

            return {
              status: normalizeStatus(match[1]),
              created_at: activity.created_at
            };
          })
          .filter(Boolean);

        const formatDate = value => {
          if (!value) return 'Not recorded yet';

          const date = new Date(value);

          if (Number.isNaN(date.getTime())) {
            return 'Not recorded yet';
          }

          return date.toLocaleString('id-ID', {
            timeZone: 'Asia/Jakarta',
            day: '2-digit',
            month: 'long',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit'
          }) + ' WIB';
        };

        return `
          <div style="margin-top:20px;">
            ${stages.map((stage, index) => {
              let state;

              if (currentStatus === 'Closed') {
                state = 'completed';
              } else if (index < currentIndex) {
                state = 'completed';
              } else if (index === currentIndex) {
                state = 'current';
              } else {
                state = 'waiting';
              }

              const history = statusHistory
                .filter(item => item.status === stage.key);

              let timestamp = '';

              if (stage.key === 'Open') {
                timestamp = t.created_at;
              } else if (history.length) {
                timestamp = history[history.length - 1].created_at;
              } else if (state === 'current') {
                timestamp = t.updated_at;
              }

              const colors = {
                completed: {
                  color: '#15803d',
                  background: '#dcfce7',
                  label: 'Completed',
                  symbol: '✓'
                },
                current: {
                  color: '#2563eb',
                  background: '#dbeafe',
                  label: 'In Progress',
                  symbol: '●'
                },
                waiting: {
                  color: '#64748b',
                  background: '#f1f5f9',
                  label: 'Waiting',
                  symbol: '○'
                }
              };

              const style = colors[state];

              return `
                <div style="
                  display:flex;
                  gap:15px;
                  position:relative;
                  padding-bottom:${index === stages.length - 1 ? '0' : '25px'};
                ">
                  <div style="
                    display:flex;
                    flex-direction:column;
                    align-items:center;
                    width:34px;
                    flex-shrink:0;
                  ">
                    <div style="
                      width:32px;
                      height:32px;
                      border-radius:50%;
                      display:flex;
                      align-items:center;
                      justify-content:center;
                      background:${style.background};
                      color:${style.color};
                      font-weight:700;
                      border:1px solid ${style.color};
                    ">
                      ${style.symbol}
                    </div>

                    ${index !== stages.length - 1 ? `
                      <div style="
                        width:2px;
                        flex:1;
                        min-height:35px;
                        background:#cbd5e1;
                      "></div>
                    ` : ''}
                  </div>

                  <div style="
                    flex:1;
                    padding:0 0 8px 0;
                  ">
                    <div style="
                      display:flex;
                      align-items:center;
                      justify-content:space-between;
                      flex-wrap:wrap;
                      gap:8px;
                      margin-bottom:7px;
                    ">
                      <strong style="
                        font-size:15px;
                        color:#1e293b;
                      ">
                        ${stage.title}
                      </strong>

                      <span style="
                        font-size:11px;
                        font-weight:600;
                        color:${style.color};
                        background:${style.background};
                        padding:5px 10px;
                        border-radius:20px;
                      ">
                        ${style.label}
                      </span>
                    </div>

                    <p style="
                      font-size:13px;
                      color:#64748b;
                      line-height:1.6;
                      margin:0 0 8px 0;
                    ">
                      ${stage.description}
                    </p>

                    <div style="
                      font-size:12px;
                      color:#64748b;
                    ">
                      <span>🕒</span>
                      ${formatDate(timestamp)}
                    </div>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        `;
      })()}
    </div>
  `;
}
async function checkSession() {
  try {
    const r = await fetch('/api/me');
    const d = await r.json();

    if (d.authenticated) {
      location.hash = '#dashboard';
    }
  } catch (e) {
    console.error('Gagal memeriksa sesi login:', e);
  }
}

$('#login-form').addEventListener('submit', async e => {
  e.preventDefault();

  const form = e.currentTarget;
  const msg = $('#login-message');
  const button = form.querySelector('button[type="submit"]');

  button.disabled = true;
  button.textContent = 'Checking...';
  showMessage(msg, '');

  try {
    const email = form.email.value.trim().toLowerCase();
    const password = form.password.value;

    const r = await fetch('/api/login', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ email, password })
    });

    const d = await r.json();

    if (!r.ok) {
      throw new Error(d.error || 'Invalid email or password.');
    }

    // Backend must verify the account and create a session.
    location.hash = '#dashboard';
  } catch (err) {
    showMessage(msg, err.message || 'Login failed.', true);
  } finally {
    button.disabled = false;
    button.textContent = 'Sign In to IT Dashboard';
  }
});

$('#logout').addEventListener('click', async () => { await fetch('/api/logout', { method: 'POST' }); selectedTicket = null; location.hash = '#login' });

$$('.tabs button[data-status]').forEach(btn => {
  btn.addEventListener('click', () => {
    // Aktifkan tombol status yang dipilih
    $$('.tabs button').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    

    // Kosongkan pilihan chat dan tiket sebelumnya
    stopTicketChatRefresh();
    selectedChatId = null;
    selectedTicket = null;

    // Perbarui status tiket
    currentStatus = btn.dataset.status;

    // Kembalikan tampilan daftar tiket
    $('.dashboard-columns').classList.remove('open-detail-view');

    // Muat daftar tiket sesuai status
    loadDashboard();
  });
});
$('#it-search').addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(loadDashboard, 250) });

async function loadDashboard(options = {}) {
  const { skipStats = false } = options;

  try {
    const q = $('#it-search').value || '';
    const ticketsUrl = `/api/it/tickets?status=${encodeURIComponent(currentStatus)}&q=${encodeURIComponent(q)}`;

    if (!skipStats) {
      const meRes = await fetch('/api/me');
      if (meRes.status === 401) {
        location.hash = '#login';
        return;
      }
      const me = await meRes.json();
      if (!me.authenticated) {
        location.hash = '#login';
        return;
      }

      await Promise.all([
        loadChatUnreadStats(),
        loadTicketStats()
      ]);
    }

    const requests = [fetch(ticketsUrl)];
    if (currentStatus === 'Analysis') {
      requests.push(fetch('/api/it/tickets/unread-counts'));
    }

    const [res, unreadRes] = await Promise.all(requests);

    if (res.status === 401) {
      location.hash = '#login';
      return;
    }

    const tickets = await res.json();

    const unreadCounts = {};
    if (currentStatus === 'Analysis' && unreadRes && unreadRes.ok) {
      try {
        const unreadData = await unreadRes.json();
        unreadData.forEach(item => {
          unreadCounts[Number(item.ticket_id)] =
            Number(item.unread_count) || 0;
        });
      } catch (error) {
        console.error('Gagal mengambil jumlah pesan belum dibaca:', error);
      }
    }

const dashboardColumns = $('.dashboard-columns');


dashboardColumns.classList.toggle(
  'open-table-full',
  currentStatus === 'Analysis' ||
  currentStatus === 'Closed'
);

if (
  currentStatus === 'Analysis' ||
  currentStatus === 'Closed'
) {
  const totalPages = Math.max(1, Math.ceil(tickets.length / TICKETS_PER_PAGE));
  if (currentPage > totalPages) currentPage = totalPages;

  const startIndex = (currentPage - 1) * TICKETS_PER_PAGE;
  const pagedTickets = tickets.slice(startIndex, startIndex + TICKETS_PER_PAGE);

  $('#ticket-list').innerHTML = tickets.length
    ? `
      <div id="table-container">
        <table>
          <thead>
            <tr>
              <th>No.</th>
              <th>Ticket Number</th>
              <th>Customer Name</th>
              <th>Issue Title</th>
              <th>Category</th>
              <th>Urgency</th>
              <th>Created At</th>
${currentStatus === 'Analysis'
  ? '<th>Unread Messages</th>'
  : ''}
<th>Action / Detail</th>
            </tr>
          </thead>
          <tbody>
            ${pagedTickets.map((t, index) => `
              <tr class="ticket-table-row"
                  data-no="${esc(t.ticket_no)}">
                <td>${startIndex + index + 1}</td>
                <td>${esc(t.ticket_no)}</td>
                <td>${esc(t.customer_name)}</td>
                <td>${esc(t.title)}</td>
                <td>${esc(t.category || '—')}</td>
                <td>${renderPriority(t.urgency)}</td>
                <td>${fmt(t.created_at)}</td>

${currentStatus === 'Analysis'
  ? `
    <td>
      <span class="unread-count-badge">
        ${unreadCounts[Number(t.id)] || 0}
      </span>
    </td>
  `
  : ''}

<td>
  <button type="button">Detail</button>
</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
      ${totalPages > 1 ? `
        <div class="ticket-pagination">
          <div class="ticket-pagination-controls">
            <button type="button" class="page-btn page-nav-btn" data-page="${currentPage - 1}" ${currentPage === 1 ? 'disabled' : ''}>Prev</button>
            ${Array.from({ length: totalPages }, (_, i) => i + 1).map(pageNum => `
              <button type="button" class="page-btn ${pageNum === currentPage ? 'is-active' : ''}" data-page="${pageNum}">${pageNum}</button>
            `).join('')}
            <button type="button" class="page-btn page-nav-btn" data-page="${currentPage + 1}" ${currentPage === totalPages ? 'disabled' : ''}>Next</button>
          </div>
          <small class="ticket-pagination-info">Showing ${startIndex + 1}–${Math.min(startIndex + TICKETS_PER_PAGE, tickets.length)} of ${tickets.length} tickets</small>
        </div>
      ` : ''}
    `
    : '<div class="empty-state">No tickets in this category.</div>';
} else {
  $('#ticket-list').innerHTML = tickets.length
    ? tickets.map(t => `
        <article class="ticket-card ${selectedTicket === t.ticket_no ? 'selected' : ''}" data-no="${esc(t.ticket_no)}">
          <div class="activity-head">
            <h3>${esc(t.ticket_no)}</h3>
            <span class="status-pill">${esc(t.status)}</span>
          </div>
          <p>${esc(t.title)}</p>
          <p>${esc(t.customer_name)}<br>${fmt(t.created_at)}</p>
        </article>
      `).join('')
    : '<div class="empty-state">No tickets in this category.</div>';
}

if (!window.__ticketPaginationBound) {
  window.__ticketPaginationBound = true;
  document.addEventListener('click', e => {
    const btn = e.target.closest('#ticket-list .page-btn');
    if (!btn || btn.disabled) return;

    const targetPage = Number(btn.dataset.page);
    if (!targetPage || targetPage === currentPage) return;

    currentPage = targetPage;
    loadDashboard();
  });
}

$$('.ticket-card, .ticket-table-row').forEach(card => {
  card.addEventListener('click', async () => {
    selectedTicket = card.dataset.no;
    $$('.ticket-card, .ticket-table-row').forEach(el =>
      el.classList.toggle('selected', el.dataset.no === selectedTicket)
    );
    await loadTicketDetail(selectedTicket);
  });
});

    if (selectedTicket) {
  const current = tickets.find(t => t.ticket_no === selectedTicket);

  if (current) {
    await loadTicketDetail(selectedTicket);
  } else {
    selectedTicket = null;
    $('.dashboard-columns').classList.remove('open-detail-view');

    $('#ticket-detail').innerHTML =
      '<div class="empty-state">Pilih tiket untuk melihat detail dan melakukan penanganan.</div>';
  }
}

  } catch (e) {
    console.error(e);
  }
}
// Perbarui statistik otomatis selama dashboard aktif
setInterval(() => {
  const dashboard = $('#page-dashboard');

  if (
    dashboard &&
    dashboard.classList.contains('active') &&
    !document.hidden
  ) {
    loadChatUnreadStats();
    loadTicketStats();
  }
}, 5000);
// =====================================
// PREVIEW FILE BALASAN IT SUPPORT
// =====================================

function renderITReplyFilePreview(fileInput, container, files) {
  container.innerHTML = '';

  Array.from(fileInput.files).forEach((file, index) => {
    const item = document.createElement('div');

    item.style.cssText = `
      display:flex;
      align-items:center;
      gap:12px;
      padding:8px 10px;
      margin-top:6px;
      border:1px solid #ddd;
      border-radius:8px;
    `;

    const info = document.createElement('div');
    info.style.flex = '1';

    // Nama file menjadi link yang bisa diklik
    const name = document.createElement('a');
    const fileURL = URL.createObjectURL(file);

    name.textContent = file.name;
    name.href = fileURL;
    name.target = '_blank';
    name.rel = 'noopener noreferrer';
    name.title = 'Klik untuk membuka file';

    const size = document.createElement('small');
    size.textContent = `${(file.size / 1024).toFixed(1)} KB`;
    size.style.display = 'block';

    info.append(name, size);

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = 'Hapus';

    remove.addEventListener('click', () => {
  URL.revokeObjectURL(fileURL);

  files.splice(index, 1);

  const transfer = new DataTransfer();

  files.forEach(file => {
    transfer.items.add(file);
  });

  fileInput.files = transfer.files;

  renderITReplyFilePreview(fileInput, container, files);
});
    item.append(info, remove);
    container.appendChild(item);
  });
}

async function loadTicketDetail(no) {
  const res = await fetch('/api/it/tickets/' + encodeURIComponent(no));
  const t = await res.json();

  console.log('ISI DESKRIPSI ANALYSIS:', JSON.stringify(t.description));

  console.log('LAMPIRAN TIKET:', t.attachment);
console.log('AKTIVITAS TIKET:', t.activities);

if (!res.ok) {
  throw new Error(t.error || 'Tiket tidak ditemukan.');
}
    
  $('.dashboard-columns').classList.add('open-detail-view');

const isOpen = t.status === 'Open';
const isClosed = t.status === 'Closed';
const isAnalysis = t.status === 'Analysis';
let ticketAttachments = [];

try {
  ticketAttachments = t.attachment
    ? JSON.parse(t.attachment)
    : [];
} catch (error) {
  console.error('Gagal membaca lampiran tiket:', error);
}

const ticketAttachmentsHTML = ticketAttachments.map(file =>
  '<div class="ticket-attachment-item"><a href="' +
  esc(file.path) +
  '" target="_blank" rel="noopener noreferrer">' +
  esc(file.originalname || file.name || 'Lihat lampiran') +
  '</a></div>'
).join('');
// FUNGSI HELPER MERENDER DAFTAR PESAN CHAT TIKET
  function buildTicketChatHTML(messages = []) {
    return (messages || [])
      .map(m => {
        const isDeleted = Boolean(Number(m.is_deleted) || m.deleted_at);
        const isIT = m.sender_type === 'it';
        const deletedLabel = m.deleted_by === 'customer'
  ? 'This message was deleted by customer'
  : m.deleted_by === 'it'
    ? 'This message was deleted by IT Support'
    : 'This message was deleted';

        let attachments = [];

        if (!isDeleted) {
          try {
            attachments = m.attachment
              ? (typeof m.attachment === 'string'
                  ? JSON.parse(m.attachment)
                  : m.attachment)
              : [];
          } catch (e) {
            console.error('Gagal membaca lampiran chat:', e);
          }
        }

        const attachmentsHTML = (Array.isArray(attachments) ? attachments : [])
          .map(file => `
            <div class="ticket-chat-attachment">
              <a href="${esc(file.path || '')}" target="_blank" rel="noopener noreferrer">
                📎 ${esc(file.name || file.filename || 'Lihat lampiran')}
              </a>
            </div>
          `)
          .join('');

        const readStatus = (!isDeleted && isIT)
          ? (Number(m.is_read) === 1 ? 'Seen by Customer' : 'Sent')
          : '';

        return `
          <div class="ticket-chat-row ${isIT ? 'it' : 'customer'}">
            <div class="ticket-chat-bubble ${isDeleted ? 'is-deleted' : ''}"
                 data-message-id="${esc(m.id ?? '')}"
                 data-deleted="${isDeleted ? '1' : '0'}">
              <div class="ticket-chat-meta">
                <b>${esc(m.sender_name || (isIT ? 'IT Support' : 'Customer'))}</b>
                <span>${fmt(m.created_at)}</span>
              </div>

              ${isDeleted
                ? `<p style="font-style:italic;opacity:.75;margin:5px 0;">🚫 ${deletedLabel}</p>`
                : `${m.message ? `<p>${esc(m.message)}</p>` : ''}${attachmentsHTML}`
              }

              ${readStatus ? `
                <small style="
                  display:block;
                  text-align:right;
                  margin-top:6px;
                  font-size:11px;
                  opacity:.75;
                ">${readStatus}</small>
              ` : ''}
            </div>
          </div>
        `;
      })
      .join('');
  }

  let activeTicketChatId = null;

function startTicketChatRefresh() {
  if (ticketChatRefreshInterval) {
    clearInterval(ticketChatRefreshInterval);
  }

  ticketChatRefreshInterval = setInterval(() => {
    const historyEl = $('#ticket-chat-history');

    if (
      isAnalysis &&
      historyEl &&
      document.querySelector('#page-dashboard')?.classList.contains('active') &&
      !document.hidden
    ) {
      refreshTicketChatOnly();
    }
  }, 3000);
}

  async function refreshTicketChatOnly() {
    if (!isAnalysis) return;

    const historyEl = $('#ticket-chat-history');
    if (!historyEl) return;

    try {
      if (!activeTicketChatId) {
        const chatsRes = await fetch('/api/it/chats');
        if (!chatsRes.ok) return;

        const chats = await chatsRes.json();
        const ticketChat = chats.find(chat =>
          chat.chat_type === 'ticket' &&
          Number(chat.ticket_id) === Number(t.id)
        );

        if (!ticketChat) return;
        activeTicketChatId = ticketChat.id;
      }

      const messagesRes = await fetch(`/api/it/chats/${activeTicketChatId}/messages`);
      if (!messagesRes.ok) return;

      
const chatData = await messagesRes.json();

// Simpan posisi scroll sebelum chat diperbarui
const previousScrollTop = historyEl.scrollTop;

const isNearBottom =
  historyEl.scrollHeight -
  historyEl.scrollTop -
  historyEl.clientHeight < 80;

// Render ulang pesan
const html = buildTicketChatHTML(chatData.messages || []);
historyEl.innerHTML = html || '<p>No conversation on this ticket yet.</p>';

// Pertahankan posisi scroll pengguna
if (isNearBottom) {
  // Jika sebelumnya di bawah, tetap ikuti pesan terbaru
  historyEl.scrollTop = historyEl.scrollHeight;
} else {
  // Jika sedang membaca pesan lama, jangan pindahkan posisi
  historyEl.scrollTop = previousScrollTop;
}

    } catch (error) {
      console.error('Gagal memperbarui chat tiket:', error);
    }
  }

  // AMBIL RIWAYAT CHAT CUSTOMER DAN IT
  let chatMessagesHTML = '';

  if (isAnalysis) {
    try {
      const chatsRes = await fetch('/api/it/chats');

      if (!chatsRes.ok) {
        throw new Error('Gagal mengambil daftar chat');
      }

      const chats = await chatsRes.json();

      const ticketChat = chats.find(chat =>
        chat.chat_type === 'ticket' &&
        Number(chat.ticket_id) === Number(t.id)
      );

      if (ticketChat) {
        activeTicketChatId = ticketChat.id;

        const messagesRes = await fetch(
          `/api/it/chats/${ticketChat.id}/messages`
        );

        if (!messagesRes.ok) {
          throw new Error('Gagal mengambil pesan tiket');
        }

        const chatData = await messagesRes.json();
        chatMessagesHTML = buildTicketChatHTML(chatData.messages || []);
      }
    } catch (error) {
      console.error('Gagal mengambil riwayat chat tiket:', error);
    }
  }
  if (isAnalysis) {
  startTicketChatRefresh();
} else {
  stopTicketChatRefresh();
}
  let activitiesHTML = (t.activities || [])
  .filter(a => {
    const actor = String(a.actor || '').toLowerCase().trim();
    const message = String(a.message || '').toLowerCase().trim();

    // Sembunyikan aktivitas otomatis dari sistem
    if (actor === 'sistem' || actor === 'system') return false;

    if (
      message.includes('tiket berhasil dibuat') ||
      message.includes('status tiket berubah') ||
      message.includes('menunggu admin') ||
      message.includes('diteruskan ke')
    ) {
      return false;
    }

    return true;
  })
  .map(a => {
    let files = [];

    try {
      files = JSON.parse(a.attachment || '[]');
    } catch (e) {}

    return `
      <div class="activity">
        <div class="activity-head">
          <b>${esc(a.actor)}</b>
          <span>${fmt(a.created_at)}</span>
        </div>
        <p>${esc(a.message || '')}</p>
        ${files.map(file => `
          <p>
            <a href="${esc(file.path)}" target="_blank" rel="noopener">
              ${esc(file.name)}
            </a>
          </p>
        `).join('')}
      </div>
    `;
  }).join('');
    // AMBIL LAMPIRAN DARI AKTIVITAS TIKET
  let activityAttachmentsHTML = (t.activities || [])
    .map(a => {
      let files = [];

      try {
        files = JSON.parse(a.attachment || '[]');
      } catch (e) {}

      if (!files.length) return '';

      return `
        <div class="activity">
          <div class="activity-head">
            <b>${esc(a.actor)}</b>
            <span>${fmt(a.created_at)}</span>
          </div>

          ${files.map(file => `
            <p>
              <a href="${esc(file.path)}" target="_blank" rel="noopener">
                ${esc(file.name)}
              </a>
            </p>
          `).join('')}
        </div>
      `;
    })
    .join('');
  
  $('#ticket-detail').innerHTML = `
    <button type="button" id="back-to-ticket-list">
      ← Back to List
    </button>

${isAnalysis ? `
  <div class="analysis-detail-grid">

    <!-- LEFT PANEL: TICKET INFORMATION -->
    <section class="analysis-ticket-info">
      <h2>${esc(t.ticket_no)}</h2>

      <div class="activity-head">
        <b>${esc(t.title)}</b>
        <span class="status-pill">${esc(t.status)}</span>
      </div>

      <p>

        ${esc(t.customer_name)} · ${esc(t.email)}<br>
        ${esc(t.company_name)} · ${fmt(t.created_at)}
      </p>

      <div class="ticket-info-row">
        <strong>Category:</strong>
        <span>${esc(t.category || '-')}</span>
      </div>

      <div class="ticket-info-row">
        <strong>Urgency:</strong>
        <span>${esc(t.urgency || '-')}</span>
      </div>

      <h3>Description</h3>

      <div class="description">
        <div class="ticket-description-item">
          <strong>Issue Description:</strong>
          <p>${esc(t.description || '-')}</p>
        </div>

        ${t.help_needed ? `
          <div class="ticket-description-item">
            <strong>Assistance Needed:</strong>
            <p>${esc(t.help_needed)}</p>
          </div>
        ` : ''}

        <div class="ticket-description-item">
          <strong>Attachments:</strong>
          <div>
            ${ticketAttachmentsHTML || 'No attachments.'}
          </div>
        </div>
      </div>

      <div style="margin-top:20px;">
        <button
          type="button"
          id="close-ticket-btn"
          class="btn-primary"
          style="background:#dc2626;"
        >
          Close Ticket (Closed)
        </button>
      </div>
</section>

    <!-- PANEL KANAN: CHAT ANALYSIS / SOLUSI EXECUTION -->
<section class="analysis-chat-panel">

  <h3>
    Customer & IT Support Chat
  </h3>

  <div id="ticket-chat-history">
    ${isAnalysis
      ? (chatMessagesHTML || '<p>No conversation on this ticket yet.</p>')
      : (activitiesHTML || '<p>No solution or handling update yet. Please write the resolution below.</p>')
    }
  </div>

  ${!isClosed ? `
    <form id="reply-form" class="reply-row" enctype="multipart/form-data">

      <div class="reply-input-wrap">

        <textarea
          name="message"
          placeholder="Write a reply or handling update..."
        ></textarea>

        <div class="reply-input-actions">

          <div id="it-reply-dropzone"
               class="it-reply-dropzone it-reply-clip"
               title="Attach file"
               role="button"
               tabindex="0"
               aria-label="Attach file">

            <input
              type="file"
              id="it-reply-file"
              name="attachment"
              multiple
              accept=".png,.jpg,.jpeg,.pdf,.doc,.docx,.xls,.xlsx,.txt,.zip"
              hidden
            >

            <svg xmlns="http://www.w3.org/2000/svg"
                 width="23"
                 height="23"
                 viewBox="0 0 24 24"
                 fill="none"
                 stroke="currentColor"
                 stroke-width="2"
                 stroke-linecap="round"
                 stroke-linejoin="round">
              <path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/>
            </svg>

          </div>

          <button type="submit" title="Send">
            <svg xmlns="http://www.w3.org/2000/svg"
                 width="20"
                 height="20"
                 viewBox="0 0 24 24"
                 fill="none"
                 stroke="currentColor"
                 stroke-width="2"
                 stroke-linecap="round"
                 stroke-linejoin="round">
              <path d="m22 2-7 20-4-9-9-4Z"/>
              <path d="M22 2 11 13"/>
            </svg>
          </button>

        </div>
      </div>

      <div id="it-reply-preview"></div>

    </form>
  ` : ''}
</section>
  </div>
` : `
  <div class="closed-detail-wrapper">
    <div class="closed-header-card">
      <div class="closed-header-top">
        <div>
          <span class="closed-ticket-label">CLOSED TICKET DETAIL</span>
          <h2>${esc(t.ticket_no)}</h2>
        </div>
        <span class="status-pill closed-status-badge">${esc(t.status)}</span>
      </div>

      <div class="closed-title">${esc(t.title)}</div>

      <div class="closed-reporter-info">
        <span><i class="fa-solid fa-user"></i> ${esc(t.customer_name)} (${esc(t.email)})</span>
        <span><i class="fa-solid fa-building"></i> ${esc(t.company_name)} · ${fmt(t.created_at)}</span>
      </div>

      <div class="closed-meta-grid">
        <div class="closed-meta-item">
          <small>Category</small>
          <strong>${esc(t.category || '-')}</strong>
        </div>
        <div class="closed-meta-item">
          <small>Urgency</small>
          <strong>${esc(t.urgency || '-')}</strong>
        </div>
      </div>
    </div>

    <div class="closed-section-card">
      <h3><i class="fa-solid fa-file-lines"></i> Issue Details</h3>

      <div class="description closed-description-box">
        <div class="ticket-description-item">
          <strong>Issue Description</strong>
          <p>${esc(t.description || '-')}</p>
        </div>

        ${t.help_needed ? `
          <div class="ticket-description-item">
            <strong>Assistance Needed</strong>
            <p>${esc(t.help_needed)}</p>
          </div>
        ` : ''}

        <div class="ticket-description-item">
          <strong>Attachments</strong>
          <div>
            ${ticketAttachmentsHTML || 'No attachments.'}
          </div>
        </div>
      </div>
    </div>

${isClosed ? `
  <div class="closed-completed-banner">
    <div class="closed-completed-icon">
      <i class="fa-solid fa-circle-check"></i>
    </div>
    <div>
      <h3>Ticket Completed</h3>
      <p>
        This ticket has been resolved by the IT Support Team.
        No further action is required.
      </p>
    </div>
  </div>
` : ''}

${!isOpen && !isClosed ? `
  <h3>Aktivitas & Respon IT Support</h3>
  ${activitiesHTML || '<p>Belum ada aktivitas.</p>'}

  ${!isClosed ? `
    <form id="reply-form" class="reply-row" enctype="multipart/form-data">
      <textarea name="message" placeholder="Tulis balasan atau update penanganan..."></textarea>

      <div id="it-reply-dropzone" class="it-reply-dropzone">
        <input
          type="file"
          id="it-reply-file"
          name="attachment"
          multiple
          accept=".png,.jpg,.jpeg,.pdf,.doc,.docx,.xls,.xlsx,.txt,.zip"
          hidden
        >
        <div>📁</div>
        <strong>Drag & Drop file di sini</strong>
        <span>atau klik untuk memilih file</span>
        <small>PNG, JPG, PDF, DOC, XLS, TXT, ZIP</small>
      </div>

      <div id="it-reply-preview"></div>
      <button type="submit">Kirim</button>
    </form>
  ` : ''}
` : ''}
  </div>
    `}
  `;
// =====================================
// TUTUP TIKET DARI HALAMAN ANALISIS
// =====================================

const closeTicketBtn = $('#close-ticket-btn');

if (closeTicketBtn) {
  closeTicketBtn.addEventListener('click', async () => {

    const confirmed = confirm(
      `Are you sure you want to close ticket ${t.ticket_no}?`
    );

    if (!confirmed) return;

    try {
      closeTicketBtn.disabled = true;
      closeTicketBtn.textContent = 'Processing...';

      const response = await fetch(
        `/api/it/tickets/${encodeURIComponent(t.ticket_no)}/status`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            status: 'Closed'
          })
        }
      );

      const result = await response.json();

      if (!response.ok) {
        throw new Error(
          result.error || 'Gagal menutup tiket.'
        );
      }

      stopTicketChatRefresh();
      selectedTicket = null;
      if (typeof selectedChatId !== 'undefined') {
        selectedChatId = null;
      }
      currentStatus = 'Closed';

      $$('.tabs button[data-status]').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.status === 'Closed');
      });
      $('.dashboard-columns')?.classList.remove('open-detail-view');

      await loadDashboard();

      if (typeof toast === 'function' && $('#toast')) {
        toast('Ticket has been closed.');
      } else {
        alert('Ticket has been closed.');
      }

    } catch (error) {
      alert(error.message || 'Terjadi kesalahan.');

      closeTicketBtn.disabled = false;
      closeTicketBtn.textContent = 'Tutup Tiket (Closed)';
    }

  });
}
  // TOMBOL KEMBALI
  $('#back-to-ticket-list').addEventListener('click', () => {
  stopTicketChatRefresh();

  $('.dashboard-columns').classList.remove('open-detail-view');
  selectedTicket = null;
  loadDashboard();
});

  // FORM BALASAN DAN UPLOAD HANYA UNTUK ANALYSIS / EXECUTION
  if (!isOpen && !isClosed) {
    const replyForm = $('#reply-form');
    const replyTextarea = replyForm ? replyForm.querySelector('[name="message"]') : null;
    const fileInput = $('#it-reply-file');
    const dropzone = $('#it-reply-dropzone');
    const preview = $('#it-reply-preview');

    let itReplyFiles = [];

    

function resetITReplyForm() {
  if (replyTextarea) {
    replyTextarea.value = '';
    replyTextarea.textContent = '';
    replyTextarea.style.height = '';
    replyTextarea.dispatchEvent(new Event('input', { bubbles: true }));
  }

  itReplyFiles = [];

  if (fileInput) {
    fileInput.value = '';
  }

  if (preview) {
    preview.innerHTML = '';
  }

  const activeQuote = replyForm.querySelector('.active-reply-preview');
  if (activeQuote) {
    activeQuote.remove();
  }
}

    function addITReplyFiles(newFiles) {
      let hasOverLimit = false;

      newFiles.forEach(file => {
        const currentTotal = itReplyFiles.reduce(
          (sum, existing) => sum + existing.size,
          0
        );

        if (currentTotal + file.size > 5 * 1024 * 1024) {
          hasOverLimit = true;
          return;
        }

        const alreadyAdded = itReplyFiles.some(existing =>
          existing.name === file.name &&
          existing.size === file.size &&
          existing.lastModified === file.lastModified
        );

        if (!alreadyAdded) {
          itReplyFiles.push(file);
        }
      });

      if (hasOverLimit) {
        if ($('#toast')) {
          toast('Ukuran file maksimal 5 MB.');
        } else {
          alert('Ukuran file maksimal 5 MB.');
        }
      }

      const transfer = new DataTransfer();

      itReplyFiles.forEach(file => {
        transfer.items.add(file);
      });

      fileInput.files = transfer.files;
      renderITReplyFilePreview(fileInput, preview, itReplyFiles);
    }

    if (dropzone && fileInput) {
      dropzone.addEventListener('click', () => fileInput.click());

      ['dragenter', 'dragover'].forEach(eventName => {
        dropzone.addEventListener(eventName, e => {
          e.preventDefault();
          e.stopPropagation();
          dropzone.classList.add('drag-over');
        });
      });

      ['dragleave', 'dragend'].forEach(eventName => {
        dropzone.addEventListener(eventName, e => {
          e.preventDefault();
          e.stopPropagation();
          dropzone.classList.remove('drag-over');
        });
      });

      dropzone.addEventListener('drop', e => {
        e.preventDefault();
        e.stopPropagation();
        dropzone.classList.remove('drag-over');
        addITReplyFiles(Array.from(e.dataTransfer.files));
      });

      fileInput.addEventListener('change', () => {
        addITReplyFiles(Array.from(fileInput.files));
      });
    }

    async function sendITReply() {
      if (!replyForm) return;

      const button = replyForm.querySelector('button[type="submit"]');
      if (button && button.disabled) return;

      const message = replyTextarea ? replyTextarea.value.trim() : '';
      const files = Array.from(fileInput ? fileInput.files : []);
      const quoteEl = replyForm ? replyForm.querySelector('.active-reply-preview') : null;
      const quoteText = quoteEl ? quoteEl.dataset.quote : '';
      const finalMessage = quoteText ? `${quoteText}\n\n${message}` : message;

      if (!message && files.length === 0) {
        if ($('#toast')) {
          toast('Tulis pesan atau pilih lampiran terlebih dahulu.');
        } else {
          alert('Tulis pesan atau pilih lampiran terlebih dahulu.');
        }
        return;
      }

      const formData = new FormData();
      formData.append('message', finalMessage);
      const activeQuote = replyForm ? replyForm.querySelector('.active-reply-preview') : null;
      if (activeQuote) activeQuote.remove();

      files.forEach(file => {
        formData.append('attachment', file);
      });

      if (button) button.disabled = true;

      try {
        const r = await fetch(
          `/api/it/tickets/${encodeURIComponent(no)}/reply`,
          {
            method: 'POST',
            body: formData
          }
        );

        let d = {};
        try {
          d = await r.json();
        } catch (_) {
          d = {};
        }

 
if (!r.ok) {
  throw new Error(d.error || 'Gagal mengirim balasan.');
}

// PAKSA KOSONGKAN INPUT SETELAH PESAN BERHASIL DIKIRIM
if (replyTextarea) {
  replyTextarea.value = '';
  replyTextarea.textContent = '';
  replyTextarea.innerHTML = '';
  replyTextarea.style.height = '';
}

if (fileInput) {
  fileInput.value = '';
}

itReplyFiles = [];

if (preview) {
  preview.innerHTML = '';
}

const activeQuote = replyForm.querySelector('.active-reply-preview');
if (activeQuote) {
  activeQuote.remove();
}

// Tampilkan bubble balasan langsung
const historyEl = $('#ticket-chat-history');

if (historyEl && message) {
  if (
    historyEl.querySelector('p') &&
    !historyEl.querySelector('.ticket-chat-row')
  ) {
    historyEl.innerHTML = '';
  }

  historyEl.insertAdjacentHTML(
    'beforeend',
    buildTicketChatHTML([{
      sender_type: 'it',
      sender_name: d.sender_name || 'IT Support',
      message,
      attachment: d.attachment || null,
      created_at: new Date().toISOString(),
      is_read: 0
    }])
  );

  historyEl.scrollTop = historyEl.scrollHeight;
}

// Reset ulang form
resetITReplyForm();

// Refresh riwayat chat
await refreshTicketChatOnly();
loadChatUnreadStats();

      } catch (error) {
        console.error('Gagal mengirim balasan:', error);
        if ($('#toast')) {
          toast(error.message || 'Gagal mengirim balasan.');
        } else {
          alert(error.message || 'Gagal mengirim balasan.');
        }
      } finally {
        if (button) button.disabled = false;
        if (replyTextarea) replyTextarea.focus();
      }
    }

    // Kirim balasan IT saat tekan Enter (Shift + Enter untuk baris baru)
    if (replyTextarea) {
      replyTextarea.addEventListener('keydown', e => {
        if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
          e.preventDefault();
          e.stopPropagation();
          sendITReply();
        }
      });
    }

    if (replyForm) {
      replyForm.addEventListener('submit', async e => {
        e.preventDefault();
        e.stopPropagation();
        await sendITReply();
      });
    }
  }
}
// =====================================
// KONTROL BUKA DAN TUTUP CHAT
// =====================================

// =====================================
// FUNGSI DAFTAR CHAT CUSTOMER UNTUK IT
// =====================================

function getCustomerInitials(name) {
  return String(name || 'Customer')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(word => word[0].toUpperCase())
    .join('');
}

const chatToggle = document.querySelector('#chat-toggle');
const chatClose = document.querySelector('#chat-close');
const chatWindow = document.querySelector('#chat-window');

if (chatToggle && chatClose && chatWindow) {
  chatToggle.addEventListener('click', () => {
    chatWindow.hidden = false;
    loadChatHistory();
  });

  chatClose.addEventListener('click', () => {
    chatWindow.hidden = true;

    if (window.chatRefreshInterval) {
      clearInterval(window.chatRefreshInterval);
    }
  });
}
// FUNGSI KIRIM PESAN CHAT
const chatForm = document.querySelector('#chat-form');
const chatInput = document.querySelector('#chat-input');
const chatMessages = document.querySelector('#chat-messages');
// MEMUAT RIWAYAT CHAT SEBELUMNYA
async function loadChatHistory() {
  try {
    const response = await fetch('/api/chat/messages');
    const data = await response.json();
    console.log('CHAT CUSTOMER:', data.chat_id, data.messages);

    if (!response.ok) {
      throw new Error(data.error || 'Gagal memuat riwayat chat.');
    }

    // Simpan posisi scroll sebelum memuat ulang pesan
const isNearBottom =
  chatMessages.scrollHeight - chatMessages.scrollTop - chatMessages.clientHeight < 80;

const previousScrollHeight = chatMessages.scrollHeight;
const previousScrollTop = chatMessages.scrollTop;


// Hapus pesan lama dari tampilan, tetapi tidak dari database
chatMessages.innerHTML = '';



    // Tampilkan ucapan selamat datang setiap kali memuat riwayat
const welcome = document.createElement('div');
welcome.className = 'chat-welcome';
welcome.textContent =
  'Halo! 👋 Selamat datang di DTS Helpdesk.\n' +
  'Terima kasih telah menghubungi Tim IT Support.\n' +
  'Ada yang bisa kami bantu hari ini?\n' +
  'Silakan ceritakan kendala atau pertanyaan yang sedang Anda alami.';

chatMessages.appendChild(welcome);

    // Tampilkan seluruh pesan dari database
    (data.messages || []).forEach((item) => {
      const bubble = document.createElement('div');
      bubble.textContent = item.message;

      bubble.style.cssText = item.sender_type === 'customer'
        ? 'align-self:flex-end;background:#222;color:white;padding:10px 12px;max-width:85%;border-radius:8px;font-size:14px;white-space:pre-wrap;'
        : 'align-self:flex-start;background:white;color:#222;padding:10px 12px;max-width:85%;border:1px solid #ddd;border-radius:8px;font-size:14px;white-space:pre-wrap;';

      chatMessages.appendChild(bubble);
    });

    if (isNearBottom) {
  chatMessages.scrollTop = chatMessages.scrollHeight;
} else {
  chatMessages.scrollTop =
    previousScrollTop + (chatMessages.scrollHeight - previousScrollHeight);
}
    // Mulai pengecekan pesan baru dari IT
    if (window.chatRefreshInterval) {
      clearInterval(window.chatRefreshInterval);
    }

    window.chatRefreshInterval = setInterval(() => {
      if (!chatWindow.hidden) {
        loadChatHistory();
      }
    }, 3000);

  } catch (error) {
    console.error('Riwayat chat:', error);
  }
}

if (chatForm && chatInput && chatMessages && chatWindow) {
  chatForm.addEventListener('submit', async (e) => {
    e.preventDefault();

    const message = chatInput.value.trim();
    if (!message) return;

    const button = chatForm.querySelector('button[type="submit"]');
    button.disabled = true;

    try {
      const response = await fetch('/api/chat/messages', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ message })
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Pesan gagal dikirim.');
      }

      const bubble = document.createElement('div');
      bubble.textContent = data.message.message;
      bubble.style.cssText =
        'align-self:flex-end;background:#222;color:white;padding:10px 12px;max-width:85%;border-radius:8px;font-size:14px;white-space:pre-wrap;';

      chatMessages.appendChild(bubble);

      chatInput.value = '';
      chatWindow.hidden = false;
      chatMessages.scrollTop = chatMessages.scrollHeight;
      chatInput.focus();

    } catch (error) {
      alert(error.message);
    } finally {
      button.disabled = false;
    }
  });
}
function updateCustomerChatAttachments() {
  if (!customerChatAttachmentInput) return;

  const dataTransfer = new DataTransfer();

  customerChatAttachments.forEach(file => {
    dataTransfer.items.add(file);
  });

  customerChatAttachmentInput.files = dataTransfer.files;
}
// Menampilkan daftar file pilihan Customer
function renderCustomerChatAttachments() {
  if (!customerChatAttachmentList) return;

  customerChatAttachmentList.innerHTML = '';

  const draftSize = customerChatAttachments.reduce(
    (total, file) => total + file.size,
    0
  );
  const totalSize = customerSentAttachmentBytes + draftSize;
  const isOverLimit = totalSize > 5 * 1024 * 1024;

  customerChatAttachments.forEach((file, index) => {
    const item = document.createElement('div');

    item.style.cssText = `
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 8px;
      margin-top: 6px;
      border: 1px solid #ddd;
      border-radius: 8px;
    `;

    const name = document.createElement('span');
    name.textContent =
      `📎 ${file.name} (${(file.size / 1024).toFixed(1)} KB)`;

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = 'Remove';

    remove.addEventListener('click', () => {
      customerChatAttachments.splice(index, 1);
      updateCustomerChatAttachments();
      renderCustomerChatAttachments();
    });

    item.append(name, remove);
    customerChatAttachmentList.appendChild(item);
  });

  }

let customerAttachmentWarningTimer = null;

function showTemporaryAttachmentWarning(text) {
  if (!customerChatAttachmentList) return;

  const existingWarning = customerChatAttachmentList.querySelector('.chat-attachment-temp-warning');
  if (existingWarning) {
    existingWarning.remove();
  }

  if (customerAttachmentWarningTimer) {
    clearTimeout(customerAttachmentWarningTimer);
    customerAttachmentWarningTimer = null;
  }

  const warning = document.createElement('small');
  warning.className = 'chat-attachment-temp-warning';
  warning.style.cssText = 'display:block;margin-top:6px;padding-left:10px;color:#dc2626;font-size:12px;';
  warning.textContent = text;
  customerChatAttachmentList.appendChild(warning);

  customerAttachmentWarningTimer = setTimeout(() => {
    warning.remove();
    customerAttachmentWarningTimer = null;
  }, 3000);
}


// Saat Customer memilih file
if (customerChatAttachmentInput) {
  customerChatAttachmentInput.addEventListener('change', () => {
    const newFiles = Array.from(
      customerChatAttachmentInput.files || []
    );

    let hasOverLimit = false;
    let hasMaxFiles = false;

    for (const file of newFiles) {
      const duplicate = customerChatAttachments.some(existing =>
        existing.name === file.name &&
        existing.size === file.size &&
        existing.lastModified === file.lastModified
      );

      if (duplicate) continue;

      if (customerChatAttachments.length >= 10) {
        hasMaxFiles = true;
        break;
      }

      const currentTotal = customerSentAttachmentBytes + customerChatAttachments.reduce(
        (total, existing) => total + existing.size,
        0
      );

      if (currentTotal + file.size > 5 * 1024 * 1024) {
        hasOverLimit = true;
        continue;
      }

      customerChatAttachments.push(file);
    }

    updateCustomerChatAttachments();
    renderCustomerChatAttachments();

    if (hasOverLimit) {
      showTemporaryAttachmentWarning('Maximum 5 MB attachment limit reached.');
    }

    if (hasMaxFiles) {
      showTemporaryAttachmentWarning('Maximum 10 files allowed.');
    }
  });
}

renderCustomerChatAttachments();

// Membuat bubble pesan Customer Ticket Chat
function renderCustomerTicketMessage(item) {
  const container = document.createElement('div');
  const sender = document.createElement('b');
  const time = document.createElement('small');

  const isCustomer = item.sender_type === 'customer';
  const isDeleted = Boolean(Number(item.is_deleted) || item.deleted_at);

  if (item.id != null) {
    container.dataset.messageId = item.id;
  }
  container.dataset.deleted = isDeleted ? '1' : '0';
  if (isDeleted) {
    container.classList.add('is-deleted');
  }

  container.style.cssText = `
    max-width: 85%;
    padding: 10px 12px;
    margin: 8px 0;
    border-radius: 10px;
    align-self: ${isCustomer ? 'flex-end' : 'flex-start'};
    background: ${isCustomer ? 'linear-gradient(135deg, #1265d8 0%, #092b59 100%)' : '#f1f5f9'};
    color: ${isCustomer ? '#ffffff' : '#183153'};
    box-shadow: ${isCustomer ? '0 4px 12px rgba(18, 101, 216, 0.2)' : 'none'};
    border: ${isCustomer ? 'none' : '1px solid #e2e8f0'};
    overflow-wrap: anywhere;
  `;

  sender.textContent = item.sender_name || (
    isCustomer ? 'Customer' : 'IT Support'
  );
  container.appendChild(sender);

  if (isDeleted) {
  const deletedMsg = document.createElement('p');

  deletedMsg.textContent = item.deleted_by === 'customer'
    ? '🚫 You deleted this message'
    : item.deleted_by === 'it'
      ? '🚫 This message was deleted by IT Support'
      : '🚫 This message was deleted';
    deletedMsg.style.cssText = `
      margin: 5px 0;
      font-style: italic;
      opacity: .78;
    `;
    container.appendChild(deletedMsg);
  } else {
    if (item.message) {
      const message = document.createElement('p');
      message.textContent = item.message || '';
      message.style.cssText = `
        margin: 5px 0;
        white-space: pre-wrap;
      `;
      container.appendChild(message);
    }

    // Membaca lampiran dari database
    let attachments = [];

    try {
      attachments = item.attachment
        ? JSON.parse(item.attachment)
        : [];
    } catch (error) {
      console.error('Failed to parse chat attachment:', error);
    }

    attachments.forEach(file => {
      const link = document.createElement('a');

      link.href = file.path;
      link.textContent =
        '📎 ' + (file.name || file.originalname || 'View attachment');

      link.target = '_blank';
      link.rel = 'noopener noreferrer';

      link.style.cssText = `
        display: block;
        margin-top: 7px;
        color: ${isCustomer ? '#bfdbfe' : '#1d4ed8'};
        text-decoration: underline;
        overflow-wrap: anywhere;
      `;

      container.appendChild(link);
    });
  }

  time.textContent = fmt(item.created_at);
  time.style.cssText = 'display:block;margin-top:4px;font-size:11px;opacity:.7;';
  container.appendChild(time);

  if (isCustomer && !isDeleted) {
    const readStatus = document.createElement('small');
    readStatus.textContent = Number(item.is_read) === 1
      ? 'Seen by IT Support'
      : 'Sent';

    readStatus.style.cssText = `
      display: block;
      text-align: right;
      margin-top: 4px;
      font-size: 11px;
      opacity: .75;
    `;
    container.appendChild(readStatus);
  }

  return container;
}


// Memuat riwayat percakapan customer
async function loadCustomerTicketMessages() {
  if (customerTicketChatLoading) return;

  customerTicketChatLoading = true;

  try {
    const res = await fetch(
      '/api/customer-ticket-chat/messages'
    );

    const data = await res.json();

    if (!res.ok) {
      throw new Error(
        data.error || 'Failed to load chat history.'
      );
    }

    customerTicketChatId = data.chat_id || null;
    customerSentAttachmentBytes = 0;

    let sentBytes = 0;
    (data.messages || []).forEach(msgItem => {
      const isDeleted = Boolean(Number(msgItem.is_deleted) || msgItem.deleted_at);
      if (isDeleted || msgItem.sender_type !== 'customer' || !msgItem.attachment) return;

      try {
        const parsed = typeof msgItem.attachment === 'string'
          ? JSON.parse(msgItem.attachment)
          : msgItem.attachment;

        if (Array.isArray(parsed)) {
          parsed.forEach(att => {
            const rawSize = att && (att.size ?? att.file_size);
            const bytes = Number(rawSize);
            if (Number.isFinite(bytes) && bytes > 0) {
              sentBytes += bytes;
            }
          });
        }
      } catch (err) {
        console.error('Gagal membaca ukuran lampiran chat:', err);
      }
    });

    customerSentAttachmentBytes = sentBytes;
    console.log('CEK LOAD TICKET CHAT:', { chatId: customerTicketChatId, sentBytes, messages: data.messages });
    renderCustomerChatAttachments();

    const history = $('#ticket-chat-messages');
    // SIMPAN POSISI SCROLL SEBELUM MERENDER ULANG PESAN
    const previousScrollTop = history.scrollTop;
    const previousScrollHeight = history.scrollHeight;
    const isFirstLoad = history.dataset.initialized !== 'true';

    const isNearBottom =
      history.scrollHeight -
      history.scrollTop -
      history.clientHeight < 80;

    // PENGATURAN TAMPILAN CHAT
    history.style.cssText = `
      display: flex;
      flex-direction: column;
      max-height: 350px;
      min-height: 180px;
      overflow-y: auto;
      padding: 12px;
      background: #fafafa;
      border: 1px solid #e5e7eb;
      border-radius: 8px;
    `;

    // RENDER ULANG PESAN
    history.innerHTML = '';

    if (!data.messages || data.messages.length === 0) {
      const empty = document.createElement('p');

      empty.textContent =
        'No messages yet. Start the conversation with the IT team.';

      history.appendChild(empty);

    } else {
      data.messages.forEach(item => {
        history.appendChild(
          renderCustomerTicketMessage(item)
        );
      });
    }

    // ATUR POSISI SCROLL
    if (isFirstLoad || isNearBottom) {

      // Pertama kali membuka chat atau pengguna berada di bawah
      history.scrollTop = history.scrollHeight;

    } else {

      // Pengguna sedang membaca pesan lama.
      // Pertahankan posisi scroll dan jangan paksa ke bawah.
      history.scrollTop = previousScrollTop;

    }

    history.dataset.initialized = 'true';

  } catch (error) {
    console.error('Customer Chat:', error);

    if (
      /verifikasi|berakhir|terlebih dahulu|verify|expired/i.test(error.message)
    ) {
      stopCustomerTicketChatRefresh();

      showMessage(
        $('#ticket-chat-message'),
        error.message,
        true
      );
    }

  } finally {
    customerTicketChatLoading = false;
  }
}

// Menghentikan refresh pesan otomatis
function stopCustomerTicketChatRefresh() {
  if (customerTicketChatRefresh) {
    clearInterval(customerTicketChatRefresh);
    customerTicketChatRefresh = null;
  }
}
// KUNCI CHAT CUSTOMER JIKA TIKET SUDAH CLOSED
function lockCustomerTicketChat() {
  customerTicketChatClosed = true;

  const input = $('#ticket-chat-input');
  const button = $('#ticket-chat-form button[type="submit"]');
  const attachmentInput = $('#ticket-chat-attachment');

  if (input) {
    input.disabled = true;
    input.placeholder = 'Chat tidak tersedia karena tiket sudah Closed.';
  }

  if (button) {
    button.disabled = true;
  }

  if (attachmentInput) {
    attachmentInput.disabled = true;
  }

  if (customerChatAttachmentList) {
    customerChatAttachmentList.innerHTML = '';
  }

  const notice = $('#ticket-chat-closed-notice');

  if (notice) {
    notice.textContent =
  'This ticket is now Closed. If you need further assistance, please create a new ticket through the Create Complaint menu.';
    notice.hidden = false;
  } else {
    const form = $('#ticket-chat-form');

    if (form) {
      const message = document.createElement('div');
      message.id = 'ticket-chat-closed-notice';
      message.textContent =
        'This ticket is now Closed. If you need further assistance, please create a new ticket through the Create Complaint menu.';

      message.style.cssText = `
        padding: 12px;
        margin-top: 10px;
        border-radius: 8px;
        background: #fff7ed;
        border: 1px solid #fed7aa;
        color: #9a3412;
        font-size: 13px;
        line-height: 1.6;
      `;

      message.hidden = false;
      form.insertAdjacentElement('afterend', message);
    }
  }

  stopCustomerTicketChatRefresh();
}

// Memulai refresh pesan otomatis setiap 3 detik
function startCustomerTicketChatRefresh() {
  stopCustomerTicketChatRefresh();

  customerTicketChatRefresh = setInterval(() => {
    const conversation = $('#ticket-chat-conversation');

    if (
      conversation &&
      !conversation.hidden &&
      !document.hidden
    ) {
      loadCustomerTicketMessages();
    }
  }, 3000);
}

// Verifikasi nomor tiket dan email customer
$('#ticket-chat-verify-form').addEventListener(
  'submit',
  async e => {
    e.preventDefault();

    const form = e.currentTarget;
    const button = form.querySelector(
      'button[type="submit"]'
    );

    const msg = $('#ticket-chat-verify-message');

    const ticketNoInput = $('#ticket-chat-ticket-no');
    const ticketEmailInput = $('#ticket-chat-email');

    if (!ticketNoInput || !ticketEmailInput) {
      console.error('Ticket verification inputs not found.');
      return;
    }

    const ticketNo = ticketNoInput.value.trim();
    const email = ticketEmailInput.value.trim();

    if (!ticketNo || !email) {
      showMessage(
        msg,
        'Ticket number and email are required.',
        true
      );
      return;
    }

    button.disabled = true;
    button.textContent = 'Verifying...';
    showMessage(msg, '');

    try {
      const res = await fetch(
        '/api/customer-ticket-chat/verify',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            ticket_no: ticketNo,
            email: email
          })
        }
      );

      const contentType = res.headers.get('content-type') || '';

      let data;

      if (contentType.includes('application/json')) {
        data = await res.json();
      } else {
        const responseText = await res.text();

        console.error('Server response is not JSON:', {
          status: res.status,
          url: res.url,
          response: responseText.slice(0, 500)
        });

        throw new Error(
          `Server returned a non-JSON response (HTTP ${res.status}). Check the route and running server.`
        );
      }

      if (!res.ok) {
        throw new Error(data.error || 'Verification failed.');
      }

            $('#ticket-chat-ticket-info').textContent =
        `${data.ticket.ticket_no} · ${data.ticket.title || ''}`;

      resetCustomerTicketChatState();

      // Reset status chat sebelum membuka tiket
      customerTicketChatClosed = false;

      const input = $('#ticket-chat-input');
      const button = $('#ticket-chat-form button[type="submit"]');
      const attachmentInput = $('#ticket-chat-attachment');
      const closedNotice = $('#ticket-chat-closed-notice');

      if (input) {
        input.disabled = false;
        input.placeholder = 'Type your message...';
      }

      if (button) {
        button.disabled = false;
      }

      if (attachmentInput) {
        attachmentInput.disabled = false;
      }

      if (closedNotice) {
        closedNotice.hidden = true;
      }

      $('#ticket-chat-verification').hidden = true;
      $('#ticket-chat-conversation').hidden = false;

      showMessage($('#ticket-chat-message'), '');

      // Jika tiket sudah Closed, langsung kunci chat
      if (data.ticket.chat_closed) {
        lockCustomerTicketChat();
      }

      await loadCustomerTicketMessages();

      // Jangan mulai refresh jika tiket sudah Closed
      if (!customerTicketChatClosed) {
        startCustomerTicketChatRefresh();
      }

    } catch (error) {
      showMessage(msg, error.message, true);

    } finally {
      button.disabled = false;
      button.textContent = 'Verify and Start Chat';
    }
  }
);
// Kirim pesan chat tiket customer saat tekan Enter
const ticketChatInput = $('#ticket-chat-input');
const ticketChatForm = $('#ticket-chat-form');

if (ticketChatInput && ticketChatForm) {
  ticketChatInput.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      const submitBtn = ticketChatForm.querySelector('button[type="submit"]');
      if (!submitBtn || !submitBtn.disabled) {
        ticketChatForm.requestSubmit();
      }
    }
  });
}
// Customer mengirim pesan dan/atau lampiran kepada IT Support
$('#ticket-chat-form').addEventListener(
  'submit',
  async e => {
    e.preventDefault();

    const form = e.currentTarget;
    const input = $('#ticket-chat-input');
    const button = form.querySelector('button[type="submit"]');
    const msg = $('#ticket-chat-message');

    const message = input.value.trim();
    const files = [...customerChatAttachments];
    const quoteEl = form.querySelector('.active-reply-preview');
    const quoteText = quoteEl ? quoteEl.dataset.quote : '';
    const finalMessage = quoteText ? `${quoteText}\n\n${message}` : message;

    // Harus ada pesan atau minimal satu file
    if (!message && files.length === 0) {
      showMessage(
        msg,
        'Please type a message or choose an attachment first.',
        true
      );
      return;
    }

    // Hanya blokir jika ada file yang ingin dikirim dan ukurannya melebihi 5 MB.
    // Jika tidak ada file (files.length === 0), chat teks tetap boleh dikirim.
    const totalUploadSize = files.reduce((sum, f) => sum + f.size, 0);
    if (files.length > 0 && (totalUploadSize > MAX_TOTAL_SIZE || customerSentAttachmentBytes + totalUploadSize > MAX_TOTAL_SIZE)) {
  renderCustomerChatAttachments();
  return;
}

    button.disabled = true;
    button.textContent = 'Sending...';
    showMessage(msg, '');

    try {
      const formData = new FormData();

      formData.append('message', finalMessage);

      files.forEach(file => {
        formData.append('attachment', file);
      });

      const res = await fetch(
        '/api/customer-ticket-chat/messages',
        {
          method: 'POST',
          body: formData
        }
      );

      const data = await res.json();

      console.log('STATUS KIRIM CHAT:', res.status);
      console.log('RESPONS KIRIM CHAT:', data);

            if (!res.ok) {

        // Jika server menyatakan tiket sudah Closed
        if (
          res.status === 403 &&
          data.code === 'TICKET_CLOSED'
        ) {
          lockCustomerTicketChat();
          return;
        }

        throw new Error(
          data.error || 'Failed to send message or attachment.'
        );
      }
      input.value = '';
      if (quoteEl) quoteEl.remove();

      customerChatAttachments = [];
      updateCustomerChatAttachments();
      renderCustomerChatAttachments();
      showMessage(msg, '');

      await loadCustomerTicketMessages();

      input.focus();

    } catch (error) {
      console.error('Failed to send customer chat:', error);

      showMessage(msg, error.message, true);

    } finally {
      button.textContent = 'Send';

      if (!customerTicketChatClosed) {
        button.disabled = false;
      }
    }
    }
);
function getDeleteUrl(bubble, msgId, chatType) {
  if (!msgId) return null;

  if (chatType === 'it') {
    return `/api/it/chats/messages/${encodeURIComponent(msgId)}`;
  }

  if (chatType === 'customer-ticket') {
    return `/api/customer-ticket-chat/messages/${encodeURIComponent(msgId)}`;
  }

  return null;
}
// =====================================
// KLIK KANAN PESAN: REPLY, COPY, DELETE
// =====================================
(() => {
  let menu = document.getElementById('wa-message-menu');
  if (!menu) {
    menu = document.createElement('div');
    menu.id = 'wa-message-menu';
    menu.className = 'wa-context-menu';
    menu.hidden = true;
    menu.innerHTML = `
      <button type="button" class="wa-context-item" data-action="reply" style="display:flex;align-items:center;gap:8px;width:100%;padding:9px 14px;border:none;background:transparent;cursor:pointer;text-align:left;font-size:13px;">Reply</button>
      <button type="button" class="wa-context-item" data-action="copy" style="display:flex;align-items:center;gap:8px;width:100%;padding:9px 14px;border:none;background:transparent;cursor:pointer;text-align:left;font-size:13px;">Copy</button>
      <button type="button" class="wa-context-item" data-action="delete" style="display:flex;align-items:center;gap:8px;width:100%;padding:9px 14px;border:none;background:transparent;cursor:pointer;text-align:left;font-size:13px;color:#dc2626;">Delete</button>
    `;
    document.body.appendChild(menu);
  }

  menu.style.background = '#ffffff';
  menu.style.border = '1px solid #e2e8f0';
  menu.style.borderRadius = '8px';
  menu.style.boxShadow = '0 8px 24px rgba(15,23,42,0.15)';
  menu.style.minWidth = '150px';
  menu.style.padding = '4px 0';

  let activeBubble = null;
let activeMsgId = null;
let activeChatType = null;

  const closeMenu = () => {
  menu.hidden = true;
  menu.style.display = 'none';
  activeBubble = null;
  activeMsgId = null;
  activeChatType = null;
};

  const getBubble = (target) => {
    if (!target || typeof target.closest !== 'function') return null;

    const cust = target.closest('#ticket-chat-messages');
    if (cust) {
      let el = target;
      while (el && el.parentElement !== cust) el = el.parentElement;
      if (el && el.parentElement === cust && el.tagName === 'DIV') return el;
    }

    const itBubble = target.closest('#ticket-chat-history .ticket-chat-bubble');
    if (itBubble) return itBubble;

    const gen = target.closest('#chat-messages');
    if (gen) {
      let el = target;
      while (el && el.parentElement !== gen) el = el.parentElement;
      if (el && el.parentElement === gen && !el.classList.contains('chat-welcome')) return el;
    }

    return null;
  };

  const getText = (bubble) => {
    if (!bubble) return '';
    if (bubble.parentElement && bubble.parentElement.id === 'chat-messages') {
      return bubble.textContent.trim();
    }
    const p = bubble.querySelector('p');
    if (p) return p.textContent.trim();
    const clone = bubble.cloneNode(true);
    clone.querySelectorAll('b, small, a').forEach(n => n.remove());
    return clone.textContent.trim();
  };

  const getSender = (bubble) => {
  if (!bubble) return 'Message';

  if (bubble.dataset.senderName) {
    return bubble.dataset.senderName;
  }

  const row = bubble.closest('.ticket-chat-row');

  if (row?.classList.contains('it')) {
    return 'IT';
  }

  if (row?.classList.contains('customer')) {
    return 'Customer';
  }

  const b = bubble.querySelector('b');
  return b ? b.textContent.trim() : 'Message';
};

  const getForm = (bubble) => {
  if (!bubble) return null;

  // Dashboard IT
  const history = document.querySelector('#ticket-chat-history');

  if (history && history.contains(bubble)) {
    return document.querySelector('#reply-form');
  }

  // Customer Ticket Chat
  const customerHistory = document.querySelector('#ticket-chat-messages');

  if (customerHistory && customerHistory.contains(bubble)) {
    return document.querySelector('#ticket-chat-form');
  }

  // General Chat
  const generalChat = document.querySelector('#chat-messages');

  if (generalChat && generalChat.contains(bubble)) {
    return document.querySelector('#chat-form');
  }

  return null;
};

  document.addEventListener('contextmenu', (e) => {
    const bubble = getBubble(e.target);
    if (!bubble || bubble.dataset.deleted === '1' || bubble.classList.contains('is-deleted')) {
      closeMenu();
      return;
    }

    e.preventDefault();
    e.stopImmediatePropagation();

    activeBubble = bubble;

activeChatType =
  bubble.closest('#ticket-chat-history') ? 'it' :
  bubble.closest('#ticket-chat-messages') ? 'customer-ticket' :
  bubble.closest('#chat-messages') ? 'general' : null;

activeMsgId =
  bubble.getAttribute('data-message-id') ||
  bubble.querySelector('[data-message-id]')?.getAttribute('data-message-id') ||
  null;

console.log('BUBBLE:', bubble);
console.log('MESSAGE ID:', activeMsgId);
console.log('CHAT TYPE:', activeChatType);

    menu.hidden = false;
    menu.style.display = 'block';
    menu.style.position = 'fixed';
    menu.style.zIndex = '2147483647';

    const w = menu.offsetWidth || 150;
    const h = menu.offsetHeight || 110;
    menu.style.left = Math.max(8, Math.min(e.clientX, window.innerWidth - w - 8)) + 'px';
    menu.style.top = Math.max(8, Math.min(e.clientY, window.innerHeight - h - 8)) + 'px';
  }, true);
  menu.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-action], button');
    if (!btn || !activeBubble) return;

    const action = (btn.dataset.action || btn.textContent || '').trim().toLowerCase();
const bubble = activeBubble;
const msgId = activeMsgId;
const chatType = activeChatType;
closeMenu();

    if (action.includes('copy')) {
      const text = getText(bubble);
      if (!text) return;
      try {
        await navigator.clipboard.writeText(text);
      } catch (_) {
        const ta = document.createElement('textarea');
        ta.value = text;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      }
      if (typeof toast === 'function' && document.querySelector('#toast')) {
        toast('Pesan disalin.');
      }
      return;
    }

    if (action.includes('reply')) {
      const form =
  chatType === 'it' ? document.querySelector('#reply-form') :
  chatType === 'customer-ticket' ? document.querySelector('#ticket-chat-form') :
  chatType === 'general' ? document.querySelector('#chat-form') :
  null;

if (!form) {
  alert('Form chat tidak ditemukan untuk pesan ini.');
  return;
}
      const sender = getSender(bubble);
      const text = getText(bubble) || '[Attachment]';
      let box = form.querySelector('.active-reply-preview');

      if (!box) {
        box = document.createElement('div');
        box.className = 'wa-reply-preview active-reply-preview';
        box.style.cssText = 'display:flex;align-items:flex-start;justify-content:space-between;gap:8px;padding:8px 10px;margin-bottom:8px;border-left:3px solid #2563eb;background:#f8fafc;border-radius:6px;font-size:12px;';
        box.innerHTML = `
          <div style="flex:1;min-width:0;">
            <strong style="display:block;color:#1e293b;"></strong>
            <p style="margin:2px 0 0;color:#475569;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;"></p>
          </div>
          <button type="button" class="wa-reply-cancel" style="border:none;background:transparent;cursor:pointer;font-size:14px;">✕</button>
        `;
        box.querySelector('.wa-reply-cancel').addEventListener('click', () => box.remove());
        form.prepend(box);
      }

      box.dataset.quote = `> ${sender}: ${text}`;
      box.querySelector('strong').textContent = `Replying to ${sender}`;
      box.querySelector('p').textContent = text;

      const input = form.querySelector('textarea[name="message"], input[name="message"]');
      if (input) input.focus();
      return;
    }

    if (action.includes('delete')) {
  if (!confirm('Delete this message?')) return;

  const isCustomerChat = chatType === 'customer-ticket';
const isITChat = chatType === 'it';

  const url = getDeleteUrl(bubble, msgId, chatType);
  if (!url || !msgId) {
    alert('ID pesan tidak ditemukan. Pesan tidak dapat dihapus.');
    return;
  }

  try {
    const res = await fetch(url, { method: 'DELETE' });
    const rawText = await res.text();

    let result = {};
    try {
      result = rawText ? JSON.parse(rawText) : {};
    } catch (_) {
      throw new Error(
        `Respons server bukan JSON (HTTP ${res.status}). Periksa route backend untuk: ${url}`
      );
    }

    if (!res.ok) {
      throw new Error(result.error || 'Failed to delete message on server.');
    }

    bubble.dataset.deleted = '1';
    bubble.classList.add('is-deleted');

    let deletedByMe = true;

    if (isCustomerChat) {
      deletedByMe = !bubble.style.alignSelf || bubble.style.alignSelf === 'flex-end';
    } else if (isITChat) {
      const row = bubble.closest('.ticket-chat-row');
      deletedByMe = Boolean(row && row.classList.contains('it'));
    }

    const deletedLabel = deletedByMe
      ? 'You deleted this message'
      : 'This message was deleted';

    if (isCustomerChat) {
      bubble.querySelectorAll('p, a').forEach(el => el.remove());

      const p = document.createElement('p');
      p.textContent = `🚫 ${deletedLabel}`;
      p.style.cssText = 'margin:5px 0;font-style:italic;opacity:.78;';

      const smalls = bubble.querySelectorAll('small');
      if (smalls.length > 1) smalls[smalls.length - 1].remove();

      const timeEl = bubble.querySelector('small');
      bubble.insertBefore(p, timeEl || null);

      await loadCustomerTicketMessages();

    } else if (isITChat) {
      const p = bubble.querySelector('p');

      if (p) {
        p.textContent = `🚫 ${deletedLabel}`;
        p.style.fontStyle = 'italic';
        p.style.opacity = '.75';
      }

      bubble.querySelectorAll('.ticket-chat-attachment').forEach(el => el.remove());
    }

  } catch (err) {
    alert(err.message || 'Failed to delete message.');
    return;
  }
}

}); 

  document.addEventListener('click', (e) => {
    if (!e.target.closest('#wa-message-menu')) closeMenu();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeMenu();
  });

  window.addEventListener('scroll', closeMenu, true);
  document.addEventListener('wheel', closeMenu, { passive: true, capture: true });
})();
// =====================================
// CUSTOMER PORTAL
// =====================================

async function customerApi(url, options = {}) {
  const response = await fetch(url, {
    credentials: 'same-origin',
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {})
    }
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(data.error || 'Terjadi kesalahan.');
  }

  return data;
}

function customerShowMessage(id, message, error = false) {
  const el = document.getElementById(id);
  if (!el) return;

  el.textContent = message;
  el.className = error ? 'message error' : 'message';
}

// LOAD PORTAL CUSTOMER
async function loadCustomerPortal() {
  try {
    const me = await customerApi('/api/customer/me');

    document.getElementById('customer-auth-panel').hidden =
      me.authenticated;

    document.getElementById('customer-account-panel').hidden =
      !me.authenticated;

    if (me.authenticated) {
      await loadCustomerProfile();
      await loadCustomerTickets();
    }
  } catch (err) {
    console.error('Gagal memuat Customer Portal:', err);
  }
}

// LOAD PROFILE
async function loadCustomerProfile() {
  const profile = await customerApi('/api/customer/profile');
  const form = document.getElementById('customer-profile-form');

  ['name', 'company', 'email', 'phone'].forEach(key => {
    form.elements[key].value = profile[key] || '';
  });

  const img = document.getElementById('customer-avatar-preview');
  const placeholder = document.getElementById('customer-avatar-placeholder');

  if (profile.avatar) {
    img.src = profile.avatar;
    img.hidden = false;
    placeholder.hidden = true;
  } else {
    img.hidden = true;
    placeholder.hidden = false;
  }
}

// LOAD TICKET HISTORY
async function loadCustomerTickets() {
  const data = await customerApi('/api/customer/tickets');
  const container = document.getElementById('customer-ticket-history');

  if (!data.tickets.length) {
    container.innerHTML =
      '<div class="empty-state">Belum ada riwayat tiket.</div>';
    return;
  }

  container.innerHTML = data.tickets.map(ticket => `
    <div class="customer-ticket">
      <h3>${esc(ticket.ticket_no)} - ${esc(ticket.title)}</h3>
      <p>Kategori: ${esc(ticket.category)}</p>
      <p>Prioritas: ${esc(ticket.urgency)}</p>
      <p>Status: ${esc(ticket.status)}</p>
      <p>Tanggal: ${esc(ticket.created_at)}</p>
    </div>
  `).join('');
}

// REGISTER CUSTOMER
document.getElementById('customer-register-form')
?.addEventListener('submit', async e => {
  e.preventDefault();

  const form = e.currentTarget;

  try {
    await customerApi('/api/customer/register', {
      method: 'POST',
      body: JSON.stringify({
        name: form.elements.name.value,
        company: form.elements.company.value,
        email: form.elements.email.value,
        phone: form.elements.phone.value,
        password: form.elements.password.value
      })
    });

    form.reset();

    customerShowMessage(
      'customer-register-message',
      'Registrasi berhasil. Silakan login.'
    );

  } catch (err) {
    customerShowMessage(
      'customer-register-message',
      err.message,
      true
    );
  }
});

// LOGIN CUSTOMER
document.getElementById('customer-login-form')
?.addEventListener('submit', async e => {
  e.preventDefault();

  const form = e.currentTarget;

  try {
    await customerApi('/api/customer/login', {
      method: 'POST',
      body: JSON.stringify({
        email: form.elements.email.value,
        password: form.elements.password.value
      })
    });

    form.reset();
    await loadCustomerPortal();

  } catch (err) {
    customerShowMessage(
      'customer-login-message',
      err.message,
      true
    );
  }
});

// EDIT PROFILE
document.getElementById('customer-profile-form')
?.addEventListener('submit', async e => {
  e.preventDefault();

  const form = e.currentTarget;

  try {
    let payload = {
      name: form.elements.name.value,
      company: form.elements.company.value,
      phone: form.elements.phone.value
    };

    const file = document.getElementById('customer-avatar-file').files[0];

    if (file) {
      if (file.size > 1024 * 1024) {
        throw new Error('Ukuran foto maksimal 1 MB.');
      }

      if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
        throw new Error('Format foto harus JPG, PNG, atau WEBP.');
      }

      payload.avatar = await new Promise((resolve, reject) => {
        const reader = new FileReader();

        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(
          new Error('Gagal membaca foto.')
        );

        reader.readAsDataURL(file);
      });
    }

    await customerApi('/api/customer/profile', {
      method: 'PATCH',
      body: JSON.stringify(payload)
    });

    customerShowMessage(
      'customer-profile-message',
      'Profil berhasil diperbarui.'
    );

    await loadCustomerProfile();

  } catch (err) {
    customerShowMessage(
      'customer-profile-message',
      err.message,
      true
    );
  }
});

// CHANGE PASSWORD
document.getElementById('customer-password-form')
?.addEventListener('submit', async e => {
  e.preventDefault();

  const form = e.currentTarget;

  try {
    const currentPassword = form.elements.currentPassword.value;
    const newPassword = form.elements.newPassword.value;
    const confirmPassword = form.elements.confirmPassword.value;

    if (newPassword !== confirmPassword) {
      throw new Error('Konfirmasi password tidak sama.');
    }

    await customerApi('/api/customer/password', {
      method: 'POST',
      body: JSON.stringify({
        currentPassword,
        newPassword
      })
    });

    form.reset();

    customerShowMessage(
      'customer-password-message',
      'Password berhasil diubah.'
    );

  } catch (err) {
    customerShowMessage(
      'customer-password-message',
      err.message,
      true
    );
  }
});

// LOGOUT CUSTOMER
document.getElementById('customer-logout')
?.addEventListener('click', async () => {
  try {
    await customerApi('/api/customer/logout', {
      method: 'POST'
    });

    await loadCustomerPortal();

  } catch (err) {
    alert(err.message);
  }
});

/* =====================================
   CUSTOMER PROFILE NAVBAR FUNCTION
===================================== */

(() => {
  const toggle = document.getElementById('customer-profile-toggle');
  const dropdown = document.getElementById('customer-profile-dropdown');

  if (!toggle || !dropdown) return;

  const guestMenu = document.getElementById('customer-guest-menu');
  const loggedMenu = document.getElementById('customer-logged-menu');

  const menuName = document.getElementById('customer-menu-name');
  const menuEmail = document.getElementById('customer-menu-email');
  const menuAvatar = document.getElementById('customer-menu-avatar');

  const customerMenu = document.getElementById('customer-profile-menu');

  function closeDropdown() {
    dropdown.hidden = true;
    toggle.setAttribute('aria-expanded', 'false');
  }

  function openCustomerSection(section) {
    closeDropdown();

    if (location.hash !== '#customer') {
      location.hash = '#customer';
    }

    const authPanel = document.getElementById('customer-auth-panel');
    const accountPanel = document.getElementById('customer-account-panel');

    if (section === 'login' || section === 'register') {
      if (authPanel) authPanel.hidden = false;
      if (accountPanel) accountPanel.hidden = true;

      if (section === 'register') {
        document.getElementById('customer-register-form')
          ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } else {
        document.getElementById('customer-login-form')
          ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }

      return;
    }

    if (accountPanel) {
      accountPanel.hidden = false;

      const target = {
        profile: document.getElementById('customer-profile-form'),
        tickets: document.getElementById('customer-ticket-history'),
        password: document.getElementById('customer-password-form')
      }[section];

      target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }

  toggle.addEventListener('click', () => {
    const isOpen = !dropdown.hidden;

    dropdown.hidden = isOpen;
    toggle.setAttribute('aria-expanded', String(!isOpen));
  });

  document.addEventListener('click', (event) => {
    if (!customerMenu.contains(event.target)) {
      closeDropdown();
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closeDropdown();
  });

  dropdown.addEventListener('click', (event) => {
    const link = event.target.closest('[data-customer-action]');
    if (!link) return;

    event.preventDefault();
    openCustomerSection(link.dataset.customerAction);
  });

  document.getElementById('customer-menu-logout')
    ?.addEventListener('click', async () => {
      closeDropdown();

      document.getElementById('customer-logout')?.click();
    });

  // Sinkronkan tampilan berdasarkan status login customer
  async function updateCustomerNavbar() {
    try {
      const response = await fetch('/api/customer/me', {
        credentials: 'same-origin'
      });

      const data = await response.json();

      const loggedIn = response.ok && (
        data.authenticated === true ||
        data.loggedIn === true ||
        data.user
      );

      if (guestMenu) guestMenu.hidden = !!loggedIn;
      if (loggedMenu) loggedMenu.hidden = !loggedIn;

      if (loggedIn) {
        const user = data.user || data.customer || data;

        const name = user.name || user.fullName || 'Customer';
        const email = user.email || '';

        menuName.textContent = name;
        menuEmail.textContent = email;

        const initial = name.trim().charAt(0).toUpperCase();

        menuAvatar.textContent = initial || 'C';
      } else {
        menuName.textContent = 'Customer Account';
        menuEmail.textContent = 'Login / Register';
        menuAvatar.innerHTML = '<i class="fa-solid fa-user"></i>';
      }

    } catch (error) {
      console.error('Customer navbar:', error);
    }
  }

  window.updateCustomerNavbar = updateCustomerNavbar;

  updateCustomerNavbar();

  // Perbarui setelah login, logout, atau perpindahan halaman
  window.addEventListener('hashchange', updateCustomerNavbar);
})();
function updateCustomerMenuVisibility() {
  const isITPage =
    location.hash === '#login' ||
    location.hash === '#dashboard';

  document.body.classList.toggle(
    'it-dashboard-active',
    isITPage
  );
}
window.addEventListener('hashchange', updateCustomerMenuVisibility);
updateCustomerMenuVisibility();

// =====================================
// MENU GARIS 3 (BERANDA, TRACKING TICKET, SUBMIT A TICKET)
// =====================================
(function initNavDrawerFinal() {
  const toggleBtn = document.getElementById('nav-drawer-toggle');
  const closeBtn = document.getElementById('nav-drawer-close');
  const drawer = document.getElementById('nav-drawer');
  const backdrop = document.getElementById('nav-drawer-backdrop');

  if (!toggleBtn || !closeBtn || !drawer || !backdrop) return;

  function setDrawerState(open) {
      drawer.classList.toggle('is-open', open);
      backdrop.classList.toggle('is-open', open);
      toggleBtn.setAttribute('aria-expanded', String(open));
    }

  setDrawerState(false);

  toggleBtn.addEventListener('click', e => {
    e.preventDefault();
    e.stopPropagation();
    const isOpen = toggleBtn.getAttribute('aria-expanded') === 'true';
    setDrawerState(!isOpen);
  });

  closeBtn.addEventListener('click', e => {
    e.preventDefault();
    e.stopPropagation();
    setDrawerState(false);
  });

  backdrop.addEventListener('click', () => setDrawerState(false));

  drawer.querySelectorAll('a').forEach(link => {
    link.addEventListener('click', () => {
      setDrawerState(false);
    });
  });

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && toggleBtn.getAttribute('aria-expanded') === 'true') {
      setDrawerState(false);
    }
  });
})();
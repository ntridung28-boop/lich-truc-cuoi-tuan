/**
 * Frontend Vanilla JS - Quản Lý Lịch Trực Cuối Tuần
 * Kết nối Google Apps Script Web App API (doGet / doPost) + Chế độ Demo cục bộ
 */

const STORAGE_KEY_URL = 'gas_lich_truc_api_url';
const TITLE_PREFIX = 'Danh sách trực cuối tuần';
const API_TIMEOUT_MS = 25000;

const state = {
  apiUrl: localStorage.getItem(STORAGE_KEY_URL) || '',
  isDemo: false,
  isBusy: false,
  students: [],
  totalPeriods: 0,
  recentTwoPeriods: [],
  schedules: [],
  changeLogs: [],
  // Preview 9 người ở Tab 1:
  // [{ originalName, actualName, creditedName, dutyCount, lastDutyPeriod, changeType, note }]
  previewList: [],
  suggestMeta: null,
};

/* ============================================================================
 * DOM ELEMENTS
 * ============================================================================ */
const el = {
  connectionBadge: document.getElementById('connection-badge'),
  btnToggleConfig: document.getElementById('btn-toggle-config'),
  configPanel: document.getElementById('config-panel'),
  apiUrlInput: document.getElementById('api-url-input'),
  btnSaveUrl: document.getElementById('btn-save-url'),
  btnDemoMode: document.getElementById('btn-demo-mode'),

  tabBtns: document.querySelectorAll('.tab-btn'),
  tabPanels: {
    create: document.getElementById('tab-create'),
    change: document.getElementById('tab-change'),
    roster: document.getElementById('tab-roster'),
  },

  // Tab 1
  periodDateInput: document.getElementById('period-date-input'),
  periodTitlePreview: document.getElementById('period-title-preview'),
  btnSuggest: document.getElementById('btn-suggest'),
  suggestMeta: document.getElementById('suggest-meta'),
  suggestMetaText: document.getElementById('suggest-meta-text'),
  previewCountBadge: document.getElementById('preview-count-badge'),
  previewEmpty: document.getElementById('preview-empty'),
  previewTableWrap: document.getElementById('preview-table-wrap'),
  previewTbody: document.getElementById('preview-tbody'),
  previewFooter: document.getElementById('preview-footer'),
  btnFinalize: document.getElementById('btn-finalize'),

  // Tab 2
  changeForm: document.getElementById('change-form'),
  changePeriod: document.getElementById('change-period'),
  changeOriginal: document.getElementById('change-original'),
  changeReplacement: document.getElementById('change-replacement'),
  changeNote: document.getElementById('change-note'),
  btnSubmitChange: document.getElementById('btn-submit-change'),
  btnRefreshLogs: document.getElementById('btn-refresh-logs'),
  logsTbody: document.getElementById('logs-tbody'),

  // Tab 3
  statTotal: document.getElementById('stat-total'),
  statReady: document.getElementById('stat-ready'),
  statCooldown: document.getElementById('stat-cooldown'),
  statPeriods: document.getElementById('stat-periods'),
  rosterSearch: document.getElementById('roster-search'),
  rosterSort: document.getElementById('roster-sort'),
  rosterStatusFilter: document.getElementById('roster-status-filter'),
  rosterTbody: document.getElementById('roster-tbody'),

  // Modal
  swapModal: document.getElementById('swap-modal'),
  modalOrigName: document.getElementById('modal-orig-name'),
  modalRowIndex: document.getElementById('modal-row-index'),
  modalReplacement: document.getElementById('modal-replacement'),
  modalNote: document.getElementById('modal-note'),
  modalSwapForm: document.getElementById('modal-swap-form'),
  btnCloseModal: document.getElementById('btn-close-modal'),
  btnCancelModal: document.getElementById('btn-cancel-modal'),

  toastContainer: document.getElementById('toast-container'),
  globalLoading: document.getElementById('global-loading'),
  globalLoadingTitle: document.getElementById('global-loading-title'),
  globalLoadingSub: document.getElementById('global-loading-sub'),
  errorBanner: document.getElementById('error-banner'),
  errorBannerTitle: document.getElementById('error-banner-title'),
  errorBannerDetail: document.getElementById('error-banner-detail'),
  errorBannerHint: document.getElementById('error-banner-hint'),
  btnCloseError: document.getElementById('btn-close-error'),
};

/* ============================================================================
 * INITIALIZATION
 * ============================================================================ */
function init() {
  bindEvents();
  updateTitlePreview();

  if (state.apiUrl) {
    el.apiUrlInput.value = state.apiUrl;
    el.configPanel.classList.add('hidden');
    loadAllData();
  } else {
    el.configPanel.classList.remove('hidden');
    updateConnectionBadge('unconfigured');
  }
}

function bindEvents() {
  // Config
  el.btnToggleConfig.addEventListener('click', () => {
    el.configPanel.classList.toggle('hidden');
  });

  el.btnSaveUrl.addEventListener('click', async () => {
    if (state.isBusy) return;
    const url = el.apiUrlInput.value.trim();
    if (!url || !url.startsWith('http')) {
      showErrorBanner(
        'URL Google Apps Script không hợp lệ',
        'Đường link phải bắt đầu bằng https:// (ví dụ: https://script.google.com/macros/s/.../exec).',
        'Vào Apps Script → Triển khai → Quản lý các bản triển khai để copy đúng URL ứng dụng web.'
      );
      return;
    }
    state.apiUrl = url;
    state.isDemo = false;
    localStorage.setItem(STORAGE_KEY_URL, url);
    setButtonLoading(el.btnSaveUrl, true, 'Đang kết nối...');
    try {
      await loadAllData();
    } finally {
      setButtonLoading(el.btnSaveUrl, false);
    }
  });

  el.btnCloseError.addEventListener('click', hideErrorBanner);

  el.btnDemoMode.addEventListener('click', () => {
    activateDemoMode();
  });

  // Tabs
  el.tabBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      switchTab(btn.dataset.tab);
    });
  });

  // Tab 1
  el.periodDateInput.addEventListener('input', updateTitlePreview);
  el.btnSuggest.addEventListener('click', handleSuggestSchedule);
  el.btnFinalize.addEventListener('click', handleFinalizeSchedule);

  // Tab 2
  el.changePeriod.addEventListener('change', populateOriginalMembersForSelectedPeriod);
  el.changeForm.addEventListener('submit', handleRecordChange);
  el.btnRefreshLogs.addEventListener('click', async () => {
    await refreshChangeLogs();
    showToast('Đã làm mới lịch sử biến động.', 'info');
  });

  // Tab 3
  el.rosterSearch.addEventListener('input', renderRosterTable);
  el.rosterSort.addEventListener('change', renderRosterTable);
  el.rosterStatusFilter.addEventListener('change', renderRosterTable);

  // Modal
  el.btnCloseModal.addEventListener('click', closeSwapModal);
  el.btnCancelModal.addEventListener('click', closeSwapModal);
  el.swapModal.addEventListener('click', (e) => {
    if (e.target === el.swapModal) closeSwapModal();
  });
  el.modalSwapForm.addEventListener('submit', handleApplyPreviewSwap);
}

function switchTab(tabKey) {
  el.tabBtns.forEach((btn) => {
    const active = btn.dataset.tab === tabKey;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
  });
  Object.entries(el.tabPanels).forEach(([key, panel]) => {
    panel.classList.toggle('hidden', key !== tabKey);
  });
}

/* ============================================================================
 * API LAYER (REAL GOOGLE APPS SCRIPT + DEMO MOCK + TIMEOUT + VIETNAMESE ERRORS)
 * ============================================================================ */
async function fetchWithTimeout(url, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), API_TIMEOUT_MS);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function parseGasResponse(res) {
  if (!res.ok) {
    throw new Error(`HTTP_${res.status}: Máy chủ Google phản hồi mã lỗi ${res.status}.`);
  }
  const rawText = await res.text();
  let json;
  try {
    json = JSON.parse(rawText);
  } catch (_) {
    if (rawText.trim().startsWith('<')) {
      throw new Error('GAS_HTML_RESPONSE');
    }
    throw new Error('Dữ liệu trả về từ Google Apps Script không đúng định dạng JSON.');
  }
  if (!json.success) {
    const err = new Error(json.message || 'Google Apps Script trả về lỗi không xác định.');
    err.isBackendMessage = true;
    throw err;
  }
  return json.data;
}

async function apiGet(action) {
  if (state.isDemo) return demoApiGet(action);
  if (!state.apiUrl) throw new Error('Chưa cấu hình URL Google Apps Script.');

  const sep = state.apiUrl.includes('?') ? '&' : '?';
  const res = await fetchWithTimeout(`${state.apiUrl}${sep}action=${encodeURIComponent(action)}`);
  return parseGasResponse(res);
}

async function apiPost(payload) {
  if (state.isDemo) return demoApiPost(payload);
  if (!state.apiUrl) throw new Error('Chưa cấu hình URL Google Apps Script.');

  // Dùng text/plain để tránh lỗi CORS preflight OPTIONS trên Google Apps Script
  const res = await fetchWithTimeout(state.apiUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(payload),
  });
  return parseGasResponse(res);
}

function formatVietnameseError(err) {
  const msg = (err && err.message) ? String(err.message) : String(err);

  if (err && err.isBackendMessage) {
    return {
      detail: msg,
      hint: 'Kiểm tra lại dữ liệu trên Google Sheets (tên sheet "gác, trực", "ds trực" và tên sinh viên) rồi thử lại.',
    };
  }

  if (err && err.name === 'AbortError') {
    return {
      detail: 'Yêu cầu tới Google Apps Script quá thời gian chờ (25 giây).',
      hint: 'Google Sheets có thể đang phản hồi chậm hoặc mất kết nối mạng. Vui lòng kiểm tra trên sheet trước khi bấm lại để tránh trùng dữ liệu.',
    };
  }

  if (msg === 'GAS_HTML_RESPONSE') {
    return {
      detail: 'Google Apps Script trả về trang HTML (trang đăng nhập hoặc lỗi) thay vì dữ liệu JSON.',
      hint: 'Kiểm tra lại khi Deploy Web App: (1) Đã chọn quyền truy cập là "Bất kỳ ai (Anyone)" chưa, (2) Đã cấp quyền (Authorize) chưa, (3) URL phải kết thúc bằng "/exec" (không dùng "/dev").',
    };
  }

  if (/Failed to fetch|NetworkError|Load failed/i.test(msg)) {
    return {
      detail: 'Không thể kết nối tới Google Apps Script Web App.',
      hint: 'Kiểm tra lại kết nối Internet, đảm bảo URL đúng dạng https://script.google.com/macros/s/.../exec và quyền truy cập Web App là "Bất kỳ ai (Anyone)".',
    };
  }

  return {
    detail: msg,
    hint: 'Nếu bạn vừa sửa code trong Code.gs, hãy nhớ chọn "Triển khai → Quản lý các bản triển khai → Phiên bản mới (New version)".',
  };
}

function showErrorBanner(title, detail, hint = '') {
  el.errorBannerTitle.textContent = title;
  el.errorBannerDetail.textContent = detail;
  if (hint) {
    el.errorBannerHint.textContent = `Gợi ý xử lý: ${hint}`;
    el.errorBannerHint.classList.remove('hidden');
  } else {
    el.errorBannerHint.classList.add('hidden');
  }
  el.errorBanner.classList.remove('hidden');
  el.errorBanner.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function hideErrorBanner() {
  el.errorBanner.classList.add('hidden');
}

function showGlobalLoading(title = 'Đang đồng bộ với Google Sheets...', sub = 'Vui lòng chờ, không bấm lặp lại để tránh cộng đúp điểm.') {
  state.isBusy = true;
  el.globalLoadingTitle.textContent = title;
  el.globalLoadingSub.textContent = sub;
  el.globalLoading.classList.remove('hidden');
  el.globalLoading.classList.add('flex');
}

function hideGlobalLoading() {
  state.isBusy = false;
  el.globalLoading.classList.add('hidden');
  el.globalLoading.classList.remove('flex');
}

async function loadAllData(silent = false) {
  hideErrorBanner();
  updateConnectionBadge('loading');
  if (!silent) {
    showGlobalLoading('Đang tải dữ liệu từ Google Sheets...', 'Đang đọc danh sách 36 sinh viên, các đợt trực và lịch sử biến động.');
  }
  try {
    const [studentsData, schedulesData, logsData] = await Promise.all([
      apiGet('getStudents'),
      apiGet('getSchedules'),
      apiGet('getChangeLogs'),
    ]);

    state.students = studentsData.students || [];
    state.totalPeriods = studentsData.totalPeriods || 0;
    state.recentTwoPeriods = studentsData.recentTwoPeriods || [];
    state.schedules = schedulesData || [];
    state.changeLogs = logsData || [];

    updateConnectionBadge(state.isDemo ? 'demo' : 'connected');
    if (!state.isDemo && !silent) {
      el.configPanel.classList.add('hidden');
      showToast('Kết nối Google Sheets thành công!', 'success');
    }

    renderRosterStats();
    renderRosterTable();
    populateChangeFormOptions();
    renderChangeLogsTable();
  } catch (err) {
    updateConnectionBadge('error');
    const formatted = formatVietnameseError(err);
    showErrorBanner('Không thể tải dữ liệu từ Google Sheets', formatted.detail, formatted.hint);
    showToast(formatted.detail, 'error');
  } finally {
    if (!silent) hideGlobalLoading();
  }
}

async function refreshChangeLogs() {
  if (state.isBusy) return;
  hideErrorBanner();
  setButtonLoading(el.btnRefreshLogs, true, 'Đang tải...');
  try {
    state.changeLogs = await apiGet('getChangeLogs');
    renderChangeLogsTable();
  } catch (err) {
    const formatted = formatVietnameseError(err);
    showErrorBanner('Lỗi tải lịch sử biến động', formatted.detail, formatted.hint);
    showToast(formatted.detail, 'error');
  } finally {
    setButtonLoading(el.btnRefreshLogs, false);
  }
}

/* ============================================================================
 * TAB 1: TẠO DANH SÁCH TUẦN
 * ============================================================================ */
function buildFullPeriodTitle() {
  const raw = el.periodDateInput.value.trim();
  if (!raw) return '';
  if (raw.toLowerCase().startsWith('danh sách trực')) return raw;
  return `${TITLE_PREFIX} ${raw}`;
}

function updateTitlePreview() {
  const full = buildFullPeriodTitle();
  el.periodTitlePreview.textContent = full || `${TITLE_PREFIX} ...`;
}

async function handleSuggestSchedule() {
  if (state.isBusy) return;
  hideErrorBanner();

  if (!state.apiUrl && !state.isDemo) {
    showErrorBanner(
      'Chưa cấu hình đường dẫn Google Apps Script',
      'Vui lòng dán URL Web App ở thanh Cấu hình API phía trên hoặc bấm "Dùng dữ liệu mẫu" để trải nghiệm.'
    );
    el.configPanel.classList.remove('hidden');
    return;
  }

  setButtonLoading(el.btnSuggest, true, 'Đang xếp lịch...');
  showGlobalLoading('Đang tính toán danh sách 9 người ưu tiên...', 'Hệ thống đang loại trừ 2 tuần gần nhất và sắp xếp theo số lần trực.');
  try {
    const data = await apiGet('suggestSchedule');
    state.suggestMeta = data;
    state.previewList = (data.suggested || []).map((st) => ({
      originalName: st.name,
      actualName: st.name,
      creditedName: st.name,
      dutyCount: st.dutyCount,
      lastDutyPeriod: st.lastDutyPeriod,
      changeType: null,
      note: '',
    }));

    if (data.recentTwoPeriods && data.recentTwoPeriods.length > 0) {
      el.suggestMeta.classList.remove('hidden');
      el.suggestMetaText.textContent = `Đã loại trừ ${data.excludedCount} sinh viên trực trong 2 đợt gần nhất (${data.recentTwoPeriods.join(' & ')}), ưu tiên số lần trực thấp nhất và lâu chưa trực nhất.`;
    } else {
      el.suggestMeta.classList.add('hidden');
    }

    renderPreviewTable();
    showToast('Đã đề xuất 9 sinh viên ưu tiên cho tuần mới!', 'success');
  } catch (err) {
    const formatted = formatVietnameseError(err);
    showErrorBanner('Không thể đề xuất lịch trực', formatted.detail, formatted.hint);
    showToast(formatted.detail, 'error');
  } finally {
    setButtonLoading(el.btnSuggest, false);
    hideGlobalLoading();
  }
}

function renderPreviewTable() {
  const list = state.previewList;
  el.previewCountBadge.textContent = `${list.length} / 9 người`;

  if (list.length === 0) {
    el.previewEmpty.classList.remove('hidden');
    el.previewTableWrap.classList.add('hidden');
    el.previewFooter.classList.add('hidden');
    return;
  }

  el.previewEmpty.classList.add('hidden');
  el.previewTableWrap.classList.remove('hidden');
  el.previewFooter.classList.remove('hidden');

  el.previewTbody.innerHTML = list
    .map((item, idx) => {
      const isModified = item.actualName !== item.originalName;
      const badgeHtml = isModified
        ? `<span class="inline-flex items-center gap-1 mt-1 text-[11px] font-medium px-2 py-0.5 rounded-full ${
            item.changeType === 'Trực hộ'
              ? 'bg-violet-50 text-violet-700 border border-violet-200'
              : 'bg-sky-50 text-sky-700 border border-sky-200'
          }">${escapeHtml(item.changeType)} cho ${escapeHtml(item.originalName)}</span>`
        : '';

      const creditHtml =
        item.creditedName === item.actualName
          ? `<span class="text-xs text-slate-600">+1 cho <strong>${escapeHtml(item.creditedName)}</strong></span>`
          : `<span class="text-xs text-violet-700 font-medium">+1 cho <strong>${escapeHtml(item.creditedName)}</strong> (người nhờ)</span>`;

      return `
        <tr class="hover:bg-sky-50/40 transition">
          <td class="py-3 px-4 text-center font-semibold text-slate-500">${idx + 1}</td>
          <td class="py-3 px-4">
            <div class="font-semibold text-slate-800">${escapeHtml(item.actualName)}</div>
            ${badgeHtml}
          </td>
          <td class="py-3 px-4 text-center">
            <span class="inline-flex items-center justify-center min-w-[2rem] px-2 py-0.5 rounded-lg bg-sky-50 text-sky-700 font-semibold text-xs border border-sky-100">
              ${item.dutyCount}
            </span>
          </td>
          <td class="py-3 px-4 hidden sm:table-cell">${creditHtml}</td>
          <td class="py-3 px-4 text-right whitespace-nowrap">
            <button
              type="button"
              onclick="openSwapModal(${idx})"
              class="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1.5 rounded-lg text-sky-700 bg-sky-50 hover:bg-sky-100 border border-sky-200 transition"
            >
              Đổi / Trực hộ
            </button>
            ${
              isModified
                ? `<button type="button" onclick="revertPreviewItem(${idx})" class="ml-1 text-xs font-medium px-2 py-1.5 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50 transition" title="Hoàn tác">Hoàn tác</button>`
                : ''
            }
          </td>
        </tr>
      `;
    })
    .join('');
}

window.openSwapModal = function (index) {
  const item = state.previewList[index];
  if (!item) return;

  el.modalRowIndex.value = index;
  el.modalOrigName.textContent = item.originalName;
  el.modalNote.value = item.note || '';

  // Lọc ra các sinh viên chưa có tên trong danh sách 9 người hiện tại
  const currentActualNames = new Set(state.previewList.map((m) => m.actualName.toLowerCase()));
  const candidates = state.students.filter((st) => !currentActualNames.has(st.name.toLowerCase()));

  el.modalReplacement.innerHTML =
    `<option value="">-- Chọn người trực thay --</option>` +
    candidates
      .map(
        (st) =>
          `<option value="${escapeHtml(st.name)}">${st.stt}. ${escapeHtml(st.name)} (Đã trực: ${st.dutyCount} lần${
            st.isCooldown ? ' • Mới trực' : ''
          })</option>`
      )
      .join('');

  el.swapModal.classList.remove('hidden');
  el.swapModal.classList.add('flex');
};

function closeSwapModal() {
  el.swapModal.classList.add('hidden');
  el.swapModal.classList.remove('flex');
}

function handleApplyPreviewSwap(e) {
  e.preventDefault();
  const idx = Number(el.modalRowIndex.value);
  const replacementName = el.modalReplacement.value;
  const type = document.querySelector('input[name="modalType"]:checked').value;
  const note = el.modalNote.value.trim();

  if (!replacementName) {
    showToast('Vui lòng chọn người trực thay.', 'error');
    return;
  }

  const item = state.previewList[idx];
  const replStudent = state.students.find((s) => s.name === replacementName);

  item.actualName = replacementName;
  item.changeType = type;
  item.note = note;
  item.dutyCount = replStudent ? replStudent.dutyCount : item.dutyCount;
  // Trực hộ -> cộng điểm cho người gốc (originalName); Đổi ca -> cộng điểm cho người trực thay (actualName)
  item.creditedName = type === 'Trực hộ' ? item.originalName : replacementName;

  closeSwapModal();
  renderPreviewTable();
  showToast(`Đã áp dụng ${type}: ${replacementName} thay cho ${item.originalName}.`, 'info');
}

window.revertPreviewItem = function (index) {
  const item = state.previewList[index];
  if (!item) return;
  const origStudent = state.students.find((s) => s.name === item.originalName);

  item.actualName = item.originalName;
  item.creditedName = item.originalName;
  item.dutyCount = origStudent ? origStudent.dutyCount : item.dutyCount;
  item.changeType = null;
  item.note = '';

  renderPreviewTable();
};

async function handleFinalizeSchedule() {
  if (state.isBusy) return;
  hideErrorBanner();

  const title = buildFullPeriodTitle();
  if (!title) {
    showErrorBanner('Thiếu tên đợt trực', 'Vui lòng nhập tên đợt trực (ví dụ: 11/12 - 13/12) trước khi chốt danh sách.');
    el.periodDateInput.focus();
    return;
  }
  if (state.previewList.length !== 9) {
    showErrorBanner('Danh sách chưa đủ quân số', 'Danh sách chốt phải có đúng 9 sinh viên.');
    return;
  }

  setButtonLoading(el.btnFinalize, true, 'Đang xuất sang Sheets...');
  showGlobalLoading(
    'Đang chốt danh sách & xuất sang Google Sheets...',
    'Hệ thống đang tạo bảng mới trên sheet "ds trực" và cộng +1 cột L. Vui lòng không bấm lại.'
  );
  try {
    const membersPayload = state.previewList.map((m) => ({
      actualName: m.actualName,
      creditedName: m.creditedName,
      type: m.changeType || '',
      note: m.note || '',
    }));

    await apiPost({
      action: 'finalizeSchedule',
      title,
      members: membersPayload,
    });

    showToast(`Đã chốt "${title}" và cập nhật Google Sheets thành công!`, 'success');
    state.previewList = [];
    el.periodDateInput.value = '';
    updateTitlePreview();
    renderPreviewTable();
    el.suggestMeta.classList.add('hidden');

    // Đồng bộ lại toàn bộ dữ liệu mới (silent để giữ nguyên overlay tới khi xong hẳn)
    await loadAllData(true);
  } catch (err) {
    const formatted = formatVietnameseError(err);
    showErrorBanner('Lỗi khi chốt danh sách sang Google Sheets', formatted.detail, formatted.hint);
    showToast(formatted.detail, 'error');
  } finally {
    setButtonLoading(el.btnFinalize, false);
    hideGlobalLoading();
  }
}

/* ============================================================================
 * TAB 2: GHI NHẬN ĐỔI / TRỰC HỘ
 * ============================================================================ */
function populateChangeFormOptions() {
  // Đợt trực (mới nhất lên đầu)
  if (state.schedules.length === 0) {
    el.changePeriod.innerHTML = '<option value="">-- Chưa có đợt trực nào --</option>';
    el.changeOriginal.innerHTML = '<option value="">-- Không có dữ liệu --</option>';
  } else {
    const reversed = [...state.schedules].reverse();
    el.changePeriod.innerHTML = reversed
      .map((s) => `<option value="${escapeHtml(s.title)}">${escapeHtml(s.title)}</option>`)
      .join('');
    populateOriginalMembersForSelectedPeriod();
  }

  // Danh sách người trực thay
  populateReplacementSelect();
}

function populateOriginalMembersForSelectedPeriod() {
  const selectedTitle = el.changePeriod.value;
  const schedule = state.schedules.find((s) => s.title === selectedTitle);

  if (!schedule || !schedule.members.length) {
    el.changeOriginal.innerHTML = '<option value="">-- Không có thành viên --</option>';
    return;
  }

  el.changeOriginal.innerHTML =
    `<option value="">-- Chọn người có tên trong đợt --</option>` +
    schedule.members
      .map((m) => `<option value="${escapeHtml(m.name)}">${m.stt}. ${escapeHtml(m.name)}</option>`)
      .join('');

  populateReplacementSelect(schedule);
}

function populateReplacementSelect(schedule) {
  const currentSchedule = schedule || state.schedules.find((s) => s.title === el.changePeriod.value);
  const inScheduleSet = new Set(
    currentSchedule ? currentSchedule.members.map((m) => m.name.toLowerCase()) : []
  );

  const available = state.students.filter((st) => !inScheduleSet.has(st.name.toLowerCase()));
  el.changeReplacement.innerHTML =
    `<option value="">-- Chọn người trực thay --</option>` +
    available
      .map(
        (st) =>
          `<option value="${escapeHtml(st.name)}">${st.stt}. ${escapeHtml(st.name)} (Đã trực: ${st.dutyCount} lần)</option>`
      )
      .join('');
}

async function handleRecordChange(e) {
  e.preventDefault();
  if (state.isBusy) return;
  hideErrorBanner();

  if (!state.apiUrl && !state.isDemo) {
    showErrorBanner('Chưa cấu hình API', 'Vui lòng dán URL Google Apps Script hoặc bật Chế độ mẫu trước khi cập nhật.');
    return;
  }

  const periodTitle = el.changePeriod.value;
  const originalName = el.changeOriginal.value;
  const replacementName = el.changeReplacement.value;
  const changeType = document.querySelector('input[name="changeType"]:checked').value;
  const note = el.changeNote.value.trim();

  if (!periodTitle || !originalName || !replacementName) {
    showErrorBanner('Thiếu thông tin biến động', 'Vui lòng chọn đầy đủ Đợt trực, Người gốc và Người trực thay.');
    return;
  }

  setButtonLoading(el.btnSubmitChange, true, 'Đang cập nhật...');
  showGlobalLoading(
    `Đang ghi nhận ${changeType}...`,
    'Đang sửa tên trên sheet "ds trực", cập nhật cột L (nếu Đổi ca) và lưu lịch sử biến động.'
  );
  try {
    await apiPost({
      action: 'recordChange',
      periodTitle,
      originalName,
      replacementName,
      changeType,
      note,
    });

    showToast(`Đã ghi nhận ${changeType}: ${originalName} → ${replacementName}.`, 'success');
    el.changeNote.value = '';
    await loadAllData(true);
  } catch (err) {
    const formatted = formatVietnameseError(err);
    showErrorBanner('Lỗi cập nhật biến động (Đổi ca / Trực hộ)', formatted.detail, formatted.hint);
    showToast(formatted.detail, 'error');
  } finally {
    setButtonLoading(el.btnSubmitChange, false);
    hideGlobalLoading();
  }
}

function renderChangeLogsTable() {
  if (!state.changeLogs.length) {
    el.logsTbody.innerHTML = `
      <tr>
        <td colspan="5" class="py-10 text-center text-sm text-slate-400">Chưa có lịch sử Đổi ca / Trực hộ nào.</td>
      </tr>
    `;
    return;
  }

  el.logsTbody.innerHTML = state.changeLogs
    .map((log) => {
      const isTrucHo = log.changeType === 'Trực hộ';
      const badgeClass = isTrucHo
        ? 'bg-violet-50 text-violet-700 border-violet-200'
        : 'bg-sky-50 text-sky-700 border-sky-200';

      return `
        <tr class="hover:bg-sky-50/40 transition">
          <td class="py-3 px-4 text-xs text-slate-500 whitespace-nowrap">${escapeHtml(log.timestamp)}</td>
          <td class="py-3 px-4 text-xs font-medium text-slate-700 whitespace-nowrap">${escapeHtml(log.periodTitle)}</td>
          <td class="py-3 px-4 whitespace-nowrap">
            <span class="text-slate-500 line-through">${escapeHtml(log.originalName)}</span>
            <span class="mx-1.5 text-sky-400">→</span>
            <span class="font-semibold text-slate-800">${escapeHtml(log.replacementName)}</span>
          </td>
          <td class="py-3 px-4 whitespace-nowrap">
            <span class="inline-flex text-xs font-semibold px-2.5 py-0.5 rounded-full border ${badgeClass}">
              ${escapeHtml(log.changeType)}
            </span>
          </td>
          <td class="py-3 px-4 text-xs text-slate-600">${escapeHtml(log.note || '—')}</td>
        </tr>
      `;
    })
    .join('');
}

/* ============================================================================
 * TAB 3: THEO DÕI QUÂN SỐ
 * ============================================================================ */
function renderRosterStats() {
  const total = state.students.length;
  const cooldown = state.students.filter((s) => s.isCooldown).length;
  const ready = total - cooldown;

  el.statTotal.textContent = total;
  el.statReady.textContent = ready;
  el.statCooldown.textContent = cooldown;
  el.statPeriods.textContent = state.totalPeriods;
}

function renderRosterTable() {
  const query = el.rosterSearch.value.trim().toLowerCase();
  const sortMode = el.rosterSort.value;
  const statusFilter = el.rosterStatusFilter.value;

  let list = state.students.filter((st) => {
    const matchName = !query || st.name.toLowerCase().includes(query);
    const matchStatus =
      statusFilter === 'all' ||
      (statusFilter === 'ready' && !st.isCooldown) ||
      (statusFilter === 'cooldown' && st.isCooldown);
    return matchName && matchStatus;
  });

  if (sortMode === 'asc') {
    list.sort((a, b) => a.dutyCount - b.dutyCount || Number(a.stt) - Number(b.stt));
  } else if (sortMode === 'desc') {
    list.sort((a, b) => b.dutyCount - a.dutyCount || Number(a.stt) - Number(b.stt));
  } else {
    list.sort((a, b) => Number(a.stt) - Number(b.stt));
  }

  if (list.length === 0) {
    el.rosterTbody.innerHTML = `
      <tr>
        <td colspan="5" class="py-10 text-center text-sm text-slate-400">Không tìm thấy sinh viên phù hợp.</td>
      </tr>
    `;
    return;
  }

  el.rosterTbody.innerHTML = list
    .map((st) => {
      const statusBadge = st.isCooldown
        ? `<span class="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full bg-amber-50 text-amber-700 border border-amber-200">
             <span class="w-1.5 h-1.5 rounded-full bg-amber-500"></span>Đang nghỉ hồi sức
           </span>`
        : `<span class="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
             <span class="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>Sẵn sàng
           </span>`;

      const lastDutySub = st.lastDutyPeriod
        ? `<div class="text-[11px] text-slate-400 mt-0.5">Gần nhất: ${escapeHtml(st.lastDutyPeriod)}</div>`
        : `<div class="text-[11px] text-slate-400 mt-0.5">Chưa trực lần nào</div>`;

      return `
        <tr class="hover:bg-sky-50/40 transition">
          <td class="py-3 px-4 text-center font-semibold text-slate-500">${st.stt}</td>
          <td class="py-3 px-4">
            <div class="font-semibold text-slate-800">${escapeHtml(st.name)}</div>
            ${lastDutySub}
          </td>
          <td class="py-3 px-4 text-center">
            <span class="inline-flex items-center justify-center min-w-[2rem] px-2.5 py-1 rounded-lg bg-sky-50 text-sky-700 font-bold text-xs border border-sky-100">
              ${st.dutyCount}
            </span>
          </td>
          <td class="py-3 px-4 whitespace-nowrap">${statusBadge}</td>
          <td class="py-3 px-4 text-xs text-slate-600">${escapeHtml(st.note || '—')}</td>
        </tr>
      `;
    })
    .join('');
}

/* ============================================================================
 * UI HELPERS
 * ============================================================================ */
function updateConnectionBadge(status) {
  const map = {
    unconfigured: {
      cls: 'bg-amber-50 text-amber-700 border-amber-200',
      dot: 'bg-amber-400',
      text: 'Chưa cấu hình URL',
    },
    loading: {
      cls: 'bg-sky-50 text-sky-700 border-sky-200',
      dot: 'bg-sky-400 animate-pulse',
      text: 'Đang đồng bộ...',
    },
    connected: {
      cls: 'bg-emerald-50 text-emerald-700 border-emerald-200',
      dot: 'bg-emerald-500',
      text: 'Đã kết nối Sheets',
    },
    demo: {
      cls: 'bg-violet-50 text-violet-700 border-violet-200',
      dot: 'bg-violet-500',
      text: 'Chế độ Xem thử (Demo)',
    },
    error: {
      cls: 'bg-rose-50 text-rose-700 border-rose-200',
      dot: 'bg-rose-500',
      text: 'Lỗi kết nối',
    },
  };
  const cfg = map[status] || map.unconfigured;
  el.connectionBadge.className = `inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-full border ${cfg.cls}`;
  el.connectionBadge.innerHTML = `<span class="w-2 h-2 rounded-full ${cfg.dot}"></span><span>${cfg.text}</span>`;
}

function setButtonLoading(btn, isLoading, loadingText) {
  if (isLoading) {
    btn.dataset.origHtml = btn.innerHTML;
    btn.disabled = true;
    btn.classList.add('opacity-75', 'cursor-not-allowed');
    btn.innerHTML = `<span class="spinner"></span><span>${loadingText}</span>`;
  } else {
    btn.disabled = false;
    btn.classList.remove('opacity-75', 'cursor-not-allowed');
    if (btn.dataset.origHtml) btn.innerHTML = btn.dataset.origHtml;
  }
}

function showToast(message, type = 'info') {
  const styles = {
    success: 'bg-emerald-600 text-white border-emerald-500',
    error: 'bg-rose-600 text-white border-rose-500',
    info: 'bg-sky-600 text-white border-sky-500',
  };

  const toast = document.createElement('div');
  toast.className = `toast-item pointer-events-auto px-4 py-3 rounded-xl shadow-lg border text-sm font-medium flex items-center justify-between gap-3 ${styles[type] || styles.info}`;
  toast.innerHTML = `<span>${escapeHtml(message)}</span>`;
  el.toastContainer.appendChild(toast);

  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateX(16px)';
    toast.style.transition = 'all 0.25s ease';
    setTimeout(() => toast.remove(), 260);
  }, 3500);
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/* ============================================================================
 * DEMO MODE (DỮ LIỆU MẪU 36 SINH VIÊN ĐỂ XEM THỬ GIAO DIỆN NGAY LẬP TỨC)
 * ============================================================================ */
let demoDb = null;

function activateDemoMode() {
  state.isDemo = true;
  if (!demoDb) {
    const sampleNames = [
      'Nguyễn Văn An', 'Trần Minh Bảo', 'Lê Hoàng Cường', 'Phạm Quốc Dũng', 'Hoàng Đức Em', 'Vũ Tuấn Giang',
      'Đặng Hải Hà', 'Bùi Quang Huy', 'Đỗ Khánh Hưng', 'Hồ Trọng Khang', 'Ngô Gia Khánh', 'Dương Nhật Lâm',
      'Lý Thành Long', 'Nguyễn Thị Mai', 'Trần Ngọc Minh', 'Lê Phương Nam', 'Phạm Hữu Nghĩa', 'Hoàng Bảo Ngọc',
      'Vũ Đình Nhân', 'Đặng Thanh Phong', 'Bùi Văn Phúc', 'Đỗ Minh Quân', 'Hồ Anh Quốc', 'Ngô Tiến Sĩ',
      'Dương Văn Sơn', 'Lý Quốc Tài', 'Nguyễn Trung Tâm', 'Trần Đức Thắng', 'Lê Văn Thành', 'Phạm Thị Thảo',
      'Hoàng Minh Thiện', 'Vũ Ngọc Thịnh', 'Đặng Quang Toàn', 'Bùi Hữu Trung', 'Đỗ Anh Tuấn', 'Hồ Văn Vinh'
    ];

    demoDb = {
      students: sampleNames.map((name, i) => ({
        row: i + 3,
        stt: i + 1,
        name,
        dutyCount: i < 18 ? 2 : i < 27 ? 1 : 0,
        note: i === 2 ? 'Lớp trưởng' : i === 13 ? 'Lớp phó' : '',
      })),
      schedules: [
        {
          index: 0,
          title: 'Danh sách trực cuối tuần 27/11 - 29/11',
          members: sampleNames.slice(0, 9).map((name, idx) => ({ stt: idx + 1, row: idx + 5, name })),
        },
        {
          index: 1,
          title: 'Danh sách trực cuối tuần 4/12 - 6/12',
          members: sampleNames.slice(9, 18).map((name, idx) => ({ stt: idx + 1, row: idx + 5, name })),
        },
      ],
      changeLogs: [
        {
          timestamp: '03/12/2026 20:15:00',
          periodTitle: 'Danh sách trực cuối tuần 4/12 - 6/12',
          originalName: 'Hồ Trọng Khang',
          replacementName: 'Đỗ Anh Tuấn',
          changeType: 'Trực hộ',
          note: 'Khang bận việc gia đình',
        },
      ],
    };
  }

  el.configPanel.classList.add('hidden');
  showToast('Đã bật Chế độ Xem thử (36 sinh viên mẫu).', 'info');
  loadAllData();
}

function computeDemoStudentsWithHistory() {
  const totalPeriods = demoDb.schedules.length;
  const cooldownStart = Math.max(0, totalPeriods - 2);
  const historyMap = {};

  demoDb.schedules.forEach((sc, idx) => {
    sc.members.forEach((m) => {
      if (!historyMap[m.name]) historyMap[m.name] = [];
      historyMap[m.name].push({ periodIndex: idx, periodTitle: sc.title });
    });
  });

  const students = demoDb.students.map((st) => {
    const h = historyMap[st.name] || [];
    const last = h.length ? h[h.length - 1] : null;
    return {
      ...st,
      lastDutyPeriod: last ? last.periodTitle : null,
      lastDutyIndex: last ? last.periodIndex : -1,
      isCooldown: last !== null && last.periodIndex >= cooldownStart,
    };
  });

  return {
    totalStudents: students.length,
    totalPeriods,
    recentTwoPeriods: demoDb.schedules.slice(cooldownStart).map((s) => s.title),
    students,
  };
}

function demoApiGet(action) {
  if (action === 'getStudents') return Promise.resolve(computeDemoStudentsWithHistory());
  if (action === 'getSchedules') return Promise.resolve(demoDb.schedules);
  if (action === 'getChangeLogs') return Promise.resolve([...demoDb.changeLogs].reverse());
  if (action === 'suggestSchedule') {
    const data = computeDemoStudentsWithHistory();
    const eligible = data.students
      .filter((s) => !s.isCooldown)
      .sort((a, b) => a.dutyCount - b.dutyCount || a.lastDutyIndex - b.lastDutyIndex || a.stt - b.stt);
    const excluded = data.students.filter((s) => s.isCooldown);
    return Promise.resolve({
      teamSize: 9,
      recentTwoPeriods: data.recentTwoPeriods,
      excludedCount: excluded.length,
      suggested: eligible.slice(0, 9),
    });
  }
  return Promise.reject(new Error('Unknown demo action'));
}

function demoApiPost(payload) {
  const nowStr = new Date().toLocaleString('vi-VN');
  if (payload.action === 'finalizeSchedule') {
    const newSched = {
      index: demoDb.schedules.length,
      title: payload.title,
      members: payload.members.map((m, i) => ({ stt: i + 1, row: i + 5, name: m.actualName })),
    };
    demoDb.schedules.push(newSched);
    payload.members.forEach((m) => {
      const credited = demoDb.students.find((s) => s.name === m.creditedName);
      if (credited) credited.dutyCount += 1;
      if (m.actualName !== m.creditedName) {
        demoDb.changeLogs.push({
          timestamp: nowStr,
          periodTitle: payload.title,
          originalName: m.creditedName,
          replacementName: m.actualName,
          changeType: m.type || 'Trực hộ',
          note: m.note || '',
        });
      }
    });
    return Promise.resolve({ title: payload.title });
  }

  if (payload.action === 'recordChange') {
    const sc = demoDb.schedules.find((s) => s.title === payload.periodTitle);
    if (!sc) return Promise.reject(new Error('Không tìm thấy đợt trực.'));
    const mem = sc.members.find((m) => m.name === payload.originalName);
    if (!mem) return Promise.reject(new Error('Không tìm thấy sinh viên trong đợt trực.'));
    mem.name = payload.replacementName;

    if (payload.changeType === 'Đổi ca') {
      const orig = demoDb.students.find((s) => s.name === payload.originalName);
      const repl = demoDb.students.find((s) => s.name === payload.replacementName);
      if (orig) orig.dutyCount = Math.max(0, orig.dutyCount - 1);
      if (repl) repl.dutyCount += 1;
    }

    demoDb.changeLogs.push({
      timestamp: nowStr,
      periodTitle: payload.periodTitle,
      originalName: payload.originalName,
      replacementName: payload.replacementName,
      changeType: payload.changeType,
      note: payload.note || '',
    });
    return Promise.resolve({ ok: true });
  }
  return Promise.reject(new Error('Unknown demo POST action'));
}

init();

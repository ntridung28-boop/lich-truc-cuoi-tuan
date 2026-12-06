/**
 * HỆ THỐNG QUẢN LÝ LỊCH TRỰC CUỐI TUẦN (BACKEND API - GOOGLE APPS SCRIPT)
 * Kết nối trực tiếp với Google Sheets:
 *  - Sheet "gác, trực": Danh sách 36 sinh viên (dòng 3 -> 38)
 *  - Sheet "ds trực": Các bảng danh sách trực xếp ngang (cách nhau 1 cột trống)
 *  - Sheet "LichSu_BienDong" (ẩn): Tự động tạo để lưu lịch sử Đổi ca / Trực hộ
 */

const CONFIG = {
  SHEET_STUDENTS: 'gác, trực',
  SHEET_SCHEDULES: 'ds trực',
  SHEET_LOG: 'LichSu_BienDong',

  // Cấu trúc sheet "gác, trực"
  STUDENT_START_ROW: 3,
  STUDENT_END_ROW: 38,
  COL_STT: 1,         // Cột A
  COL_NAME: 2,        // Cột B
  COL_DUTY_COUNT: 12, // Cột L: Số lần trực cuối tuần*
  COL_NOTE: 13,       // Cột M: GHI CHÚ

  // Cấu trúc sheet "ds trực"
  TITLE_ROW: 2,
  HEADER_ROW: 4,
  MEMBER_START_ROW: 5,
  MEMBER_END_ROW: 13,

  // Định dạng bảng chuẩn trên "ds trực"
  DEFAULT_FONT_FAMILY: 'Times New Roman',
  DEFAULT_FONT_SIZE: 12,

  // Quy tắc nghiệp vụ
  TEAM_SIZE: 9,
  COOLDOWN_WEEKS: 2,
  TIMEZONE: 'Asia/Ho_Chi_Minh'
};

/* ============================================================================
 * HTTP ENTRY POINTS (doGet & doPost)
 * ============================================================================ */

function doGet(e) {
  try {
    const params = (e && e.parameter) ? e.parameter : {};
    const action = params.action || 'getStudents';

    switch (action) {
      case 'getStudents':
        return jsonResponse_(true, 'Lấy danh sách sinh viên thành công', getStudentsWithHistory_());

      case 'suggestSchedule':
        return jsonResponse_(true, 'Đề xuất danh sách trực thành công', suggestNextSchedule_());

      case 'getSchedules':
        return jsonResponse_(true, 'Lấy danh sách các đợt trực thành công', getAllSchedules_());

      case 'getChangeLogs':
        return jsonResponse_(true, 'Lấy lịch sử biến động thành công', getChangeLogs_());

      default:
        return jsonResponse_(false, 'Action GET không hợp lệ: ' + action);
    }
  } catch (err) {
    return jsonResponse_(false, err.message || String(err));
  }
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    // Khóa script tối đa 15 giây để tránh ghi đè / cộng đúp điểm khi bấm nhiều lần
    lock.waitLock(15000);

    if (!e || !e.postData || !e.postData.contents) {
      return jsonResponse_(false, 'Thiếu dữ liệu JSON trong body request.');
    }

    const payload = JSON.parse(e.postData.contents);
    const action = payload.action;

    switch (action) {
      case 'finalizeSchedule':
        return jsonResponse_(true, 'Chốt danh sách tuần mới thành công', finalizeSchedule_(payload));

      case 'recordChange':
        return jsonResponse_(true, 'Cập nhật biến động thành công', recordChange_(payload));

      default:
        return jsonResponse_(false, 'Action POST không hợp lệ: ' + action);
    }
  } catch (err) {
    return jsonResponse_(false, err.message || String(err));
  } finally {
    SpreadsheetApp.flush();
    lock.releaseLock();
  }
}

/* ============================================================================
 * API 1: LẤY DANH SÁCH 36 SINH VIÊN KÈM SỐ LẦN TRỰC, GHI CHÚ & LỊCH SỬ GẦN NHẤT
 * ============================================================================ */

function getStudentsWithHistory_() {
  const students = readStudents_();
  const schedules = getAllSchedules_();

  const historyMap = {};
  schedules.forEach(function (schedule, idx) {
    schedule.members.forEach(function (member) {
      const key = normalizeKey_(member.name);
      if (!key) return;
      if (!historyMap[key]) {
        historyMap[key] = [];
      }
      historyMap[key].push({
        periodIndex: idx,
        periodTitle: schedule.title
      });
    });
  });

  const totalPeriods = schedules.length;
  const cooldownStartIndex = Math.max(0, totalPeriods - CONFIG.COOLDOWN_WEEKS);
  const recentPeriods = schedules.slice(cooldownStartIndex).map(function (s) {
    return s.title;
  });

  const result = students.map(function (st) {
    const key = normalizeKey_(st.name);
    const history = historyMap[key] || [];
    const lastRecord = history.length > 0 ? history[history.length - 1] : null;
    const isCooldown = lastRecord !== null && lastRecord.periodIndex >= cooldownStartIndex;

    return {
      row: st.row,
      stt: st.stt,
      name: st.name,
      dutyCount: st.dutyCount,
      note: st.note,
      lastDutyPeriod: lastRecord ? lastRecord.periodTitle : null,
      lastDutyIndex: lastRecord ? lastRecord.periodIndex : -1,
      isCooldown: isCooldown,
      recentDuties: history.map(function (h) { return h.periodTitle; }).reverse()
    };
  });

  return {
    totalStudents: result.length,
    totalPeriods: totalPeriods,
    recentTwoPeriods: recentPeriods,
    students: result
  };
}

/* ============================================================================
 * API 2: TỰ ĐỘNG TẠO & QUẢN LÝ SHEET ẨN "LichSu_BienDong"
 * ============================================================================ */

function getOrCreateLogSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(CONFIG.SHEET_LOG);

  if (!sheet) {
    sheet = ss.insertSheet(CONFIG.SHEET_LOG);
    const headers = [['Thời gian', 'Đợt trực', 'Người gốc', 'Người thay thế', 'Loại hình', 'Ghi chú']];
    sheet.getRange(1, 1, 1, headers[0].length)
      .setValues(headers)
      .setFontFamily(CONFIG.DEFAULT_FONT_FAMILY)
      .setFontSize(CONFIG.DEFAULT_FONT_SIZE)
      .setFontWeight('bold')
      .setBackground('#e8eaed');
    sheet.setFrozenRows(1);
    sheet.hideSheet();
  }

  return sheet;
}

function appendChangeLog_(periodTitle, originalName, replacementName, changeType, note) {
  const sheet = getOrCreateLogSheet_();
  const timestamp = Utilities.formatDate(new Date(), CONFIG.TIMEZONE, 'dd/MM/yyyy HH:mm:ss');
  sheet.appendRow([
    timestamp,
    periodTitle,
    originalName,
    replacementName,
    changeType,
    note || ''
  ]);
}

function getChangeLogs_() {
  const sheet = getOrCreateLogSheet_();
  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) return [];

  const values = sheet.getRange(2, 1, lastRow - 1, 6).getValues();
  return values.map(function (row) {
    return {
      timestamp: row[0],
      periodTitle: row[1],
      originalName: row[2],
      replacementName: row[3],
      changeType: row[4],
      note: row[5]
    };
  }).reverse();
}

/* ============================================================================
 * API 3: ĐỀ XUẤT 9 NGƯỜI CHO TUẦN MỚI
 * ============================================================================ */

function suggestNextSchedule_() {
  const data = getStudentsWithHistory_();
  const students = data.students;

  const eligible = students.filter(function (st) {
    return !st.isCooldown;
  });
  const excluded = students.filter(function (st) {
    return st.isCooldown;
  });

  const comparator = function (a, b) {
    if (a.dutyCount !== b.dutyCount) {
      return a.dutyCount - b.dutyCount;
    }
    if (a.lastDutyIndex !== b.lastDutyIndex) {
      return a.lastDutyIndex - b.lastDutyIndex;
    }
    return Number(a.stt) - Number(b.stt);
  };

  eligible.sort(comparator);

  let selected = eligible.slice(0, CONFIG.TEAM_SIZE);
  if (selected.length < CONFIG.TEAM_SIZE) {
    const fallback = excluded.slice().sort(comparator);
    selected = selected.concat(fallback.slice(0, CONFIG.TEAM_SIZE - selected.length));
  }

  return {
    teamSize: CONFIG.TEAM_SIZE,
    recentTwoPeriods: data.recentTwoPeriods,
    excludedCount: excluded.length,
    excludedNames: excluded.map(function (s) { return s.name; }),
    suggested: selected.map(function (st, idx) {
      return {
        order: idx + 1,
        stt: st.stt,
        name: st.name,
        dutyCount: st.dutyCount,
        lastDutyPeriod: st.lastDutyPeriod,
        note: st.note
      };
    })
  };
}

/* ============================================================================
 * API 4: CHỐT DANH SÁCH TUẦN MỚI (ĐỒNG BỘ FORMAT BẢNG CŨ + TIMES NEW ROMAN 12)
 * ============================================================================ */

function finalizeSchedule_(payload) {
  const title = normalizeSpace_(payload.title);
  const rawMembers = payload.members;

  if (!title) {
    throw new Error('Thiếu tiêu đề đợt trực (title).');
  }
  if (!Array.isArray(rawMembers) || rawMembers.length !== CONFIG.TEAM_SIZE) {
    throw new Error('Danh sách chốt phải có đúng ' + CONFIG.TEAM_SIZE + ' sinh viên.');
  }

  const students = readStudents_();
  const studentMap = buildStudentMap_(students);
  const existingSchedules = getAllSchedules_();

  const duplicateTitle = existingSchedules.some(function (s) {
    return normalizeKey_(s.title) === normalizeKey_(title);
  });
  if (duplicateTitle) {
    throw new Error('Đợt trực "' + title + '" đã tồn tại trong sheet "' + CONFIG.SHEET_SCHEDULES + '".');
  }

  const seenActual = {};
  const normalizedMembers = rawMembers.map(function (item) {
    const actualRaw = (typeof item === 'string') ? item : item.actualName;
    const creditedRaw = (typeof item === 'string') ? item : (item.creditedName || item.actualName);
    const type = (typeof item === 'object' && item.type) ? item.type : '';
    const note = (typeof item === 'object' && item.note) ? item.note : '';

    const actualStudent = studentMap[normalizeKey_(actualRaw)];
    if (!actualStudent) {
      throw new Error('Không tìm thấy sinh viên trực thực tế: "' + actualRaw + '" trong sheet "' + CONFIG.SHEET_STUDENTS + '".');
    }

    const creditedStudent = studentMap[normalizeKey_(creditedRaw)];
    if (!creditedStudent) {
      throw new Error('Không tìm thấy sinh viên được tính điểm: "' + creditedRaw + '" trong sheet "' + CONFIG.SHEET_STUDENTS + '".');
    }

    const actualKey = normalizeKey_(actualStudent.name);
    if (seenActual[actualKey]) {
      throw new Error('Sinh viên "' + actualStudent.name + '" bị trùng trong danh sách trực.');
    }
    seenActual[actualKey] = true;

    return {
      actualStudent: actualStudent,
      creditedStudent: creditedStudent,
      type: type,
      note: note
    };
  });

  const scheduleSheet = getRequiredSheet_(CONFIG.SHEET_SCHEDULES);
  let startCol = 1;
  let lastSchedule = null;

  if (existingSchedules.length > 0) {
    lastSchedule = existingSchedules[existingSchedules.length - 1];
    startCol = lastSchedule.nameCol + 2; // Cách bảng trước đúng 1 cột trống
  }

  if (scheduleSheet.getMaxColumns() < startCol + 1) {
    scheduleSheet.insertColumnsAfter(
      scheduleSheet.getMaxColumns(),
      (startCol + 1) - scheduleSheet.getMaxColumns()
    );
  }

  const totalBlockRows = CONFIG.MEMBER_END_ROW - CONFIG.TITLE_ROW + 1; // Dòng 2 -> 13 (12 dòng)
  const targetBlockRange = scheduleSheet.getRange(CONFIG.TITLE_ROW, startCol, totalBlockRows, 2);

  // 1. Đồng bộ toàn bộ định dạng từ bảng cũ gần nhất (nếu có): font, màu nền, viền, căn lề, độ rộng cột
  let fontFamily = CONFIG.DEFAULT_FONT_FAMILY;
  if (lastSchedule) {
    const templateRange = scheduleSheet.getRange(CONFIG.TITLE_ROW, lastSchedule.startCol, totalBlockRows, 2);
    templateRange.copyTo(targetBlockRange, SpreadsheetApp.CopyPasteType.PASTE_FORMAT, false);

    // Đồng bộ độ rộng 2 cột giống hệt bảng cũ
    scheduleSheet.setColumnWidth(startCol, scheduleSheet.getColumnWidth(lastSchedule.startCol));
    scheduleSheet.setColumnWidth(startCol + 1, scheduleSheet.getColumnWidth(lastSchedule.nameCol));

    // Lấy font chữ của bảng cũ (nếu bảng cũ đang dùng Times New Roman hoặc font riêng)
    const detectedFont = scheduleSheet.getRange(CONFIG.MEMBER_START_ROW, lastSchedule.nameCol).getFontFamily();
    if (detectedFont) {
      fontFamily = detectedFont;
    }
  } else {
    scheduleSheet.setColumnWidth(startCol, 55);
    scheduleSheet.setColumnWidth(startCol + 1, 220);
  }

  // 2. Ghi tiêu đề đợt trực ở dòng 2 (gộp 2 cột, in đậm, cỡ 12)
  const titleRange = scheduleSheet.getRange(CONFIG.TITLE_ROW, startCol, 1, 2);
  if (!titleRange.isPartOfMerge()) {
    titleRange.merge();
  }
  titleRange
    .setValue(title)
    .setFontFamily(fontFamily)
    .setFontSize(CONFIG.DEFAULT_FONT_SIZE)
    .setFontWeight('bold')
    .setHorizontalAlignment('center')
    .setVerticalAlignment('middle')
    .setWrap(true);

  // 3. Ghi header "STT" và "Họ và tên" ở dòng 4 (in đậm, cỡ 12, căn giữa)
  const headerRange = scheduleSheet.getRange(CONFIG.HEADER_ROW, startCol, 1, 2);
  headerRange
    .setValues([['STT', 'Họ và tên']])
    .setFontFamily(fontFamily)
    .setFontSize(CONFIG.DEFAULT_FONT_SIZE)
    .setFontWeight('bold')
    .setHorizontalAlignment('center')
    .setVerticalAlignment('middle');

  if (!lastSchedule) {
    headerRange.setBackground('#f3f3f3');
  }

  // 4. Ghi 9 dòng sinh viên (dòng 5 -> 13, cỡ 12, không in đậm, STT căn giữa, Họ tên căn trái)
  const bodyRows = normalizedMembers.map(function (m, idx) {
    return [idx + 1, m.actualStudent.name];
  });
  const bodyRange = scheduleSheet.getRange(CONFIG.MEMBER_START_ROW, startCol, CONFIG.TEAM_SIZE, 2);
  bodyRange
    .setValues(bodyRows)
    .setFontFamily(fontFamily)
    .setFontSize(CONFIG.DEFAULT_FONT_SIZE)
    .setFontWeight('normal')
    .setVerticalAlignment('middle');

  scheduleSheet.getRange(CONFIG.MEMBER_START_ROW, startCol, CONFIG.TEAM_SIZE, 1)
    .setHorizontalAlignment('center');
  scheduleSheet.getRange(CONFIG.MEMBER_START_ROW, startCol + 1, CONFIG.TEAM_SIZE, 1)
    .setHorizontalAlignment('left');

  // 5. Đảm bảo kẻ khung viền đen đầy đủ cho toàn bảng (dòng 4 -> 13)
  scheduleSheet.getRange(CONFIG.HEADER_ROW, startCol, CONFIG.TEAM_SIZE + 1, 2)
    .setBorder(true, true, true, true, true, true, '#000000', SpreadsheetApp.BorderStyle.SOLID);

  // 6. Cộng +1 vào cột L trên sheet "gác, trực" cho đúng người được tính điểm
  const studentSheet = getRequiredSheet_(CONFIG.SHEET_STUDENTS);
  const countRange = studentSheet.getRange(
    CONFIG.STUDENT_START_ROW,
    CONFIG.COL_DUTY_COUNT,
    CONFIG.STUDENT_END_ROW - CONFIG.STUDENT_START_ROW + 1,
    1
  );
  const countValues = countRange.getValues();

  normalizedMembers.forEach(function (m) {
    const idx = m.creditedStudent.row - CONFIG.STUDENT_START_ROW;
    const currentVal = Number(countValues[idx][0]) || 0;
    countValues[idx][0] = currentVal + 1;

    if (normalizeKey_(m.actualStudent.name) !== normalizeKey_(m.creditedStudent.name)) {
      appendChangeLog_(
        title,
        m.creditedStudent.name,
        m.actualStudent.name,
        m.type || 'Trực hộ',
        m.note
      );
    }
  });
  countRange.setValues(countValues);

  return {
    title: title,
    startCol: startCol,
    nameCol: startCol + 1,
    fontUsed: fontFamily,
    members: normalizedMembers.map(function (m, idx) {
      return {
        stt: idx + 1,
        actualName: m.actualStudent.name,
        creditedName: m.creditedStudent.name
      };
    })
  };
}

/* ============================================================================
 * API 5: CẬP NHẬT BIẾN ĐỘNG (ĐỔI CA / TRỰC HỘ) CHO ĐỢT TRỰC ĐÃ TẠO
 * ============================================================================ */

function recordChange_(payload) {
  const periodTitle = normalizeSpace_(payload.periodTitle);
  const originalNameInput = normalizeSpace_(payload.originalName);
  const replacementNameInput = normalizeSpace_(payload.replacementName);
  const changeType = normalizeSpace_(payload.changeType);
  const note = normalizeSpace_(payload.note);

  if (!periodTitle || !originalNameInput || !replacementNameInput) {
    throw new Error('Thiếu thông tin bắt buộc: Đợt trực, Người gốc hoặc Người trực thay.');
  }
  if (changeType !== 'Đổi ca' && changeType !== 'Trực hộ') {
    throw new Error('Loại hình phải là "Đổi ca" hoặc "Trực hộ".');
  }
  if (normalizeKey_(originalNameInput) === normalizeKey_(replacementNameInput)) {
    throw new Error('Người gốc và người thay thế không được trùng nhau.');
  }

  const schedules = getAllSchedules_();
  const targetSchedule = schedules.find(function (s) {
    return normalizeKey_(s.title) === normalizeKey_(periodTitle);
  });
  if (!targetSchedule) {
    throw new Error('Không tìm thấy đợt trực "' + periodTitle + '" trong sheet "' + CONFIG.SHEET_SCHEDULES + '".');
  }

  const targetMember = targetSchedule.members.find(function (m) {
    return normalizeKey_(m.name) === normalizeKey_(originalNameInput);
  });
  if (!targetMember) {
    throw new Error('Sinh viên "' + originalNameInput + '" không có trong đợt trực "' + targetSchedule.title + '".');
  }

  const alreadyInSchedule = targetSchedule.members.some(function (m) {
    return normalizeKey_(m.name) === normalizeKey_(replacementNameInput);
  });
  if (alreadyInSchedule) {
    throw new Error('Sinh viên "' + replacementNameInput + '" đã có tên trong đợt trực "' + targetSchedule.title + '".');
  }

  const students = readStudents_();
  const studentMap = buildStudentMap_(students);
  const originalStudent = studentMap[normalizeKey_(originalNameInput)];
  const replacementStudent = studentMap[normalizeKey_(replacementNameInput)];

  if (!originalStudent) {
    throw new Error('Không tìm thấy sinh viên "' + originalNameInput + '" trong sheet "' + CONFIG.SHEET_STUDENTS + '".');
  }
  if (!replacementStudent) {
    throw new Error('Không tìm thấy sinh viên "' + replacementNameInput + '" trong sheet "' + CONFIG.SHEET_STUDENTS + '".');
  }

  // Sửa tên trên sheet "ds trực" (giữ nguyên định dạng ô cũ)
  const scheduleSheet = getRequiredSheet_(CONFIG.SHEET_SCHEDULES);
  scheduleSheet.getRange(targetMember.row, targetSchedule.nameCol).setValue(replacementStudent.name);

  // Điều chỉnh cột L trên sheet "gác, trực"
  let dutyCountAdjusted = false;
  if (changeType === 'Đổi ca') {
    const studentSheet = getRequiredSheet_(CONFIG.SHEET_STUDENTS);
    const origCell = studentSheet.getRange(originalStudent.row, CONFIG.COL_DUTY_COUNT);
    const replCell = studentSheet.getRange(replacementStudent.row, CONFIG.COL_DUTY_COUNT);

    const origCount = Math.max(0, (Number(origCell.getValue()) || 0) - 1);
    const replCount = (Number(replCell.getValue()) || 0) + 1;

    origCell.setValue(origCount);
    replCell.setValue(replCount);
    dutyCountAdjusted = true;
  }

  appendChangeLog_(
    targetSchedule.title,
    originalStudent.name,
    replacementStudent.name,
    changeType,
    note
  );

  return {
    periodTitle: targetSchedule.title,
    originalName: originalStudent.name,
    replacementName: replacementStudent.name,
    changeType: changeType,
    dutyCountAdjusted: dutyCountAdjusted,
    note: note
  };
}

/* ============================================================================
 * HELPER FUNCTIONS
 * ============================================================================ */

function readStudents_() {
  const sheet = getRequiredSheet_(CONFIG.SHEET_STUDENTS);
  const numRows = CONFIG.STUDENT_END_ROW - CONFIG.STUDENT_START_ROW + 1;
  const numCols = CONFIG.COL_NOTE;
  const values = sheet.getRange(CONFIG.STUDENT_START_ROW, 1, numRows, numCols).getValues();

  const students = [];
  for (let i = 0; i < values.length; i++) {
    const row = values[i];
    const name = normalizeSpace_(row[CONFIG.COL_NAME - 1]);
    if (!name) continue;

    students.push({
      row: CONFIG.STUDENT_START_ROW + i,
      stt: row[CONFIG.COL_STT - 1],
      name: name,
      dutyCount: Number(row[CONFIG.COL_DUTY_COUNT - 1]) || 0,
      note: normalizeSpace_(row[CONFIG.COL_NOTE - 1])
    });
  }
  return students;
}

function getAllSchedules_() {
  const sheet = getRequiredSheet_(CONFIG.SHEET_SCHEDULES);
  const lastCol = sheet.getLastColumn();
  if (lastCol < 2) return [];

  const numRows = CONFIG.MEMBER_END_ROW - CONFIG.TITLE_ROW + 1;
  const values = sheet.getRange(CONFIG.TITLE_ROW, 1, numRows, lastCol).getValues();

  const headerOffset = CONFIG.HEADER_ROW - CONFIG.TITLE_ROW;
  const memberStartOffset = CONFIG.MEMBER_START_ROW - CONFIG.TITLE_ROW;
  const schedules = [];

  for (let c = 0; c < lastCol - 1; c++) {
    const headerLeft = normalizeKey_(values[headerOffset][c]);
    const headerRight = normalizeKey_(values[headerOffset][c + 1]);

    if (headerLeft === 'stt' && headerRight !== '') {
      const title = normalizeSpace_(values[0][c]) || normalizeSpace_(values[0][c + 1]) || ('Đợt ' + (schedules.length + 1));
      const members = [];

      for (let r = 0; r < CONFIG.TEAM_SIZE; r++) {
        const rowData = values[memberStartOffset + r];
        const memberName = normalizeSpace_(rowData[c + 1]);
        if (memberName) {
          members.push({
            stt: rowData[c],
            row: CONFIG.MEMBER_START_ROW + r,
            name: memberName
          });
        }
      }

      schedules.push({
        index: schedules.length,
        startCol: c + 1,
        nameCol: c + 2,
        title: title,
        members: members
      });

      c += 1;
    }
  }

  return schedules;
}

function buildStudentMap_(students) {
  const map = {};
  students.forEach(function (st) {
    map[normalizeKey_(st.name)] = st;
  });
  return map;
}

function getRequiredSheet_(name) {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
  if (!sheet) {
    throw new Error('Không tìm thấy sheet "' + name + '" trong file Google Sheets.');
  }
  return sheet;
}

function normalizeSpace_(val) {
  return String(val === null || val === undefined ? '' : val).trim().replace(/\s+/g, ' ');
}

function normalizeKey_(val) {
  return normalizeSpace_(val).toLowerCase();
}

function jsonResponse_(success, message, data) {
  const payload = {
    success: success,
    message: message,
    data: data !== undefined ? data : null
  };
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}

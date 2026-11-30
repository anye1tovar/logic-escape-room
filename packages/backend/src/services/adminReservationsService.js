const { normalizeWhatsAppUsername } = require("./whatsappContact");
function buildAdminReservationsService(consumer, deps = {}) {
  const bookingService = deps.bookingService;
  const roomsService = deps.roomsService;
  const metaCapiService = deps.metaCapiService;
  const TIMEZONE_OFFSET_MINUTES = -5 * 60;
  const DEFAULT_SLOT_DURATION_MINUTES = 90;

  function normalizeInt(value) {
    if (value == null || value === "") return null;
    const num = Number(value);
    return Number.isFinite(num) ? Math.trunc(num) : null;
  }

  function normalizePositiveInt(value, { defaultValue, min = 1, max = 200 } = {}) {
    const parsed = normalizeInt(value);
    const base = parsed == null ? defaultValue : parsed;
    if (!Number.isFinite(base)) return defaultValue;
    return Math.min(Math.max(base, min), max);
  }

  function normalizeOptionalPositiveInt(value, { min = 0, max = 1_000 } = {}) {
    if (value == null || value === "") return null;
    const parsed = normalizeInt(value);
    if (!Number.isFinite(parsed)) return null;
    return Math.min(Math.max(parsed, min), max);
  }

  function normalizeMoney(value) {
    const parsed = normalizeInt(value);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      const err = new Error("amount must be a positive number");
      err.status = 400;
      throw err;
    }
    return parsed;
  }

  function normalizeTimestampMs(value, { allowNull = false } = {}) {
    if (value == null || value === "") {
      if (allowNull) return null;
      const err = new Error("timestamp is required");
      err.status = 400;
      throw err;
    }
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed < 0) {
      const err = new Error("timestamp must be a positive number");
      err.status = 400;
      throw err;
    }
    // Accept legacy Unix-second values while keeping all timer calculations
    // and writes in milliseconds.
    return Math.trunc(Math.abs(parsed) < 100_000_000_000 ? parsed * 1000 : parsed);
  }

  function normalizeText(value, { allowEmpty = true } = {}) {
    if (value == null) return allowEmpty ? "" : null;
    const text = String(value);
    if (!text.trim() && !allowEmpty) return null;
    return text;
  }

  function normalizeOptionalText(value) {
    const text = String(value ?? "").trim();
    return text || null;
  }

  function normalizeUserId(user) {
    return normalizeInt(user?.id ?? user?.sub);
  }

  function isActiveBoolean(value) {
    return value === true || value === 1 || value === "1";
  }

  function todayLocalDate() {
    const now = new Date();
    const yyyy = String(now.getFullYear()).padStart(4, "0");
    const mm = String(now.getMonth() + 1).padStart(2, "0");
    const dd = String(now.getDate()).padStart(2, "0");
    return `${yyyy}-${mm}-${dd}`;
  }

  function normalizeDate(value) {
    const raw = String(value || "").trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
      const err = new Error("date must be YYYY-MM-DD");
      err.status = 400;
      throw err;
    }
    return raw;
  }

  function normalizeTime(value) {
    const raw = String(value || "").trim();
    if (!raw) return null;
    if (!/^\d{2}:\d{2}/.test(raw) && !raw.includes("T")) {
      const err = new Error("time must be HH:MM or ISO");
      err.status = 400;
      throw err;
    }
    return raw;
  }

  function normalizeStatus(value) {
    const raw = String(value || "")
      .trim()
      .toUpperCase();
    const allowed = ["PENDING", "CONFIRMED", "COMPLETED", "CANCELLED"];
    if (!allowed.includes(raw)) {
      const err = new Error("status must be PENDING|CONFIRMED|COMPLETED|CANCELLED");
      err.status = 400;
      throw err;
    }
    return raw;
  }

  function normalizeBookingStartToIso(dateString, value) {
    if (!value) return null;
    const raw = String(value).trim();
    if (!raw) return null;
    if (raw.includes("T")) return raw;
    if (/^\d{2}:\d{2}$/.test(raw)) return `${dateString}T${raw}:00-05:00`;
    return null;
  }

  function isPrivilegedUser(user) {
    const role = String(user?.role || "").toLowerCase();
    return role === "admin" || role === "game_master";
  }

  function isAdminUser(user) {
    return String(user?.role || "").toLowerCase() === "admin";
  }

  function formatTimeFromMsWithOffset(ms, offsetMinutes) {
    const shifted = new Date(ms + offsetMinutes * 60_000);
    const hh = String(shifted.getUTCHours()).padStart(2, "0");
    const mm = String(shifted.getUTCMinutes()).padStart(2, "0");
    return `${hh}:${mm}`;
  }

  async function getRoomDurationMinutes(roomId) {
    if (!roomsService?.getRoom) return DEFAULT_SLOT_DURATION_MINUTES;
    const room = await roomsService.getRoom(roomId);
    const duration = Number(room?.duration_minutes ?? room?.durationMinutes);
    if (!Number.isFinite(duration) || duration <= 0)
      return DEFAULT_SLOT_DURATION_MINUTES;
    return duration;
  }

  function isSameSlot(date, startTime, compareDate, compareTime) {
    const left = normalizeBookingStartToIso(date, startTime);
    const right = normalizeBookingStartToIso(compareDate, compareTime);
    if (!left || !right) return false;
    return left === right;
  }

  async function sendReservationConfirmedMetaEvent(reservation) {
    if (!metaCapiService) return;
    const hasConsent =
      reservation?.marketing_consent === true ||
      reservation?.marketing_consent === 1 ||
      reservation?.marketing_consent === "1";
    if (!hasConsent) return;

    let roomName = null;
    try {
      if (roomsService?.getRoom && reservation?.room_id != null) {
        const room = await roomsService.getRoom(reservation.room_id);
        roomName = room?.name || null;
      }
    } catch {
      roomName = null;
    }

    const event = metaCapiService.buildWebsiteEvent({
      eventName: "Purchase",
      eventId: `purchase.reservation.${reservation.id}`,
      actionSource:
        String(reservation.reservation_source || "").toLowerCase() === "web"
          ? "website"
          : "system_generated",
      sourceUrl: reservation.tracking_source_url,
      request: {
        ip: reservation.tracking_ip,
        userAgent: reservation.tracking_user_agent,
      },
      tracking: {
        fbp: reservation.tracking_fbp,
        fbc: reservation.tracking_fbc,
      },
      userData: {
        phone: reservation.phone,
        firstName: reservation.first_name,
        lastName: reservation.last_name,
        externalId: reservation.consult_code || reservation.id,
      },
      customData: {
        content_name: roomName,
        content_category: "booking",
        currency: "COP",
        value: reservation.total,
        date: reservation.date,
        booking_time: reservation.start_time,
        num_items: reservation.players,
        reservation_status: "CONFIRMED",
      },
    });

    await metaCapiService.sendEvents([event]);
  }

  function isConfirmedStatus(value) {
    return String(value || "").trim().toUpperCase() === "CONFIRMED";
  }

  async function hasReservationOverlap({
    reservationId,
    roomId,
    date,
    startTime,
    endTime,
  }) {
    const normalizedStart = normalizeBookingStartToIso(date, startTime);
    const normalizedEnd = normalizeBookingStartToIso(date, endTime);
    if (!normalizedStart || !normalizedEnd) {
      const err = new Error("Invalid time format.");
      err.status = 400;
      throw err;
    }

    const list = consumer.listReservations
      ? await consumer.listReservations({ date })
      : [];
    const targetReservationId =
      reservationId != null ? String(reservationId) : null;
    const targetRoomId = String(roomId);
    const newStartMs = Date.parse(normalizedStart);
    const newEndMs = Date.parse(normalizedEnd);

    if (Number.isNaN(newStartMs) || Number.isNaN(newEndMs)) {
      const err = new Error("Invalid time format.");
      err.status = 400;
      throw err;
    }

    return (list || []).some((reservation) => {
      if (
        targetReservationId &&
        reservation?.id != null &&
        String(reservation.id) === targetReservationId
      ) {
        return false;
      }

      const reservationDate =
        reservation.date ?? reservation.booking_date ?? null;
      if (reservationDate && String(reservationDate) !== String(date)) {
        return false;
      }

      const reservationRoomRaw = `${
        reservation.room_id ?? reservation.roomId ?? ""
      }`.trim();
      if (reservationRoomRaw !== targetRoomId) return false;

      const reservationStart = normalizeBookingStartToIso(
        date,
        reservation.start_time ?? reservation.time ?? reservation.startTime ?? null
      );
      const reservationEnd =
        normalizeBookingStartToIso(
          date,
          reservation.end_time ?? reservation.endTime ?? reservation.time ?? null
        ) || reservationStart;

      if (!reservationStart || !reservationEnd) return false;

      const reservationStartMs = Date.parse(reservationStart);
      const reservationEndMs = Date.parse(reservationEnd);
      if (
        Number.isNaN(reservationStartMs) ||
        Number.isNaN(reservationEndMs)
      ) {
        return false;
      }

      return newStartMs < reservationEndMs && newEndMs > reservationStartMs;
    });
  }

  async function listReservationsPage(input) {
    const rawFilters = input?.filters && typeof input.filters === "object" ? input.filters : {};
    const rawDate = rawFilters?.date;
    const rawDateFrom = rawFilters?.dateFrom ?? rawFilters?.from;
    const rawDateTo = rawFilters?.dateTo ?? rawFilters?.to;
    const rawSearch = rawFilters?.search ?? rawFilters?.name;

    const fallbackDate = todayLocalDate();
    const singleDate =
      rawDate == null || String(rawDate).trim() === "" ? null : normalizeDate(rawDate);

    const dateFromRaw =
      rawDateFrom == null || String(rawDateFrom).trim() === ""
        ? null
        : normalizeDate(rawDateFrom);
    const dateToRaw =
      rawDateTo == null || String(rawDateTo).trim() === "" ? null : normalizeDate(rawDateTo);

    let dateFrom = dateFromRaw ?? singleDate ?? null;
    let dateTo = dateToRaw ?? singleDate ?? null;

    if (!dateFrom && !dateTo) {
      dateFrom = fallbackDate;
    }

    if (dateFrom && dateTo && dateFrom > dateTo) {
      const err = new Error("dateFrom must be <= dateTo");
      err.status = 400;
      throw err;
    }

    const search = String(rawSearch || "").trim();
    const pageSize = normalizePositiveInt(input?.pageSize, { defaultValue: 10, min: 1, max: 200 });
    const page = normalizePositiveInt(input?.page, { defaultValue: 1, min: 1, max: 1_000_000 });

    const result = await consumer.listReservationsPage({
      dateFrom,
      dateTo,
      search,
      page,
      pageSize,
    });

    const totalRecords = normalizeInt(result?.totalRecords) ?? 0;
    const totalPages = Math.max(1, Math.ceil(totalRecords / pageSize));
    const safePage = Math.min(page, totalPages);

    // If the requested page is out of range, refetch once with a safe page.
    if (safePage !== page) {
      const retry = await consumer.listReservationsPage({
        dateFrom,
        dateTo,
        search,
        page: safePage,
        pageSize,
      });
      const retryTotal = normalizeInt(retry?.totalRecords) ?? 0;
      return {
        filters: { dateFrom, dateTo, search },
        records: retry?.records || [],
        page: safePage,
        size: pageSize,
        totalRecords: retryTotal,
        totalPages: Math.max(1, Math.ceil(retryTotal / pageSize)),
      };
    }

    return {
      filters: { dateFrom, dateTo, search },
      records: result?.records || [],
      page: safePage,
      size: pageSize,
      totalRecords,
      totalPages,
    };
  }

  async function listAllReservations() {
    return consumer.listReservations({});
  }

  async function listRooms() {
    return roomsService?.listRooms ? roomsService.listRooms() : [];
  }

  async function updateReservation(id, input, context = {}) {
    const reservationId = normalizeInt(id);
    if (!reservationId) {
      const err = new Error("id is required");
      err.status = 400;
      throw err;
    }

    const existing = await consumer.getReservationById?.(reservationId);
    if (!existing) {
      const err = new Error("Not found");
      err.status = 404;
      throw err;
    }

    const payload = {
      roomId: normalizeInt(input?.roomId ?? input?.room_id),
      date: normalizeDate(input?.date),
      startTime: normalizeTime(input?.startTime ?? input?.start_time),
      endTime: normalizeTime(input?.endTime ?? input?.end_time),
      actualDurationMs: normalizeOptionalPositiveInt(
        input?.actualDurationMs ?? input?.actual_duration_ms,
        { min: 0, max: 86_400_000 }
      ),
      timerStartMs: normalizeOptionalPositiveInt(
        existing?.timer_start_ms ?? existing?.timerStartMs,
        { min: 0, max: 86_400_000 * 365 }
      ),
      timerEndMs: normalizeOptionalPositiveInt(
        existing?.timer_end_ms ?? existing?.timerEndMs,
        { min: 0, max: 86_400_000 * 365 }
      ),
      consultCode: input?.consultCode != null ? String(input.consultCode) : null,
      firstName: normalizeText(input?.firstName ?? input?.first_name, { allowEmpty: true }),
      lastName: normalizeText(input?.lastName ?? input?.last_name, { allowEmpty: true }),
      phone: input?.phone != null ? String(input.phone) : null,
      whatsappUsername: input?.whatsappUsername === undefined ? existing.whatsapp_username : normalizeWhatsAppUsername(input.whatsappUsername),
      players: normalizeInt(input?.players),
      notes: input?.notes != null ? String(input.notes) : null,
      total: input?.total == null || input?.total === "" ? null : Number(input.total),
      status: normalizeStatus(input?.status),
      isFirstTime:
        input?.isFirstTime === 1 ||
        input?.isFirstTime === true ||
        input?.isFirstTime === "1",
      reservationSource:
        existing.reservation_source ?? existing.reservationSource ?? "web",
      reprogrammed: Boolean(
        existing.reprogrammed ?? existing.is_reprogrammed ?? false
      ),
    };

    if (payload.whatsappUsername && payload.phone) {
      const err = new Error('Indica un número o un nombre de usuario de WhatsApp'); err.status = 400; throw err;
    }

    if (!payload.roomId) {
      const err = new Error("roomId is required");
      err.status = 400;
      throw err;
    }
    if (!payload.startTime) {
      const err = new Error("startTime is required");
      err.status = 400;
      throw err;
    }
    if (!payload.endTime) {
      const startIso = normalizeBookingStartToIso(payload.date, payload.startTime);
      if (!startIso) {
        const err = new Error("Invalid time format.");
        err.status = 400;
        throw err;
      }
      const durationMinutes = await getRoomDurationMinutes(payload.roomId);
      const endMs = Date.parse(startIso) + durationMinutes * 60_000;
      payload.endTime = formatTimeFromMsWithOffset(
        endMs,
        TIMEZONE_OFFSET_MINUTES
      );
    }
    if (!payload.players || payload.players <= 0) {
      const err = new Error("players must be a positive number");
      err.status = 400;
      throw err;
    }

    if (payload.actualDurationMs == null) {
      payload.timerEndMs = null;
    } else if (payload.timerStartMs != null) {
      payload.timerEndMs = payload.timerStartMs + payload.actualDurationMs;
    }

    const hasReprogramChanges =
      Number(existing.room_id) !== Number(payload.roomId) ||
      String(existing.date) !== String(payload.date) ||
      !isSameSlot(existing.date, existing.start_time, payload.date, payload.startTime) ||
      !isSameSlot(existing.date, existing.end_time, payload.date, payload.endTime);

    if (hasReprogramChanges && isPrivilegedUser(context?.user)) {
      const overlap = await hasReservationOverlap({
        reservationId,
        roomId: payload.roomId,
        date: payload.date,
        startTime: payload.startTime,
        endTime: payload.endTime,
      });
      if (overlap) {
        const err = new Error("Este horario ya no está disponible.");
        err.status = 409;
        throw err;
      }
    }

    if (
      hasReprogramChanges &&
      bookingService?.getAvailabilityByDate &&
      !isPrivilegedUser(context?.user)
    ) {
      const today = todayLocalDate();
      if (payload.date >= today) {
        const normalizedStart = normalizeBookingStartToIso(
          payload.date,
          payload.startTime
        );
        if (!normalizedStart) {
          const err = new Error("Invalid time format.");
          err.status = 400;
          throw err;
        }

        const availability = await bookingService.getAvailabilityByDate(
          payload.date,
          {
            allowPast: true,
            ignoreMinAdvance: true,
            ignoreReservationId: reservationId,
            useDbRoomId: true,
          }
        );

        const room = (availability?.rooms || []).find(
          (r) => String(r.roomId) === String(payload.roomId)
        );
        const slot =
          room?.slots?.find((s) => s.start === normalizedStart) || null;
        if (!room || !slot) {
          const err = new Error(
            "Este horario no existe para la fecha seleccionada."
          );
          err.status = 400;
          throw err;
        }
        if (!slot.available) {
          const err = new Error("Este horario ya no está disponible.");
          err.status = 409;
          throw err;
        }
      }
    }

    if (hasReprogramChanges) {
      payload.reprogrammed = true;
    }

    const res = await consumer.updateReservation(reservationId, payload);
    if (!res?.changes) {
      const err = new Error("Not found");
      err.status = 404;
      throw err;
    }

    if (!isConfirmedStatus(existing.status) && isConfirmedStatus(payload.status)) {
      await sendReservationConfirmedMetaEvent({
        ...existing,
        room_id: payload.roomId,
        date: payload.date,
        start_time: payload.startTime,
        end_time: payload.endTime,
        first_name: payload.firstName,
        last_name: payload.lastName,
        phone: payload.phone,
        players: payload.players,
        total: payload.total,
        status: payload.status,
        consult_code: payload.consultCode,
      });
    }

    if (hasReprogramChanges && consumer.createReservationChange) {
      const user = context?.user ?? null;
      await consumer.createReservationChange({
        reservationId,
        beforeDate: existing.date ?? null,
        beforeStartTime: existing.start_time ?? null,
        beforeEndTime: existing.end_time ?? null,
        beforeRoomId: existing.room_id ?? null,
        afterDate: payload.date ?? null,
        afterStartTime: payload.startTime ?? null,
        afterEndTime: payload.endTime ?? null,
        afterRoomId: payload.roomId ?? null,
        changedBy: user?.id ?? null,
        changedByRole: user?.role ?? null,
        changeReason: input?.changeReason ?? input?.change_reason ?? null,
        createdAt: Date.now(),
      });
    }

    return { ok: true };
  }

  async function deleteReservation(id) {
    const reservationId = normalizeInt(id);
    if (!reservationId) {
      const err = new Error("id is required");
      err.status = 400;
      throw err;
    }

    const res = await consumer.deleteReservation(reservationId);
    if (!res?.changes) {
      const err = new Error("Not found");
      err.status = 404;
      throw err;
    }
    return { ok: true };
  }

  async function listReservationPayments(id) {
    const reservationId = normalizeInt(id);
    if (!reservationId) {
      const err = new Error("id is required");
      err.status = 400;
      throw err;
    }
    const existing = await consumer.getReservationById?.(reservationId);
    if (!existing) {
      const err = new Error("Not found");
      err.status = 404;
      throw err;
    }
    return consumer.listReservationPayments(reservationId);
  }

  async function createReservationPayment(id, input, context = {}) {
    const reservationId = normalizeInt(id);
    if (!reservationId) {
      const err = new Error("id is required");
      err.status = 400;
      throw err;
    }
    const existing = await consumer.getReservationById?.(reservationId);
    if (!existing) {
      const err = new Error("Not found");
      err.status = 404;
      throw err;
    }

    const amount = normalizeMoney(input?.amount);
    const financialAccountId = normalizeInt(
      input?.financialAccountId ?? input?.financial_account_id
    );
    if (!financialAccountId) {
      const err = new Error("financialAccountId is required");
      err.status = 400;
      throw err;
    }

    const account = await consumer.getFinancialAccountForPayment(
      financialAccountId
    );
    if (!account) {
      const err = new Error("Financial account not found");
      err.status = 404;
      throw err;
    }
    if (
      !isActiveBoolean(account.active) ||
      !isActiveBoolean(account.available_for_customer_payments)
    ) {
      const err = new Error(
        "Financial account is not available for customer payments"
      );
      err.status = 409;
      throw err;
    }

    const reservationTotal = normalizeInt(existing.total) || 0;
    const totalPaid = normalizeInt(existing.total_paid) || 0;
    const overpaid = totalPaid + amount > reservationTotal;
    const allowOverpayment =
      input?.allowOverpayment === true || input?.allow_overpayment === true;
    if (overpaid && (!allowOverpayment || !isAdminUser(context?.user))) {
      const err = new Error("Payment exceeds reservation total");
      err.status = 409;
      err.code = "OVERPAYMENT_REQUIRES_CONFIRMATION";
      throw err;
    }

    const paidAt = normalizeTimestampMs(
      input?.paidAt ?? input?.paid_at,
      { allowNull: true }
    );
    const createdAt = Date.now();
    const payment = await consumer.createReservationPayment({
      reservationId,
      amount,
      financialAccountId,
      paidAt: paidAt ?? createdAt,
      notes: normalizeOptionalText(input?.notes),
      createdBy: normalizeUserId(context?.user),
      createdAt,
    });
    if (payment?.reservation_status_changed) {
      await sendReservationConfirmedMetaEvent(existing);
    }
    return payment;
  }

  async function voidReservationPayment(id, paymentIdInput, input, context = {}) {
    const reservationId = normalizeInt(id);
    const paymentId = normalizeInt(paymentIdInput);
    if (!reservationId || !paymentId) {
      const err = new Error("id is required");
      err.status = 400;
      throw err;
    }
    if (!isAdminUser(context?.user)) {
      const err = new Error("Forbidden");
      err.status = 403;
      throw err;
    }

    const existing = await consumer.getReservationPaymentById(
      reservationId,
      paymentId
    );
    if (!existing) {
      const err = new Error("Payment not found");
      err.status = 404;
      throw err;
    }
    if (String(existing.status || "").toUpperCase() === "VOIDED") {
      const err = new Error("Payment is already voided");
      err.status = 409;
      throw err;
    }

    const reason = normalizeOptionalText(input?.reason ?? input?.voidReason);
    if (!reason) {
      const err = new Error("reason is required");
      err.status = 400;
      throw err;
    }

    const result = await consumer.voidReservationPayment({
      reservationId,
      paymentId,
      reason,
      voidedAt: Date.now(),
      voidedBy: normalizeUserId(context?.user),
    });
    if (!result) {
      const err = new Error("Payment not found");
      err.status = 404;
      throw err;
    }
    return result;
  }

  async function startTimer(id, input) {
    const reservationId = normalizeInt(id);
    if (!reservationId) {
      const err = new Error("id is required");
      err.status = 400;
      throw err;
    }
    const existing = await consumer.getReservationById?.(reservationId);
    if (!existing) {
      const err = new Error("Not found");
      err.status = 404;
      throw err;
    }

    const startMs = normalizeTimestampMs(
      input?.startMs ?? input?.start_ms ?? Date.now()
    );
    const result = await consumer.setReservationTimerStart(
      reservationId,
      startMs
    );
    if (!result?.changes) {
      const err = new Error("Not found");
      err.status = 404;
      throw err;
    }
    return { ok: true, timer_start_ms: startMs };
  }

  async function saveTimer(id, input) {
    const reservationId = normalizeInt(id);
    if (!reservationId) {
      const err = new Error("id is required");
      err.status = 400;
      throw err;
    }
    const existing = await consumer.getReservationById?.(reservationId);
    if (!existing) {
      const err = new Error("Not found");
      err.status = 404;
      throw err;
    }
    if (existing?.timer_start_ms == null) {
      const err = new Error("Timer has not started");
      err.status = 409;
      throw err;
    }

    const endMs = normalizeTimestampMs(
      input?.endMs ?? input?.end_ms ?? Date.now()
    );
    const startMs = normalizeTimestampMs(existing?.timer_start_ms);
    const durationMs = Math.max(0, endMs - startMs);

    const result = await consumer.setReservationTimerEnd(
      reservationId,
      endMs,
      durationMs
    );
    if (!result?.changes) {
      const err = new Error("Not found");
      err.status = 404;
      throw err;
    }
    return { ok: true, timer_end_ms: endMs, actual_duration_ms: durationMs };
  }

  return {
    listReservationsPage,
    listAllReservations,
    listRooms,
    updateReservation,
    deleteReservation,
    listReservationPayments,
    createReservationPayment,
    voidReservationPayment,
    startTimer,
    saveTimer,
  };
}

module.exports = buildAdminReservationsService;

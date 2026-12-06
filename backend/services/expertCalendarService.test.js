import assert from 'node:assert/strict';
import test, { mock } from 'node:test';

process.env.CALENDAR_TOKEN_ENCRYPTION_KEY = 'test-calendar-encryption-key-for-unit-tests';

const calState = {
  booking: null,
  events: [],
  connections: [],
  settings: {
    GOOGLE_ENABLE_CALENDAR: 'true',
    GOOGLE_CLIENT_ID: 'g-client',
    GOOGLE_CALENDAR_CLIENT_SECRET: 'g-secret',
    GOOGLE_CALENDAR_REDIRECT_URI: 'http://localhost:5000/cb/g',
    MICROSOFT_CALENDAR_ENABLED: 'true',
    MICROSOFT_CALENDAR_TENANT_ID: 'common',
    MICROSOFT_CALENDAR_CLIENT_ID: 'm-client',
    MICROSOFT_CALENDAR_CLIENT_SECRET: 'm-secret',
    MICROSOFT_CALENDAR_REDIRECT_URI: 'http://localhost:5000/cb/m',
  },
};

function wrap(row) {
  return {
    ...row,
    async save() {
      return this;
    },
  };
}

await mock.module('../models/index.js', {
  namedExports: {
    Booking: {
      async findByPk(id) {
        return calState.booking?.id === id ? calState.booking : null;
      },
    },
    BookingCalendarEvent: {
      async findAll() {
        return calState.events;
      },
    },
    ExpertCalendarConnection: {
      async findAll() {
        return calState.connections;
      },
    },
    Seeker: {},
  },
});

await mock.module('../utils/settingsHelper.js', {
  namedExports: {
    getDatabaseSetting: async (key, fallback = '') => calState.settings[key] ?? fallback,
    getDatabaseSettingBool: async (key, fallback = false) => {
      const val = calState.settings[key];
      return val === undefined ? fallback : val === 'true';
    },
  },
});

const { encryptCalendarToken } = await import('./calendarTokenCrypto.js');
const { cancelBookingExternalCalendars } = await import('./expertCalendarService.js');

test('cancelBookingExternalCalendars deletes Google and Microsoft events and marks status cancelled', async (t) => {
  const fetchCalls = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    fetchCalls.push({ url, method: options.method });
    return {
      ok: true,
      status: 204,
      async json() {
        return {};
      },
    };
  });

  calState.booking = { id: 'booking-cal-1', expertId: 'expert-1', status: 'cancelled' };
  calState.events = [
    wrap({
      id: 'evt-g',
      bookingId: 'booking-cal-1',
      expertId: 'expert-1',
      provider: 'google',
      externalEventId: 'g_event_123',
      externalCalendarId: 'primary',
      status: 'synced',
      lastError: null,
    }),
    wrap({
      id: 'evt-m',
      bookingId: 'booking-cal-1',
      expertId: 'expert-1',
      provider: 'microsoft',
      externalEventId: 'm_event_456',
      externalCalendarId: 'primary',
      status: 'synced',
      lastError: null,
    }),
  ];
  calState.connections = [
    wrap({
      expertId: 'expert-1',
      provider: 'google',
      status: 'connected',
      calendarId: 'primary',
      accessToken: encryptCalendarToken('google-access-token'),
      tokenExpiresAt: new Date(Date.now() + 3600_000),
    }),
    wrap({
      expertId: 'expert-1',
      provider: 'microsoft',
      status: 'connected',
      accessToken: encryptCalendarToken('ms-access-token'),
      tokenExpiresAt: new Date(Date.now() + 3600_000),
    }),
  ];

  await cancelBookingExternalCalendars('booking-cal-1');

  assert.equal(fetchCalls.length, 2);
  assert.equal(fetchCalls[0].method, 'DELETE');
  assert.match(fetchCalls[0].url, /googleapis\.com\/calendar\/v3\/calendars\/primary\/events\/g_event_123/);
  assert.equal(fetchCalls[1].method, 'DELETE');
  assert.match(fetchCalls[1].url, /graph\.microsoft\.com\/v1\.0\/me\/events\/m_event_456/);
  assert.equal(calState.events[0].status, 'cancelled');
  assert.equal(calState.events[1].status, 'cancelled');
});

test('cancelBookingExternalCalendars treats 404/410 as already deleted and isolates transient errors', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url) => {
    if (url.includes('g_gone')) {
      return {
        ok: false,
        status: 410,
        async json() {
          return { error: { message: 'Resource has been deleted' } };
        },
      };
    }
    return {
      ok: false,
      status: 500,
      async json() {
        return { error: { message: 'Provider outage' } };
      },
    };
  });

  calState.booking = { id: 'booking-cal-2', expertId: 'expert-1', status: 'cancelled' };
  calState.events = [
    wrap({
      id: 'evt-g-gone',
      bookingId: 'booking-cal-2',
      expertId: 'expert-1',
      provider: 'google',
      externalEventId: 'g_gone',
      externalCalendarId: 'primary',
      status: 'synced',
      lastError: null,
    }),
    wrap({
      id: 'evt-m-err',
      bookingId: 'booking-cal-2',
      expertId: 'expert-1',
      provider: 'microsoft',
      externalEventId: 'm_err',
      externalCalendarId: 'primary',
      status: 'synced',
      lastError: null,
    }),
  ];

  await cancelBookingExternalCalendars('booking-cal-2');

  assert.equal(calState.events[0].status, 'cancelled');
  assert.equal(calState.events[0].lastError, null);
  assert.equal(calState.events[1].status, 'synced');
  assert.equal(calState.events[1].lastError, 'Provider outage');
});

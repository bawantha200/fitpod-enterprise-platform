const test = require('node:test');
const assert = require('node:assert/strict');

const bookingService = require('../src/modules/booking/services/bookingService');
const bookingController = require('../src/modules/booking/controllers/bookingController');

const makeResponse = () => {
  const response = {
    statusCode: null,
    body: null,
    status(statusCode) {
      this.statusCode = statusCode;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
  return response;
};

test('GET durations returns active duration fields in repository order', async () => {
  const rows = [
    { id: 'duration-1', duration_minutes: 60, display_label: '1 hour', sort_order: 1 },
    { id: 'duration-2', duration_minutes: 90, display_label: '90 minutes', sort_order: 2 },
  ];
  const result = await bookingService.getBookingDurations({
    repository: { getBookingDurations: async () => rows },
  });

  assert.deepEqual(result, [
    { id: 'duration-1', durationMinutes: 60, displayLabel: '1 hour', sortOrder: 1 },
    { id: 'duration-2', durationMinutes: 90, displayLabel: '90 minutes', sortOrder: 2 },
  ]);
});

test('GET durations uses the standard success response', async () => {
  const original = bookingService.getBookingDurations;
  bookingService.getBookingDurations = async () => ([
    { id: 'duration-1', durationMinutes: 60, displayLabel: '1 hour', sortOrder: 1 },
  ]);

  try {
    const response = makeResponse();
    const next = (error) => { throw error; };
    await bookingController.getBookingDurations({}, response, next);

    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.body, {
      success: true,
      message: 'Booking durations retrieved successfully.',
      data: [
        { id: 'duration-1', durationMinutes: 60, displayLabel: '1 hour', sortOrder: 1 },
      ],
    });
  } finally {
    bookingService.getBookingDurations = original;
  }
});

test('GET durations returns an empty list when there are no active durations', async () => {
  const result = await bookingService.getBookingDurations({
    repository: { getBookingDurations: async () => [] },
  });

  assert.deepEqual(result, []);
});

test('GET durations forwards repository errors to the route error handler', async () => {
  const databaseError = new Error('Database unavailable');
  const original = bookingService.getBookingDurations;
  bookingService.getBookingDurations = async () => { throw databaseError; };

  try {
    const response = makeResponse();
    let forwardedError;
    await bookingController.getBookingDurations({}, response, (error) => {
      forwardedError = error;
    });

    assert.equal(forwardedError, databaseError);
    assert.equal(response.body, null);
  } finally {
    bookingService.getBookingDurations = original;
  }
});


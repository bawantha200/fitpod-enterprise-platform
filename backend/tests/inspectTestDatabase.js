const { connectTestDatabase } = require('./testDatabaseSafety');

const requiredColumns = {
  booking_settings: ['id', 'timezone', 'availability_interval_minutes', 'hold_duration_minutes', 'changeover_duration_minutes'],
  booking_durations: ['id', 'duration_minutes', 'display_label', 'sort_order', 'is_active'],
  operating_hours: ['weekday', 'open_time', 'close_time', 'is_active'],
  cleaning_windows: ['weekday', 'start_time', 'end_time', 'is_active'],
  booking_pricing_rules: ['id', 'rule_name', 'start_time', 'end_time', 'price_per_hour', 'is_default', 'is_active', 'applicable_days', 'created_at'],
  booking_schedule_exceptions: ['exception_date', 'is_closed', 'open_time', 'close_time'],
  bookings: ['id', 'customer_id', 'pod_id', 'start_time', 'end_time', 'hold_expires_at', 'total_amount', 'payment_status', 'status', 'deleted_at'],
  pods: ['id', 'status', 'deleted_at'],
  booking_price_breakdowns: ['booking_id', 'pricing_rule_id', 'rule_name_snapshot', 'segment_start_time', 'segment_end_time', 'duration_minutes', 'price_per_hour', 'segment_amount'],
  customer_profiles: ['id', 'user_id'],
};

const main = async () => {
  let client;
  let pool;
  try {
    const connected = await connectTestDatabase();
    pool = connected.pool;
    client = await pool.connect();
    await client.query('BEGIN READ ONLY');

    const identityResult = await client.query(`
      SELECT current_database() AS database_name,
             current_user AS role_name,
             inet_server_addr()::text AS server_address,
             current_setting('server_version') AS server_version,
             current_setting('neon.branch_id', true) AS neon_branch_id
    `);
    const identity = identityResult.rows[0];
    if (identity.database_name !== connected.config.testIdentity.database) {
      throw new Error('Connected database name does not match TEST_DATABASE_URL. Inspection stopped.');
    }
    if (!identity.neon_branch_id) {
      throw new Error('Neon branch identity could not be confirmed from the test connection. Inspection stopped.');
    }
    console.log(JSON.stringify({
      databaseIdentity: {
        host: connected.config.testIdentity.host,
        database: identity.database_name,
        role: identity.role_name,
        serverAddress: identity.server_address,
        serverVersion: identity.server_version,
        branchId: identity.neon_branch_id || null,
        branchIdentityConfirmed: true,
        distinctFromDatabaseUrlEndpoint: connected.config.testIdentity.host !== connected.config.databaseIdentity.host,
      },
      credentialsDisplayed: false,
    }, null, 2));

    const columnsResult = await client.query(`
      SELECT table_name, column_name
        FROM information_schema.columns
       WHERE table_schema = 'public'
         AND table_name = ANY($1::text[])
       ORDER BY table_name, ordinal_position
    `, [Object.keys(requiredColumns)]);
    const actual = new Map();
    for (const row of columnsResult.rows) {
      if (!actual.has(row.table_name)) actual.set(row.table_name, new Set());
      actual.get(row.table_name).add(row.column_name);
    }
    const schema = Object.fromEntries(Object.entries(requiredColumns).map(([table, columns]) => {
      const found = actual.get(table) || new Set();
      return [table, {
        exists: found.size > 0,
        missingColumns: columns.filter((column) => !found.has(column)),
      }];
    }));
    const missingSchema = Object.entries(schema)
      .flatMap(([table, result]) => !result.exists
        ? [`missing table public.${table}`]
        : result.missingColumns.map((column) => `missing column public.${table}.${column}`));
    console.log(JSON.stringify({ schema, missingSchema }, null, 2));

    const podDetails = await client.query(`
      SELECT column_name, data_type, is_nullable, column_default
        FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'pods'
       ORDER BY ordinal_position
    `);
    const breakdownDetails = await client.query(`
      SELECT column_name, data_type, is_nullable, column_default
        FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'booking_price_breakdowns'
       ORDER BY ordinal_position
    `);
    const podConstraints = await client.query(`
      SELECT tc.constraint_type, kcu.column_name, ccu.table_name AS referenced_table, ccu.column_name AS referenced_column
        FROM information_schema.table_constraints tc
        LEFT JOIN information_schema.key_column_usage kcu
          ON tc.constraint_catalog = kcu.constraint_catalog
         AND tc.constraint_schema = kcu.constraint_schema
         AND tc.constraint_name = kcu.constraint_name
        LEFT JOIN information_schema.constraint_column_usage ccu
          ON tc.constraint_catalog = ccu.constraint_catalog
         AND tc.constraint_schema = ccu.constraint_schema
         AND tc.constraint_name = ccu.constraint_name
       WHERE tc.table_schema = 'public' AND tc.table_name = 'pods'
       ORDER BY tc.constraint_type, kcu.column_name
    `);
    console.log(JSON.stringify({
      podInsertSchema: podDetails.rows,
      podConstraints: podConstraints.rows,
      bookingPriceBreakdownSchema: breakdownDetails.rows,
    }, null, 2));

    const tablesPresent = Object.keys(requiredColumns).every((table) => schema[table].exists);
    if (tablesPresent) {
      const settings = await client.query(`SELECT timezone, availability_interval_minutes, hold_duration_minutes, changeover_duration_minutes FROM booking_settings WHERE id = 1`);
      const durations = await client.query(`SELECT duration_minutes, display_label, sort_order FROM booking_durations WHERE is_active = TRUE ORDER BY sort_order, duration_minutes`);
      const hours = await client.query(`SELECT weekday, open_time, close_time FROM operating_hours WHERE is_active = TRUE ORDER BY weekday, open_time`);
      const cleaning = await client.query(`SELECT weekday, start_time, end_time FROM cleaning_windows WHERE is_active = TRUE ORDER BY weekday, start_time`);
      const exceptions = await client.query(`SELECT count(*)::int AS count FROM booking_schedule_exceptions`);
      const prices = await client.query(`SELECT rule_name, start_time, end_time, price_per_hour, is_default, applicable_days FROM booking_pricing_rules WHERE is_active = TRUE ORDER BY is_default, created_at DESC`);
      const podStatuses = await client.query(`SELECT status, count(*)::int AS count FROM pods WHERE deleted_at IS NULL GROUP BY status ORDER BY status`);
      const customers = await client.query(`SELECT count(*)::int AS count FROM customer_profiles WHERE user_id IS NOT NULL`);
      console.log(JSON.stringify({
        bookingConfiguration: {
          settings: settings.rows[0] || null,
          activeDurations: durations.rows,
          activeOperatingHours: hours.rows,
          activeCleaningWindows: cleaning.rows,
          scheduleExceptionCount: exceptions.rows[0].count,
          activePricingRules: prices.rows,
          podCountsByStatus: podStatuses.rows,
          customerProfilesWithUsers: customers.rows[0].count,
        },
      }, null, 2));
    } else {
      console.log('Booking configuration inspection skipped because required tables are missing.');
    }

    await client.query('ROLLBACK');
  } catch (error) {
    if (client) {
      try { await client.query('ROLLBACK'); } catch (_) { /* keep diagnostic output credential-safe */ }
    }
    console.error(error.message || 'Test database inspection failed.');
    process.exitCode = 1;
  } finally {
    if (client) client.release();
    if (pool) await pool.end();
  }
};

main();

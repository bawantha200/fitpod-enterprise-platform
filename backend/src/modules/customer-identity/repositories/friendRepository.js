const pool = require("../../../shared/db/db");

const safeUserFields = `u.id AS customer_id, u.name, cp.phone`;

const searchCustomers = async (userId, query) => {
  const result = await pool.query(
    `SELECT ${safeUserFields},
       CASE
         WHEN EXISTS (SELECT 1 FROM customer_friend_requests fr WHERE fr.deleted_at IS NULL AND fr.status = 'ACCEPTED' AND LEAST(fr.sender_customer_id, fr.receiver_customer_id) = LEAST($1::uuid, u.id) AND GREATEST(fr.sender_customer_id, fr.receiver_customer_id) = GREATEST($1::uuid, u.id)) THEN 'ACCEPTED'
         WHEN EXISTS (SELECT 1 FROM customer_friend_requests fr WHERE fr.deleted_at IS NULL AND fr.status = 'PENDING' AND fr.sender_customer_id = $1 AND fr.receiver_customer_id = u.id) THEN 'SENT'
         WHEN EXISTS (SELECT 1 FROM customer_friend_requests fr WHERE fr.deleted_at IS NULL AND fr.status = 'PENDING' AND fr.sender_customer_id = u.id AND fr.receiver_customer_id = $1) THEN 'RECEIVED'
         ELSE 'NONE'
       END AS relationship_status,
       (SELECT fr.id FROM customer_friend_requests fr
        WHERE fr.deleted_at IS NULL AND fr.status = 'PENDING'
          AND fr.sender_customer_id = u.id AND fr.receiver_customer_id = $1
        LIMIT 1) AS request_id
     FROM users u
     JOIN customer_profiles cp ON cp.user_id = u.id
     WHERE u.user_type = 'CUSTOMER' AND u.account_status = 'ACTIVE'
       AND u.deleted_at IS NULL AND u.id <> $1
       AND ($2 = '' OR u.name ILIKE '%' || $2 || '%' OR COALESCE(cp.phone, '') ILIKE '%' || $2 || '%')
     ORDER BY u.name
     LIMIT 50`,
    [userId, query]
  );
  return result.rows;
};

const listRequests = async (userId, direction) => {
  const sender = direction === "received" ? "receiver" : "sender";
  const other = direction === "received" ? "sender" : "receiver";
  const result = await pool.query(
    `SELECT fr.id AS request_id, fr.created_at, u.id AS customer_id, u.name, cp.phone
     FROM customer_friend_requests fr
     JOIN users u ON u.id = fr.${other}_customer_id
     JOIN customer_profiles cp ON cp.user_id = u.id
     WHERE fr.${sender}_customer_id = $1 AND fr.status = 'PENDING'
       AND fr.deleted_at IS NULL AND u.user_type = 'CUSTOMER'
       AND u.account_status = 'ACTIVE' AND u.deleted_at IS NULL
     ORDER BY fr.created_at DESC`,
    [userId]
  );
  return result.rows;
};

const sendRequest = async (senderId, receiverId) => {
  if (String(senderId).toLowerCase() === String(receiverId).toLowerCase()) {
    const error = new Error("You cannot send a friend request to yourself");
    error.statusCode = 400;
    throw error;
  }
  try {
    const result = await pool.query(
      `INSERT INTO customer_friend_requests (sender_customer_id, receiver_customer_id, status)
       SELECT $1, u.id, 'PENDING' FROM users u
       JOIN customer_profiles cp ON cp.user_id = u.id
       WHERE u.id = $2 AND u.user_type = 'CUSTOMER'
         AND u.account_status = 'ACTIVE' AND u.deleted_at IS NULL
       RETURNING id AS request_id, sender_customer_id, receiver_customer_id, status, created_at`,
      [senderId, receiverId]
    );
    if (!result.rowCount) {
      const error = new Error("Active customer not found");
      error.statusCode = 404;
      throw error;
    }
    return result.rows[0];
  } catch (error) {
    if (error.code === "23505") {
      error.statusCode = 409;
      error.message = "An active request or friendship already exists";
    }
    throw error;
  }
};

const transitionRequest = async (userId, requestId, action) => {
  const isSoftDelete = action === "cancel" || action === "remove";
  const predicate = action === "accept" || action === "reject"
    ? "receiver_customer_id = $1 AND status = 'PENDING'"
    : action === "cancel"
      ? "sender_customer_id = $1 AND status = 'PENDING'"
      : "(sender_customer_id = $1 OR receiver_customer_id = $1) AND status = 'ACCEPTED'";
  const update = isSoftDelete
    ? "deleted_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP"
    : "status = $3, updated_at = CURRENT_TIMESTAMP";
  const params = isSoftDelete
    ? [userId, requestId]
    : [userId, requestId, action === "accept" ? "ACCEPTED" : "REJECTED"];
  const result = await pool.query(
    `UPDATE customer_friend_requests SET ${update}
     WHERE ${predicate} AND id = $2 AND deleted_at IS NULL
     RETURNING id AS request_id, status, updated_at, deleted_at`,
    params
  );
  if (!result.rowCount) {
    const error = new Error("Request not found or you are not allowed to perform this action");
    error.statusCode = 404;
    throw error;
  }
  return result.rows[0];
};

const listFriends = async (userId) => {
  const result = await pool.query(
    `SELECT DISTINCT ON (u.id) fr.id AS request_id, u.id AS customer_id, u.name, cp.phone, fr.created_at AS friends_since
     FROM customer_friend_requests fr
     JOIN users u ON u.id = CASE WHEN fr.sender_customer_id = $1 THEN fr.receiver_customer_id ELSE fr.sender_customer_id END
     JOIN customer_profiles cp ON cp.user_id = u.id
     WHERE (fr.sender_customer_id = $1 OR fr.receiver_customer_id = $1)
       AND fr.status = 'ACCEPTED' AND fr.deleted_at IS NULL
       AND u.user_type = 'CUSTOMER' AND u.account_status = 'ACTIVE' AND u.deleted_at IS NULL
     ORDER BY u.id, fr.created_at DESC`,
    [userId]
  );
  return result.rows;
};

module.exports = { searchCustomers, listRequests, sendRequest, transitionRequest, listFriends };
